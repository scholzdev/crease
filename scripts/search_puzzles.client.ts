// Browser half of `npm run search:puzzles`; search_puzzles.ts says what is and is not searched.
// Drives the real game through the window.__t hook, on the virtual clock set up by the boot script.
import { LEVELS } from '../src/levels.ts';
import type { Level } from '../src/levels.ts';

// The part of window.__t (hooked on in search_puzzles.ts) that this script uses; the hook itself is untyped.
type Line = object;
type Hook = {
  renderer: { render: () => void };
  state: { gold: number; gameOver: boolean; lives: number };
  towers: { col: number; row: number; level: number }[];
  customFolds: { type: string }[];
  paperTabs: { biome?: string; tiles: unknown }[];
  TOWER_DEFS: Record<string, { cost: number }>;
  FOLD_TOOL_DEFS: Record<string, { cost: number }>;
  KIRIGAMI_DEF: { cost: number };
  placeTower: (col: number, row: number, type: string) => void;
  upgradeTower: (tower: Hook['towers'][number] | undefined) => void;
  placeKirigamiCut: (col: number, row: number) => void;
  addCustomFold: (line: Line, type: string) => void;
  toggleCustomFold: (index: number) => void;
  removeCustomFold: (index: number) => void;
  getCandidateLines: (type: string) => Line[];
  foldLineKey: (type: string, line: Line) => string;
  setAllMasteryKills: (n: number) => void;
  MASTERY_THRESHOLDS: number[];
  setUpgradesForTest: (ids: string[], ink: string) => void;
  CARD_IDS: string[];
  INK_COLORS: string[];
  setOwnedForTest: (ids: string[]) => void;
  setPaperBonus: (n: number) => void;
  hideReward: () => void;
};

// The bonuses a job starts with; applied before the level loads (kintsugi gold tiles are spawned at load time).
type Env = { name: string; cards: string[]; ink: string; kills: number; owned: string[]; paper: number };

// A fold line, or a spot on the grid (tower, kirigami cut, upgrade).
type LineMove = { type: string; line: Line; label: string };
type SpotMove = { type: string; col: number; row: number; label: string; line?: undefined };
type Move = LineMove | SpotMove;
// A purchase or fold toggle made mid-wave, `at` game seconds after the wave starts.
type Step = { at: number; buy?: Move; toggle?: boolean; remove?: boolean };
type Case = { level: Level; name: string; seed: number; hz: number; speed: number; env: Env; wonAlone: Set<string>; solved: boolean };
type Job = { c: Case; before: Move[]; policy: string; timeline: Step[]; kind: string; pair: Move[] | undefined };
type Report = {
  level: string; runs: number; timeouts: number; note: string; shortcuts: Map<string, string>; cases: Case[]; jobs: Job[]; error?: string;
  wins: number; byEnv: Map<string, number>; timeoutKinds: Map<string, number>;
};

window.__searchStarted = true;

// What each puzzle is meant to need: a win is legit only if it uses a move for every entry.
const SOLUTIONS: Record<string, string[]> = {
  P1: ['wall x=-2'],
  P2: ['pleat x=0'],
  P3: ['flip'],
  P4: ['wall x=-2', 'pleat x=0'],
  P5: ['wall d=3,-3'],
  P6: ['flip x=0', 'kiri(2,5)'],
  P7: ['wall x=4', 'wall z=4'],
  P8: ['prism'],
};

const params = new URLSearchParams(location.search);
const only = params.get('levels')?.split(',').filter(Boolean) ?? [];
const quick = params.has('quick');

const FOLDS: string[] = ['wall', 'pleat', 'flip'];
// Reduced flip policies for the full subset search.
const EXACT_FLIP_POLICIES = ['static', 'open', 'spam', 'pulse:2', 'pulse:4', 'pulse:6', 'pulse:8'];
const SKIP_BONUS = 25; // "Überspringen" on the reward card: extra start paper in the next level
const ZERO: Env = { name: 'ZERO', cards: [], ink: 'indigo', kills: 0, owned: [], paper: 0 };
// ?exclude=id,id or ?exclude=all drops cards from MAX, to find out which card opens a shortcut.
const EXCLUDE = new URLSearchParams(location.search).get('exclude')?.split(',') ?? [];
const maxEnv = (ink: string): Env => ({ name: `MAX(${ink})`, cards: EXCLUDE.includes('all') ? [] : t.CARD_IDS.filter((id) => !EXCLUDE.includes(id)), ink, kills: t.MASTERY_THRESHOLDS.at(-1)!, owned: ['big-sheet', 'practiced-hand'], paper: SKIP_BONUS });
// New search mode: every subset of moves, exact solutions, bonus envelopes. Other levels (P8) use the older pair search.
const isExact = (level: Level) => level.lockTowers && !!level.allow?.folds;
const FLIP_POLICIES = ['static', 'spam', 'open', ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((s) => `pulse:${s}`)];
const VARIANTS: { name: string; hz?: number; speed?: number }[] = [{ name: '32 Hz', hz: 32 }, { name: '128 Hz', hz: 128 }, { name: '2x speed', speed: 2 }];

let t: Hook; // window.__t

const send = (msg: unknown) => fetch('/__search', { method: 'POST', body: JSON.stringify(msg) });
// Chrome's stack starts with the message, Firefox's and Safari's does not.
const fail = (e: Error) => send({ type: 'error', message: e.stack?.startsWith(`${e}`) ? e.stack : `${e}\n${e.stack ?? ''}` });

const matches = (label: string, entry: string) => label === entry || label.startsWith(`${entry} `) || label.startsWith(`${entry}(`);
const isLegit = (level: Level, labels: string[]) => SOLUTIONS[level.short].every((entry) => labels.some((l) => matches(l, entry)));

// ---------- driving the game ----------

function step(frames: number, hz = 64) {
  for (let i = 0; i < frames; i++) {
    window.__vt! += 1000 / hz;
    const queued = window.__q!;
    window.__q = [];
    queued.forEach((cb) => cb(window.__vt!));
  }
}

function load(level: Level, seed: number, env: Env) {
  t.hideReward(); // the reward card of an earlier win would block startWave
  t.setUpgradesForTest(env.cards, env.ink);
  t.setAllMasteryKills(env.kills);
  t.setOwnedForTest(env.owned);
  t.setPaperBonus(env.paper);
  window.__seed = seed;
  [...document.querySelectorAll<HTMLElement>('#level-bar button')].find((b) => b.textContent === level.short)!.click();
  step(2);
}

const towerAt = (m: SpotMove) => t.towers.find((w) => w.col === m.col && w.row === m.row);

function cost(m: Move): number {
  if (m.line) return t.FOLD_TOOL_DEFS[m.type].cost;
  if (m.type === 'kiri') return t.KIRIGAMI_DEF.cost;
  // Upgrade prices are literals inside upgradeTower().
  if (m.type === 'up') return towerAt(m)?.level === 2 ? 85 : 55;
  return t.TOWER_DEFS[m.type].cost;
}

// Price of buying all of `plan` on a freshly loaded level.
const totalCost = (plan: Move[]) => plan.reduce((sum, m, i) => sum + (m.type === 'up' && plan.indexOf(m) < i ? 85 : cost(m)), 0);

// True if the game accepted the purchase.
function apply(m: Move) {
  const gold = t.state.gold;
  if (m.line) t.addCustomFold(m.line, m.type);
  else if (m.type === 'kiri') t.placeKirigamiCut(m.col, m.row);
  else if (m.type === 'up') t.upgradeTower(towerAt(m));
  else t.placeTower(m.col, m.row, m.type);
  return t.state.gold < gold;
}

// Plays one job to the end. Returns null if the game refuses a purchase made before the wave.
function play({ level, seed, hz, speed, env }: Case, { before, policy, timeline }: Job) {
  load(level, seed, env);
  const used: string[] = [];
  const buy = (m: Move) => {
    const ok = apply(m);
    if (ok) used.push(m.label);
    return ok;
  };
  for (const m of before) {
    if (!buy(m)) return null;
    step(90);
  }
  const toggleFlips = () => t.customFolds.forEach((f, i) => f.type === 'flip' && t.toggleCustomFold(i));
  const pulse = policy.startsWith('pulse:') ? +policy.slice(6) : null;
  if (policy === 'open' || pulse !== null) {
    step(200);
    toggleFlips();
    step(200);
  }
  const btnSpeed = document.getElementById('btn-speed')!;
  if (speed === 2) btnSpeed.click();
  document.getElementById('btn-wave')!.click();

  const todo = [...timeline];
  const chunk = Math.round(hz / 10);
  let pulses = 0;
  for (let frame = chunk; frame <= hz * 150; frame += chunk) {
    step(chunk, hz);
    if (t.state.gameOver) break; // a purchase after the win must not count as part of it
    const time = (frame / hz) * speed; // game seconds
    while (todo.length && time >= todo[0].at) {
      const next = todo[0];
      if (next.buy && t.state.gold < cost(next.buy)) break; // wait until affordable
      todo.shift();
      if (next.buy) buy(next.buy);
      else if (next.toggle) t.toggleCustomFold(0);
      else t.removeCustomFold(0);
    }
    if (policy === 'spam') toggleFlips();
    if (pulse !== null && ((pulses === 0 && time >= pulse) || (pulses === 1 && time >= pulse + 3.4 * speed))) {
      pulses++;
      toggleFlips();
    }
  }
  if (speed === 2) btnSpeed.click();
  return { used, won: t.state.gameOver && t.state.lives > 0, lives: t.state.lives, timedOut: !t.state.gameOver };
}

// ---------- what to try ----------

// One set of conditions under which the puzzle has to hold on its own: a tab position, a frame rate, a speed.
const newCase = (level: Level, { name = '', seed = 1, hz = 64, speed = 1, env = ZERO, solve = true }: { name?: string; seed?: number; hz?: number; speed?: number; env?: Env; solve?: boolean } = {}): Case => ({
  level, name, seed, hz, speed, env, wonAlone: new Set(), solved: !solve,
});

const newJob = (c: Case, before: Move[], { policy = 'static', timeline = [], kind = policy, pair = undefined }: { policy?: string; timeline?: Step[]; kind?: string; pair?: Move[] } = {}): Job => ({
  c, before, policy, timeline, kind, pair,
});

// Every move the level could offer; the game itself refuses the ones it does not allow. Needs the level loaded.
function movesFor(level: Level): Move[] {
  const folds = FOLDS.flatMap((type) => t.getCandidateLines(type).map((line) => ({ type, line, label: t.foldLineKey(type, line) })));
  const at = (type: string, col: number, row: number): SpotMove => ({ type, col, row, label: `${type}(${col},${row})` });
  const onStarters = ['kiri', 'up'].flatMap((type) => level.starterTowers.map((s) => at(type, s.col, s.row)));
  const towers: Move[] = [];
  if (!level.lockTowers) {
    for (const type of Object.keys(t.TOWER_DEFS)) {
      for (let col = -1; col <= 6; col++) for (let row = -1; row <= 6; row++) towers.push(at(type, col, row));
    }
  }
  return [...folds, ...onStarters, ...towers];
}

// Nothing, every affordable single, every affordable pair; plans with a flip once per flip policy.
function startJobs(c: Case, moves: Move[]): Job[] {
  const gold = c.level.startGold;
  const plans: Move[][] = [[], ...moves.filter((m) => totalCost([m]) <= gold).map((m) => [m])];
  // No pairs where towers can be bought: that is tens of thousands of setups.
  if (c.level.lockTowers) {
    moves.forEach((a, i) => moves.forEach((b, j) => {
      if (i === j && a.type !== 'up') return;
      // Fold order changes the geometry; for everything else a+b is the same as b+a.
      if (j < i && !(a.line && b.line)) return;
      if (totalCost([a, b]) <= gold) plans.push([a, b]);
    }));
  }
  return plans.flatMap((plan) => {
    const policies = plan.some((m) => m.type === 'flip') ? FLIP_POLICIES : ['static'];
    return policies.map((policy) => newJob(c, plan, { policy, pair: plan.length === 2 ? plan : undefined }));
  });
}

// Purchases made mid-wave, as soon as the kills have paid for them.
function laterJobs(c: Case, moves: Move[]) {
  const gold = c.level.startGold;
  const later = (before: Move[], m: Move) => newJob(c, before, { kind: 'later', timeline: [{ at: 0, buy: m }], pair: before.length ? [...before, m] : undefined });
  const jobs = moves.filter((m) => !t.TOWER_DEFS[m.type] && totalCost([m]) > gold).map((m) => later([], m));
  if (c.level.lockTowers) {
    for (const a of moves.filter((m) => totalCost([m]) <= gold)) {
      for (const b of moves) if ((a !== b || a.type === 'up') && totalCost([a, b]) > gold) jobs.push(later([a], b));
    }
  }
  return jobs;
}

// What a start-of-wave search misses: placing mid-wave, lowering, refolding, swapping, buying a second move.
function trickJobs(c: Case, moves: Move[]) {
  const { kirigami } = c.level.allow!; // only called for levels with allow.folds
  const picks = moves.filter((m) => m.line || (m.type === 'kiri' && (!kirigami || kirigami.includes(`${m.col},${m.row}`))));
  const jobs: Job[] = [];
  const add = (kind: string, before: Move[], timeline: Step[]) => {
    const planned = [...before, ...timeline.flatMap((x) => x.buy ?? [])].map((m) => m.label);
    // A plan that already contains the whole solution cannot show a shortcut.
    if (isLegit(c.level, planned)) return;
    jobs.push(newJob(c, before, { kind, timeline, policy: before[0]?.type === 'flip' ? 'open' : 'static' }));
  };
  for (const a of picks) {
    for (let at = 0; at <= 14; at++) add(`place@${at}`, [], [{ at, buy: a }]);
    if (a.line) {
      for (let at = 1; at <= 14; at++) {
        add(`lower@${at}`, [a], [{ at, toggle: true }]);
        for (const d of [3.4, 4, 5, 6, 7]) add(`toggle@${at}+${d}`, [a], [{ at, toggle: true }, { at: at + d, toggle: true }]);
      }
    }
    for (const b of picks.filter((m) => m !== a)) {
      if (a.line) for (let at = 1; at <= 10; at++) add(`swap@${at}`, [a], [{ at, remove: true }, { at, buy: b }]);
      for (let at = 0; at <= 12; at += 2) add(`second@${at}`, [a], [{ at, buy: b }]);
    }
  }
  return jobs;
}

// The first seed for each distinct spot of the random vellum tab.
function vellumSeeds(level: Level) {
  const seeds = new Map<string, number>();
  for (let seed = 1; seed <= 64; seed++) {
    load(level, seed, ZERO);
    const spot = JSON.stringify(t.paperTabs.find((tab) => tab.biome === 'vellum')?.tiles);
    if (!seeds.has(spot)) seeds.set(spot, seed);
  }
  return [...seeds.values()];
}

function planLevel(level: Level) {
  const seeds = level.autoUnfoldWings ? vellumSeeds(level) : [1];
  load(level, seeds[0], ZERO);
  const moves = movesFor(level);
  const cases = seeds.map((seed) => newCase(level, { seed, name: seeds.length > 1 ? `tab seed ${seed}` : '' }));
  const jobs = cases.flatMap((c) => startJobs(c, moves));
  if (!quick) {
    jobs.push(...laterJobs(cases[0], moves));
    if (level.allow?.folds) {
      jobs.push(...trickJobs(cases[0], moves));
      for (const variant of VARIANTS) {
        const c = newCase(level, { seed: seeds[0], ...variant });
        cases.push(c);
        jobs.push(...startJobs(c, moves));
      }
    }
  }
  return { cases, jobs, note: level.autoUnfoldWings ? `, ${seeds.length} tab positions` : '' };
}

// ---------- the full subset search ----------

// Allowed fold lines and kirigami spots; no starter upgrades (they only exist on levels where towers are not locked).
function exactMoves(level: Level): Move[] {
  const folds = movesFor(level).filter((m) => m.line);
  const spots = level.allow?.kirigami ?? level.starterTowers.map((s) => `${s.col},${s.row}`);
  const kiri = spots.map((s): Move => {
    const [col, row] = s.split(',').map(Number);
    return { type: 'kiri', col, row, label: `kiri(${col},${row})` };
  });
  return [...folds, ...kiri];
}

const permutations = <T>(a: T[]): T[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));

// Every subset costing at most `budget`, smallest first.
function subsets(moves: Move[], budget: number): Move[][] {
  const out: Move[][] = [[]];
  const grow = (from: number, cur: Move[], sum: number) => {
    for (let i = from; i < moves.length; i++) {
      const next = [...cur, moves[i]];
      const total = sum + cost(moves[i]);
      if (total > budget) continue;
      out.push(next);
      grow(i + 1, next, total);
    }
  };
  grow(0, [], 0);
  return out.sort((a, b) => a.length - b.length);
}

// Fold order changes the geometry, so every order of the folds is played; the other moves follow.
function planJobs(c: Case, plans: Move[][], kind: string): Job[] {
  return plans.flatMap((plan) => {
    const rest = plan.filter((m) => !m.line);
    return permutations(plan.filter((m) => m.line)).flatMap((folds) => {
      const order = [...folds, ...rest];
      const policies = order.some((m) => m.type === 'flip') ? EXACT_FLIP_POLICIES : ['static'];
      return policies.map((policy) => newJob(c, order, { policy, kind, pair: order.length >= 2 && kind !== 'solution' ? order : undefined }));
    });
  });
}

function planExact(level: Level, seeds: number[]) {
  load(level, seeds[0], ZERO);
  const moves = exactMoves(level);
  const labels = (plan: Move[]) => plan.map((m) => m.label);
  const solution = subsets(moves, level.startGold).filter((p) => p.length === SOLUTIONS[level.short].length && isLegit(level, labels(p)));
  const others = subsets(moves, level.startGold + SKIP_BONUS).filter((p) => !isLegit(level, labels(p)));
  const seedName = (seed: number) => (seeds.length > 1 ? `tab seed ${seed}` : '');
  const cases: Case[] = [];
  const jobs: Job[] = [];
  // (a) the solution wins with no bonuses, at every frame rate and speed
  const variants = [{ name: '' }, ...(quick ? [] : VARIANTS)];
  for (const v of variants) {
    for (const seed of v.name ? seeds.slice(0, 1) : seeds) {
      const c = newCase(level, { ...v, seed, name: [v.name, seedName(seed)].filter(Boolean).join(', ') });
      cases.push(c);
      jobs.push(...planJobs(c, solution, 'solution'));
    }
  }
  // (b) nothing else wins with every bonus, (c) nor do timed tricks
  const usesInk = level.starterTowers.some((s) => s.type === 'ink') || (!level.lockTowers && (level.allow?.towers?.includes('ink') ?? true));
  for (const ink of usesInk ? t.INK_COLORS : ['indigo']) {
    for (const seed of seeds) {
      const env = maxEnv(ink);
      const c = newCase(level, { seed, env, solve: false, name: [env.name, seedName(seed)].filter(Boolean).join(', ') });
      cases.push(c);
      jobs.push(...planJobs(c, others, 'subset'), ...trickJobs(c, moves));
    }
  }
  return { cases, jobs, note: seeds.length > 1 ? `, ${seeds.length} tab positions` : '' };
}

// ---------- running ----------

function run(report: Report, job: Job) {
  const { c, before, timeline, pair } = job;
  // A pair around a move that already wins alone shows no new shortcut. It still has to run while the case has no
  // legit win and the pair is the solution, or the level would wrongly count as unsolvable.
  if (pair?.some((m) => c.wonAlone.has(m.label)) && (c.solved || !isLegit(c.level, pair.map((m) => m.label)))) return;
  if (job.kind === 'solution' && c.solved) return; // one winning order is enough
  const r = play(c, job);
  if (!r) return; // same as a smaller setup
  report.runs++;
  report.byEnv.set(c.env.name, (report.byEnv.get(c.env.name) ?? 0) + 1);
  if (r.timedOut) {
    report.timeouts++;
    report.timeoutKinds.set(job.kind, (report.timeoutKinds.get(job.kind) ?? 0) + 1);
    // Only the intended solution may run out of time unnoticed.
    if (!isLegit(c.level, r.used)) {
      const moves = r.used.join(' + ') || 'nothing';
      report.shortcuts.set(`TIMEOUT|${c.name}|${job.policy}|${moves}`, `TIMEOUT ${moves} [${job.kind}, ${job.policy}]${c.name && ` (${c.name})`}`);
    }
  }
  if (!r.won) return;
  report.wins++;
  if (before.length === 1 && !timeline.length) c.wonAlone.add(before[0].label);
  if (isLegit(c.level, r.used)) {
    c.solved = true;
    return;
  }
  const moves = r.used.join(' + ') || 'nothing';
  const key = `${c.name}|${moves}`; // one example per setup and case is enough
  if (!report.shortcuts.has(key)) {
    report.shortcuts.set(key, `SHORTCUT ${moves} [${job.kind}] lives ${r.lives}${c.name && ` (${c.name})`}`);
  }
}

const summarize = ({ level, runs, timeouts, note, error = undefined, shortcuts, cases, wins, byEnv, timeoutKinds }: Report) => ({
  level,
  runs,
  timeouts,
  note: `${note}, jobs per envelope: ${[...byEnv].map(([k, n]) => `${k} ${n}`).join(' / ') || 'none'}, ${wins} wins${timeouts ? `, timeouts per kind: ${[...timeoutKinds].map(([k, n]) => `${k} ${n}`).join(' / ')}` : ''}`,
  problems: [
    ...(error ? [error] : []),
    ...shortcuts.values(),
    ...cases.filter((c) => !c.solved).map((c) => `UNSOLVABLE with the intended solution${c.name && ` (${c.name})`}`),
  ],
});

function main() {
  t = window.__t;
  if (!t) {
    throw new Error(`window.__t is missing: src/main.ts failed to load, or a name in HOOK (scripts/search_puzzles.ts) no longer exists in it. ${window.__loadError ?? ''}`);
  }
  t.renderer.render = () => {}; // nothing to look at, and drawing would dominate the run time

  const puzzles = LEVELS.filter((l) => !l.isRoguelike);
  const unknown = only.filter((name) => !puzzles.some((l) => l.short === name));
  if (unknown.length) throw new Error(`no such puzzle: ${unknown.join(', ')} (there are ${puzzles.map((l) => l.short).join(', ')})`);

  const reports = puzzles.filter((l) => !only.length || only.includes(l.short)).map((level) => {
    const report: Report = { level: level.short, runs: 0, timeouts: 0, note: '', shortcuts: new Map(), cases: [], jobs: [], wins: 0, byEnv: new Map(), timeoutKinds: new Map() };
    if (!SOLUTIONS[level.short]) report.error = 'no intended solution listed in SOLUTIONS (scripts/search_puzzles.client.ts)';
    else if (level.waves.length !== 1) report.error = 'has more than one wave, which this search cannot play';
    else Object.assign(report, isExact(level) ? planExact(level, level.autoUnfoldWings ? vellumSeeds(level) : [1]) : planLevel(level));
    return report;
  });
  const started = Date.now();
  const queue = reports.flatMap((report) => report.jobs.map((job) => [report, job] as const));

  // MessageChannel rather than timers: a hidden tab throttles those.
  const channel = new MessageChannel();
  let done = 0;
  let lastProgress = 0;
  channel.port1.onmessage = () => {
    try {
      const start = Date.now(); // not performance.now(): that is the game's virtual clock here
      while (done < queue.length && Date.now() - start < 250) run(...queue[done++]);
      if (done === queue.length) {
        send({ type: 'result', levels: reports.map(summarize), ms: Date.now() - started, jobs: queue.length });
        return;
      }
      if (Date.now() - lastProgress > 3000) {
        lastProgress = Date.now();
        send({ type: 'progress', done, total: queue.length, level: queue[done][0].level });
      }
      channel.port2.postMessage(0);
    } catch (e) {
      fail(e as Error);
    }
  };
  channel.port2.postMessage(0);
}

try {
  main();
} catch (e) {
  fail(e as Error);
}
