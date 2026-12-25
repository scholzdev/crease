// Browser half of `node scripts/generate_puzzles.ts`: one worker page. It asks the driver for jobs over HTTP, plays each one
// in the real game on the virtual clock (same technique as search_puzzles.client.ts) and posts the outcome back.
import * as THREE from 'three';
import { LEVELS } from '../src/levels.ts';
import type { Level } from '../src/levels.ts';
import type { FromClient, Info, Job, Result, Spec, ToClient } from './generate_puzzles.shared.ts';

type Line = object;
// The part of window.__t (hooked on in generate_puzzles.ts) that this script uses; the hook itself is untyped.
type Hook = {
  renderer: { render: () => void };
  state: { gold: number; gameOver: boolean; lives: number };
  customFolds: { type: string }[];
  FOLD_TOOL_DEFS: Record<string, { cost: number }>;
  KIRIGAMI_DEF: { cost: number };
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
  setOwnedForTest: (ids: string[]) => void;
  setPaperBonus: (n: number) => void;
  hideReward: () => void;
  loadLevel: (idx: number) => void;
  resetDamage: () => void;
  damage: () => number;
};
type Move = { label: string; line?: Line; col: number; row: number };

window.__searchStarted = true;
const SKIP_BONUS = 25;
const wid = new URLSearchParams(location.search).get('w') ?? '0';
let t: Hook;
let slot = -1; // index in LEVELS of this page's injected level

function step(frames: number, hz = 64) {
  for (let i = 0; i < frames; i++) {
    window.__vt! += 1000 / hz;
    const queued = window.__q!;
    window.__q = [];
    queued.forEach((cb) => cb(window.__vt!));
  }
}

function toLevel(s: Spec): Level {
  return {
    id: s.id, short: 'GEN', name: s.id, goal: '', startGold: s.startGold, lives: s.lives, lockTowers: true,
    allow: { folds: s.folds, kirigami: s.kirigami },
    roads: [s.road.map(([x, z]) => new THREE.Vector2(x, z))],
    roadTiles: new Set(s.roadTiles),
    starterTowers: s.starters,
    waves: [{ ...s.wave }],
  };
}

// One LEVELS slot per page, overwritten for each job so LEVELS (and the level bar) does not grow.
function inject(s: Spec) {
  const level = toLevel(s);
  if (slot < 0) slot = LEVELS.push(level) - 1;
  else LEVELS[slot] = level;
  return slot;
}

function load(job: Job) {
  const max = job.env !== 'ZERO';
  t.hideReward(); // the reward card of an earlier win would block startWave
  t.setUpgradesForTest(max ? t.CARD_IDS : [], max ? job.env : 'indigo');
  t.setAllMasteryKills(max ? t.MASTERY_THRESHOLDS.at(-1)! : 0);
  t.setOwnedForTest(max ? ['big-sheet', 'practiced-hand'] : []);
  t.setPaperBonus(max ? SKIP_BONUS : 0);
  window.__seed = job.seed;
  t.loadLevel(inject(job.spec));
  step(2);
}

// Label -> move, for the lines the level allows and its kirigami spots. Needs the level loaded.
function movesFor(spec: Spec): Map<string, Move> {
  const m = new Map<string, Move>();
  for (const type of ['wall', 'pleat', 'flip']) {
    for (const line of t.getCandidateLines(type)) {
      const label = t.foldLineKey(type, line);
      m.set(label, { label, line, col: 0, row: 0 });
    }
  }
  for (const s of spec.kirigami) {
    const [col, row] = s.split(',').map(Number);
    const label = `kiri(${col},${row})`;
    m.set(label, { label, col, row });
  }
  return m;
}

const cost = (m: Move) => (m.line ? t.FOLD_TOOL_DEFS[m.label.split(' ')[0]].cost : t.KIRIGAMI_DEF.cost);

function apply(m: Move) {
  const gold = t.state.gold;
  if (m.line) t.addCustomFold(m.line, m.label.split(' ')[0]);
  else t.placeKirigamiCut(m.col, m.row);
  return t.state.gold < gold;
}

function play(job: Job): Result {
  load(job);
  const moves = movesFor(job.spec);
  const used: string[] = [];
  const refused: Result = { used, won: false, lives: 0, timedOut: false, damage: 0, refused: true };
  const buy = (label: string) => {
    const m = moves.get(label);
    if (!m) throw new Error(`unknown move ${label}`);
    const ok = apply(m);
    if (ok) used.push(label);
    return ok;
  };
  for (const label of job.before) {
    if (!buy(label)) return refused;
    step(90);
  }
  const { hz, speed, policy } = job;
  const toggleFlips = () => t.customFolds.forEach((f, i) => f.type === 'flip' && t.toggleCustomFold(i));
  const pulse = policy.startsWith('pulse:') ? +policy.slice(6) : null;
  if (policy === 'open' || pulse !== null) {
    step(200);
    toggleFlips();
    step(200);
  }
  const btnSpeed = document.getElementById('btn-speed')!;
  if (speed === 2) btnSpeed.click();
  t.resetDamage();
  document.getElementById('btn-wave')!.click();

  const todo = [...job.timeline];
  const chunk = Math.round(hz / 10);
  let pulses = 0;
  for (let frame = chunk; frame <= hz * 150; frame += chunk) {
    step(chunk, hz);
    if (t.state.gameOver) break; // a purchase after the win must not count as part of it
    const time = (frame / hz) * speed; // game seconds
    while (todo.length && time >= todo[0].at) {
      const next = todo[0];
      if (next.buy && t.state.gold < cost(moves.get(next.buy)!)) break; // wait until affordable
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
  return { used, won: t.state.gameOver && t.state.lives > 0, lives: t.state.lives, timedOut: !t.state.gameOver, damage: t.damage(), refused: false };
}

function info(): Info {
  return { fold: Object.fromEntries(['wall', 'pleat', 'flip'].map((k) => [k, t.FOLD_TOOL_DEFS[k].cost])), kiri: t.KIRIGAMI_DEF.cost };
}

const post = (msg: FromClient) => fetch('/__gen/done', { method: 'POST', body: JSON.stringify(msg) });

async function loop() {
  t = window.__t;
  if (!t) throw new Error(`window.__t is missing. ${window.__loadError ?? ''}`);
  t.renderer.render = () => {};
  document.body.style.display = 'none'; // otherwise the GPU process keeps compositing CSS effects at 100% CPU
  for (;;) {
    const msg: ToClient = await (await fetch(`/__gen/next?w=${wid}`)).json();
    if ('quit' in msg) return;
    try {
      if (msg.job === 'info') await post({ id: msg.id, info: info() });
      else await post({ id: msg.id, result: play(msg.job) });
    } catch (e) {
      await post({ id: msg.id, error: String((e as Error).stack ?? e) });
    }
  }
}

loop().catch((e) => fetch('/__gen/done', { method: 'POST', body: JSON.stringify({ id: -1, error: String(e.stack ?? e) }) }));
