// Offline generator for single-wave puzzles on the 6x6 board whose intended solution needs exactly k moves.
//
//   node scripts/generate_puzzles.ts --plan 2,2,3,4 [--workers 6] [--seed 1] [--max-minutes 240] [--out scripts/generated/puzzles.json]
//   node scripts/generate_puzzles.ts --test job|probe [--workers 1]     (P4 smoke tests of the plumbing)
//
// Own Vite server (port 5201, never 5199 of search_puzzles.ts) + W headless Chrome pages playing the real game on the virtual
// clock. This process only draws random layouts and decides; every game run is a job sent to a page over HTTP.
// Per candidate layout: (0) drop fold lines the game refuses, (A) ZERO strength of every k-subset with a probe wave of huge hp
// (strength = total damage dealt), pick S* = strongest, (B) MAX strength of every rival subset must stay below ZERO(S*)/1.3
// (proper subsets of S* below 0.6x when k >= 3), (C) bisect the wave hp so S* wins with a life to spare, (D) exact verification
// as in search_puzzles.client.ts planExact: S* at 32/64/128 Hz and 2x under ZERO, every other affordable subset and all timed
// tricks lose under MAX. Only layouts passing everything are written. Ctrl-C leaves a valid file; re-running resumes.
//
// shortcuts: the probe (A, B) samples at most 6 fold orders per subset (stage D tries them all); ZERO <= MAX is assumed when
// the second-best ZERO subset rejects a layout early; verification above VERIFY_CAP jobs is rejected instead of run.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type { Plugin, ViteDevServer } from 'vite';
import { LEVELS } from '../src/levels.ts';
import { TOWER_DEFS, pointToSegDist } from '../src/gameDefs.ts';
import type { TowerKey } from '../src/gameDefs.ts';
import type { FromClient, Info, Job, Result, Spec, Step, ToClient, Wave } from './generate_puzzles.shared.ts';

// ---------- options ----------

const argv = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 5201; // search_puzzles.ts owns 5199
const TEST = argv.includes('--test') ? opt('test', 'job') : '';
const PLAN = opt('plan', '2').split(',').map(Number);
const WORKERS = Math.max(1, +opt('workers', '6'));
const SEED = +opt('seed', '1');
const MAX_MIN = +opt('max-minutes', '240');
const OUT = opt('out', `${ROOT}scripts/generated/puzzles.json`);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VERBOSE = argv.includes('--verbose');
const VERIFY_CAP = +opt('verify-cap', '9000');
if (PLAN.some((k) => !Number.isInteger(k) || k < 1 || k > 5)) throw new Error('--plan wants integers 1..5, e.g. 2,2,3,4');

const INK_COLORS = ['indigo', 'red', 'gold', 'turquoise', 'ember']; // inkBrushVariants.ts pulls in GLTFLoader, so not importable here
const FLIP_POLICIES = ['static', 'open', 'spam', 'pulse:2', 'pulse:4', 'pulse:6'];
const PROBE_FLIP_POLICIES = ['static', 'open', 'pulse:4']; // stage A only; the chosen S* is then refined with all of them
const EXACT_FLIP_POLICIES = [...FLIP_POLICIES, 'pulse:8']; // as search_puzzles.client.ts
const SKIP_BONUS = 25;
const STRONG = 1.3; // ZERO(S*) >= STRONG x every rival under MAX
const PROPER = 0.6; // proper subsets of S* (k >= 3) stay at or below PROPER x ZERO(S*)
const HP_KEEP = 0.92;
const DECOY_CAP = 0.5; // rival ZERO strength allowed as a fraction of ZERO(S*) when choosing the offered lines
const HUGE_HP = 1e7;
const PROBE_HZ = +opt('probe-hz', '32'); // probes only rank moves; half the frames, half the time

// ---------- small helpers ----------

type Rng = () => number;
const mulberry32 = (seed: number): Rng => () => {
  let t = (seed = (seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (rng: Rng, n: number) => Math.floor(rng() * n);
const pick = <T>(rng: Rng, a: T[]): T => a[int(rng, a.length)];
const shuffle = <T>(rng: Rng, a: T[]): T[] => {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = int(rng, i + 1);
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const isFold = (label: string) => !label.startsWith('kiri');
const isFlip = (label: string) => label.startsWith('flip');
const typeOf = (label: string) => (isFold(label) ? label.split(' ')[0] : 'kiri');
const round2 = (x: number) => Math.round(x * 100) / 100;

class Aborted extends Error {}

// ---------- server: job queue between the pipelines and the worker pages ----------

type Pending = { id: number; job: Job | 'info'; resolve: (r: FromClient) => void; reject: (e: Error) => void; since: number; worker: string };
const queue: Pending[] = [];
const inflight = new Map<number, Pending>();
const parked: { w: string; res: ServerResponse }[] = [];
let nextId = 1;
let jobsDone = 0;
let stopping = false;
let pageErrors = 0;
const timing = new Map<string, { n: number; ms: number }>(); // --verbose: page time per job class

function dispatch() {
  while (queue.length && parked.length) {
    const p = queue.shift()!;
    const { w, res } = parked.shift()!;
    p.worker = w;
    p.since = Date.now();
    inflight.set(p.id, p);
    const msg: ToClient = { id: p.id, job: p.job };
    res.end(JSON.stringify(msg));
  }
}

function submit(job: Job | 'info'): Promise<FromClient> {
  if (stopping) return Promise.reject(new Aborted());
  return new Promise((resolve, reject) => {
    queue.push({ id: nextId++, job, resolve, reject, since: 0, worker: '' });
    dispatch();
  });
}

function readBody(req: IncomingMessage, then: (body: string) => void) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c: string) => (body += c));
  req.on('end', () => then(body));
}

// Appended to main.ts by this server only. Plain JS: it runs after Vite has already stripped the types.
const HOOK = `
import * as __mastery from './mastery.ts';
import * as __cards from './upgradeCards.ts';
import * as __shop from './shop.ts';
let __dmg = 0;
const __damageEnemy = damageEnemy;
damageEnemy = (e, amount, source = null) => { if (!e.dead) __dmg += amount * (e.inkVuln || 1); return __damageEnemy(e, amount, source); };
window.__t = {
  setAllMasteryKills: __mastery.setAllMasteryKills, MASTERY_THRESHOLDS: __mastery.MASTERY_THRESHOLDS,
  setUpgradesForTest: __cards.setUpgradesForTest, CARD_IDS: __cards.UPGRADE_CARDS.map((c) => c.id),
  setOwnedForTest: __shop.setOwnedForTest,
  setPaperBonus: (n) => { nextLevelPaperBonus = n; },
  hideReward: () => rewardOverlay.classList.add('hidden'),
  resetDamage: () => { __dmg = 0; }, damage: () => __dmg, loadLevel,
  renderer, state, customFolds, placeKirigamiCut, addCustomFold, toggleCustomFold, removeCustomFold, getCandidateLines, foldLineKey, FOLD_TOOL_DEFS, KIRIGAMI_DEF };
`;

// Runs in the page before any game code (same as search_puzzles.ts).
function boot() {
  window.__vt = 0;
  window.__q = [];
  window.__seed = 1;
  performance.now = () => window.__vt!;
  window.requestAnimationFrame = (cb) => window.__q!.push(cb);
  Math.random = () => {
    const a = (window.__seed = (window.__seed! + 0x6d2b79f5) | 0);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  window.__skipMenu = true;
  localStorage.setItem('crease_tut_done', '1');
  localStorage.setItem('crease_muted', '1');
  addEventListener('error', (e) => (window.__loadError ??= String(e.error?.stack ?? e.message ?? (e.target as HTMLScriptElement).src)), true);
  addEventListener('load', () => {
    if (window.__searchStarted) return;
    fetch('/__gen/done', { method: 'POST', body: JSON.stringify({ id: -1, error: `worker page did not start. ${window.__loadError ?? ''}` }) });
  });
}

const plugin: Plugin = {
  name: 'generate-puzzles',
  transform(code: string, id: string) {
    if (id.split('?')[0].endsWith('/src/main.ts')) return { code: code + HOOK, map: null };
  },
  transformIndexHtml: () => [
    { tag: 'script', children: `(${boot})();`, injectTo: 'head-prepend' },
    { tag: 'script', attrs: { type: 'module', src: '/scripts/generate_puzzles.client.ts' }, injectTo: 'body' },
  ],
  configureServer(vite) {
    vite.middlewares.use('/__gen/next', (req: IncomingMessage, res: ServerResponse) => {
      const w = new URL(req.url ?? '', 'http://x').searchParams.get('w') ?? '?';
      if (stopping) return void res.end(JSON.stringify({ quit: true } satisfies ToClient));
      const entry = { w, res };
      parked.push(entry);
      res.on('close', () => {
        const i = parked.indexOf(entry);
        if (i >= 0) parked.splice(i, 1);
      });
      dispatch();
    });
    vite.middlewares.use('/__gen/done', (req: IncomingMessage, res: ServerResponse) =>
      readBody(req, (body) => {
        res.end();
        let msg: FromClient;
        try {
          msg = JSON.parse(body);
        } catch {
          return;
        }
        if (msg.id < 0) {
          pageErrors++;
          console.error(`worker page error: ${msg.error}`);
          return;
        }
        const p = inflight.get(msg.id);
        if (!p) return;
        inflight.delete(msg.id);
        jobsDone++;
        if (VERBOSE && p.job !== 'info') {
          const cls = p.job.before.some(isFlip) ? `flip/${p.job.policy.split(':')[0]}` : p.job.before.some((m) => m.startsWith('pleat')) ? 'pleat' : p.job.before.length ? 'wall/kiri' : 'none';
          const c = timing.get(cls) ?? { n: 0, ms: 0 };
          timing.set(cls, c);
          c.n++;
          c.ms += Date.now() - p.since;
        }
        if (VERBOSE && Date.now() - p.since > 8000 && p.job !== 'info') console.log(`  slow job (${Date.now() - p.since} ms): ${JSON.stringify(p.job)}`);
        if (msg.error) p.reject(new Error(msg.error));
        else p.resolve(msg);
      }),
    );
  },
};

let server: ViteDevServer;
const chromes = new Map<number, ChildProcess>();
let profileRoot = '';

function launch(i: number) {
  const dir = `${profileRoot}/${i}`;
  mkdirSync(dir, { recursive: true });
  const child = spawn(
    CHROME,
    [
      '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${9400 + i}`, `--user-data-dir=${dir}`,
      '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--no-first-run', '--disable-accelerated-2d-canvas', '--disable-gpu-rasterization', '--window-size=320,240',
      `http://localhost:${PORT}/?w=${i}`,
    ],
    { stdio: 'ignore', detached: true }, // own process group, so the whole Chrome tree can be killed
  );
  chromes.set(i, child);
  child.on('exit', () => {
    if (chromes.get(i) !== child || stopping) return;
    console.error(`chrome ${i} exited, restarting; requeueing its job`);
    for (const p of [...inflight.values()].filter((p) => p.worker === `${i}`)) {
      inflight.delete(p.id);
      queue.unshift(p);
    }
    setTimeout(() => launch(i), 1000);
  });
}

function killChromes() {
  for (const c of chromes.values()) {
    try {
      process.kill(-c.pid!, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  chromes.clear();
}

async function startInfra(workers: number): Promise<Info> {
  server = await createServer({
    root: ROOT,
    configFile: false,
    cacheDir: 'node_modules/.vite-gen',
    logLevel: 'warn',
    server: { port: PORT, strictPort: true, hmr: false },
    plugins: [plugin],
  });
  await server.listen();
  profileRoot = mkdtempSync(`${tmpdir()}/crease-gen-`);
  for (let i = 0; i < workers; i++) launch(i);
  const warned = new Set<number>();
  // A job that sits in flight for minutes means a dead page: hand it to someone else.
  setInterval(() => {
    for (const p of [...inflight.values()]) {
      if (VERBOSE && Date.now() - p.since > 60_000 && !warned.has(p.id)) {
        warned.add(p.id);
        console.error(`job ${p.id} running for 60 s on worker ${p.worker}: ${JSON.stringify(p.job)}`);
      }
      if (Date.now() - p.since > 240_000) {
        console.error(`job ${p.id} stuck on worker ${p.worker} for 240 s, requeueing`);
        inflight.delete(p.id);
        queue.unshift(p);
        dispatch();
      }
    }
  }, 10_000).unref();
  const r = await Promise.race([submit('info'), sleep(120_000).then(() => null)]);
  if (!r?.info) throw new Error(`no worker page came up within 120 s (page errors: ${pageErrors})`);
  return r.info;
}

async function shutdown() {
  stopping = true;
  for (const { res } of parked.splice(0)) res.end(JSON.stringify({ quit: true } satisfies ToClient));
  for (const p of [...queue, ...inflight.values()]) p.reject(new Aborted());
  queue.length = 0;
  inflight.clear();
  killChromes();
  await server?.close();
  if (profileRoot) rmSync(profileRoot, { recursive: true, force: true });
}

// ---------- running jobs ----------

type Ctx = { spec: Spec; probe: Spec; cache: Map<string, Promise<Result>>; lanes: number; rng: Rng };

function run(ctx: Ctx, job: Job): Promise<Result> {
  const key = JSON.stringify(job);
  let p = ctx.cache.get(key);
  if (!p) {
    p = submit(job).then((r) => {
      if (!r.result) throw new Error('worker sent no result');
      return r.result;
    });
    ctx.cache.set(key, p);
  }
  return p;
}

// Runs jobs with a few in flight; onResult returning true stops starting new ones. Results of skipped jobs stay undefined.
async function runMany(ctx: Ctx, jobs: Job[], onResult?: (i: number, r: Result) => boolean | void) {
  const out = new Array<Result | undefined>(jobs.length);
  let next = 0;
  let halt = false;
  const lane = async () => {
    while (!halt && !stopping && next < jobs.length) {
      const i = next++;
      out[i] = await run(ctx, jobs[i]);
      if (onResult?.(i, out[i]!)) halt = true;
    }
  };
  await Promise.all(Array.from({ length: ctx.lanes }, lane));
  if (stopping) throw new Aborted();
  return out;
}

const baseJob = (spec: Spec, env: string, before: string[], policy = 'static', over: Partial<Job> = {}): Job => ({
  spec, env, before, policy, timeline: [], hz: 64, speed: 1, seed: 1, ...over,
});

const permutations = <T>(a: T[]): T[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));

// Fold orders (all when few, else the given sorted order plus random ones) with the other moves after the folds.
function orders(plan: string[], limit: number, rng: Rng): string[][] {
  const folds = plan.filter(isFold);
  const rest = plan.filter((m) => !isFold(m));
  let all = permutations(folds);
  if (all.length > limit) all = [all[0], ...shuffle(rng, all.slice(1)).slice(0, limit - 1)];
  return all.map((f) => [...f, ...rest]);
}

// ---------- strength probe ----------

type Variant = { before: string[]; policy: string };
type Strength = { max: number; ok: boolean; best?: Variant & { env: string }; byOrder: Map<string, number> };

// Strength of each plan = max total damage over fold orders, flip policies and envs (probe wave: huge hp, so nothing dies).
async function probe(ctx: Ctx, plans: string[][], envs: string[], policies: string[], maxOrders: number, stop?: (i: number, s: Strength) => boolean): Promise<Strength[]> {
  const jobs: Job[] = [];
  const owner: number[] = [];
  plans.forEach((plan, pi) => {
    for (const before of orders(plan, maxOrders, ctx.rng)) {
      for (const policy of before.some(isFlip) ? policies : ['static']) {
        for (const env of envs) {
          jobs.push(baseJob(ctx.probe, env, before, policy, { hz: PROBE_HZ }));
          owner.push(pi);
        }
      }
    }
  });
  const agg: Strength[] = plans.map(() => ({ max: 0, ok: false, byOrder: new Map() }));
  await runMany(ctx, jobs, (i, r) => {
    const s = agg[owner[i]];
    const j = jobs[i];
    const ok = !r.refused;
    if (ok) s.ok = true;
    if (ok && r.damage >= s.max) {
      s.max = r.damage;
      s.best = { before: j.before, policy: j.policy, env: j.env };
    }
    const key = j.before.join('|');
    s.byOrder.set(key, Math.max(s.byOrder.get(key) ?? 0, ok ? r.damage : 0));
    return stop?.(owner[i], s);
  });
  return agg;
}

// ---------- subsets ----------

type Costs = { fold: Record<string, number>; kiri: number };
const costOf = (c: Costs, label: string) => (isFold(label) ? c.fold[typeOf(label)] : c.kiri);
const planCost = (c: Costs, plan: string[]) => plan.reduce((s, m) => s + costOf(c, m), 0);

// Every subset up to `maxSize` moves costing at most `budget`, smallest first.
function subsetsUpTo(c: Costs, moves: string[], maxSize: number, budget: number): string[][] {
  const out: string[][] = [[]];
  const grow = (from: number, cur: string[], sum: number) => {
    if (cur.length >= maxSize) return;
    for (let i = from; i < moves.length; i++) {
      const total = sum + costOf(c, moves[i]);
      if (total > budget) continue;
      const next = [...cur, moves[i]];
      out.push(next);
      grow(i + 1, next, total);
    }
  };
  grow(0, [], 0);
  return out.sort((a, b) => a.length - b.length);
}
const kSubsets = (moves: string[], k: number): string[][] => (k === 0 ? [[]] : moves.flatMap((m, i) => kSubsets(moves.slice(i + 1), k - 1).map((r) => [m, ...r])));
const hasAll = (plan: string[], sol: string[]) => sol.every((m) => plan.includes(m));

// The timed tricks of search_puzzles.client.ts trickJobs(), on labels.
function trickJobs(spec: Spec, env: string, moves: string[], sol: string[]): Job[] {
  const jobs: Job[] = [];
  const add = (before: string[], timeline: Step[]) => {
    const planned = [...before, ...timeline.flatMap((x) => x.buy ?? [])];
    if (hasAll(planned, sol)) return; // a plan that already holds the whole solution cannot show a shortcut
    jobs.push(baseJob(spec, env, before, before[0] && isFlip(before[0]) ? 'open' : 'static', { timeline }));
  };
  for (const a of moves) {
    for (let at = 0; at <= 14; at++) add([], [{ at, buy: a }]);
    if (isFold(a)) {
      for (let at = 1; at <= 14; at++) {
        add([a], [{ at, toggle: true }]);
        for (const d of [3.4, 4, 5, 6, 7]) add([a], [{ at, toggle: true }, { at: at + d, toggle: true }]);
      }
    }
    for (const b of moves.filter((m) => m !== a)) {
      if (isFold(a)) for (let at = 1; at <= 10; at++) add([a], [{ at, remove: true }, { at, buy: b }]);
      for (let at = 0; at <= 12; at += 2) add([a], [{ at, buy: b }]);
    }
  }
  return jobs;
}

// ---------- candidate layouts ----------

const GRID = 6;
const centre = (c: number) => 2 * c - 5;
const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

type Road = { cells: [number, number][]; points: [number, number][] };

// Manhattan polyline from one board edge to an edge, 2-6 turns, never touching itself (not even side by side).
function genRoad(rng: Rng): Road | null {
  const side = int(rng, 4);
  const pos = int(rng, GRID);
  const start: [number, number] = [[pos, 0], [GRID - 1, pos], [pos, GRID - 1], [0, pos]][side] as [number, number];
  let dir = DIRS[[1, 2, 3, 0][side]];
  const edge = (c: number, r: number, [dc, dr]: [number, number]): [number, number] => [dc ? (dc > 0 ? 6 : -6) : centre(c), dr ? (dr > 0 ? 6 : -6) : centre(r)];
  const seen = new Set<number>([start[0] * GRID + start[1]]);
  const cells: [number, number][] = [start];
  const points: [number, number][] = [edge(start[0], start[1], [-dir[0], -dir[1]])];
  const inb = (c: number, r: number) => c >= 0 && r >= 0 && c < GRID && r < GRID;
  const free = (c: number, r: number, fc: number, fr: number) =>
    inb(c, r) && !seen.has(c * GRID + r) && DIRS.every(([dc, dr]) => (c + dc === fc && r + dr === fr) || !seen.has((c + dc) * GRID + r + dr));
  let [c, r] = start;
  const step = () => {
    if (!free(c + dir[0], r + dir[1], c, r)) return false;
    c += dir[0];
    r += dir[1];
    seen.add(c * GRID + r);
    cells.push([c, r]);
    return true;
  };
  const turns = 2 + int(rng, 5);
  for (let seg = 0; seg <= turns; seg++) {
    if (seg === turns) {
      while (inb(c + dir[0], r + dir[1])) if (!step()) return null;
      points.push(edge(c, r, dir));
      break;
    }
    const len = 1 + int(rng, 4);
    for (let i = 0; i < len; i++) if (!step()) { if (i === 0) return null; break; }
    points.push([centre(c), centre(r)]);
    const [dc, dr] = dir;
    const turn = shuffle(rng, [[-dr, dc], [dr, -dc]] as [number, number][]).find(([a, b]) => free(c + a, r + b, c, r));
    if (!turn) return null;
    dir = turn;
  }
  return cells.length >= 6 && cells.length <= 14 ? { cells, points } : null;
}

// End points of a fold line, as getCandidateLines builds them.
function lineSeg(label: string): [{ x: number; y: number }, { x: number; y: number }] {
  const [, spec] = label.split(' ');
  const v = spec.slice(2).split(',').map(Number);
  const P = (x: number, y: number) => ({ x, y });
  if (spec[0] === 'x') return [P(v[0], -6), P(v[0], 6)];
  if (spec[0] === 'z') return [P(-6, v[0]), P(6, v[0])];
  const [px, pz] = v; // diagonals cut a corner
  return px * pz > 0 ? [P(0, 6 * Math.sign(pz)), P(6 * Math.sign(px), 0)] : [P(6 * Math.sign(px), 0), P(0, 6 * Math.sign(pz))];
}
const lineLabels = (type: string, lines: string[]) => lines.map((l) => `${type} ${l}`);
const WALL_LINES = [-4, -2, 0, 2, 4].flatMap((v) => [`x=${v}`, `z=${v}`]).concat(['d=-3,-3', 'd=3,-3', 'd=-3,3', 'd=3,3']);
const PLEAT_LINES = [-2, 0, 2].flatMap((v) => [`x=${v}`, `z=${v}`]);

type Cand = { index: number; k: number; spec: Spec; moves: string[]; rng: Rng };

function makeCandidate(index: number, k: number): Cand | string {
  const rng = mulberry32(SEED * 1_000_003 + index);
  let road: Road | null = null;
  for (let i = 0; i < 60 && !road; i++) road = genRoad(rng);
  if (!road) return 'bad-road';
  const roadTiles = new Set(road.cells.map(([c, r]) => `${c},${r}`));
  const segs = road.points.slice(1).map((p, i) => [road.points[i], p] as const);
  const roadDist = (x: number, z: number) => Math.min(...segs.map(([a, b]) => pointToSegDist(x, z, { x: a[0], y: a[1] }, { x: b[0], y: b[1] })));

  // Starter towers far enough from the road that one fold (a wall adds 75% range) is not enough for larger k, but not hopelessly far.
  const nTowers = 2 + int(rng, 3);
  const starters: Spec['starters'] = [];
  const free = shuffle(rng, Array.from({ length: GRID * GRID }, (_, i) => [Math.floor(i / GRID), i % GRID] as const)).filter(([c, r]) => !roadTiles.has(`${c},${r}`));
  for (let tries = 0; starters.length < nTowers && tries < 40; tries++) {
    const type = rng() < 0.05 ? 'ink' : pick(rng, ['mortar', 'mortar', 'watchtower', 'watchtower', 'crane', 'prism']);
    const range = TOWER_DEFS[type as TowerKey].range;
    const spot = free.find(([c, r]) => !starters.some((s) => s.col === c && s.row === r) && roadDist(centre(c), centre(r)) >= range * (0.95 + 0.2 * k) && roadDist(centre(c), centre(r)) <= range * 2.7);
    if (spot) starters.push({ col: spot[0], row: spot[1], type });
  }
  if (starters.length < 2) return 'bad-towers';

  const nLines = Math.max(k + 3, 6 + int(rng, 4));
  const blocked = (l: string) => starters.some((s) => pointToSegDist(centre(s.col), centre(s.row), ...lineSeg(l)) < 0.78);
  const nPleat = 1 + int(rng, 3);
  const nFlip = int(rng, 3);
  const lines = [
    ...shuffle(rng, lineLabels('pleat', PLEAT_LINES)).filter((l) => !blocked(l)).slice(0, nPleat),
    ...shuffle(rng, lineLabels('flip', WALL_LINES)).filter((l) => !blocked(l)).slice(0, nFlip),
  ];
  for (const w of shuffle(rng, lineLabels('wall', WALL_LINES))) if (lines.length < nLines && !blocked(w)) lines.push(w);
  const kiri = rng() < 0.4 ? [] : shuffle(rng, starters).slice(0, 1 + int(rng, 2)).map((s) => `${s.col},${s.row}`);
  const wave: Wave = { count: 10 + int(rng, 7), hp: 100, speed: round2(2 + rng() * 0.4), interval: round2(0.7 + rng() * 0.15), boss: rng() < 0.3 };
  const spec: Spec = {
    id: `gen-${SEED}-${index}`, startGold: 0, lives: 3, folds: lines, kirigami: kiri,
    road: road.points, roadTiles: [...roadTiles], starters, wave,
  };
  return { index, k, spec, moves: [], rng };
}

// ---------- evaluating one candidate ----------

type Accepted = {
  id: string; k: number; solution: { moves: string[]; policy: string }; startGold: number; lives: number;
  allow: { folds: string[]; kirigami: string[] }; roads: [number, number][][]; roadTiles: string[];
  starterTowers: Spec['starters']; wave: Wave; meta: Record<string, unknown>;
};
type Outcome = { ok: true; puzzle: Accepted } | { ok: false; reason: string };
const reject = (reason: string): Outcome => ({ ok: false, reason });

async function evaluate(cand: Cand, costs: Costs, lanes: number): Promise<Outcome> {
  const t0 = Date.now();
  const jobsBefore = jobsDone;
  const { k } = cand;
  const note = (stage: string) => VERBOSE && console.log(`  cand ${cand.index} ${stage} at ${((Date.now() - t0) / 1000).toFixed(0)} s, ${jobsDone - jobsBefore} jobs`);
  const hasInk = cand.spec.starters.some((s) => s.type === 'ink');
  const maxEnvs = hasInk ? INK_COLORS : ['indigo'];
  const probeSpec = (s: Spec): Spec => ({ ...s, startGold: 9999, lives: 999, wave: { ...s.wave, hp: HUGE_HP } });
  const ctx: Ctx = { spec: cand.spec, probe: probeSpec(cand.spec), cache: new Map(), lanes, rng: mulberry32(SEED * 7919 + cand.index) };
  const setSpec = (s: Spec) => {
    ctx.spec = s;
    ctx.probe = probeSpec(s);
    ctx.cache.clear(); // keys hold the spec
  };

  // 0: single moves under ZERO tell which lines the game refuses (a tower sits on them, a flip drops a tower on the road).
  const all = [...cand.spec.folds, ...cand.spec.kirigami.map((s) => `kiri(${s})`)];
  const singles = await probe(ctx, all.map((m) => [m]), ['ZERO'], ['static'], 1);
  let moves = all.filter((_, i) => singles[i].ok);
  if (moves.length < k + 2) return reject('few-moves');
  setSpec({ ...cand.spec, folds: moves.filter(isFold), kirigami: moves.filter((m) => !isFold(m)).map((m) => m.slice(5, -1)) });

  note(`0 done, ${moves.length} moves`);
  // A: ZERO strength of every k-subset.
  const subsets = kSubsets(moves, k);
  const maxOrders = 6;
  const strengths = await probe(ctx, subsets, ['ZERO'], PROBE_FLIP_POLICIES, maxOrders);
  const ranked = subsets.map((plan, i) => ({ plan, s: strengths[i] })).filter((x) => x.s.max > 0).sort((a, b) => b.s.max - a.s.max);
  if (!ranked.length) return reject('nothing-strikes');
  const sens = (s: Strength) => {
    const v = [...s.byOrder.values()];
    return v.length > 1 && Math.max(...v) > 0 ? Math.min(...v) / Math.max(...v) : 1;
  };
  // Decoy repair: any k-subset may become S* if enough other lines can be offered next to it without a rival coming near.
  // A rival's MAX is typically 1.5x its ZERO, hence DECOY_CAP well below 1/1.3. Lines are added weakest-rival first.
  const key = (p: string[]) => [...p].sort().join('|');
  const zero = new Map(subsets.map((p, i) => [key(p), strengths[i].max]));
  const minMoves = Math.max(6, k + 3);
  const repair = (S: string[], z: number) => {
    const keep = [...S];
    const worst = (d: string) => Math.max(0, ...kSubsets([...keep, d], k).filter((T) => T.includes(d)).map((T) => zero.get(key(T)) ?? 0));
    for (;;) {
      const fits = moves.filter((m) => !keep.includes(m) && worst(m) <= z * DECOY_CAP).sort((x, y) => worst(x) - worst(y) || ctx.rng() - 0.5);
      if (!fits.length || keep.length >= 9) return keep;
      keep.push(fits[0]);
    }
  };
  const single = new Map(all.map((m, i) => [m, singles[i].max]));
  // Every move of S* is a prerequisite: alone it stays weak (checked for singles here, stage B checks all proper subsets).
  const solid = ranked.filter((x) => x.plan.every((m) => (single.get(m) ?? 0) <= x.s.max * DECOY_CAP));
  const repaired = solid.map((x) => ({ x, keep: repair(x.plan, x.s.max) }));
  const options = repaired.filter((o) => o.keep.length >= minMoves);
  if (!options.length) {
    note(`ambiguous: ${ranked.length} ranked, ${solid.length} solid, best keep ${Math.max(0, ...repaired.map((o) => o.keep.length))}/${minMoves}`);
    return reject(solid.length ? 'ambiguous-best' : 'not-synergy');
  }
  const rate = (o: (typeof options)[number]) => [new Set(o.x.plan.map(typeOf)).size, k === 4 && sens(o.x.s) <= PROPER ? 1 : 0, o.x.s.max];
  const choice = options.reduce((p, q) => {
    const a = rate(p);
    const b = rate(q);
    return (b[0] - a[0] || b[1] - a[1] || b[2] - a[2]) > 0 ? q : p;
  });
  const sol = choice.x.plan;
  moves = choice.keep;
  setSpec({ ...ctx.spec, folds: moves.filter(isFold), kirigami: moves.filter((m) => !isFold(m)).map((m) => m.slice(5, -1)) });
  note(`A done, ${subsets.length} subsets, S*=${sol.join('+')}, ${moves.length} lines kept (${options.length} options)`);

  // Refine S* with every fold order and every flip policy.
  const refined = (await probe(ctx, [sol], ['ZERO'], FLIP_POLICIES, 120))[0];
  const Z = refined.max;
  const best = refined.best!;
  const orderRatio = sens(refined);
  const second = Math.max(0, ...subsets.filter((p) => p !== sol && p.every((m) => moves.includes(m))).map((p) => zero.get(key(p)) ?? 0));
  const G = planCost(costs, sol);

  note(`refined Z=${Math.round(Z)} second=${Math.round(second)}`);
  // B: nothing else under MAX comes close. Same-size rivals first, they are the likeliest to fail.
  const rivals = subsetsUpTo(costs, moves, k + 1, G + SKIP_BONUS)
    .filter((p) => !hasAll(p, sol))
    .sort((a, b) => Number(b.length === k) - Number(a.length === k) || b.length - a.length);
  let maxRival = { strength: 0, plan: [] as string[], env: '' };
  let maxProper = 0;
  for (let i = 0; i < rivals.length; i += 12) {
    const chunk = rivals.slice(i, i + 12);
    const res = await probe(ctx, chunk, maxEnvs, FLIP_POLICIES, maxOrders);
    for (let j = 0; j < chunk.length; j++) {
      const proper = chunk[j].every((m) => sol.includes(m));
      if (proper) maxProper = Math.max(maxProper, res[j].max);
      if (res[j].max > maxRival.strength) maxRival = { strength: res[j].max, plan: chunk[j], env: res[j].best?.env ?? '' };
      if (k >= 3 && proper && res[j].max > PROPER * Z) return reject('subset-not-weak');
      if (STRONG * res[j].max > Z) return reject(proper ? 'subset-strong' : 'rival-strong');
    }
  }

  note(`B done, ${rivals.length} rivals, max ${Math.round(maxRival.strength)}`);
  // C: tune the wave hp so S* wins with a life to spare.
  const real = (hp: number, env = 'ZERO', over: Partial<Job> = {}, v: Variant = best) =>
    baseJob({ ...ctx.spec, startGold: G, wave: { ...ctx.spec.wave, hp } }, env, v.before, v.policy, over);
  const wins = async (hp: number) => {
    const r = await run(ctx, real(hp));
    return !r.refused && r.won && r.lives >= 2;
  };
  let lo = 0;
  let hi = 0;
  let hp = Math.max(10, Math.round((Z / cand.spec.wave.count) * 0.6));
  for (let i = 0; i < 10 && !hi; i++) {
    if (await wins(hp)) { lo = hp; hp = Math.round(hp * 1.5) + 1; } else hi = hp;
  }
  if (!hi) return reject('hp-unbounded');
  for (hp = Math.floor(hi / 1.5); !lo && hp >= 8; hp = Math.floor(hp / 1.5)) {
    if (await wins(hp)) lo = hp;
    else hi = hp;
  }
  if (!lo) return reject('no-win');
  while (hi - lo > Math.max(1, Math.round(lo * 0.02))) {
    const mid = Math.round((lo + hi) / 2);
    if (await wins(mid)) lo = mid;
    else hi = mid;
  }
  let finalHp = Math.floor(lo * HP_KEEP);
  for (let i = 0; i < 3 && !(await wins(finalHp)); i++) finalHp = Math.floor(finalHp * 0.95);
  if (finalHp < 15) return reject('hp-too-low');
  if (!(await wins(finalHp))) return reject('hp-unstable');

  note(`C done hp=${finalHp}`);
  // D: exact verification.
  const solutionVariants = [best, ...orders(sol, 120, ctx.rng).flatMap((before) => (before.some(isFlip) ? EXACT_FLIP_POLICIES : ['static']).map((policy) => ({ before, policy })))];
  const variants: Partial<Job>[] = [{ hz: 32 }, { hz: 128 }, { speed: 2 }];
  for (const over of variants) {
    let won = false;
    for (const v of solutionVariants) {
      const r = await run(ctx, real(finalHp, 'ZERO', over, v));
      if (!r.refused && r.won) { won = true; break; }
    }
    if (!won) return reject('variant-fails');
  }
  const others = subsetsUpTo(costs, moves, moves.length, G + SKIP_BONUS).filter((p) => !hasAll(p, sol));
  const fact = (n: number): number => (n < 2 ? 1 : n * fact(n - 1));
  const estimate = others.reduce((sum, p) => sum + fact(p.filter(isFold).length) * (p.some(isFlip) ? EXACT_FLIP_POLICIES.length : 1), 0) * maxEnvs.length;
  if (estimate > VERIFY_CAP) return reject('verify-too-big');
  const jobs: Job[] = [];
  for (const env of maxEnvs) {
    for (const plan of others) {
      for (const before of orders(plan, 1000, ctx.rng)) {
        for (const policy of before.some(isFlip) ? EXACT_FLIP_POLICIES : ['static']) jobs.push(real(finalHp, env, {}, { before, policy }));
      }
    }
    jobs.push(...trickJobs({ ...ctx.spec, startGold: G, wave: { ...ctx.spec.wave, hp: finalHp } }, env, moves, sol));
    if (jobs.length > VERIFY_CAP) return reject('verify-too-big');
  }
  let bad = '';
  await runMany(ctx, jobs, (i, r) => {
    if (r.refused || (!r.won && !r.timedOut)) return;
    if (r.won && hasAll(r.used, sol)) return; // a mid-wave purchase that completed the solution
    bad = `${r.won ? 'shortcut' : 'timeout'}: ${r.used.join(' + ') || 'nothing'} [${jobs[i].env}]`;
    return true;
  });
  if (bad) return reject(bad.startsWith('timeout') ? 'verify-timeout' : 'verify-shortcut');

  return {
    ok: true,
    puzzle: {
      id: cand.spec.id, k, solution: { moves: best.before, policy: best.policy }, startGold: G, lives: 3,
      allow: { folds: ctx.spec.folds, kirigami: ctx.spec.kirigami }, roads: [cand.spec.road], roadTiles: cand.spec.roadTiles,
      starterTowers: cand.spec.starters, wave: { ...ctx.spec.wave, hp: finalHp },
      meta: {
        seed: SEED, candidate: cand.index, zeroStrength: Math.round(Z), maxRival: { strength: Math.round(maxRival.strength), plan: maxRival.plan, env: maxRival.env },
        margin: maxRival.strength ? round2(Z / maxRival.strength) : null, maxProperSubset: maxProper ? round2(maxProper / Z) : 0, orderRatio: round2(orderRatio),
        types: [...new Set(sol.map(typeOf))], hpMax: lo, verifyJobs: jobs.length, jobs: jobsDone - jobsBefore, seconds: Math.round((Date.now() - t0) / 1000),
      },
    },
  };
}

// ---------- the run: slots, persistence, progress ----------

type Store = { version: 1; nextCandidate: number; stats: { tried: number; rejects: Record<string, number> }; puzzles: Accepted[] };

function loadStore(): Store {
  if (existsSync(OUT)) {
    try {
      return JSON.parse(readFileSync(OUT, 'utf8')) as Store;
    } catch {
      renameSync(OUT, `${OUT}.corrupt-${Date.now()}`);
    }
  }
  return { version: 1, nextCandidate: 0, stats: { tried: 0, rejects: {} }, puzzles: [] };
}

function saveStore(store: Store) {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(`${OUT}.tmp`, JSON.stringify(store, null, 1));
  renameSync(`${OUT}.tmp`, OUT);
}

async function generate(costs: Costs) {
  const store = loadStore();
  const have = new Map<number, number>();
  store.puzzles.forEach((p) => have.set(p.k, (have.get(p.k) ?? 0) + 1));
  // Slots still to fill, in plan order; puzzles already in the file count towards their k.
  const need = new Map<number, number>();
  for (const k of PLAN) need.set(k, (need.get(k) ?? 0) + 1);
  for (const [k, n] of have) if (need.has(k)) need.set(k, Math.max(0, need.get(k)! - n));
  const claimed = new Map<number, number>();
  const claim = () => {
    for (const k of PLAN) if ((need.get(k) ?? 0) - (claimed.get(k) ?? 0) > 0) {
      claimed.set(k, (claimed.get(k) ?? 0) + 1);
      return k;
    }
    return 0;
  };
  const left = () => [...need.values()].reduce((a, b) => a + b, 0);
  const t0 = Date.now();
  const deadline = t0 + MAX_MIN * 60_000;
  const session = { tried: 0, rejects: {} as Record<string, number>, accepted: 0 };
  const jobs0 = jobsDone;
  let candIndex = store.nextCandidate;

  const log = () => {
    const secs = (Date.now() - t0) / 1000;
    const rate = (jobsDone - jobs0) / secs;
    const eta = session.accepted ? `${Math.round(((left() * secs) / session.accepted) / 60)} min` : 'n/a';
    console.log(`[${Math.round(secs / 60)} min] tried ${session.tried}, accepted ${session.accepted}/${session.accepted + left()}, ${rate.toFixed(1)} jobs/s, ETA ${eta}, rejects ${JSON.stringify(session.rejects)}`);
  };
  const timer = setInterval(() => {
    log();
    if (VERBOSE) console.log(`  page ms/job: ${[...timing].map(([c, v]) => `${c} ${Math.round(v.ms / v.n)} (n=${v.n})`).join(', ')}`);
  }, 30_000);
  const finish = () => {
    clearInterval(timer);
    store.stats.tried += session.tried;
    for (const [r, n] of Object.entries(session.rejects)) store.stats.rejects[r] = (store.stats.rejects[r] ?? 0) + n;
    store.nextCandidate = candIndex;
    saveStore(store);
  };

  const pipeline = async () => {
    while (!stopping && Date.now() < deadline) {
      const k = claim();
      if (!k) {
        if (!left()) return;
        await sleep(1000); // other pipelines hold the open slots; one of them may fail
        continue;
      }
      const index = candIndex++;
      let outcome: Outcome;
      try {
        const cand = makeCandidate(index, k);
        outcome = typeof cand === 'string' ? reject(cand) : await evaluate(cand, costs, 2);
      } catch (e) {
        claimed.set(k, claimed.get(k)! - 1);
        if (e instanceof Aborted) return;
        console.error(`candidate ${index}: ${(e as Error).message.split('\n').slice(0, 3).join(' | ')}`);
        session.tried++;
        session.rejects.error = (session.rejects.error ?? 0) + 1;
        continue;
      }
      claimed.set(k, claimed.get(k)! - 1);
      session.tried++;
      if (outcome.ok) {
        session.accepted++;
        need.set(k, need.get(k)! - 1);
        store.puzzles.push(outcome.puzzle);
        store.nextCandidate = candIndex;
        saveStore(store);
        console.log(`ACCEPTED ${outcome.puzzle.id} k=${k} solution=[${outcome.puzzle.solution.moves.join(' + ')}] policy=${outcome.puzzle.solution.policy} gold=${outcome.puzzle.startGold} hp=${outcome.puzzle.wave.hp} margin=${JSON.stringify(outcome.puzzle.meta.margin)}`);
      } else {
        session.rejects[outcome.reason] = (session.rejects[outcome.reason] ?? 0) + 1;
        if (VERBOSE) console.log(`  candidate ${index} k=${k}: ${outcome.reason}`);
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, pipeline));
  log();
  finish();
  const wall = (Date.now() - t0) / 1000;
  console.log(`done: ${session.accepted} accepted, ${session.tried} candidates, ${(jobsDone - jobs0)} jobs in ${wall.toFixed(0)} s (${((jobsDone - jobs0) / wall).toFixed(1)} jobs/s), output ${OUT}`);
}

// ---------- smoke tests on P4 ----------

// The old puzzle 4: a wall and a ridge together win, either one alone loses.
const p4Spec = (): Spec => ({
  id: 'p4', startGold: 110, lives: 3, folds: ['wall x=-2', 'wall x=2', 'wall z=2', 'pleat x=0', 'pleat x=-2'], kirigami: [],
  road: [[1, -6], [1, 6]], roadTiles: ['3,0', '3,1', '3,2', '3,3', '3,4', '3,5'],
  starters: [{ col: 0, row: 1, type: 'mortar' }, { col: 0, row: 3, type: 'mortar' }, { col: 5, row: 2, type: 'watchtower' }],
  wave: { count: 12, hp: 108, speed: 2.15, interval: 0.78, boss: true },
});

async function smoke(costs: Costs) {
  const spec = p4Spec();
  const ctx: Ctx = { spec, probe: { ...spec, startGold: 9999, lives: 999, wave: { ...spec.wave, hp: HUGE_HP } }, cache: new Map(), lanes: WORKERS * 2, rng: mulberry32(1) };
  if (TEST === 'job') {
    const t = Date.now();
    const r = await run(ctx, baseJob(spec, 'ZERO', ['wall x=-2', 'pleat x=0']));
    console.log('P4 solution under ZERO:', JSON.stringify(r), `${Date.now() - t} ms`);
    const t2 = Date.now();
    const rs = await runMany(ctx, Array.from({ length: 12 }, (_, i) => baseJob(spec, 'ZERO', ['wall x=-2', 'pleat x=0'], 'static', { seed: i + 2 })));
    console.log(`12 jobs: ${Date.now() - t2} ms (${(12000 / (Date.now() - t2)).toFixed(1)} jobs/s), won ${rs.filter((x) => x?.won).length}`);
    return;
  }
  const folds = spec.folds;
  const plans = subsetsUpTo(costs, folds, 2, 9999);
  const t = Date.now();
  for (const env of ['ZERO', 'indigo']) {
    const res = await probe(ctx, plans, [env], FLIP_POLICIES, 6);
    const top = plans.map((p, i) => ({ p, s: res[i].max })).sort((a, b) => b.s - a.s).slice(0, 5);
    console.log(`${env} top:`, top.map((x) => `${x.p.join(' + ') || 'nothing'}=${Math.round(x.s)}`).join(' | '));
  }
  console.log(`${plans.length} plans x2 envs in ${((Date.now() - t) / 1000).toFixed(1)} s`);
}

// ---------- main ----------

let exiting = false;
process.on('SIGINT', () => {
  if (stopping || TEST) return void exit(130); // second Ctrl-C, or a smoke test: leave now
  stopping = true; // generate() notices, saves and exits
  for (const p of queue.splice(0)) p.reject(new Aborted());
});
const exit = async (code: number) => {
  if (exiting) return;
  exiting = true;
  await shutdown();
  process.exit(code);
};
process.on('SIGTERM', () => void exit(1));
process.on('SIGHUP', () => void exit(1));
process.on('exit', killChromes);

try {
  console.log(`starting ${WORKERS} workers on port ${PORT}`);
  const info = await startInfra(WORKERS);
  const costs: Costs = { fold: info.fold, kiri: info.kiri };
  console.log(`costs ${JSON.stringify(costs)}`);
  if (TEST) await smoke(costs);
  else await generate(costs);
  await exit(0);
} catch (e) {
  if (!(e instanceof Aborted)) console.error(e);
  await exit(e instanceof Aborted ? 130 : 2);
}
