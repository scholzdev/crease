// npm test: plays the levels on the real simulation (src/sim) and checks which plans win and which lose.
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { TOWER_DEFS, pointToSegDist } from '../src/gameDefs.ts';
import { CAMPAIGN, LEVELS, SHEETS } from '../src/levels.ts';
import { WAVE_RULES, levelFileText, parseLevelFile, toLevelFile } from '../src/levelFile.ts';
import type { LevelFile, NumberRule } from '../src/levelFile.ts';
import {
  NO_HISTORY, bossOf, committed, nearestCrease, openDraft, roadTiles, roadsOf, stepRoad, stepped, templateFile, toggledOffer, touchesLotus, towerAt, tryDraft,
  turnedTower, withBoss, withFields, withOffer, withRoad, withStreamAdded, withText, withTower, withWave, withWaveAdded, withoutDetours, withoutRoad, withoutStream,
  withoutTower, withoutWave,
} from '../src/levelDraft.ts';
import type { BossChoice, History, Tile } from '../src/levelDraft.ts';
import type { Level, Wave } from '../src/levels.ts';
import { inGerman } from '../src/ui/editorText.ts';
import { isFreePlayOpen, isOpen, levelAfter, nextLevel, readProgress, recordWin, sealsOf } from '../src/progress.ts';
import type { Progress } from '../src/progress.ts';
import { EN_DATA } from '../src/i18n/en-data.ts';
import { EN_GAME } from '../src/i18n/en-game.ts';
import { EN_UI } from '../src/i18n/en-ui.ts';
import { CARD_TAGS, UPGRADE_CARDS, cardPool, drawCards } from '../src/upgradeCards.ts';
import { SHELVES, SHOP_ITEMS } from '../src/shop.ts';
import { SEAL_NAMES } from '../src/ui/campaignMap.ts';
import { LEAK_NAMES, LEAK_WAYS, leakLine } from '../src/ui/endScreens.ts';
import { GUIDES } from '../src/ui/guide.ts';
import type { UpgradeCard } from '../src/upgradeCards.ts';
import { STEP, ZERO_BONUSES, createSim, stampTargets } from '../src/sim/sim.ts';
import type { Sim } from '../src/sim/sim.ts';
import { FOLD_COST, FOLD_RULES, creaseLines, evalFolds, foldLineKey, surfaceOf } from '../src/sim/rules.ts';
import { bendsOf, roadTilesOf, validateLevel } from '../src/sim/route.ts';
import { ENEMIES, GLIDE_Y, KAMIORU, SNAIL, damageEnemy, gliderLane, laneReach, sealPlan, wallInTheAir } from '../src/sim/enemies.ts';
import { canSee, prismLight, spawnInkBlotch } from '../src/sim/towers.ts';
import { MAX_BONUSES, doMove, flatDenial, playPlan, proveLevel, roadTileProblems } from '../src/sim/proof.ts';
import type { ProofPoint } from '../src/sim/proof.ts';
import { SOLUTIONS, WRONG_PLANS } from '../src/sim/solutions.ts';
import type { Solution } from '../src/sim/solutions.ts';
import type { Bonuses, SimEnemy, SimEvent, SimFold, SimTower } from '../src/sim/types.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../src/foldEngine.ts';
import { planWords, sealMarks } from '../src/view/seals.ts';
import { createSheetGeometry, cutAlongGrid, pointOnSheet, updateNormals } from '../src/view/sheetGrid.ts';

type Plan = {
  /** Moves of the first wave, written as in src/sim/solutions.ts. */
  moves?: string[];
  /** Whole-run flip spam: every flip is closed or opened again the moment its cooldown allows. */
  spam?: boolean;
  bonuses?: Partial<Bonuses>;
  speed?: 1 | 2;
  seed?: number;
};

const level = (id: string): Level => {
  const l = LEVELS.find((x) => x.id === id);
  if (!l) throw new Error(`no level ${id}`);
  return l;
};

function buy(sim: Sim, move: string) {
  const why = doMove(sim, move);
  if (why) throw new Error(`${move} refused: ${why}`);
}

function play(on: string | Level, { moves = [], spam = false, bonuses, speed, seed }: Plan = {}) {
  const l = typeof on === 'string' ? level(on) : on;
  const toggles = spam ? moves.filter((m) => m.startsWith('flip')).map((m) => `spam ${m}`) : [];
  const plan = l.waves.map((_, i) => [...(i ? [] : moves), ...toggles]);
  const { refused, won, lives, gold, time, timedOut } = playPlan(l, plan, { bonuses: { ...ZERO_BONUSES, ...bonuses }, speed, seed });
  const bad = refused.filter((x) => !x.startsWith('spam')); // free play wears a flip out until it tears
  if (bad.length) throw new Error(bad.join());
  return { won, lives, gold, time, timedOut };
}

const withCards = (...ids: string[]): Bonuses => {
  const cards = ids.map((id) => UPGRADE_CARDS.find((c) => c.id === id)!);
  return { ...ZERO_BONUSES, cards: Object.fromEntries(cards.map((c) => [c.id, c.values])), ink: cards.findLast((c) => c.inkColor)?.inkColor ?? 'indigo' };
};

const V = (x: number, z: number) => new THREE.Vector2(x, z);
/** A board to test the rules on: a short road, one flap and a long gold road on its back. */
const backRoad: Level = {
  id: 'back-road',
  short: '', name: '', goal: '',
  startGold: 90,
  lives: 3,
  lockTowers: true,
  allow: { folds: ['flip x=4', 'flip d=-5,-5', 'flip d=-5,5'], kirigami: [] },
  roads: [[V(-7, -1), V(1, -1), V(1, 1), V(-7, 1)]],
  roadTiles: new Set(['0,3', '1,3', '2,3', '3,3', '4,3', '4,4', '3,4', '2,4', '1,4', '0,4']),
  starterTowers: [
    { col: 3, row: 0, type: 'watchtower' },
    { col: 3, row: 7, type: 'watchtower' },
  ],
  detours: [
    {
      fold: 'flip x=4',
      points: [V(8, -1), V(7, -1), V(7, -7), V(5, -7), V(5, 7), V(7, 7), V(7, 1), V(8, 1)],
    },
  ],
  waves: [
    { count: 8, hp: 75, speed: 1.4, interval: 1.1, boss: false },
    { count: 8, hp: 64, speed: 2.4, interval: 1.0, boss: false },
    { count: 8, hp: 72, speed: 1.6, interval: 1.0, boss: true },
  ],
};

/** Beetles below, and a flap that lifts them while it opens. */
const under: Level = {
  id: 'under',
  short: '',
  name: '',
  goal: '',
  startGold: 80,
  lives: 3,
  lockTowers: true,
  roads: [[
    V(-7, -5),
    V(5, -5),
    V(5, 5),
    V(-7, 5),
  ]],
  roadTiles: new Set(['0,1', '1,1', '2,1', '3,1', '4,1', '5,1', '6,1', '6,2', '6,3', '6,4', '6,5', '6,6', '5,6', '4,6', '3,6', '2,6', '1,6', '0,6']),
  starterTowers: [
    { col: 3, row: 4, type: 'crane' },
    { col: 2, row: 7, type: 'watchtower' },
  ],
  waves: [
    { count: 8, hp: 56, speed: 1.4, interval: 1.05, boss: false, undersideChance: 1.0 },
  ],
};
/** A mortar on a platform and a print of wet ink: neither is enough alone. */
const inkAndCut: Level = {
  id: 'inkAndCut',
  short: '',
  name: '',
  goal: '',
  startGold: 130,
  lives: 3,
  lockTowers: true,
  allow: { folds: ['flip x=2'], kirigami: ['0,7'] },
  roads: [[
    V(-7, -3),
    V(5, -3),
    V(5, 1),
    V(-7, 1),
  ]],
  roadTiles: new Set(['0,2', '1,2', '2,2', '3,2', '4,2', '5,2', '6,2', '6,3', '6,4', '5,4', '4,4', '3,4', '2,4', '1,4', '0,4']),
  starterTowers: [
    { col: 1, row: 1, type: 'ink' },
    { col: 0, row: 7, type: 'mortar' },
  ],
  waves: [
    { count: 9, hp: 180, speed: 1.6, interval: 0.95, boss: false },
  ],
};
/** The scorpion flattens a single wall, two that cross hold him. */
const corner: Level = {
  id: 'corner',
  short: '',
  name: '',
  goal: '',
  startGold: 90,
  lives: 3,
  lockTowers: true,
  allow: { folds: ['wall x=4', 'wall z=4', 'wall d=3,-3', 'wall d=-3,3', 'wall d=3,3'], kirigami: [] },
  roads: [[
    V(3, -6),
    V(3, 6),
  ]],
  roadTiles: new Set(['4,0', '4,1', '4,2', '4,3', '4,4', '4,5']),
  starterTowers: [
    { col: 5, row: 1, type: 'mortar' },
    { col: 5, row: 3, type: 'mortar' },
    { col: 3, row: 5, type: 'mortar' },
  ],
  waves: [
    {
      count: 6,
      hp: 100,
      speed: 1.75,
      interval: 0.9,
      boss: true,
      bossFirst: true,
      scorpionBoss: true,
      gliderCount: 6,
    },
  ],
};
/** Everyone walks below and only vellum sees through the sheet. */
const throughVellum: Level = {
  id: 'throughVellum',
  short: '',
  name: '',
  goal: '',
  startGold: 85,
  lives: 3,
  lockTowers: false,
  allow: { towers: ['watchtower', 'crane', 'prism'] },
  roads: [[
    V(-3, -6),
    V(-3, 3),
    V(3, 3),
    V(3, 6),
  ]],
  roadTiles: new Set(['1,0', '1,1', '1,2', '1,3', '1,4', '2,4', '3,4', '4,4', '4,5']),
  starterTowers: [],
  waves: [
    {
      count: 9,
      hp: 46,
      speed: 1.4,
      interval: 0.95,
      boss: false,
      undersideChance: 1.0,
    },
  ],
};

type Case = [label: string, on: string | Level, plan: Plan, shouldWin: boolean];

const freePlayFlips = ['flip d=4,-4', 'flip d=-4,4']; // of all flips that fit beside each other these two cover the most road
// Two flips cost 80 + 100 in free play; the extra paper only buys them, so the case still tests the spam alone.
const freePlayPaper = { startPaper: 100 };

const cases: Case[] = [
  ['Below: No Fold (must LOSE)', under, {}, false],
  ['Below: With 180° Flip x=4 left shut (must LOSE)', under, { moves: ['flip x=4'] }, false],
  ['Below: With 180° Flip x=4, opened at 17 s (must WIN)', under, { moves: ['flip x=4', '@17 open flip x=4'] }, true],
  ['Below: With 180° Flip x=4, toggled whenever ready (must LOSE)', under, { moves: ['flip x=4'], spam: true }, false],

  ['Ink and cut: No Fold (must LOSE)', inkAndCut, {}, false],
  ['Ink and cut: Kirigami Only without Rorschach (must LOSE)', inkAndCut, { moves: ['kiri(0,7)'] }, false],
  ['Ink and cut: Kirigami + 180° Rorschach Flip, shut at 9 s for 4 s (must WIN)', inkAndCut, { moves: ['kiri(0,7)', '@9 flip x=2', '@13 open flip x=2'] }, true],
  ['Ink and cut: Kirigami + 180° Rorschach Flip, toggled whenever ready (must LOSE)', inkAndCut, { moves: ['kiri(0,7)', 'flip x=2'], spam: true }, false],
  // Spam at the game's own flip cooldowns, 3.8 s and 2.8 s with the shop's "Geübte Hand".
  ['Ink and cut: Flip Spam 3.8 s without Kirigami (must LOSE)', inkAndCut, { moves: ['flip x=2'], spam: true }, false],
  ['Ink and cut: Flip Spam 2.8 s (Geübte Hand) without Kirigami (must LOSE)', inkAndCut, { moves: ['flip x=2'], spam: true, bonuses: { owned: ['practiced-hand'] } }, false],

  ['Corner: No Fold (must LOSE)', corner, {}, false],
  ['Corner: Single Unbraced Wall (must LOSE)', corner, { moves: ['wall x=4'] }, false],
  ['Corner: Braced L-Corner 2 Walls (must WIN)', corner, { moves: ['wall x=4', 'wall z=4'] }, true],

  ['Free Play 2x 180° Flip Spam 3.8 s Cheese Only (must LOSE)', 'sandbox', { moves: freePlayFlips, spam: true, bonuses: freePlayPaper }, false],
  // The fastest flip cadence they allow must still not carry a run alone.
  ['Free Play 2x 180° Flip Spam with shop Geübte Hand 2.8 s (must LOSE)', 'sandbox', { moves: freePlayFlips, spam: true, bonuses: { ...freePlayPaper, owned: ['practiced-hand'] } }, false],
];

let failed = 0;
const check = (ok: boolean, line: string) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${line}`);
};

for (const [label, id, plan, shouldWin] of cases) {
  const r = play(id, plan);
  check(r.won === shouldWin && !r.timedOut, `${label} -> lives=${r.lives}${r.timedOut ? ' (timed out)' : ''}`);
}

{
  const a = play(inkAndCut, { moves: ['kiri(0,7)', 'flip x=2'], spam: true, seed: 7 });
  const b = play(inkAndCut, { moves: ['kiri(0,7)', 'flip x=2'], spam: true, seed: 7 });
  check(JSON.stringify(a) === JSON.stringify(b), `Determinism: same seed, same result -> ${JSON.stringify(a)}`);
}
{
  // Timed plans count game seconds, which a different speed reaches on different steps.
  const untimed = cases.filter(([, , plan]) => !plan.spam);
  const differ = untimed.filter(([, id, plan]) => play(id, plan).won !== play(id, { ...plan, speed: 2 }).won).map(([label]) => label);
  check(differ.length === 0, `1x and 2x speed agree on win/lose for all ${untimed.length} untimed cases${differ.map((l) => `\n       differs: ${l}`).join('')}`);
}

// ---------- rules that used to be broken ----------

const run = (sim: Sim, seconds: number, onStep: (events: SimEvent[]) => void = () => {}) => {
  for (let i = 0; i < seconds / STEP; i++) {
    sim.step(STEP);
    onStep(sim.drain());
  }
};

{
  const sim = createSim(level('klippe'), ZERO_BONUSES, 1);
  sim.startWave();
  run(sim, 2);
  const { time } = sim.state;
  const dist = sim.state.enemies.map((e) => e.dist).join();
  sim.setPaused(true);
  buy(sim, 'wall x=-4');
  run(sim, 2);
  const up = sim.state.folds[0].progress === 1 && sim.state.towers.every((tw) => tw.wallBoost);
  const still = sim.state.time === time && sim.state.enemies.map((e) => e.dist).join() === dist;
  check(up && still, `Folding works in tactical pause while enemies stand still -> wall up=${up} still=${still}`);
}
{
  const sim = createSim(under, ZERO_BONUSES, 1);
  buy(sim, 'flip x=4');
  run(sim, 5);
  sim.toggleFold(0);
  sim.startWave();
  run(sim, 11);
  sim.toggleFold(0);
  run(sim, 1);
  const onFlapNow = sim.state.enemies.filter((e) => e.leg === 'main' && sim.state.routes[0].sample('main', e.dist).x > 4.2);
  const shown = onFlapNow.every((e) => e.currentSide === 'top' && e.isUnderside);
  const below = sim.state.enemies.filter((e) => !onFlapNow.includes(e) && e.isUnderside).every((e) => e.currentSide === 'bottom');
  run(sim, 3);
  const riders = sim.state.enemies.filter((e) => sim.state.routes[0].sample('main', e.dist).x > 4.2);
  const opened = sim.toggleFold(0).ok;
  run(sim, 1);
  const lifted = riders.every((e) => !e.isUnderside && e.currentSide === 'top');
  check(shown && below && onFlapNow.length > 0, `Underside enemies on a shut flap lie on top, the others stay below -> ${onFlapNow.length} on the flap`);
  check(opened && lifted && riders.length > 0, `Opening the flap leaves them on the top side for good -> ${riders.length}`);
}
{
  const sim = createSim(backRoad, ZERO_BONUSES, 1);
  buy(sim, 'flip x=4');
  let stamps = 0;
  const count = (events: SimEvent[]) => (stamps += events.filter((e) => e.type === 'foldStamped').length);
  sim.setPaused(true);
  run(sim, 2, count);
  const whilePaused = stamps;
  sim.setPaused(false);
  run(sim, 2, count);
  check(whilePaused === 0 && stamps === 1, `A flip shut during pause stamps once the game runs again -> paused=${whilePaused} after=${stamps}`);
  run(sim, 60, count);
  const [f] = sim.state.folds;
  check(f.active && f.progress === 1 && stamps === 1, 'A shut flip stays shut until it is toggled');
  const cooled = sim.toggleFold(0).ok && !sim.toggleFold(0).ok;
  run(sim, 5);
  check(cooled && !f.active && f.progress === 0, 'Opening it is a normal toggle with a cooldown');
}
{
  const sim = createSim(backRoad, ZERO_BONUSES, 1);
  buy(sim, 'flip x=4');
  const toggles = (n: number) => Array.from({ length: n }, () => {
    run(sim, 4);
    const r = sim.toggleFold(0);
    return r.ok ? 'ok' : r.reason;
  }).join();
  const before = toggles(3);
  sim.startWave();
  const during = toggles(3);
  for (let i = 0; i < 200 && sim.state.waveActive; i++) {
    sim.state.enemies.forEach((e) => damageEnemy(sim.state, e, 1e4));
    run(sim, 1);
  }
  const after = toggles(1);
  check(before === 'ok,ok,ok' && during === 'ok,ok,tired' && after === 'ok' && sim.state.folds.length === 1, `Tired paper: a crease stands 2 toggles in a wave, recovers after it and never tears -> ${before} | ${during} | ${after}`);
}
{
  const sim = createSim(corner, ZERO_BONUSES, 1);
  buy(sim, 'wall z=4');
  run(sim, 2);
  sim.startWave();
  let landed = 0;
  let broken = 0;
  run(sim, 20, () => {
    for (const e of sim.state.enemies) {
      if (e.kind === 'glider' && !e.isFlying) landed++;
      if (!Number.isFinite(e.dist + e.worldPos.x + e.hp)) broken++;
    }
  });
  check(landed > 0 && broken === 0, `A glider that drops off a wall walks on with real numbers -> steps on the road=${landed} NaN=${broken}`);
}
{
  const deals = (freePlay: boolean, ink: boolean, hand: string[] = []) => Array.from({ length: 300 }, () => drawCards(cardPool((id) => hand.includes(id), { freePlay, ink, goldRoad: ink })));
  const seen = (hands: UpgradeCard[][]) => new Set(hands.flat().map((c) => c.id));
  const all = UPGRADE_CARDS.map((c) => c.id);
  const campaign = UPGRADE_CARDS.filter((c) => !c.freePlay);
  const hands = [...deals(true, true), ...deals(false, false), ...deals(false, true)];
  const clean = hands.every((h) => h.length === 3 && new Set(h).size === 3);
  const rest = deals(false, false, campaign.filter((c) => c.category !== 'tinte' && c.id !== 'falz-goldweg').map((c) => c.id));
  check(clean && seen(deals(true, true)).size === all.length && seen(deals(false, true)).size === campaign.length && deals(false, false).flat().every((c) => !c.freePlay && c.category !== 'tinte' && c.id !== 'falz-goldweg') && rest.every((h) => h.length === 0), `Every card can be dealt (${all.length}, the campaign ${campaign.length}), ink and the gold road only where the sheet has them, and nothing twice`);
}
{
  const sim = createSim(level('sandbox'), { ...ZERO_BONUSES, startPaper: 500 }, 1);
  const r = sim.placeTower(0, 0, 'watchtower');
  if (!r.ok) throw new Error(r.reason);
  sim.unfoldTower(r.tower);
  const { gold } = sim.state;
  check(!sim.upgradeTower(r.tower).ok && sim.state.gold === gold, 'A tower that was unfolded cannot be upgraded any more');
}
{
  // Two more pinwheels used to win level 10 without its second fold.
  const sim = createSim(level('windmuehle'), { ...ZERO_BONUSES, startPaper: 500 }, 1);
  const first = sim.placeTower(4, 3, 'pinwheel', 3);
  if (!first.ok) throw new Error(first.reason);
  const { gold } = sim.state;
  const second = sim.placeTower(2, 5, 'pinwheel', 3);
  check(!second.ok && second.reason === 'towerLimit' && sim.state.gold === gold && gold >= TOWER_DEFS.pinwheel.cost, `Level 10 carries one pinwheel: a second is refused and costs nothing -> ${second.ok ? 'placed' : second.reason}`);
  sim.unfoldTower(first.tower);
  check(sim.placeTower(2, 5, 'pinwheel', 3).ok, 'The one pinwheel may be unfolded and set down elsewhere');
}
{
  const turned = (id: string) => {
    const sim = createSim(level(id), ZERO_BONUSES, 1);
    const tower = sim.state.towers[0] ?? (sim.placeTower(0, 0, 'watchtower') as { tower: SimTower }).tower;
    return sim.rotateTower(tower).ok && tower.facing === 1;
  };
  check(!turned('umleitung') && turned('sandbox'), 'Starter towers of a locked level cannot be turned, towers elsewhere can');
}


{
  // Vellum tabs lie at random in free play; here one lies beside the road.
  const prism = (biome: 'vellum' | 'gold') => {
    const sim = createSim(throughVellum, ZERO_BONUSES, 1);
    sim.state.tileBiomes.set('-1,1', biome);
    buy(sim, 'prism(-1,1)');
    sim.startWave();
    run(sim, 60);
    return sim.state.waveIndex === 1;
  };
  check(prism('vellum') && !prism('gold'), 'A prism on a vellum tab hits beetles under the sheet, one on gold foil does not');
}

// ---------- roads on the back ----------

for (const l of LEVELS) {
  const problems = [...validateLevel(l), ...roadTileProblems(l)];
  if (problems.length) check(false, `${l.id}: ${problems.join('; ')}`);
}
check(true, `Roads, folds and detours checked on ${LEVELS.length} levels`);
{
  const [detour] = backRoad.detours!;
  const withPoints = (points: THREE.Vector2[], fold = detour.fold): Level => ({ ...backRoad, allow: undefined, detours: [{ fold, points }] });
  const broken: [string, Level, RegExp][] = [
    ['an end short of the free edge', withPoints([V(7.5, -1), ...detour.points.slice(1)]), /free edge/],
    ['an end beside the main road', withPoints([V(8, -2), V(7, -2), ...detour.points.slice(2)]), /misses the main road by 1/],
    ['a point off the flap', withPoints([...detour.points.slice(0, 3), V(3, 0), ...detour.points.slice(3)]), /outside the flap/],
    ['a point off the sheet', withPoints([...detour.points.slice(0, 3), V(5, -9), ...detour.points.slice(3)]), /outside the flap/],
    ['a detour that runs backwards', withPoints([...detour.points].reverse()), /against the road/],
    ['a crease that does not exist', withPoints(detour.points, 'flip x=5'), /not a flip crease/],
    ['a flap over the gate', withPoints([V(-8, -1), V(-7, -1), V(-7, 1), V(-8, 1)], 'flip x=-4'), /gate or the lotus/],
    ['flip x=0', withPoints([V(-8, -1), V(-7, -1), V(-7, 1), V(-8, 1)], 'flip x=0'), /gate or the lotus/],
    ['a main road that leaves the flap again', { ...withPoints(detour.points), roads: [[V(-7, -1), V(1, -1), V(1, -3), V(5, -3), V(5, 1), V(-7, 1)]] }, /not under the flap/],
    ['a fold the level does not offer', { ...backRoad, allow: { folds: ['flip x=6'] } }, /does not offer/],
    ['two detours whose flaps overlap', { ...backRoad, allow: undefined, detours: [detour, { fold: 'flip x=6', points: [V(8, -1), V(7, -1), V(7, 1), V(8, 1)] }] }, /lie on the flap of "flip x=4"/],
    ['a misspelled allowed fold', { ...backRoad, allow: { folds: ['flip x=4', 'flip x=3'] } }, /not a crease/],
  ];
  const missed = broken.filter(([, l, expected]) => !validateLevel(l).some((p) => expected.test(p))).map(([name]) => name);
  check(missed.length === 0, `The validator rejects ${broken.length} broken levels${missed.map((m) => `\n       accepted: ${m}`).join('')}`);
}

// ---------- several roads ----------
{
  const tilesOf = (roads: THREE.Vector2[][]) => new Set(roads.flatMap((road) => [...roadTilesOf(road)]));
  const roads = [[V(-1, -7), V(-1, 1)], [V(7, 5), V(-1, 5), V(-1, 1)]];
  const twoGates: Level = {
    id: 'two-gates', short: 'T', name: 'two gates', goal: '', startGold: 0, lives: 20, lockTowers: true, starterTowers: [],
    roads, roadTiles: tilesOf(roads), waves: [{ count: 1, hp: 10, speed: 2, interval: 1, boss: false, road: 1 }],
  };
  check(validateLevel(twoGates).length === 0 && roadTileProblems(twoGates).length === 0, 'A level with two gates and one lotus is sound');

  const sim = createSim(twoGates, ZERO_BONUSES, 1);
  sim.startWave();
  let walker: SimEnemy | undefined;
  let start: THREE.Vector3 | undefined;
  let lost = 0;
  let strayed = false;
  run(sim, 20, (events) => {
    for (const e of events) {
      if (e.type === 'enemySpawned') walker = e.enemy;
      if (e.type === 'enemyLeaked') lost += e.livesLost;
    }
    if (!walker || walker.dead) return;
    start ??= walker.worldPos.clone();
    if (sim.state.routes[1].main.nearest(walker.worldPos.x, walker.worldPos.z).off > 0.05) strayed = true;
  });
  check(walker?.road === 1 && !!start && Math.hypot(start.x - 7, start.z - 5) < 0.2 && !strayed && lost === 1 && sim.state.lives === 19 && sim.state.waveIndex === 1,
    'A stream on road 1 comes through gate 2, walks road 1 and costs its life at the shared lotus');

  const both = createSim({ ...twoGates, waves: [{ count: 3, hp: 10, speed: 1, interval: 1, boss: false, frogCount: 1, also: [{ count: 2, hp: 10, speed: 1, interval: 0.5, boss: true, road: 1 }] }] }, ZERO_BONUSES, 1);
  both.startWave();
  const came: { road: number; kind: string; at: number }[] = [];
  run(both, 40, (events) => {
    for (const e of events) if (e.type === 'enemySpawned') came.push({ road: e.enemy.road, kind: e.enemy.kind, at: both.state.time });
  });
  const [first, second] = [0, 1].map((road) => came.filter((c) => c.road === road));
  check(first.map((c) => c.kind).join() === 'beetle,frog,beetle' && second.map((c) => c.kind).join() === 'beetle,boss' && first[0].at === second[0].at && second[1].at < first[1].at && both.state.waveIndex === 1,
    `Two streams of one wave start in the same step, each with its own lineup on its own road -> ${came.map((c) => `${c.kind}@${c.road}`).join(' ')}`);

  const threeRoads = [[V(-1, -7), V(-1, 7)], [V(7, 3), V(1, 3), V(1, 7), V(-1, 7)], [V(-7, -3), V(-3, -3), V(-3, 7), V(-1, 7)]];
  const three: Level = { ...twoGates, roads: threeRoads, roadTiles: tilesOf(threeRoads) };
  const tabbed = createSim(three, { ...ZERO_BONUSES, cards: { 'test-tabs': { tabs: 80 } } }, 1).state;
  const beside = ['3,-1', '8,5', '-1,2', '3,8'].filter((k) => tabbed.tileBiomes.has(k));
  check(validateLevel(three).length === 0 && tabbed.tileBiomes.size === 28 && beside.length === 0,
    `Paper tabs fill every edge spot but the ones outside the three gates and the lotus -> ${tabbed.tileBiomes.size} tiles${beside.length ? `, over ${beside.join(' ')}` : ''}`);

  const refused: [string, Level, RegExp][] = [
    ['a road that ends beside the lotus', { ...twoGates, roads: [roads[0], [V(7, 5), V(1, 5), V(1, 3)]] }, /roads\[1\]: ends at \(1,3\), not at the lotus/],
    ['two roads on one tile', { ...twoGates, roads: [roads[0], [V(7, -3), V(-1, -3), V(-1, 1)]] }, /roads\[0\] and roads\[1\] share tile/],
    ['a second gate inside the lotus tile', { ...twoGates, roads: [roads[0], [V(-1, 0.9), V(-1, 1)]] }, /roads\[1\]: has no tile of its own/],
    ['a stream through a gate the level lacks', { ...twoGates, waves: [{ ...twoGates.waves[0], also: [{ ...twoGates.waves[0], road: 2 }] }] }, /waves\[0\]\.also\[0\]\.road: 2 is not a road/],
    ['detours on a level with two roads', { ...twoGates, detours: backRoad.detours }, /detours: not supported yet on a level with several roads/],
    ['Kami-Oru on a level with two roads', { ...twoGates, waves: [{ count: 1, hp: 10, speed: 1, interval: 1, boss: true, kamioruBoss: true }] }, /Kami-Oru is not supported yet on a level with several roads/],
    ['Hasami in a second stream', { ...twoGates, waves: [{ ...twoGates.waves[0], also: [{ count: 1, hp: 10, speed: 1, interval: 1, boss: true, hasamiBoss: true, road: 1 }] }] }, /Hasami walks only in the first stream/],
    ['Kami-Oru in a second stream', { ...twoGates, roads: [roads[0]], waves: [{ ...twoGates.waves[0], road: 0, also: [{ count: 1, hp: 10, speed: 1, interval: 1, boss: true, kamioruBoss: true }] }] }, /only in the first stream/],
  ];
  const accepted = refused.filter(([, l, expected]) => !validateLevel(l).some((p) => expected.test(p))).map(([name]) => name);
  check(accepted.length === 0, `The validator refuses ${refused.length} broken levels with several roads or streams${accepted.map((m) => `\n       accepted: ${m}`).join('')}`);
}

// One flip on the level, shut or opened again, and the first wave running.
function onTheWay(shut: boolean, seconds: number) {
  const sim = createSim({ ...backRoad, starterTowers: [] }, ZERO_BONUSES, 1);
  buy(sim, 'flip x=4');
  run(sim, 5);
  if (!shut) sim.toggleFold(0);
  run(sim, 5);
  sim.startWave();
  run(sim, seconds);
  return sim;
}
{
  const legs = (sim: Sim) => {
    const seen = new Set<string | number>();
    run(sim, 4, () => sim.state.enemies.forEach((e) => seen.add(e.leg)));
    return [...seen].join();
  };
  const { from, to, path } = onTheWay(true, 0).state.routes[0].detours[0];
  check(from === 7 && to === 11 && path.length === 32, `The junctions come from the geometry -> from=${from} to=${to} detour=${path.length}`);
  check(legs(onTheWay(true, 4)).includes('0') && legs(onTheWay(false, 4)) === 'main', 'Beetles take the gold road when the flap is shut and the old one when it is open');

  const sim = onTheWay(true, 0);
  let walker: SimEnemy | undefined;
  let jump = 0;
  const last = new THREE.Vector3();
  run(sim, 36, () => {
    const was = walker;
    walker ??= sim.state.enemies[0];
    if (!walker || walker.dead) return;
    if (was) jump = Math.max(jump, last.distanceTo(walker.worldPos));
    last.copy(walker.worldPos);
  });
  check(jump > 0 && jump < 0.15, `A beetle walks the whole detour without a jump -> longest step ${jump.toFixed(3)}`);

  const under = onTheWay(true, 4);
  under.state.enemies[0].isUnderside = true;
  check(legs(under).includes('0') && under.state.enemies.filter((e) => e.isUnderside).every((e) => e.leg === 'main'), 'An underside beetle ignores the detour');

  const late = onTheWay(false, 5.7); // the first beetle is past the junction
  const [early] = late.state.enemies;
  const inside = early.dist > from && early.dist < to;
  late.toggleFold(0);
  run(late, 1);
  check(inside && early.leg === 'main' && early.covered && early.hp < early.maxHp, `A beetle under the closing flap stays on the old road, is stamped and covered -> dist=${early.dist.toFixed(2)}`);
}
{
  const sim = onTheWay(true, 12);
  const [e] = sim.state.enemies;
  const { from, to, path } = sim.state.routes[0].detours[0];
  const fraction = e.dist / path.length;
  const left = sim.state.routes[0].remaining(e.leg, e.dist);
  const wasOn = e.leg === 0;
  sim.toggleFold(0);
  const shaken = sim.drain().some((x) => x.type === 'shakenOff' && x.enemies.includes(e));
  const kept = (e.dist - from) / (to - from);
  const closer = sim.state.routes[0].remaining(e.leg, e.dist) < left;
  run(sim, 0.7);
  const stunned = e.stunTimer > 0;
  run(sim, 0.5);
  check(wasOn && shaken && e.leg === 'main' && Math.abs(kept - fraction) < 1e-9 && closer && stunned && e.stunTimer <= 0, `Opening the flap shakes a beetle off at the same fraction, stunned 0.8 s -> ${fraction.toFixed(3)}`);
}
{
  const sim = createSim(backRoad, ZERO_BONUSES, 1);
  const before = [surfaceOf(sim.state, 1, 0, 'top'), surfaceOf(sim.state, 7, 0, 'top'), surfaceOf(sim.state, 7, 0, 'bottom')].join();
  buy(sim, 'flip x=4');
  run(sim, 2);
  const at = (x: number, face: 'top' | 'bottom') => surfaceOf(sim.state, x, 0, face);
  const shut = [at(7, 'bottom'), at(7, 'top'), at(1, 'top'), at(1, 'bottom'), at(-1, 'top'), at(-1, 'bottom')].join();
  check(before === 'open,open,bottom' && shut === 'open,covered,covered,bottom,open,bottom', `A shut flap has four surfaces -> ${shut}`);
}
{
  // A tower right beside the covered stretch and one on the flap.
  const crowded: Level = { ...backRoad, starterTowers: [{ col: 3, row: 1, type: 'prism' }, { col: 7, row: 6, type: 'watchtower' }, { col: 2, row: 1, type: 'mortar' }], detours: [], waves: [{ count: 1, hp: 5000, speed: 1.4, interval: 1, boss: false }] };
  const sim = createSim(crowded, ZERO_BONUSES, 1);
  buy(sim, 'flip x=4');
  run(sim, 2);
  sim.startWave();
  let hidden = 0;
  let hurt = 0;
  let aimed = 0;
  let hp = 0;
  let wasCovered = false;
  let slow = 1;
  run(sim, 20, (events) => {
    const [e] = sim.state.enemies;
    if (!e) return;
    if (e.covered && wasCovered) {
      hidden++;
      slow = Math.min(slow, e.speedMult);
      if (e.hp < hp) hurt++;
      aimed += events.filter((x) => x.type === 'towerFired' || x.type === 'prismFired').length;
    }
    wasCovered = e.covered;
    hp = e.hp;
  });
  const onFlap = sim.state.towers.find((t) => t.col === 7)!;
  check(hidden > 60 && hurt === 0 && aimed === 0 && slow === 0.65, `Nothing aims at or hurts a covered beetle, it crawls at 0.65 -> ${hidden} covered steps, ${hurt} hits`);
  check(onFlap.dormant === true && !sim.state.towers[0].dormant, 'A covered tower is dormant, its neighbours are not');
}
{
  const refusal = (key: string) => {
    const sim = createSim(backRoad, { ...ZERO_BONUSES, startPaper: 500 }, 1);
    const r = sim.addFold(creaseLines('flip').find((c) => foldLineKey('flip', c) === key)!, 'flip');
    return r.ok ? 'ok' : r.reason;
  };
  const got = [refusal('flip x=-4'), refusal('flip x=0'), refusal('flip x=4')].join();
  check(got === 'coversRoadEnd,coversRoadEnd,ok', `A flip may not carry or cover the gate or the lotus -> ${got}`);
}

{
  const sim = createSim({ ...backRoad, starterTowers: [], allow: undefined }, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  const tryAll = (...moves: string[]) => moves.map((m) => `${m}: ${doMove(sim, m) ?? 'ok'}`).join(', ');
  const added = tryAll('flip x=4', 'flip d=4,4', 'flip d=-5,-5');
  run(sim, 5);
  const swapped = tryAll('open flip x=4', 'flip d=4,4');
  run(sim, 5);
  const reshut = tryAll('shut flip x=4', 'open flip d=4,4', 'shut flip x=4');
  check(added === 'flip x=4: ok, flip d=4,4: flapInTheWay, flip d=-5,-5: ok' && swapped === 'open flip x=4: ok, flip d=4,4: ok' && reshut === 'shut flip x=4: flapInTheWay, open flip d=4,4: ok, shut flip x=4: ok', `A flap cannot fall on another shut flap, beside it or after that one opened it can -> ${added} | ${swapped} | ${reshut}`);
}

// ---------- Hasami ----------

const arena: Level = { ...backRoad, starterTowers: [], allow: undefined, waves: [{ count: 1, hp: 1000, speed: 1.6, interval: 1, boss: true, hasamiBoss: true }] };
const bossEvents = ['bossTell', 'bossCut', 'bossBroken', 'bossMissed', 'shakenOff', 'foldRemoved'];
/** Hasami on the arena after these folds; `at` runs once per step with the wave's clock. Logs his events with their time. */
function fight(l: Level, moves: string[], seconds: number, at: (sim: Sim, t: number, boss: SimEnemy) => void = () => {}) {
  const sim = createSim(l, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  moves.forEach((m) => buy(sim, m));
  run(sim, 5);
  const gold = sim.state.gold;
  sim.startWave();
  const start = sim.state.time;
  const log: string[] = [];
  const events: SimEvent[] = [];
  let boss: SimEnemy | undefined;
  run(sim, seconds, (batch) => {
    const t = sim.state.time - start;
    boss ??= sim.state.enemies.find((e) => e.kind === 'hasami');
    for (const e of batch.filter((x) => bossEvents.includes(x.type))) {
      log.push(`${e.type}@${t.toFixed(1)}`);
      events.push(e);
    }
    if (boss) at(sim, t, boss);
  });
  return { sim, log: log.join(' '), events, boss: boss!, spent: sim.state.gold - gold };
}
{
  const phases: number[] = [];
  const { sim, log, spent } = fight(arena, ['wall x=-6', 'wall z=-6'], 25, (_, t, boss) => {
    if (t < 11.5 && boss.tell) phases.push(boss.tell.phase);
  });
  const rises = phases.length > 140 && phases.every((x, i) => x > (phases[i - 1] ?? 0) && x < 1);
  check(log === 'bossTell@9.0 bossCut@11.6 foldRemoved@11.6 bossTell@18.0 bossCut@20.6 foldRemoved@20.6' && rises && sim.state.folds.length === 0 && spent === 0, `Hasami tells every 9 s, cuts 2.6 s later and pays nothing back -> ${log}`);
}
{
  const { events } = fight(arena, ['wall z=-6', 'wall x=-6', 'flip x=4'], 10);
  const [tell] = events;
  const target = tell.type === 'bossTell' && tell.target.fold;
  const opened = fight(arena, ['flip x=4'], 12, (sim, t) => void (t > 5 && sim.state.folds[0]?.active && sim.toggleFold(0)));
  check(!!target && foldLineKey('flip', target) === 'flip x=4' && opened.log.endsWith('foldRemoved@11.6'), 'He takes the crease nearest to him when the tell begins, and an opened one is still a crease');
}
{
  const hurt = (share: number) => fight(arena, ['wall z=-6'], 13, (_, t, boss) => {
    if (t > 10 && boss.hp === boss.maxHp) boss.hp -= boss.maxHp * share;
  });
  const [weak, strong] = [hurt(0.11), hurt(0.13)];
  let still = 0;
  let last = -1;
  fight(arena, ['wall z=-6'], 13, (_, t, boss) => {
    if (t > 10 && boss.hp === boss.maxHp) boss.hp *= 0.85;
    if (t > 10 && boss.dist === last) still++;
    last = boss.dist;
  });
  check(weak.log.includes('bossCut') && strong.log === 'bossTell@9.0 bossBroken@10.0' && strong.sim.state.folds.length === 1 && Math.abs(still * STEP - 1.5) < 0.05, `12 % of his health during the tell breaks the cut and stuns him 1.5 s -> ${strong.log}, stunned ${(still * STEP).toFixed(2)} s`);
}
{
  const guarded: Level = { ...arena, starterTowers: [{ col: 0, row: 0, type: 'watchtower' }, { col: 3, row: 5, type: 'watchtower' }] };
  let asleep = 0;
  const { sim, log, events } = fight(guarded, [], 19, (s) => void (asleep += s.state.towers.filter((t) => t.dormant).length));
  const cut = events.find((e) => e.type === 'bossCut');
  const near = cut?.type === 'bossCut' && cut.target.tower;
  check(log.startsWith('bossTell@9.0 bossCut@11.6') && !!near && near.row === 5 && Math.abs(asleep * STEP - 6) < 0.05 && sim.state.towers.length === 2, `Without a fold he cuts the tile of the nearest tower: it sleeps 6 s -> ${(asleep * STEP).toFixed(2)} s`);
}
{
  const crowd: Level = { ...arena, waves: [{ count: 5, hp: 1000, speed: 2, interval: 1, boss: true, bossFirst: true, hasamiBoss: true }] };
  const { log, events, sim } = fight(crowd, ['flip x=4'], 11.7);
  const shaken = events.flatMap((e) => (e.type === 'shakenOff' ? e.enemies : []));
  check(log === 'bossTell@9.0 bossCut@11.6 shakenOff@11.6 foldRemoved@11.6' && shaken.length > 0 && shaken.every((e) => e.leg === 'main' && e.stunTimer > 0) && sim.state.enemies.every((e) => e.leg === 'main'), `Cutting a shut flap shakes off whoever walks on it -> ${shaken.length}`);
}
{
  let still = 0;
  let last = -1;
  const { log, sim, events } = fight(arena, ['wall z=-6', 'flip x=4'], 13, (s, t, boss) => {
    if (t > 10 && s.state.folds.length === 2) s.removeFold(1);
    if (t > 10 && boss.dist === last) still++;
    last = boss.dist;
  });
  const missed = events.find((e) => e.type === 'bossMissed');
  check(log.startsWith('bossTell@9.0') && missed?.type === 'bossMissed' && !!missed.target.fold && !log.includes('bossCut') && sim.state.folds.length === 1 && Math.abs(still * STEP - 0.8) < 0.05, `A target the player takes away during the tell leaves him cutting thin air, stunned for a moment -> ${log}, ${(still * STEP).toFixed(2)} s`);
}
{
  const paused = createSim(arena, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  buy(paused, 'wall z=-6');
  paused.startWave();
  run(paused, 10);
  paused.setPaused(true);
  const before = paused.state.enemies[0].tell!.phase;
  run(paused, 5);
  check(paused.state.enemies[0].tell?.phase === before, 'The tell waits while the game is paused');
}
{
  const free = createSim({ ...arena, noPay: true, waves: [{ count: 1, hp: 1, speed: 1.4, interval: 1, boss: false }] }, ZERO_BONUSES, 1);
  const before = free.state.gold;
  free.startWave();
  run(free, 1, () => free.state.enemies.forEach((e) => damageEnemy(free.state, e, 99)));
  check(free.state.waveIndex === 1 && free.state.gold === before, 'A level that pays nothing pays for neither kills nor waves');
}

// ---------- sight over a ridge ----------

/** The road runs on the far side of a ridge on x=0; towers stand on the near side. */
const behindRidge: Level = {
  id: 'ridge', short: '', name: '', goal: '', startGold: 500, lives: 3, lockTowers: false,
  roads: [[V(3, -7), V(3, 7)]],
  roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((row) => `5,${row}`)),
  starterTowers: [],
  waves: [{ count: 3, hp: 5000, speed: 1.4, interval: 1, boss: false }],
};
const sight = (moves: string[]) => {
  const sim = createSim(behindRidge, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  moves.forEach((m) => buy(sim, m));
  run(sim, 2);
  return sim;
};
{
  const shots = (tower: string, ...folds: string[]) => {
    const sim = sight([...folds, tower]);
    sim.startWave();
    let n = 0;
    run(sim, 10, (events) => void (n += events.filter((e) => e.type === 'towerFired' || e.type === 'prismFired').length));
    return n;
  };
  const direct = ['watchtower(3,3)', 'crane(3,3)', 'stapler(2,3)', 'prism(3,3)'].map((t) => shots(t, 'pleat x=0'));
  const free = ['watchtower(3,3)', 'crane(3,3)', 'prism(3,3)'].map((t) => shots(t));
  const lobbed = ['mortar(3,3)', 'ink(3,3)'].map((t) => shots(t, 'pleat x=0'));
  check(direct.every((n) => n === 0) && [...free, ...lobbed].every((n) => n > 0), `A ridge blinds low towers, mortar and ink lob over it -> behind it ${direct.join()}, without it ${free.join()}, lobbed ${lobbed.join()}`);
}
{
  const sees = (move: string, ...folds: string[]) => {
    const sim = sight([...folds, move]);
    const eye = sim.state.towers[0];
    const road = new THREE.Vector3();
    evalFolds(sim.state, 3, 0.075, 1, road);
    return canSee(sim.state, eye, road);
  };
  const low = sees('watchtower(3,4)', 'pleat x=0');
  const pedestal = sees('watchtower(3,4)', 'pleat x=0', 'kiri(3,4)');
  const rows = [2, 1, 0].map((col) => sees(`watchtower(${col},4)`, 'pleat x=0', 'wall x=-2'));
  const order = [2, 1, 0].map((col) => sees(`watchtower(${col},4)`, 'wall x=-2', 'pleat x=0'));
  check(!low && pedestal && rows.join() === 'false,true,true' && order.join() === rows.join(), `A pedestal and the upper rows of a raised wall see over the ridge, its lowest row does not -> ${[low, pedestal, ...rows].join()}`);
}
{
  const crest = sight(['pleat x=0', 'watchtower(2,3)', 'watchtower(6,3)']);
  const top = new THREE.Vector3();
  evalFolds(crest.state, 0, 0.075, -1, top);
  const near = new THREE.Vector3();
  evalFolds(crest.state, -1, 0.075, -1, near);
  const seen = crest.state.towers.map((t) => canSee(crest.state, t, top));
  check(seen.every(Boolean) && canSee(crest.state, crest.state.towers[0], near) && !canSee(crest.state, crest.state.towers[1], near), 'Whoever stands on the crest is seen from both sides, on a slope only from that side');
}
{
  let reach = -Infinity;
  const bait = { ...behindRidge, roads: [[V(-1, -7), V(-1, 7)]], roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((row) => `3,${row}`)) };
  const beam = createSim(bait, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  ['pleat x=0', 'prism(2,3)'].forEach((m) => buy(beam, m));
  run(beam, 2);
  beam.startWave();
  run(beam, 10, (events) => events.forEach((e) => void (e.type === 'prismFired' && (reach = Math.max(reach, ...e.beams.map((b) => b.b.x))))));
  // 0.05: a beam that leaves the sheet right on the crest line has met no ridge.
  check(Math.abs(reach) < 0.05, `The prism's beam ends in the ridge it runs into -> x=${reach.toFixed(2)}`);
}
{
  // "Der Spiegel": the prism stands further from the road than its ring is wide and looks along the far edge.
  const flashes = (moves: string[], seconds = 14) => {
    // Walkers tough enough to reach the last stretch.
    const sim = createSim({ ...level('spiegel'), waves: [{ count: 5, hp: 600, speed: 1.5, interval: 1.2, boss: false }] }, { ...ZERO_BONUSES, dev: true }, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    sim.startWave();
    const seen = { shots: 0, legs: 0, strongest: 0, outside: 0, first: 0, last: 0, end: 0 };
    run(sim, seconds, (events) => {
      for (const e of events) {
        if (e.type !== 'prismFired') continue;
        seen.shots++;
        seen.legs = Math.max(seen.legs, e.beams.length);
        seen.strongest = Math.max(seen.strongest, ...e.hits.map((h) => h.bounce));
        seen.end = e.beams.at(-1)!.b.x;
        seen.outside += e.beams.filter((b) => Math.max(Math.abs(b.b.x), Math.abs(b.b.z)) > 8.01).length;
        seen.first += e.hits.filter((h) => h.bounce === 1 && Math.abs(h.pos.x + 5) < 0.95).length;
        seen.last += e.hits.filter((h) => h.bounce === 2 && Math.abs(h.pos.z - 5) < 0.95).length;
      }
    });
    return seen;
  };
  const [none, one, two, straight, alone, late, three] = [[], ['wall d=-5,-5'], ['wall d=-5,-5', 'wall d=-5,5'], ['wall x=-6'], ['wall d=-5,5'], ['wall d=-5,-5', 'wall d=-6,6'], ['wall d=-5,-5', 'wall d=-5,5', 'wall d=5,5']].map((m) => flashes(m, m.length > 1 ? 40 : 14));
  check(none.shots === 0 && straight.shots === 0 && alone.shots === 0, `A prism with nobody in its ring or in its light stays dark: no wall, a straight wall that throws the light back, a mirror the light never reaches -> ${[none, straight, alone].map((x) => x.shots).join()} flashes`);
  check(one.shots > 3 && one.legs === 2 && one.first > 3 && one.strongest === 1 && one.outside === 0, `A diagonal wall turns the light down the road: it flashes at whoever walks in it and ends at the edge of the sheet -> ${one.shots} flashes, ${one.first} hits on the first stretch, ${one.outside} legs past the edge`);
  check(two.legs === 3 && two.last > 3 && two.strongest === 2 && two.outside === 0, `A second mirror turns it again, onto the last stretch -> ${two.last} hits there after two mirrors`);
  check(late.legs === 3 && late.last === 0, `Turned one row late, the light never lies along the last stretch -> ${late.last} hits there`);
  check(two.end > 7.99 && Math.abs(three.end - 5) < 0.01, `The light turns twice and no more: its third leg runs to the edge, or ends in a third wall -> x=${two.end.toFixed(2)}, x=${three.end.toFixed(2)}`);
  const sim = createSim(level('spiegel'), ZERO_BONUSES, 1);
  const [prism] = sim.state.towers;
  run(sim, 1);
  const flat = [0, 1, 2, 3].map((facing) => prismLight(sim.state, prism, facing));
  check(flat.every((light) => light.length === 1 && Math.max(Math.abs(light[0].b.x), Math.abs(light[0].b.z)) < 8.01), 'On the flat sheet the light of a prism is one straight leg to the edge, whichever way it looks');
}
{
  // "Sturmkante": gliders take off beyond the far edge and fly straight to the lotus; only paper that stands as high as they fly stops them.
  const flight = (moves: string[]) => {
    const sim = createSim({ ...level('sturmkante'), waves: [{ count: 0, hp: 50, speed: 1.5, interval: 1, boss: false, gliderCount: 4 }] }, { ...ZERO_BONUSES, dev: true }, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    const reach = [0, 1, 2, 3].map((slot) => laneReach(sim.state, slot));
    sim.startWave();
    const seen = { starts: [] as string[], crashes: [] as number[], lives: 0, reach };
    run(sim, 16, (events) => {
      for (const e of events) {
        if (e.type === 'enemySpawned') seen.starts.push(`${Math.round(e.enemy.worldPos.x)},${Math.round(e.enemy.worldPos.z)}`);
        if (e.type === 'gliderCrashed') seen.crashes.push(e.enemy.worldPos.z);
      }
    });
    seen.lives = sim.state.lives;
    return { ...seen, sim };
  };
  const [open, wall, ridge, side] = [[], ['wall z=-6'], ['pleat z=-4'], ['wall x=-6']].map(flight);
  check(open.starts.join(' ') === '-3,-10 -1,-10 1,-10 3,-10', `Gliders take off where the level says, one lane each -> ${open.starts.join(' ')}`);
  const far = gliderLane(level('klippe'), 1);
  check(Math.abs(far.from.x + 1.8) < 1e-9 && far.from.y === -6.1, `A level that names no lanes keeps the far edge -> ${far.from.x.toFixed(1)},${far.from.y}`);
  check(open.crashes.length === 0 && open.lives === 0 && open.reach.every((r) => r === 1), `Over the flat sheet every glider reaches the lotus -> ${open.lives} lives left`);
  check(wall.crashes.length === 4 && wall.crashes.every((z) => z < -6.5 && z > -6.9) && wall.lives === 3, `A wall across the lanes stops all four, behind it -> ${wall.crashes.length} crashes, ${wall.lives} lives left`);
  check(wall.reach.every((r) => r > 0.3 && r < 0.45), `Each lane ends at that wall -> ${wall.reach.map((r) => r.toFixed(2)).join(' ')}`);
  check(ridge.crashes.length === 0 && ridge.lives === 0 && ridge.reach.every((r) => r === 1), `A ridge is too low to stop a glider -> ${ridge.crashes.length} crashes`);
  check(side.crashes.length === 0 && side.lives === 0, `A wall beside the lanes stops none -> ${side.crashes.length} crashes`);
  // A corner wall is a triangle: high in the middle, nothing at its ends.
  const corner = flight(['wall d=-6,-6']).sim.state;
  check(!!wallInTheAir(corner, -6, -6) && !wallInTheAir(corner, -7.6, -4.4), `A glider flies into a wall only where the paper stands ${GLIDE_Y} high -> the middle of a corner wall, not its tip`);
}
{
  // "Laternenfest": chewers bite through the sheet and walk on below it. Within the glow of a lantern the paper hides nobody.
  const GLOW = TOWER_DEFS.lantern.glow!.radius;
  const night = (moves: string[], changes: Partial<Level> = {}, cut = false) => {
    // Walkers tough enough to walk the whole road.
    const sim = createSim({ ...level('laternenfest'), waves: [{ count: 6, hp: 900, speed: 1.5, interval: 1.2, boss: false, chewerCount: 6, chewAt: 0.2 }], ...changes }, { ...ZERO_BONUSES, dev: true }, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    const lantern = sim.state.towers.find((t) => t.type === 'lantern');
    if (lantern && cut) lantern.cutTimer = 99;
    sim.startWave();
    const seen = { holes: [] as string[], onTop: 0, atHidden: 0, atDark: 0, far: [] as number[], lit: 0, litFar: 0, darkNear: Infinity, coveredLit: 0, farTowers: 0, lives: 0 };
    run(sim, 26, (events) => {
      for (const e of events) {
        if (e.type === 'enemyChewing') seen.holes.push(`${e.x.toFixed(1)},${e.z.toFixed(1)}`);
        if (e.type !== 'towerFired') continue;
        const hidden = e.target.covered || e.target.currentSide === 'bottom';
        if (!hidden) seen.onTop++;
        else if (e.target.lit) seen.atHidden++;
        else seen.atDark++;
        if (e.tower.col === 1) seen.farTowers++;
      }
      if (!lantern) return;
      for (const e of sim.state.enemies) {
        const off = e.worldPos.distanceTo(lantern.worldPos);
        if (e.lit) {
          seen.lit++;
          seen.litFar = Math.max(seen.litFar, off);
          if (e.covered) seen.coveredLit++;
        } else if (e.covered || e.currentSide === 'bottom') seen.darkNear = Math.min(seen.darkNear, off);
      }
    });
    seen.lives = sim.state.lives;
    return { ...seen, sim, lantern };
  };
  const [flat, short, ear, low, high] = [[], ['flip d=6,-6'], ['flip d=5,-5'], ['flip d=5,-5', 'wall x=-6'], ['flip d=5,-5', 'wall x=-4']].map((m) => night(m));
  check(flat.holes.length === 6 && new Set(flat.holes).size === 1 && flat.holes[0] === '5.0,3.0', `The chewers of a wave that says where all bite through at one place, a fifth along the road -> ${flat.holes.length} at ${[...new Set(flat.holes)].join(' ')}`);
  check(flat.onTop === 0 && flat.atHidden === 0 && flat.atDark === 0 && flat.lit === 0 && flat.lives === 0, `On the flat sheet no tower fires once: they dive before the first one reaches them, and the lantern stands in its corner -> ${flat.onTop + flat.atHidden + flat.atDark} shots, ${flat.lives} lives left`);
  check(short.lit === 0 && short.atHidden === 0 && short.atDark === 0, `The corner turned too little drops the lantern short of the road: nobody is lit -> ${short.lit} lit steps, ${short.atHidden} shots`);
  check(ear.lantern!.worldPos.distanceTo(new THREE.Vector3(3, 0, -3)) < 0.1 && ear.lantern!.dormant === false && surfaceOf(ear.sim.state, ear.lantern!.x, ear.lantern!.z, 'top') === 'covered', 'A flap carries the lantern along, and paper over it does not put it out');
  check(ear.lit > 100 && ear.atHidden > 10 && ear.atDark === 0 && ear.onTop === 0, `In its glow the towers hit who walks below the paper, and outside it they fire at nobody there -> ${ear.atHidden} shots into the glow, ${ear.atDark} into the dark`);
  check(ear.litFar <= GLOW && ear.darkNear > GLOW, `Lit is whoever the paper hides within ${GLOW} of the lantern, and nobody else -> farthest lit ${ear.litFar.toFixed(2)}, nearest dark ${ear.darkNear.toFixed(2)}`);
  check(ear.farTowers === 0 && low.farTowers === 0 && high.farTowers > 10, `The two far towers reach the glow only from the wall that lifts them -> ${[ear, low, high].map((x) => x.farTowers).join()} shots`);
  check(night(['flip d=5,-5'], {}, true).atHidden === 0, 'A lantern whose tile Hasami has cut is dark');
  const grown = ear.sim.upgradeTower(ear.lantern!);
  check(!grown.ok && grown.reason === 'maxLevel' && ear.lantern!.level === 1, 'A lantern has one size: folding it up is refused and costs nothing');

  // The same road walked on top, under a big flap. The lantern stands on the sheet below that flap.
  const onTop = { waves: [{ count: 6, hp: 900, speed: 1.5, interval: 1.2, boss: false }] };
  const towers = (lantern: boolean) => ({ starterTowers: [...(lantern ? [{ col: 5, row: 2, type: 'lantern' }] : []), { col: 3, row: 2, type: 'watchtower', facing: 1 }] });
  const [dark, bright] = [false, true].map((lantern) => night(['flip d=4,-4'], { ...onTop, ...towers(lantern) }));
  check(dark.atHidden === 0 && dark.atDark === 0 && dark.onTop > 0, `Under a shut flap without light nothing is hit -> ${dark.atDark + dark.atHidden} shots under the flap, ${dark.onTop} outside it`);
  check(bright.coveredLit > 100 && bright.atHidden > 10 && bright.atDark === 0 && bright.litFar <= GLOW && bright.darkNear > GLOW && bright.lantern!.dormant === false, `A lantern under the flap shines on: the towers hit who is covered within its glow, and nobody covered outside it -> ${bright.atHidden} shots into the glow, ${bright.atDark} into the dark`);

  // How far the wave health can move.
  const l = level('laternenfest');
  const withHp = (first: number, second: number): Level => ({ ...l, waves: [{ ...l.waves[0], hp: Math.round(l.waves[0].hp * first) }, { ...l.waves[1], hp: Math.round(l.waves[1].hp * second) }] });
  const whole = (on: Level, plan: Solution) => ([1, 2] as const).map((speed) => playPlan(on, plan, { speed })).every((r) => r.won && r.lives === l.lives);
  const lost = (on: Level, plan: Solution) => ([1, 2] as const).every((speed) => !playPlan(on, plan, { speed }).won);
  check(whole(withHp(1.2, 1), SOLUTIONS.laternenfest) && whole(withHp(1, 1.5), SOLUTIONS.laternenfest) && whole(withHp(0.5, 0.65), SOLUTIONS.laternenfest), 'Laternenfest: the solution keeps every life with a fifth more health in wave 1 or half as much again in wave 2');
  check(lost(withHp(1, 0.65), [['flip d=5,-5'], []]) && lost(withHp(0.5, 0.65), [['flip d=6,-6'], ['wall x=-4']]), 'Laternenfest: with a third less health in wave 2 the light alone still loses it, and with half the health the light that falls short still loses');

  // Free play names no count and no place: its chewers come by chance, each to a hole of its own, as before.
  const free = createSim({ ...level('sandbox'), waves: [level('sandbox').waves[1]] }, ZERO_BONUSES, 1);
  free.startWave();
  const chewers: string[] = [];
  run(free, 14, (events) => events.forEach((e) => e.type === 'enemySpawned' && chewers.push(e.enemy.isChewer ? e.enemy.chewAtDist.toFixed(3) : '-')));
  check(chewers.join(' ') === '13.034 - - - - - - 12.473 - - 14.117 -', `Free play keeps its chewers by chance, each with its own hole -> ${chewers.filter((c) => c !== '-').length} of ${chewers.length}`);
}
{
  // Sight asks no wall, because the paper beyond a crease is on the wall itself: nothing is left behind it.
  const walls = creaseLines('wall');
  let behind = 0;
  let judged = 0;
  walls.forEach((w, i) => [null, ...walls.slice(i + 1).filter((o) => Math.abs(o.nx * w.nx + o.nz * w.nz) < 0.1)].forEach((other) => {
    const sim = createSim({ ...behindRidge, waves: [] }, { ...ZERO_BONUSES, startPaper: 500 }, 1);
    sim.addFold(w, 'wall');
    if (other) sim.addFold(other, 'wall');
    run(sim, 2);
    for (let n = 0; n < 64; n++) {
      const at = new THREE.Vector3();
      evalFolds(sim.state, -7 + 2 * (n % 8), 0.03, -7 + 2 * Math.floor(n / 8), at);
      for (const f of sim.state.folds) {
        judged++;
        if ((at.x - f.px) * f.nx + (at.z - f.pz) * f.nz > 0.001) behind++;
      }
    }
  }));
  check(behind === 0 && judged > 20000, `No raised wall, alone or crossing another, has paper behind it -> ${judged} places, ${behind} behind`);
}

// ---------- Kami-Oru ----------

/** A road with two bends between the edge walls, no tower, and a boss that nobody hurts. */
const dojo: Level = {
  id: 'dojo',
  short: '',
  name: '',
  goal: '',
  startGold: 500,
  lives: 3,
  lockTowers: true,
  allow: { folds: ['wall x=6', 'wall z=-6', 'wall z=6'], kirigami: [] },
  roads: [[V(-5, -3), V(3, -3), V(3, 3), V(-5, 3)]],
  roadTiles: new Set(['1,2', '2,2', '3,2', '4,2', '5,2', '5,3', '5,4', '5,5', '4,5', '3,5', '2,5', '1,5']),
  starterTowers: [],
  gliderFrom: [V(10, -1), V(10, 0), V(10, 1), V(-1, -10), V(0, -10), V(1, -10)],
  waves: [{ count: 1, hp: 100, speed: 1.6, interval: 1, boss: true, kamioruBoss: true }],
};
const lineOf = (f: { type: SimFold['type']; px: number; pz: number; nx: number; nz: number }) => foldLineKey(f.type, f).replace('wall ', '');

/** Plays the dojo and writes down what he does and where: 'crack x=6 @8.00', 'held x=6', 'open z=6', 'shed 3', 'mended'; and each skin as it takes off. */
function duel(moves: string[], { seconds = 24, speed = 1 as 1 | 2, pauses = false, at = (_sim: Sim, _t: number, _boss: SimEnemy) => {} } = {}) {
  const sim = createSim(dojo, ZERO_BONUSES, 1);
  moves.forEach((m) => buy(sim, m));
  run(sim, 2);
  sim.setSpeed(speed);
  sim.startWave();
  const t0 = sim.state.time;
  const log: string[] = [];
  const times: Record<string, number> = {};
  const skins: { from: string; hp: number; maxHp: number }[][] = [];
  let boss: SimEnemy | undefined;
  for (let i = 0; sim.state.time - t0 < seconds && !sim.state.gameOver; i++) {
    // A pause now and then: nothing may move on in it.
    if (pauses && i % 90 === 45) {
      sim.setPaused(true);
      run(sim, 0.5);
      sim.setPaused(false);
    }
    sim.step(STEP);
    for (const e of sim.drain()) {
      const t = sim.state.time - t0;
      if (e.type === 'enemySpawned' && e.enemy.kind === 'kamioru') boss = e.enemy;
      if (e.type === 'creaseCracking') log.push(`crack ${lineOf(e.fold)} @${e.enemy.dist.toFixed(2)}`);
      if (e.type === 'creaseCracked') log.push(`${e.stood ? 'open' : 'broken'} ${lineOf(e.fold)}`);
      if (e.type === 'wallHeld') log.push(`held ${lineOf(e.fold)}`);
      if (e.type === 'bossShed') {
        log.push(`shed ${e.gliders.length}`);
        skins.push(e.gliders.map((g) => ({ from: `${Math.round(g.glidePos.x)},${Math.round(g.glidePos.z)}`, hp: g.hp, maxHp: g.maxHp })));
      }
      if (e.type === 'creasesMended') log.push('mended');
      if (e.type === 'creaseCracking' || e.type === 'creaseCracked' || e.type === 'wallHeld') times[log[log.length - 1]] = t;
    }
    if (boss) at(sim, sim.state.time - t0, boss);
  }
  return { sim, log, times, skins, boss: boss! };
}

{
  // He stops at every bend of the road and breaks open the crease nearest to him. The dojo's bends lie 8 and 14 along the road, at (3,-3) and (3,3).
  const alone = duel(['wall z=6']);
  const wall = alone.sim.state.folds[0];
  check(alone.log.join(', ') === 'crack z=6 @8.00, open z=6', `He stops at the first bend and breaks open the only crease, however far it is -> ${alone.log.join(', ')}`);
  check(Math.abs(alone.times['open z=6'] - alone.times['crack z=6 @8.00'] - KAMIORU.tell) < 2 * STEP, `The crack runs for ${KAMIORU.tell} s -> ${(alone.times['open z=6'] - alone.times['crack z=6 @8.00']).toFixed(2)}`);
  check(!wall.active && wall.progress < 0.05 && alone.sim.state.cracked.has('wall z=6'), `The wall he broke lies flat -> raised ${wall.progress.toFixed(2)}`);
  check(doMove(alone.sim, 'shut wall z=6') === 'cracked' && doMove(alone.sim, 'unfold wall z=6') === null && doMove(alone.sim, 'wall z=6') === 'cracked', 'A broken crease can neither be raised nor bought again while he lives');
  check(alone.boss.seals === 2, `At the second bend there is nothing left to break, and he walks on -> ${alone.boss.seals} bends`);

  let moved = 0;
  let stood = 0;
  const still = duel(['wall z=6'], {
    seconds: 12,
    at: (_sim, _t, boss) => {
      if (!boss.tell) return;
      moved = Math.max(moved, Math.abs(boss.dist - 8));
      stood += STEP;
    },
  });
  check(moved < 0.05 && Math.abs(stood - KAMIORU.tell) < 2 * STEP && still.boss.dist > 8.5, `He stands at the bend for as long as the crack runs, then walks on -> moved ${moved.toFixed(3)} in ${stood.toFixed(2)} s`);

  // Nearest, not first or biggest: z=-6 lies 3 from the first bend and 9 from the second, z=6 the other way round. Walls side by side do not hold each other.
  const two = duel(['wall z=6', 'wall z=-6']);
  check(two.log.join(', ') === 'crack z=-6 @8.00, open z=-6, crack z=6 @14.00, open z=6', `Each bend takes the crease nearest to it -> ${two.log.join(', ')}`);

  // The scorpion's rule: two walls that cross hold each other.
  const braced = duel(['wall x=6', 'wall z=-6']);
  check(braced.log.join(', ') === 'crack x=6 @8.00, held x=6, crack x=6 @14.00, held x=6', `A wall braced by another holds, at every bend -> ${braced.log.join(', ')}`);
  check(braced.sim.state.folds.every((f) => f.active && f.progress > 0.99) && braced.sim.state.cracked.size === 0, 'Both walls still stand and no crease is broken');
  check(Math.abs(braced.times['held x=6'] - braced.times['crack x=6 @14.00'] - KAMIORU.tell) < 2 * STEP, 'A hold costs him the same three seconds');

  // The brace has to stand when the crack ends: a corner raised in time holds, one laid down in time does not.
  const late = duel(['wall z=-6'], { seconds: 12, at: (sim, t) => void (Math.abs(t - 10) < STEP / 2 && buy(sim, 'wall x=6')) });
  const dropped = duel(['wall x=6', 'wall z=-6'], { seconds: 12, at: (sim, t) => void (Math.abs(t - 10) < STEP / 2 && buy(sim, 'open wall z=-6')) });
  check(late.log.join(', ') === 'crack z=-6 @8.00, held z=-6' && dropped.log.join(', ') === 'crack x=6 @8.00, open x=6', `What counts is the brace at the end of the crack -> ${late.log.join(', ')}; ${dropped.log.join(', ')}`);

  // No way round him: a crease laid flat is broken like a standing one, and one taken away while the crack runs stays broken.
  const lying = duel(['wall z=6', 'open wall z=6'], { seconds: 12 });
  check(lying.log.join(', ') === 'crack z=6 @8.00, broken z=6' && doMove(lying.sim, 'shut wall z=6') === 'cracked', `A crease that lies flat is broken too -> ${lying.log.join(', ')}`);
  const taken = duel(['wall z=6'], { seconds: 12, at: (sim, t) => void (Math.abs(t - 10) < STEP / 2 && buy(sim, 'unfold wall z=6')) });
  check(taken.log.join(', ') === 'crack z=6 @8.00, broken z=6' && doMove(taken.sim, 'wall z=6') === 'cracked', `Taken away while the crack runs, it is broken all the same -> ${taken.log.join(', ')}`);

  // His death mends the sheet.
  const felled = duel(['wall z=6'], { seconds: 14, at: (sim, t, boss) => void (Math.abs(t - 12.5) < STEP / 2 && damageEnemy(sim.state, boss, 1e6)) });
  check(felled.log.slice(-1)[0] === 'mended' && felled.sim.state.cracked.size === 0 && doMove(felled.sim, 'shut wall z=6') === null, `When he falls the broken creases fold again -> ${felled.log.join(', ')}`);

  // What the view draws before he comes is what he does.
  const planOf = (sim: Sim) => sealPlan(sim.state).map((p) => `${p.fold ? `${p.holds ? 'held' : p.stood ? 'open' : 'broken'} ${lineOf(p.fold)}` : 'nothing'} @${p.at.x.toFixed(0)},${p.at.z.toFixed(0)}`).join(', ');
  const before = (moves: string[]) => {
    const sim = createSim(dojo, ZERO_BONUSES, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    return planOf(sim);
  };
  check(before(['wall z=6', 'wall z=-6']) === 'open z=-6 @3,-3, open z=6 @3,3' && before(['wall x=6', 'wall z=-6']) === 'held x=6 @3,-3, held x=6 @3,3' && before(['wall z=6']) === 'open z=6 @3,-3, nothing @3,3', `The plan of his stops says the same before he walks -> ${before(['wall z=6', 'wall z=-6'])}; ${before(['wall x=6', 'wall z=-6'])}; ${before(['wall z=6'])}`);
  check(bendsOf(alone.sim.state.routes[0].main).join() === '8,14' && sealPlan(alone.sim.state, 1).length === 1, 'His stops are the bends of the road, counted along it');
}
{
  // His skins: one at two thirds of his health, one at one third, three gliders each on the level's next lanes. A skin is thinner than a glider.
  const hurt = (share: number, t: number) => (sim: Sim, now: number, boss: SimEnemy) => void (Math.abs(now - t) < STEP / 2 && damageEnemy(sim.state, boss, boss.maxHp * share));
  const first = duel([], { seconds: 3, at: hurt(0.35, 2) });
  const skin = first.skins[0] ?? [];
  check(first.log.join() === 'shed 3' && first.boss.skins === 1 && skin.length === 3, `At two thirds of his health the first skin comes off as three gliders -> ${first.log.join()}`);
  check(skin.length === 3 && skin.every((g) => g.hp === Math.round(g.maxHp * KAMIORU.skinHp) && g.hp < Math.round(g.maxHp * 0.72)), `A skin has ${KAMIORU.skinHp} of a glider's health: less than flying into a wall costs -> ${skin[0]?.hp} of ${skin[0]?.maxHp}`);
  const both = duel([], { seconds: 3, at: hurt(0.7, 2) });
  check(both.log.join() === 'shed 3,shed 3' && !both.boss.dead, `A blow through both marks takes both skins -> ${both.log.join()}`);
  const dead = duel([], { seconds: 3, at: hurt(2, 2) });
  check(dead.log.join() === 'shed 3,shed 3' && dead.boss.dead, `A blow that fells him takes the skins he still wore with it -> ${dead.log.join()}`);
  const lanes = duel([], { seconds: 3.2, at: (sim, now, boss) => (hurt(0.35, 2)(sim, now, boss), hurt(0.35, 3)(sim, now, boss)) });
  check(lanes.skins.map((g) => g.map((e) => e.from).join(' ')).join(' | ') === '10,-1 10,0 10,1 | -1,-10 0,-10 1,-10', `The first skin takes the first three lanes, the second the next three -> ${lanes.skins.map((g) => g.map((e) => e.from).join(' ')).join(' | ')}`);

  // A wall tears a skin; without one it flies to the lotus.
  const fate = (moves: string[]) => duel(moves, { seconds: 22, at: hurt(0.7, 2) }).sim.state;
  const [free, caught, half] = [[], ['wall x=6', 'wall z=-6'], ['wall x=6', 'wall z=6']].map(fate);
  check(free.lives === 0 && caught.lives === 3 && !caught.enemies.some((e) => e.kind === 'glider'), `Six skins over the flat sheet cost every life; a wall across each flight tears them all -> ${free.lives} and ${caught.lives} lives`);
  check(half.lives === 0, `A wall that stands in the way of one skin only saves nothing -> ${half.lives} lives`);
}
{
  // He counts road, not seconds: at double speed and with pauses he does the same things at the same places and game times.
  const tale = (o: { speed?: 1 | 2; pauses?: boolean }) => {
    const d = duel(['wall z=6', 'wall z=-6'], o);
    return `${d.log.join(', ')} | ${Object.values(d.times).map((t) => t.toFixed(1)).join(' ')}`;
  };
  const [slow, fast, paused] = [tale({}), tale({ speed: 2 }), tale({ pauses: true })];
  check(slow === fast && slow === paused, `Kami-Oru at 1x, at 2x and with pauses -> ${slow}${slow === fast ? '' : ` / 2x ${fast}`}${slow === paused ? '' : ` / paused ${paused}`}`);
}

{
  // "Kami-Oru", the last level: two mirrors on offer, and at his first bend the long one is the nearest crease of all.
  const l = level('kami-oru');
  const [CORNER_MIRROR, LONG_MIRROR, LEFT, FAR] = ['wall d=6,6', 'wall d=4,4', 'wall x=-6', 'wall z=-6'];
  const answer = SOLUTIONS['kami-oru'];
  const longOne: Solution = [[LONG_MIRROR], [LEFT, FAR]];
  /** A copy on which he outlives every plan and walks the whole road. */
  const tough: Level = { ...l, waves: [l.waves[0], { ...l.waves[1], hp: 5000 }] };
  /** The same level against a boss of his health and pace that opens nothing and sheds nothing. */
  const plain: Level = { ...l, waves: [l.waves[0], { ...l.waves[1], kamioruBoss: false, hp: (l.waves[1].hp * ENEMIES.kamioru.hp) / ENEMIES.boss.hp, speed: (l.waves[1].speed * ENEMIES.kamioru.speed) / ENEMIES.boss.speed }] };
  const at = (p: { x: number; z: number }) => `${Math.round(p.x)},${Math.round(p.z)}`;
  const spot = (p: { x: number; z: number }) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`;

  /** Plays a plan and writes down the boss wave: what he does and where, the flashes that hit him, where each skin ended. */
  const bout = (on: Level, plan: Solution, speed: 1 | 2 = 1) => {
    const sim = createSim(on, ZERO_BONUSES, 1);
    const s = sim.state;
    const seen = { log: [] as string[], stops: [] as string[], refused: [] as string[], flashes: 0, light: 0, torn: [] as string[], skinsLit: 0, plan: '', table: [] as string[], won: false, lives: 0 };
    for (let w = 0; w < on.waves.length && !s.gameOver; w++) {
      const timed = (plan[w] ?? []).filter((m) => m.startsWith('@')).map((m) => ({ t: +m.slice(1, m.indexOf(' ')), move: m.slice(m.indexOf(' ') + 1) }));
      for (const m of (plan[w] ?? []).filter((x) => !x.startsWith('@'))) {
        const why = doMove(sim, m);
        if (why) seen.refused.push(`${m}: ${why}`);
        run(sim, 1.5);
      }
      if (w === 1) {
        seen.plan = sealPlan(s).map((p) => `${p.fold ? `${p.holds ? 'held' : 'open'} ${lineOf(p.fold)}` : 'nothing'} @${at(p.at)}`).join(', ');
        seen.table = sealPlan(s).map((p) => `(${at(p.at)}) ${s.folds.map((f) => `${lineOf(f)} ${pointToSegDist(p.at.x, p.at.z, f.a, f.b).toFixed(2)}`).join(', ')}`);
      }
      sim.setSpeed(speed);
      sim.startWave();
      const t0 = s.time;
      while (s.waveActive && !s.gameOver && s.time - t0 < 120) {
        const boss = s.enemies.find((e) => ENEMIES[e.kind].boss);
        const hp = boss?.hp ?? 0;
        for (const x of timed.splice(0, timed.findIndex((m) => m.t > s.time - t0) === -1 ? timed.length : timed.findIndex((m) => m.t > s.time - t0))) {
          const why = doMove(sim, x.move);
          if (why) seen.refused.push(`${x.move}: ${why}`);
        }
        sim.step(STEP);
        if (boss && boss.hp < hp) {
          seen.flashes++;
          seen.light += hp - boss.hp;
        }
        for (const e of sim.drain()) {
          if (e.type === 'creaseCracking') seen.log.push(`crack ${lineOf(e.fold)} @${at(e.enemy.worldPos)}`);
          if (e.type === 'creaseCracking') seen.stops.push(spot(e.enemy.worldPos));
          if (e.type === 'creaseCracked') seen.log.push(`${e.stood ? 'open' : 'broken'} ${lineOf(e.fold)}`);
          if (e.type === 'wallHeld') seen.log.push(`held ${lineOf(e.fold)}`);
          if (e.type === 'bossShed') seen.log.push('shed');
          if (e.type === 'gliderCrashed') {
            seen.torn.push(Math.abs(e.enemy.worldPos.x + 6.7) < 0.1 ? 'left' : Math.abs(e.enemy.worldPos.z + 6.7) < 0.1 ? 'far' : at(e.enemy.worldPos));
            // Hurt by nothing but the wall: its lane never crossed the light.
            if (e.enemy.hp !== Math.round(e.enemy.maxHp * KAMIORU.skinHp) - Math.round(e.enemy.maxHp * 0.72)) seen.skinsLit++;
          }
          if (e.type === 'enemyLeaked') seen.log.push(`leak ${e.enemy.kind}`);
          if (e.type === 'enemyDied' && ENEMIES[e.enemy.kind].boss) seen.log.push(`falls @${at(e.enemy.worldPos)}`);
        }
      }
    }
    return { ...seen, won: !s.gameOver && s.lives > 0, lives: s.lives, gold: s.gold };
  };

  // 1: his stops are the three bends, known before he comes.
  const whole = bout(tough, answer);
  check(bendsOf(createSim(l, ZERO_BONUSES, 1).state.routes[0].main).join() === '2,6,10', 'His stops lie 2, 6 and 10 along the road: its three bends');
  check(whole.log.filter((x) => x.startsWith('crack')).join(', ') === 'crack x=-6 @-1,5, crack x=-6 @-5,5, crack x=-6 @-5,1' && whole.log.filter((x) => x.startsWith('held')).length === 3 && !whole.log.some((x) => /^(open|broken)/.test(x)), `With the answer on the sheet every stop ends at the braced left wall -> ${whole.log.filter((x) => !x.startsWith('leak') && x !== 'shed').join(', ')}`);
  check(whole.plan === 'held x=-6 @-1,5, held x=-6 @-5,5, held x=-6 @-5,1', `And the sheet says so before the wave starts -> ${whole.plan}`);

  // What is drawn: the seals lie on his stops from the first moment of the level, whatever is folded, and they go as he passes.
  const fresh = createSim(l, ZERO_BONUSES, 1);
  const drawn = (sim: Sim, inHand: Parameters<typeof sealMarks>[1] = null) => sealMarks(sim.state, inHand).map((m) => `${m.fold ? `${m.holds ? 'held' : 'open'} ${lineOf(m.fold)} ` : ''}@${spot(m.at)}`).join(', ');
  check(whole.stops.length === 3 && sealMarks(fresh.state).map((m) => spot(m.at)).join(' ') === whole.stops.join(' ') && sealMarks(fresh.state).every((m) => !m.fold), `The seals drawn at the start of the level are exactly the places where he stops -> ${drawn(fresh)} / ${whole.stops.join(' ')}`);
  // A crease in hand is counted before it is bought: the thread shows what he would do with it.
  const inHand = [CORNER_MIRROR, LONG_MIRROR, LEFT].map((key) => {
    const bought = createSim(l, ZERO_BONUSES, 1);
    buy(bought, key);
    return [drawn(fresh, { ...creaseLines('wall').find((c) => foldLineKey('wall', c) === key)!, type: 'wall' }), drawn(bought)];
  });
  check(inHand.every(([before, after]) => before === after) && inHand[1][0].startsWith('open d=4,4 @-1.0,5.0'), `The threads of a crease in hand are those of the crease bought -> ${inHand.map(([before]) => before).join(' | ')}`);
  // The same plan in words, on the boss wave: one line per bend, and one per skin. They tell apart the mirror he opens, a wall that
  // stands alone and a braced corner, and a crease in hand reads as the crease bought, in the bends and in the lanes.
  const words = (bought: string[], hover?: string) => {
    const sim = createSim({ ...l, startGold: 500, waves: [l.waves[1]] }, ZERO_BONUSES, 1);
    bought.forEach((key) => buy(sim, key));
    run(sim, 2);
    const held = hover ? { ...creaseLines('wall').find((c) => foldLineKey('wall', c) === hover)!, type: 'wall' as const } : null;
    const plan = planWords(sim.state, sealMarks(sim.state, held), held);
    return { bends: plan.bends.map((b) => `${b.tag} ${b.look}: ${b.text}`), skins: plan.skins.map((x) => x.replace(/^.*Kraft, /, '')) };
  };
  const said = { mirror: words([CORNER_MIRROR]), wallInHand: words([CORNER_MIRROR], LEFT), wall: words([CORNER_MIRROR, LEFT]), cornerInHand: words([CORNER_MIRROR, LEFT], FAR), corner: words([CORNER_MIRROR, LEFT, FAR]), long: words([LONG_MIRROR, LEFT, FAR]) };
  check(
    said.mirror.bends.join(' | ') === 'A opens: Am nächsten: Falz 1, dein Spiegel (2,9 Felder). Keine Wand kann sie hier kreuzen: Er bricht sie auf. Schützen kann sie nur eine Falz, die näher an der Biegung liegt und hält. | B none: Hier findet er keine Falz. Er geht weiter. | C none: Hier findet er keine Falz. Er geht weiter.'
      && said.wall.bends.slice(0, 2).join(' | ') === 'A opens: Am nächsten: Falz 2, eine Wand (2,5 Felder). Noch kreuzt sie keine zweite Wand: Er bricht sie auf. Halten würde sie mit einer Wand an der hinteren Kante. | B opens: Am nächsten: Falz 1, dein Spiegel (4,7 Felder). Keine Wand kann sie hier kreuzen: Er bricht sie auf. Schützen kann sie nur eine Falz, die näher an der Biegung liegt und hält.'
      && said.corner.bends.join(' | ') === 'A holds: Am nächsten: Falz 2, eine Wand (2,5 Felder). Eine zweite Wand kreuzt sie: Sie hält. | B holds: Wieder am nächsten: Falz 2, eine Wand (0,5 Felder). Eine zweite Wand kreuzt sie: Sie hält. | C holds: Wieder am nächsten: Falz 2, eine Wand (0,5 Felder). Eine zweite Wand kreuzt sie: Sie hält.'
      && said.long.bends.slice(0, 2).join(' | ') === 'A opens: Am nächsten: Falz 1, dein Spiegel (1,4 Felder). Keine Wand kann sie hier kreuzen: Er bricht sie auf. Schützen kann sie nur eine Falz, die näher an der Biegung liegt und hält. | B holds: Am nächsten: Falz 2, eine Wand (0,5 Felder). Eine zweite Wand kreuzt sie: Sie hält.',
    `His plan in words names the crease he takes at each bend, how far off it lies and what becomes of it\n       mirror alone: ${said.mirror.bends.join(' | ')}\n       one wall: ${said.wall.bends.join(' | ')}\n       the corner: ${said.corner.bends.join(' | ')}\n       long mirror: ${said.long.bends.join(' | ')}`);
  check(
    said.mirror.skins.join(' | ') === 'über die linke Kante: Keine Wand steht in ihrer Bahn. | über die hintere Kante: Keine Wand steht in ihrer Bahn.'
      && said.wall.skins.join(' | ') === 'über die linke Kante: Eine Wand steht in ihrer Bahn und fängt sie ab. | über die hintere Kante: Keine Wand steht in ihrer Bahn.'
      && said.corner.skins.every((x) => x.endsWith('fängt sie ab.')),
    `And where each skin flies in and whether a wall stands in its lanes -> ${said.wall.skins.join(' | ')}`);
  check(
    said.wallInHand.bends.join().replace('die Falz unter deinem Zeiger', 'Falz 2, eine Wand') === said.wall.bends.join() && said.wallInHand.skins.join() === said.wall.skins.join() && JSON.stringify(said.cornerInHand) === JSON.stringify(said.corner),
    `The words for a crease in hand are those for the crease bought, lanes included -> ${said.wallInHand.bends[0]}`);
  const standing = (bought: string[]) => {
    const sim = createSim({ ...l, startGold: 500, waves: [l.waves[1]] }, ZERO_BONUSES, 1);
    bought.forEach((key) => buy(sim, key));
    run(sim, 2);
    sim.startWave();
    for (let i = 0; i < 40 / STEP && !sim.state.enemies.some((e) => e.tell); i++) sim.step(STEP);
    const line = planWords(sim.state, sealMarks(sim.state)).bends[0];
    return `${line?.tag} ${line?.look}: ${line?.text}`;
  };
  const tears = [standing([CORNER_MIRROR, LEFT, FAR]), standing([LONG_MIRROR, LEFT, FAR])];
  check(
    tears[0] === 'A holds: Hier steht er jetzt. Er reißt an dieser Falz: Falz 2, eine Wand. Eine zweite Wand kreuzt sie: Sie hält.'
      && tears[1] === 'A opens: Hier steht er jetzt. Er reißt an dieser Falz: Falz 1, dein Spiegel. Keine Wand kann sie hier kreuzen: Er bricht sie auf. Schützen kann sie nur eine Falz, die näher an der Biegung liegt und hält.',
    `While he stands, the words name the crease he tears at and how the crack will end -> ${tears.join(' | ')}`);
  const passing: number[] = [];
  duel(['wall z=6'], { seconds: 13, at: (sim, t, boss) => void (Math.abs(t - 12) < STEP / 2 && damageEnemy(sim.state, boss, 1e6), passing.at(-1) !== sealMarks(sim.state).length && passing.push(sealMarks(sim.state).length)) });
  check(passing.join() === '2,1,0' && sealMarks(createSim(level('sturmkante'), ZERO_BONUSES, 1).state).length === 0, `A seal goes when he has stood on it, all go when he falls, and a level without him has none -> ${passing.join()}`);

  // 2: how far each crease lies from each stop. The answer rests on the first line: the left wall 5.00, the corner mirror 5.83.
  const lost = bout(tough, longOne);
  const dist = (table: string[], stop: number, key: string) => +(table[stop].match(new RegExp(`${key.replace('wall ', '')} ([\\d.]+)`))?.[1] ?? NaN);
  const margins = [0, 1, 2].map((i) => dist(whole.table, i, CORNER_MIRROR) - Math.min(dist(whole.table, i, LEFT), dist(whole.table, i, FAR)));
  check(margins.every((m) => m > 0.8), `The answer: a wall of the corner is nearer than the mirror at every stop, by ${margins.map((m) => m.toFixed(2)).join(', ')}\n       ${whole.table.join('\n       ')}`);
  const short = Math.min(dist(lost.table, 0, LEFT), dist(lost.table, 0, FAR)) - dist(lost.table, 0, LONG_MIRROR);
  check(short > 2, `The long mirror with the same corner: at the first stop it is nearer than either wall, by ${short.toFixed(2)}\n       ${lost.table.join('\n       ')}`);

  // 3: so the braced corner does not save it. He opens the mirror before he has walked a step in its light.
  check(lost.log.slice(0, 2).join(', ') === 'crack d=4,4 @-1,5, open d=4,4' && lost.plan.startsWith('open d=4,4 @-1,5, held x=-6') && lost.flashes === 0 && !lost.won, `The long mirror and the braced corner: he opens the mirror at the first bend and no light ever reaches him -> ${lost.log.join(', ')}`);
  const real = bout(l, longOne);
  check(!real.won && real.flashes === 0 && real.log.includes('leak kamioru'), `On the level itself that plan loses to him walking through -> ${real.log.join(', ')}`);
  // It is lost to his rule alone: against a boss of his health and pace that opens nothing, the same sheet wins.
  const tame = bout(plain, longOne);
  const tameLight = bout({ ...plain, waves: [plain.waves[0], { ...plain.waves[1], hp: 5000 }] }, longOne).light;
  check(tame.won && tame.lives === l.lives && tameLight >= 1.15 * l.waves[1].hp * ENEMIES.kamioru.hp, `Without his rule the long mirror is light enough: it can do ${tameLight} to his ${l.waves[1].hp * ENEMIES.kamioru.hp} -> ${tame.log.join(', ')}`);

  // 4: the mirror alone, and one wall of two.
  const bare = bout(l, [[CORNER_MIRROR], []]);
  check(bare.log.filter((x) => x !== 'shed').slice(0, 2).join(', ') === 'crack d=6,6 @-1,5, open d=6,6', `The mirror alone is the nearest crease he finds -> ${bare.log.join(', ')}`);
  check(!bare.won && bare.light < 0.65 * l.waves[1].hp * ENEMIES.kamioru.hp, `Until it falls the light does ${bare.light} of his ${l.waves[1].hp * ENEMIES.kamioru.hp}`);
  const oneWall = bout(l, [[CORNER_MIRROR], [LEFT]]);
  check(oneWall.log.includes('open x=-6') && !oneWall.won && oneWall.torn.length === 0, `A wall that stands alone he opens at the first bend, and both skins fly through -> ${oneWall.log.join(', ')}`);
  const otherWall = bout(l, [[CORNER_MIRROR], [FAR]]);
  check(otherWall.log.includes('open d=6,6') && !otherWall.won, `The far wall alone is no nearer than the mirror -> ${otherWall.log.join(', ')}`);
  const bait = bout(l, [[CORNER_MIRROR], [LONG_MIRROR, LEFT]]);
  check(bait.log[1] === 'open d=4,4' && !bait.won && bait.torn.every((x) => x === 'left'), `The long mirror as bait saves the other for a while, but one skin meets no wall -> ${bait.log.join(', ')}; torn at ${bait.torn.join(' ') || 'nothing'}`);

  // 5: the answer on the level itself. One skin comes from the left, one over the far edge; each wall tears three, and no skin crosses the light.
  const won = bout(l, answer);
  check(won.won && won.lives === l.lives && won.refused.length === 0, `The answer keeps every life -> ${won.log.join(', ')}`);
  check(won.torn.join(' ') === 'left left left far far far' && won.skinsLit === 0, `Each wall tears one skin, and the light has touched none of them -> ${won.torn.join(' ')}`);
  const hp = l.waves[1].hp * ENEMIES.kamioru.hp;
  check(whole.light >= 1.8 * hp && won.flashes === Math.ceil(hp / 43), `Margin of the boss wave: the light can do ${whole.light} (${whole.flashes} flashes) to his ${hp}; he falls at flash ${won.flashes}`);
  // Wave 1: chewers that outlive the wave show how much the light does to each of them under the lantern, with either mirror.
  const underLantern = (mirror: string) => {
    const sim = createSim({ ...l, waves: [{ ...l.waves[0], hp: 5000 }] }, ZERO_BONUSES, 1);
    buy(sim, mirror);
    run(sim, 2);
    sim.startWave();
    const hurt = new Map<number, number>();
    run(sim, 40, () => sim.state.enemies.forEach((e) => hurt.set(e.id, e.maxHp - e.hp)));
    return Math.min(...hurt.values());
  };
  const [first, last] = [CORNER_MIRROR, LONG_MIRROR].map(underLantern);
  check(Math.min(first, last) >= 1.5 * l.waves[0].hp, `Margin of wave 1: under the lantern the light does at least ${first} with the corner mirror and ${last} with the long one to a chewer of ${l.waves[0].hp}`);

  // 6: no way round him.
  const laidFlat = bout(l, [[LONG_MIRROR], [LEFT, FAR, '@1 open wall d=4,4', '@9 shut wall d=4,4']]);
  check(laidFlat.log.slice(0, 2).join(', ') === 'crack d=4,4 @-1,5, broken d=4,4' && laidFlat.refused.join() === 'shut wall d=4,4: cracked' && !laidFlat.won, `Laying the long mirror flat until he has passed: he breaks it lying, and it stays down -> ${laidFlat.log.slice(0, 2).join(', ')}; ${laidFlat.refused.join()}`);
  // The long mirror is no dead end. Taken back before wave 2, the paper reaches for the corner mirror and both walls, also after one
  // stray buy-and-take-back; it costs the third seal. Kept, it loses (3 above). Until 2026-12-18 this check held the dead end itself:
  // with 45 to start, the last of those folds was refused with noPaper.
  const takenBack: Solution[] = [[[LONG_MIRROR], ['unfold wall d=4,4', CORNER_MIRROR, LEFT, FAR]], [[LONG_MIRROR], [LEFT, 'unfold wall x=-6', 'unfold wall d=4,4', CORNER_MIRROR, LEFT, FAR]]];
  const mended = takenBack.flatMap((plan) => ([1, 2] as const).map((speed) => playPlan(l, plan, { speed })));
  check(mended.every((x) => x.won && x.lives === l.lives && !x.refused.length && x.spent > l.par! && !sealsOf(l, x).elegant), `Whoever took the long mirror takes it back before wave 2 and buys the corner mirror and both walls: every life, no third seal -> spent ${mended.map((x) => x.spent).join()} of par ${l.par}, lives ${mended.map((x) => x.lives).join()}, refused ${mended.flatMap((x) => x.refused).join() || 'nothing'}`);
  // The paper for that must not buy what the level withholds: a second fold before wave 1, or a third before wave 2 without a take-back.
  const purse = createSim(l, ZERO_BONUSES, 1);
  buy(purse, LONG_MIRROR);
  run(purse, 2);
  purse.startWave();
  run(purse, 40);
  check(l.startGold < 2 * FOLD_COST.wall && !purse.state.waveActive && purse.state.gold < 3 * FOLD_COST.wall, `Paper: ${l.startGold} to start buy one fold, and the ${purse.state.gold} after wave 1 buy two more, not three`);

  // 7: the same at double speed.
  const same = [answer, longOne, [[CORNER_MIRROR], []] as Solution, [[CORNER_MIRROR], [LEFT]] as Solution].filter((plan) => {
    const [a, b] = ([1, 2] as const).map((speed) => bout(l, plan, speed));
    return a.log.join() === b.log.join() && a.won === b.won && a.lives === b.lives && a.flashes === b.flashes && a.torn.join() === b.torn.join();
  });
  check(same.length === 4, `Kami-Oru's level plays the same at 1x and 2x: what he does, the flashes that hit him, where the skins end -> ${same.length} of 4 plans`);
}

// ---------- falling off a wall ----------
{
  // The road climbs the wall on x=-4, five units up, and comes down again.
  const climb: Level = {
    ...behindRidge, noPay: true,
    roads: [[V(1, -3), V(-7, -3), V(-7, 3), V(1, 3)]],
    roadTiles: new Set(['4,2', '3,2', '2,2', '1,2', '0,2', '0,3', '0,4', '0,5', '1,5', '2,5', '3,5', '4,5']),
    waves: [{ count: 1, hp: 1000, speed: 1.4, interval: 1, boss: false }],
  };
  /** One beetle on the wall after these folds; `moves` are toggles of fold 0 at their times. Returns every fall with its time. */
  const tumble = (folds: string[], toggles: number[], seconds: number, act = (sim: Sim): void => void sim.toggleFold(0)) => {
    const sim = createSim(climb, { ...ZERO_BONUSES, startPaper: 500 }, 1);
    folds.forEach((m) => buy(sim, m));
    run(sim, 2);
    sim.startWave();
    const falls: { t: number; height: number; hurt: number; dist: number; still: number }[] = [];
    let t = 0;
    let hp = 1000;
    run(sim, seconds, (events) => {
      const [e] = sim.state.enemies;
      for (const x of events) if (x.type === 'enemyFell') falls.push({ t, height: x.height, hurt: hp - e.hp, dist: e.dist, still: 0 });
      hp = e?.hp ?? hp;
      if (falls.length && e?.dist === falls.at(-1)!.dist) falls.at(-1)!.still += STEP;
      t += STEP;
      if (toggles.length && t >= toggles[0]) {
        toggles.shift();
        act(sim);
      }
    });
    return falls;
  };
  const wall = ['wall x=-4'];
  const [fall, ...more] = tumble(wall, [9], 12);
  check(!!fall && !more.length && fall.height > 2 && Math.abs(fall.hurt - 18 * fall.height) < 1e-6 && Math.abs(fall.dist - 5) < 0.06 && Math.abs(fall.still - 0.7) < 0.05, `Opening a wall drops whoever climbs on it: 18 per unit of height, back to the crease, 0.7 s stunned -> ${JSON.stringify(fall)}`);
  const low = tumble(wall, [4], 8);
  const flat = tumble(['pleat x=-4'], [9], 12);
  const raised = tumble([], [9], 12, (sim) => buy(sim, 'wall x=-4'));
  check(!low.length && !flat.length && !raised.length, 'Nobody falls from the foot of the wall, from a ridge, or while flat paper rises under it');
  /** Two weak beetles on the wall when it opens: the paper their fall pays, as [reward, ...]. */
  const fallPay = (...ids: string[]) => {
    const sim = createSim({ ...climb, noPay: false, waves: [{ count: 2, hp: 20, speed: 1.4, interval: 0.3, boss: false }] }, { ...withCards(...ids), startPaper: 500 }, 1);
    buy(sim, 'wall x=-4');
    run(sim, 2);
    sim.startWave();
    run(sim, 9);
    sim.toggleFold(0);
    const paid: number[] = [];
    run(sim, 0.1, (events) => events.forEach((e) => void (e.type === 'enemyDied' && paid.push(e.reward))));
    return paid.join();
  };
  check(fallPay() === '14,14' && fallPay('falz-fallhoehe') === '28,28' && fallPay('falz-papierschnitt') === '28,28' && fallPay('falz-fallhoehe', 'falz-papierschnitt') === '42,42',
    `Fallhöhe pays double for whoever fell, Papierschnitt for whoever dies on the crease line (a fall ends there), and the shares add up -> ${fallPay()} | ${fallPay('falz-fallhoehe')} | ${fallPay('falz-papierschnitt')} | ${fallPay('falz-fallhoehe', 'falz-papierschnitt')}`);
  const gone = tumble(wall, [9], 12, (sim) => void sim.removeFold(0));
  check(gone.length === 1 && Math.abs(gone[0].height - fall.height) < 1e-6, 'Taking the wall away drops them too');
  const often = tumble(wall, Array.from({ length: 200 }, (_, i) => 5 + i * 0.2), 60, (sim) => {
    sim.state.folds[0].uses = 0; // as if paper never tired
    sim.toggleFold(0);
  });
  const gaps = often.slice(1).map((f, i) => f.t - often[i].t);
  check(often.length > 1 && gaps.every((g) => g >= 4), `One enemy falls at most every 4 s -> gaps ${gaps.map((g) => g.toFixed(1)).join()}`);
  const tired = tumble(wall, Array.from({ length: 200 }, (_, i) => 5 + i * 0.2), 60);
  check(tired.length <= 2, `Tired paper ends it after two toggles in a wave -> ${tired.length} falls`);
  const refusals = new Set<string>();
  const rebought = tumble(wall, Array.from({ length: 12 }, (_, i) => 7 + i * 5), 70, (sim) => {
    sim.removeFold(0);
    const why = doMove(sim, 'wall x=-4');
    if (why) refusals.add(why);
  });
  check(rebought.length <= 2 && [...refusals].join() === 'tired', `A wall bought again on the same crease is as tired as the old one -> ${rebought.length} falls, then ${[...refusals]}`);
  const rest = createSim(climb, { ...ZERO_BONUSES, startPaper: 500 }, 1);
  const swaps = Array.from({ length: 4 }, () => [doMove(rest, 'wall x=-4'), doMove(rest, 'unfold wall x=-4')]).flat();
  check(swaps.every((r) => r === null), 'Between waves a crease may be bought and unfolded as often as you like');
}

// ---------- every card does what it says ----------
{
  /** What one lone tough beetle has lost after a while, and how far it got. */
  const walk = (l: Level, moves: string[], id: string | null, seconds: number, ink = false) => {
    const b = { ...withCards(...(id ? [id] : [])), startPaper: 500 };
    const sim = createSim({ ...l, waves: [{ count: ink ? 3 : 1, hp: 5000, speed: 1.4, interval: 0.8, boss: false }] }, b, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 3);
    sim.startWave();
    run(sim, seconds);
    const [e] = sim.state.enemies;
    return { hurt: sim.state.enemies.reduce((n, x) => n + x.maxHp - x.hp, 0), dist: e.dist, leg: e.leg, sim };
  };
  const road: Level = { ...behindRidge, roads: [[V(1, -7), V(1, 7)]], roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((row) => `4,${row}`)) };
  const brush = ['ink(2,3)'];
  const worth: Record<string, [string, number, number]> = {};
  const compare = (id: string, what: string, f: (id: string | null) => number) => (worth[id] = [what, f(null), f(id)]);
  compare('tinte-zinnober', 'distance after ink', (id) => -walk(road, brush, id, 9, true).dist);
  compare('tinte-glut', 'damage by ink', (id) => walk(road, brush, id, 9, true).hurt);
  compare('tinte-indigo', 'distance through puddles', (id) => -walk(road, brush, id, 9, true).dist);
  compare('gold-fokus-meister', 'damage ahead', (id) => walk(road, ['watchtower(3,0)'], id, 9).hurt);
  compare('gold-meister-falter', 'damage of two neighbours', (id) => walk(road, ['watchtower(3,3)', 'watchtower(3,4)'], id, 9).hurt);
  const idle = Object.entries(worth).filter(([, [, without, withIt]]) => !(withIt > without));
  check(!idle.length, `Cards that work at once: ${Object.entries(worth).map(([id, [what, a, b]]) => `${id} (${what} ${Math.abs(a).toFixed(1)} -> ${Math.abs(b).toFixed(1)})`).join(', ')}${idle.map(([id]) => `\n       does nothing: ${id}`).join('')}`);

  const chained = (id: string | null) => {
    let jumps = 0;
    const sim = createSim({ ...road, waves: [{ count: 4, hp: 900, speed: 1.4, interval: 0.7, boss: false }] }, { ...withCards(...(id ? [id] : [])), startPaper: 500 }, 1);
    brush.forEach((m) => buy(sim, m));
    sim.startWave();
    run(sim, 10, (events) => void (jumps += events.filter((e) => e.type === 'inkChained').length));
    return jumps;
  };
  const paid = (id: string | null) => {
    const sim = createSim({ ...road, waves: [{ count: 6, hp: 30, speed: 1.4, interval: 0.7, boss: false }] }, { ...withCards(...(id ? [id] : [])), startPaper: 500 }, 1);
    [...brush, 'watchtower(3,4)'].forEach((m) => buy(sim, m));
    sim.startWave();
    let reward = 0;
    run(sim, 12, (events) => events.forEach((e) => void (reward += e.type === 'enemyDied' ? e.reward : 0)));
    return reward;
  };
  check(chained(null) === 0 && chained('tinte-tuerkis') > 0 && paid('tinte-gold') > paid(null) && paid('gold-werkstatt') > paid(null), `Turquoise jumps ${chained('tinte-tuerkis')}x, gold ink pays ${paid(null)} -> ${paid('tinte-gold')}, the workshop ${paid('gold-werkstatt')}`);

  /** Paper for the kills of five weak beetles after these moves, and what the same beetles cost a tower in shots: [paper, total damage taken]. */
  const kills = (l: Level, hp: number, moves: string[], id: string | null) => {
    const sim = createSim({ ...l, noPay: false, waves: [{ count: 5, hp, speed: 1.4, interval: 0.7, boss: false }] }, { ...withCards(...(id ? [id] : [])), startPaper: 500 }, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 3);
    sim.startWave();
    let paper = 0;
    const times: string[] = [];
    run(sim, 30, (events) => events.forEach((e) => {
      if (e.type !== 'enemyDied') return;
      paper += e.reward;
      times.push(sim.state.time.toFixed(2));
    }));
    return { paper, times: times.join(), leaked: 3 - sim.state.lives };
  };
  // Each fold card on the fold it names and on a sheet without it: more paper there, the same paper here, and never a beetle that dies sooner.
  // With 150 health and two mortars the beetles die on the ridge, some of them right on its crease line.
  const foldCards: [string, Level, number, string[], string[]][] = [
    ['falz-scharfe-kante', road, 60, ['wall x=-6', 'watchtower(0,3)', 'watchtower(0,4)'], ['watchtower(3,3)', 'watchtower(3,4)']],
    ['falz-feder-knick', road, 150, ['pleat z=0', 'mortar(3,3)', 'mortar(5,3)'], ['mortar(3,3)', 'mortar(5,3)']],
    ['falz-papierschnitt', road, 150, ['pleat z=0', 'mortar(3,3)', 'mortar(5,3)'], ['mortar(3,3)', 'mortar(5,3)']],
    ['falz-goldweg', backRoad, 60, ['flip x=4'], []],
  ];
  const pays = foldCards.map(([id, l, hp, folded, flat]) => ({ id, on: [kills(l, hp, folded, null), kills(l, hp, folded, id)], off: [kills(l, hp, flat, null), kills(l, hp, flat, id)] }));
  const wrongPay = pays.filter(({ on, off }) => !(on[1].paper > on[0].paper && on[0].paper > 0 && off[1].paper === off[0].paper && on[1].times === on[0].times && off[1].times === off[0].times));
  check(!wrongPay.length, `Fold cards pay paper where their fold is and change no shot: ${pays.map(({ id, on, off }) => `${id} ${on[0].paper} -> ${on[1].paper} (flat ${off[0].paper} -> ${off[1].paper})`).join(', ')}${wrongPay.map(({ id }) => `\n       wrong: ${id}`).join('')}`);
  const campaignCards = UPGRADE_CARDS.filter((c) => !c.freePlay);
  const numbers = campaignCards.flatMap((c) => Object.keys(c.values).filter((k) => !/Paper$|^chain|^goldPaperBonus$/.test(k)).map((k) => `${c.id}.${k}`));
  check(numbers.length === 0, `No campaign card carries a number for damage, range, rate or slowness (only paper, and the turquoise jump) -> ${numbers.join() || 'none'}`);

  const stamped = (id: string | null) => {
    const sim = createSim({ ...backRoad, starterTowers: [], detours: [], waves: [{ count: 1, hp: 500, speed: 1.4, interval: 1, boss: false }] }, { ...withCards(...(id ? [id] : [])), startPaper: 500 }, 1);
    sim.startWave();
    run(sim, 5.5);
    buy(sim, 'flip x=4');
    run(sim, 0.6);
    const [e] = sim.state.enemies;
    return { hurt: Math.round(e.maxHp - e.hp), stun: e.stunTimer };
  };
  const [plain, heavy] = [stamped(null), stamped('falz-karton')];
  check(plain.hurt === 30 && heavy.hurt === 65 && heavy.stun > plain.stun + 0.5, `Heavy card: the stamp hurts ${plain.hurt} -> ${heavy.hurt} and stuns longer`);

  const run1 = createSim(level('sandbox'), ZERO_BONUSES, 1);
  const { gold } = run1.state;
  for (const id of ['gold-laschen', 'gold-werkstatt', 'gold-kintsugi', 'falz-salve']) run1.takeCard(id, withCards('gold-laschen', 'gold-werkstatt', 'gold-kintsugi', 'falz-salve'));
  const laid = run1.state.tabs.length === 2 && run1.state.gold === gold + 75 && run1.state.goldSeals.size === 2;
  buy(run1, 'wall x=-6');
  run(run1, 2);
  run1.startWave();
  run(run1, 8);
  run1.state.towers.forEach((t) => (t.cooldown = 9));
  run1.toggleFold(0);
  check(laid && run1.state.towers.every((t) => t.cooldown === 0), 'Cards dealt in a run: two tabs, 75 paper and two gold tiles at once, and every fold reloads all towers');
}
{
  // Help may make a level easier, never unwinnable.
  const campaignCards = UPGRADE_CARDS.filter((c) => !c.freePlay);
  for (const l of CAMPAIGN) {
    const sets: [string, Bonuses][] = [...campaignCards.map((c): [string, Bonuses] => [c.id, withCards(c.id)]), ...(['indigo', 'red', 'turquoise', 'gold', 'ember'] as const).map((ink): [string, Bonuses] => [`everything, ${ink}`, { ...MAX_BONUSES, ink }])];
    const lost = sets.filter(([, bonuses]) => !playPlan(l, SOLUTIONS[l.id], { bonuses }).won).map(([name]) => name);
    check(!lost.length, `${l.id}: the authored solution still wins with any card and with all of them${lost.map((x) => `\n       loses with ${x}`).join('')}`);
  }
}

// ---------- sheet III: the frog ----------
{
  const pond: Level = {
    id: 'pond', short: '', name: '', goal: '', startGold: 500, lives: 3, lockTowers: false, noPay: true,
    roads: [[V(-7, 1), V(7, 1)]],
    roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((col) => `${col},4`)),
    starterTowers: [],
    waves: [{ count: 1, hp: 1000, speed: 1.5, interval: 1, boss: false, frogCount: 1 }],
  };
  /** One frog on a straight road after these moves: every crouch, take-off and landing with its time and place, and the shots fired while he was in the air. */
  const hop = (moves: string[], seconds = 22) => {
    const sim = createSim(pond, ZERO_BONUSES, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    sim.startWave();
    const seen: { what: string; t: number; dist: number }[] = [];
    let [t, wasUp, shotsInAir, shots, kind] = [0, false, 0, 0, ''];
    run(sim, seconds, (events) => {
      t += STEP;
      const [e] = sim.state.enemies;
      if (!e) return;
      kind = e.kind;
      for (const x of events) {
        if (x.type === 'enemyCrouched') seen.push({ what: 'crouch', t, dist: e.dist });
        if (x.type === 'enemyLeapt') seen.push({ what: 'leap', t, dist: e.dist });
        if (x.type === 'towerFired') e.leap > 0 ? shotsInAir++ : shots++;
      }
      if (wasUp && e.leap <= 0) seen.push({ what: 'land', t, dist: e.dist });
      wasUp = e.leap > 0;
    });
    return { seen, shotsInAir, shots, kind };
  };
  const near = (a: number, b: number, by = 0.05) => Math.abs(a - b) < by;
  const ridge = hop(['pleat x=0']);
  const [crouch, leap, land] = ridge.seen;
  check(ridge.kind === 'frog' && ridge.seen.length === 3 && near(crouch.dist, 5.7) && near(leap.t - crouch.t, 0.45, 0.03) && near(leap.dist, crouch.dist, 0.01) && near(land.t - leap.t, 0.5, 0.03) && near(land.dist - leap.dist, 2.6),
    `A frog crouches 0.45 s before a ridge, then leaps 2.6 along the road in 0.5 s -> ${JSON.stringify(ridge.seen)}`);
  const both = hop(['wall x=4', 'pleat x=-2']);
  check(both.seen.filter((x) => x.what === 'leap').length === 2, `He leaps a wall as well as a ridge -> ${JSON.stringify(both.seen)}`);
  const sim = createSim(pond, ZERO_BONUSES, 1);
  buy(sim, 'pleat x=0');
  run(sim, 2);
  buy(sim, 'open pleat x=0');
  run(sim, 2);
  sim.startWave();
  let leaps = 0;
  run(sim, 12, (events) => (leaps += events.filter((x) => x.type === 'enemyLeapt').length));
  check(leaps === 0, 'An open crease is flat paper to him: no leap');
  const mortar = hop(['pleat x=0', 'mortar(3,3,0)', 'mortar(4,3,0)']);
  const tower = hop(['pleat x=0', 'watchtower(3,3,0)', 'watchtower(4,3,0)']);
  check(mortar.shots > 0 && mortar.shotsInAir === 0 && tower.shotsInAir > 0, `In the air no mortar aims at him, a watchtower does -> mortar ${mortar.shotsInAir} of ${mortar.shots + mortar.shotsInAir}, watchtower ${tower.shotsInAir} of ${tower.shots + tower.shotsInAir}`);
}

// ---------- sheet III: the pinwheel and the snail ----------
{
  const lane: Level = {
    id: 'lane', short: '', name: '', goal: '', startGold: 500, lives: 3, lockTowers: false, noPay: true,
    roads: [[V(-7, 1), V(7, 1)]],
    roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((col) => `${col},4`)),
    starterTowers: [],
    waves: [{ count: 1, hp: 1000, speed: 1.5, interval: 1, boss: false }],
  };
  /** One walker on a straight road (he walks towards +x) after these moves: every gust with its time and how far it moved him along the road, every fall, and whether he got through. */
  const windy = (moves: string[], wave: Partial<Level['waves'][0]> = {}, seconds = 60) => {
    const sim = createSim({ ...lane, waves: [{ ...lane.waves[0], ...wave }] }, ZERO_BONUSES, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    sim.startWave();
    const gusts: { t: number; by: number }[] = [];
    const falls: { height: number; hurt: number }[] = [];
    let [t, dist, hp, grounded] = [0, 0, 0, 0];
    run(sim, seconds, (events) => {
      t += STEP;
      const e = sim.state.enemies.find((x) => x.kind !== 'glider');
      for (const x of events) {
        // Measured on the road, not read from the event: what the gust says it did has to be what happened.
        if (x.type === 'towerGusted' && e && x.shoved.some((m) => m.enemy === e)) gusts.push({ t, by: e.dist - dist });
        if (x.type === 'towerGusted') grounded += x.blown.filter((b) => b.kind === 'glider' && !b.isFlying).length;
        if (x.type === 'enemyFell' && e) falls.push({ height: x.height, hurt: hp - e.hp });
      }
      [dist, hp] = [e?.dist ?? 0, e?.hp ?? 0];
    });
    return { gusts, falls, grounded, leaked: 3 - sim.state.lives };
  };
  const near = (a: number, b: number, by = 0.06) => Math.abs(a - b) < by;
  const moves = (r: ReturnType<typeof windy>) => r.gusts.map((g) => g.by.toFixed(2)).join(' ');
  // The pinwheel stands beside the road on (3,3); quarter turn 3 faces it against the walker, 1 with him, 0 across the road, 2 away from it.
  const head = windy(['pinwheel(3,3,3)'], { speed: 0.5 }, 120);
  const gaps = head.gusts.slice(1).map((g, i) => g.t - head.gusts[i].t);
  check(head.gusts.length > 1 && near(head.gusts[0].by, -1.1) && head.gusts.every((g) => g.by < 0) && gaps.every((g) => g >= 3 - STEP) && head.leaked === 1 && !head.falls.length,
    `A headwind throws a walker 1.1 back along the road, the same one at most every 3 s, and never holds him for good -> ${moves(head)}, closest ${Math.min(...gaps).toFixed(2)} s apart, leaked ${head.leaked}`);
  const high = windy(['kiri(3,3)', 'pinwheel(3,3,3)'], { speed: 0.5 });
  check(near(high.gusts[0]?.by, -1.9), `From a pedestal it throws him 1.9 back -> ${high.gusts[0]?.by.toFixed(2)}`);
  const tail = windy(['pinwheel(3,3,1)'], { speed: 0.5 }, 120);
  check(tail.gusts.length > 0 && tail.gusts.every((g) => near(g.by, 1.1)) && tail.leaked === 1, `A tailwind carries him 1.1 forward: the wind blows the way the pinwheel faces -> ${moves(tail)}`);
  const cross = windy(['pinwheel(3,3,0)'], { speed: 0.5 }, 120);
  check(!cross.gusts.length && cross.leaked === 1, 'A crosswind moves nobody');
  const away = windy(['pinwheel(3,3,2)']);
  check(!away.gusts.length, 'It blows forward only: turned away it does nothing');
  const cliff = windy(['wall x=2', 'pinwheel(5,3,1)']);
  const [fall] = cliff.falls;
  check(!!fall && fall.height > 2.3 && near(fall.hurt, 18 * fall.height, 0.01), `Whoever hangs on a wall in a wind that blows along it falls: 18 per unit of height -> ${JSON.stringify(fall)}`);
  // The same wall with the pinwheel on the flat paper in front of it: he climbs through its cone for seconds and the wind only presses him on.
  const pressed = windy(['wall x=2', 'pinwheel(3,3,1)'], { speed: 0.5 }, 120);
  check(!pressed.falls.length && pressed.gusts.length > 0 && pressed.gusts.every((g) => g.by > 0) && pressed.leaked === 1, `Wind that blows into the wall presses a climber on: no fall, and on the flat paper before it it is a tailwind -> ${pressed.falls.length} falls, moved ${moves(pressed)}`);
  const sky = windy(['pinwheel(5,3,1)', 'pinwheel(5,5,3)', 'pinwheel(6,3,0)'], { gliderCount: 1 }, 20);
  check(sky.grounded > 0, `A gust knocks a glider out of the air -> ${sky.grounded}`);
  // A tailwind over the last tiles carries walkers past the end of the road: each costs its life once.
  const home = windy(['pinwheel(5,3,1)'], { count: 2, speed: 0.5 }, 120);
  check(home.gusts.length > 0 && home.leaked === 2, `Blown past the end of the road a walker costs its life once -> ${home.gusts.length} gusts, leaked ${home.leaked} of 2`);
  /** Free play: pinwheels in every facing, on flat paper, on a wall, on a ridge and beside a shut flap with a gold road, against every kind of walker. */
  const storm = (l: Level, moves: string[]) => {
    const sim = createSim({ ...l, lives: 99, lockTowers: false, allow: undefined, waves: [{ count: 9, hp: 400, speed: 1.6, interval: 0.7, boss: true, frogCount: 2, snailCount: 2, gliderCount: 3 }] }, { ...ZERO_BONUSES, startPaper: 5000 }, 1);
    const refused = moves.filter((m) => doMove(sim, m) !== null);
    run(sim, 2);
    sim.startWave();
    let [broken, gusts] = [0, 0];
    // Long enough for a snail that a pinwheel throws off the wall every 4 s until the falls have killed it.
    run(sim, 400, (events) => {
      gusts += events.filter((x) => x.type === 'towerGusted').length;
      for (const e of sim.state.enemies) if (!Number.isFinite(e.dist + e.hp + e.worldPos.x + e.worldPos.y + e.worldPos.z) || e.dist < 0) broken++;
    });
    return { refused, broken, gusts, left: sim.state.enemies.length };
  };
  const storms = [
    storm(lane, ['wall x=2', 'pleat x=-4', 'pinwheel(1,3,0)', 'pinwheel(3,3,1)', 'pinwheel(1,5,2)', 'pinwheel(3,5,3)', 'pinwheel(5,3,1)', 'pinwheel(5,5,0)', 'pinwheel(6,3,3)', 'pinwheel(7,5,2)']),
    storm(backRoad, ['flip x=4', 'pinwheel(5,2,0)', 'pinwheel(5,5,1)', 'pinwheel(4,2,3)', 'pinwheel(1,2,1)', 'pinwheel(2,5,3)', 'pinwheel(0,2,0)']),
  ];
  check(storms.every((r) => !r.refused.length && !r.broken && r.gusts > 5 && !r.left), `Pinwheels in every facing, on a wall, a ridge and beside a gold road, against frogs, snails, gliders and a boss: no walker is lost or stuck -> ${storms.map((r) => `${r.gusts} gusts, ${r.broken} broken, ${r.left} left${r.refused.length ? `, refused ${r.refused}` : ''}`).join('; ')}`);

  /** A snail and a wall across its road: what the crease does, and when it may be shut again. */
  const soak = (open: boolean) => {
    const sim = createSim({ ...lane, waves: [{ ...lane.waves[0], snailCount: 1 }] }, ZERO_BONUSES, 1);
    buy(sim, 'wall x=-2');
    run(sim, 2);
    if (open) buy(sim, 'open wall x=-2');
    run(sim, 2);
    sim.startWave();
    const seen: { what: string; t: number }[] = [];
    let t = 0;
    let refused = 0;
    let raised = 0;
    run(sim, 30, (events) => {
      t += STEP;
      for (const x of events) if (x.type === 'creaseSoaked' || x.type === 'creaseLimp' || x.type === 'creaseDry') seen.push({ what: x.type, t });
      const limp = seen.find((x) => x.what === 'creaseLimp');
      if (!limp || open || sim.state.folds[0].active) return;
      if (doMove(sim, 'shut wall x=-2') === 'limp') refused = t - limp.t;
      else raised ||= t;
    });
    return { seen, refused, raised, shut: sim.state.folds[0].active };
  };
  const wet = soak(false);
  const [soaked, limp, dried] = wet.seen;
  check(wet.seen.length === 3 && near(limp.t - soaked.t, 1.2, 0.03) && near(wet.refused, SNAIL.limp, 0.05) && wet.shut,
    `A snail soaks the wall it crosses: limp and open after 1.2 s, not to be shut for ${SNAIL.limp} s -> ${JSON.stringify(wet.seen.map((x) => `${x.what} ${x.t.toFixed(2)}`))}, refused for ${wet.refused.toFixed(2)} s`);
  check(dried?.what === 'creaseDry' && wet.raised === dried.t, `The crease says when it is dry, on the very step from which it can be raised again -> dry at ${dried?.t.toFixed(2)}, raised at ${wet.raised.toFixed(2)}`);
  check(!soak(true).seen.length, 'Open paper is not soaked');

  /** One puddle beside the road at (1, 1): whether it spread, whether it ran, and how much longer it lasts. */
  const puddle = (moves: string[], snailCount: number) => {
    const sim = createSim({ ...lane, waves: [{ ...lane.waves[0], snailCount }] }, ZERO_BONUSES, 1);
    moves.forEach((m) => buy(sim, m));
    run(sim, 2);
    sim.startWave();
    let dur = 0;
    const drop = () => {
      spawnInkBlotch(sim.state, 1, 1, 'top', false, 'indigo', null);
      dur = sim.state.inkBlotches[0].dur;
      return sim.state.inkBlotches[0];
    };
    let b = snailCount ? null : drop();
    run(sim, 20, (events) => {
      if (!b && events.some((x) => x.type === 'creaseSoaked')) b = drop();
    });
    return { wide: b?.wide, ran: b?.ran, longer: (b?.dur ?? 0) / dur };
  };
  const blown = puddle(['pinwheel(3,3,1)'], 0);
  check(blown.wide === true && blown.ran === false && blown.longer === 1, `A gust spreads a puddle and does not make it last longer -> ${JSON.stringify(blown)}`);
  const run15 = puddle(['wall x=2'], 1);
  check(run15.wide === true && run15.ran === true && near(run15.longer, 1.5, 0.001), `Ink beside a soaked crease runs: wide, and half again as long -> ${JSON.stringify(run15)}`);
  const dry = puddle([], 0);
  check(dry.wide === false && dry.ran === false, 'On dry paper a puddle stays as it is');
}

// ---------- wet paper and a given ridge ----------
{
  const sim = createSim(level('sichtlinie'), ZERO_BONUSES, 1);
  const paper = sim.state.gold;
  check(doMove(sim, 'watchtower(3,4)') === 'wet' && sim.state.gold === paper, 'No tower on wet paper, and it costs nothing to try');
  check(doMove(sim, 'unfold pleat z=0') === 'given' && sim.state.folds.length === 1 && sim.state.gold === paper, 'The given ridge cannot be sold');
  const opened = doMove(sim, 'open pleat z=0');
  for (let i = 0; i < 2 / STEP; i++) sim.step(STEP);
  check(opened === null && doMove(sim, 'shut pleat z=0') === null, 'The given ridge opens and shuts like any other crease');
}

// ---------- the campaign: timing and wrong offers ----------
{
  for (const [id, wrong] of Object.entries(WRONG_PLANS)) {
    const l = level(id);
    const both = (plan: Solution) => ([1, 2] as const).map((speed) => playPlan(l, plan, { speed }));
    const late = both(SOLUTIONS[id].map((moves) => moves.map((m) => m.replace(/^@([\d.]+)/, (_, t) => `@${+t + 2}`))));
    check(late.every((r) => r.won && !r.refused.length), `${id}: every timed move may come 2 s late -> lives ${late.map((r) => r.lives).join()}`);
    const lucky = wrong.filter((plan) => both(plan).some((r) => r.won || r.refused.length));
    check(lucky.length === 0, `${id}: ${wrong.length} plausible wrong plans lose${lucky.map((p) => `\n       wins or is refused: ${JSON.stringify(p)}`).join('')}`);
    const [a, b] = [1, 2].map(() => JSON.stringify(playPlan(l, SOLUTIONS[id], { seed: 3 })));
    check(a === b, `${id}: deterministic`);
  }
  // No win by stopwatch: the timed step that decides a level wins over a wide span of start times, at both speeds, without a life lost.
  const spans: [string, number, number[], (t: number) => Solution][] = [
    ['nasses-papier', 5, [1.5, 2.5, 3.5, 4.5, 5.5, 6.2, 6.3, 6.5], (t) => [SOLUTIONS['nasses-papier'][0], ['open wall x=-4', `@${t} shut wall x=-4`]]],
    ['falsche-faehrte', 8, [29, 31, 33, 35, 37], (t) => [['flip x=-6'], [`@${t} flip x=4`]]],
  ];
  for (const [id, seconds, times, plan] of spans) {
    const lost = times.filter((t) => ([1, 2] as const).some((speed) => { const r = playPlan(level(id), plan(t), { speed }); return !r.won || r.lives < level(id).lives || r.refused.length > 0; }));
    check(times.at(-1)! - times[0] >= seconds && !lost.length, `${id}: the decisive step wins whenever it starts between ${times[0]} and ${times.at(-1)} s (${seconds} s or more)${lost.length ? ` -> not at ${lost.join()}` : ''}`);
  }
  {
    // The stamp is drawn before it falls: what stampTargets promises for a flip is what shutting it does.
    const sim = createSim(level('rorschach'), ZERO_BONUSES, 1);
    doMove(sim, 'wall z=-4');
    run(sim, 2);
    sim.startWave();
    while (sim.state.waveActive) run(sim, 0.5);
    sim.startWave();
    run(sim, 8);
    const line = creaseLines('flip').find((c) => foldLineKey('flip', c) === 'flip z=4')!;
    const promised = stampTargets(sim.state, line);
    const spots = promised.prints.map((p) => `${p.at.x.toFixed(2)},${p.at.y.toFixed(2)}`);
    doMove(sim, 'flip z=4');
    let stamp: Extract<SimEvent, { type: 'foldStamped' }> | undefined;
    run(sim, 1.5, (events) => void (stamp ??= events.find((e) => e.type === 'foldStamped')));
    const printed = sim.state.inkBlotches.filter((b) => b.isRorschach).map((b) => `${b.x.toFixed(2)},${b.z.toFixed(2)}`);
    check(spots.length > 0 && spots.every((p) => printed.includes(p)) && stamp?.mirrored === printed.length && promised.squashed.length > 0 === (stamp?.squashed ?? 0) > 0,
      `Rorschach: every print lands where it was shown before the flip was shut -> shown ${spots.length} prints and ${promised.squashed.length} walkers, printed ${printed.length}, squashed ${stamp?.squashed}`);
  }
  for (const id of ['klippe', 'grat', 'sichtlinie', 'doppelfalz']) {
    const afterwards = SOLUTIONS[id].map((moves) => moves.map((m) => (m.startsWith('@') ? m : `@3 ${m}`)));
    const r = ([1, 2] as const).map((speed) => playPlan(level(id), afterwards, { speed }));
    check(r.every((x) => x.won && x.lives >= 2 && !x.refused.length), `${id}: whoever starts the wave first and folds 3 s later still wins -> lives ${r.map((x) => x.lives).join()}`);
  }
}

// ---------- the campaign and its seals ----------
{
  const ids = SHEETS.flatMap((s) => s.levels);
  const tidy = ids.join() === LEVELS.slice(0, LEVELS.findIndex((l) => l.isRoguelike)).map((l) => l.id).join() && CAMPAIGN.every((l, i) => l.short === String(i + 1));
  check(tidy, `Every level lies on one sheet, in play order, numbered 1 to ${CAMPAIGN.length}`);
  for (const l of [...CAMPAIGN, level('zwei-tore')]) {
    const r = ([1, 2] as const).map((speed) => playPlan(l, SOLUTIONS[l.id], { speed }));
    const seals = r.map((x) => sealsOf(l, x));
    check(r.every((x) => x.won && x.spent === l.par) && seals.every((s) => s.whole && s.elegant), `${l.id}: the authored solution spends par (${l.par}) and earns all three seals -> spent ${r.map((x) => x.spent).join()}, lives ${r.map((x) => x.lives).join()} of ${l.lives}`);
  }
}
{
  const solved = (p: Progress) => CAMPAIGN.filter((l) => p[l.id]).map((l) => l.short).join('');
  const old = readProgress(null, ['puzzle-1', 'puzzle-2', 'puzzle-5', 'puzzle-5', 'sandbox', 'puzzle-99', 'nonsense']);
  const gaps = readProgress(null, ['puzzle-1', 'rorschach-2', 'hasami']);
  const all = readProgress(null, Array.from({ length: 8 }, (_, i) => `puzzle-${i + 1}`));
  check(solved(old) === '123' && solved(gaps) === '178' && solved(all) === '12345678' && Object.values(all).every((s) => !s.whole && !s.elegant), `Old saves: N old puzzles solve the first N levels, newer ids stay, unknown ones go -> ${[old, gaps, all].map(solved).join(' ')}`);
  const again = readProgress(JSON.stringify(gaps), ['puzzle-1', 'puzzle-2', 'puzzle-3']);
  check(solved(again) === solved(gaps), 'The migration runs once: a new save is never mixed with the old list again');
  const open = (p: Progress) => CAMPAIGN.filter((l) => isOpen(p, l)).map((l) => l.short).join('');
  check(open({}) === '1' && open(old) === '1234' && open(gaps) === '1278' && nextLevel(gaps)?.id === 'grat' && nextLevel(all)?.short === '9' && nextLevel(Object.fromEntries(CAMPAIGN.map((l) => [l.id, { whole: false, elegant: false }]))) === null, `Solved levels and the first unsolved one are open -> ${[{}, old, gaps].map(open).join(' ')}`);
  check(!isFreePlayOpen(old) && !isFreePlayOpen(gaps) && isFreePlayOpen(all), 'Free play opens after sheet II');
  check([null, '', 'null', '[]', '{"klippe":null,"x":{}}', '{oops'].every((s) => solved(readProgress(s, [])) === ''), 'A broken save is an empty one');

  // A save from before "Laternenfest" joined: every other level solved, one seal missing, the ending seen.
  const lantern = level('laternenfest');
  const last = CAMPAIGN[CAMPAIGN.length - 1];
  const before: Progress = Object.fromEntries(CAMPAIGN.filter((l) => l !== lantern).map((l) => [l.id, { whole: true, elegant: l.id !== 'grat' }]));
  const kept = readProgress(JSON.stringify(before), []);
  const sealCount = (p: Progress) => Object.values(p).reduce((n, s) => n + 1 + Number(s.whole) + Number(s.elegant), 0);
  check(JSON.stringify(kept) === JSON.stringify(before) && nextLevel(kept) === lantern && CAMPAIGN.every((l) => isOpen(kept, l)) && isFreePlayOpen(kept), `A save from before a level joined keeps every seal and finds the new level open -> next is ${nextLevel(kept)?.short}, ${sealCount(kept)} seals`);
  check(levelAfter(kept, last) === lantern && levelAfter(kept, level('klippe')) === lantern, 'While a level is unsolved, a win anywhere leads on to it and not to the ending');
  const won = recordWin(kept, lantern, sealsOf(lantern, { lives: lantern.lives, spent: lantern.par! }));
  check(won.fresh.join() === 'solved,whole,elegant' && levelAfter(kept, lantern) === CAMPAIGN[CAMPAIGN.indexOf(lantern) + 1] && levelAfter(kept, last) === null, 'Once it is solved the next level follows, and the ending comes after the last level, as before');
  check(sealCount(kept) === CAMPAIGN.length * 3 - 1, `Three seals per level -> ${sealCount(kept)} of ${CAMPAIGN.length * 3} with one missing`);

  // Saves from before "Kami-Oru" joined, by someone who has seen the ending: 1 to 13 and 15 solved, with and without 14.
  const kami = level('kami-oru');
  const upTo15 = (but: string[]): Progress => Object.fromEntries(CAMPAIGN.filter((l) => l !== kami && !but.includes(l.id)).map((l) => [l.id, { whole: true, elegant: true }]));
  const [gap, full] = [upTo15(['laternenfest']), upTo15([])].map((b) => ({ before: b, now: readProgress(JSON.stringify(b), []) }));
  check(last === kami && [gap, full].every((x) => JSON.stringify(x.now) === JSON.stringify(x.before)) && sealCount(gap.now) === 42 && sealCount(full.now) === 45, `A save from before the last level keeps every seal -> ${sealCount(gap.now)} and ${sealCount(full.now)} of ${CAMPAIGN.length * 3}`);
  check(nextLevel(gap.now) === lantern && isOpen(gap.now, lantern) && !isOpen(gap.now, kami) && levelAfter(gap.now, level('sturmkante')) === lantern, 'With 14 unsolved the map offers 14, and 16 waits behind it');
  recordWin(gap.now, lantern, { whole: true, elegant: true });
  check(nextLevel(gap.now) === kami && levelAfter(gap.now, lantern) === kami && sealCount(gap.now) === 45, 'Once 14 is won the way leads to 16, not to the ending');
  check(nextLevel(full.now) === kami && isOpen(full.now, kami) && levelAfter(full.now, level('sturmkante')) === kami && isFreePlayOpen(full.now), 'With 1 to 15 solved the map offers 16, and a replayed 15 leads on to it and not to the ending');
  recordWin(full.now, kami, sealsOf(kami, { lives: kami.lives, spent: kami.par! }));
  check(nextLevel(full.now) === null && levelAfter(full.now, kami) === null && levelAfter(full.now, level('sturmkante')) === kami && sealCount(full.now) === 48, `The ending plays after 16 is won, and only there -> ${sealCount(full.now)} seals`);

  const p: Progress = {};
  const klippe = level('klippe');
  const pays = [{ lives: 2, spent: 45 }, { lives: 3, spent: 90 }, { lives: 1, spent: 90 }].map((r) => recordWin(p, klippe, sealsOf(klippe, r)));
  check(pays.map((r) => r.gold).join() === '16,8,2' && p.klippe.whole && p.klippe.elegant, `Every seal pays once and the best of each try stays -> ${pays.map((r) => `${r.fresh.join('+') || 'nothing'} ${r.gold}`).join(', ')}`);
}

// ---------- proof points 1 to 9 on every campaign level ----------

const brokenPoints = (l: Level, solution: Solution | undefined, wrong: Solution[] = [], cards?: UpgradeCard[]) => {
  const { failures } = proveLevel(l, solution, wrong, cards);
  return { points: [...new Set(failures.map((f) => f.point))].sort().join(), text: failures.map((f) => `\n       ${f.point}: ${f.text}`).join('') };
};

// What a level still breaks. This list may only shrink: a point that is fixed has to leave it, a new one fails the test.
const KNOWN_FAILURES: Record<string, ProofPoint[]> = {
};
for (const l of [...CAMPAIGN, level('zwei-tore')]) {
  const known = (KNOWN_FAILURES[l.id] ?? []).join();
  const { points, text } = brokenPoints(l, SOLUTIONS[l.id], WRONG_PLANS[l.id]);
  check(points === known, `Proof of ${l.id} -> breaks ${points || 'nothing'}, known ${known || 'nothing'}${points === known ? '' : text}`);
}

// ---------- the proof itself ----------
{
  // Wall first, then the pleat that only the first wave pays for.
  const tiny: Level = {
    id: 'tiny', short: '', name: '', goal: '', startGold: 45, lives: 3, lockTowers: true,
    allow: { folds: ['wall x=-2', 'pleat x=2', 'wall x=4'], kirigami: [] },
    roads: [[V(1, -7), V(1, 7)]],
    roadTiles: new Set([0, 1, 2, 3, 4, 5, 6, 7].map((row) => `4,${row}`)),
    starterTowers: [{ col: 0, row: 2, type: 'mortar' }, { col: 0, row: 5, type: 'mortar' }],
    waves: [
      { count: 4, hp: 56, speed: 1.55, interval: 1, boss: false },
      { count: 12, hp: 200, speed: 2.4, interval: 0.8, boss: false },
    ],
  };
  const solution: Solution = [['wall x=-2'], ['pleat x=2']];
  const [easy, hard] = tiny.waves;
  const near = [...tiny.starterTowers, { col: 3, row: 4, type: 'crane' }];
  const mashed: Solution = [['flip x=4', '@17 open flip x=4']];
  const expected: [string, Level, Solution | undefined, string][] = [
    ['a level that obeys every rule', tiny, solution, ''],
    ['a road tile left out', { ...tiny, roadTiles: new Set(['4,0']) }, solution, '1'],
    ['no solution', tiny, undefined, '2'],
    ['a move there is no paper for', tiny, [['pleat x=2'], []], '2,7'],
    ['a crane beside the road that wins flat', { ...tiny, starterTowers: near, waves: [easy, { ...easy, hp: 60 }] }, solution, '3,4,5,7,8'],
    ['a second fold nobody needs', { ...tiny, waves: [{ ...hard, hp: 60 }], startGold: 110 }, [['wall x=-2', 'pleat x=2']], '4'],
    ['a second wave the first fold can hold', { ...tiny, waves: [easy, { ...hard, hp: 80 }] }, solution, '4,5,7'],
    ['a level won by mashing flip x=4', { ...under, allow: { folds: ['flip x=4', 'flip d=3,3'], kirigami: [] } }, mashed, '6'],
  ];
  for (const [name, l, plan, points] of expected) {
    const got = brokenPoints(l, plan);
    check(got.points === points, `The proof judges ${name} -> breaks ${got.points || 'nothing'}${got.points === points ? '' : `, expected ${points || 'nothing'}${got.text}`}`);
  }
  // The same levels on paper that never tires.
  const { perWave } = FOLD_RULES;
  FOLD_RULES.perWave = Infinity;
  const alone = brokenPoints({ ...under, allow: { folds: ['flip x=4', 'flip d=3,3'], kirigami: [] } }, mashed);
  const onTop = brokenPoints(level('umleitung'), SOLUTIONS.umleitung);
  FOLD_RULES.perWave = perWave;
  check(/6: toggling one fold.*flip d=3,3/.test(alone.text) && onTop.points === '6' && /6: mashing flip x=-6/.test(onTop.text), 'It names a fold that wins by toggling alone, and one that wins by mashing on top of the solution');

  // A mortar beside gate 1 only: the stream through gate 2 is out of its reach, the one through gate 1 is not.
  const oneSide: Level = { ...level('zwei-tore'), starterTowers: [{ col: 2, row: 1, type: 'mortar' }], waves: [{ count: 2, hp: 50, speed: 1, interval: 1, boss: false, also: [{ count: 3, hp: 50, speed: 1, interval: 1, boss: false, road: 1 }] }] };
  const denied = flatDenial(oneSide);
  check(denied.lives === 3 && /out of reach: .*to road 2/.test(denied.text), `Geometry counts every road on its own: only the stream out of reach costs lives -> ${denied.lives}, ${denied.text}`);
}

// ---------- the road bends with the paper over every crease ----------
{
  const H = 0.02;
  const pos = [4.55, 0, -7, 5.45, 0, -7, 5.45, 0, 7, 4.55, 0, 7]; // a road 0.9 wide
  const index = cutAlongGrid(pos, Array(8).fill(0), [[0, 1, 2, 3]]);
  const at = (i: number) => new THREE.Vector3(...pos.slice(index[i] * 3, index[i] * 3 + 3));
  const flat = createSheetGeometry();
  let off = 0;
  for (const type of ['wall', 'pleat', 'flip'] as const)
    for (const progress of [0.5, 1])
      for (const line of creaseLines(type)) {
        const folds = [{ ...line, type, progress }];
        updateFoldFrames(folds);
        const sheet = flat.clone();
        const { position } = sheet.attributes;
        const p = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
          evaluatePointThroughFolds(position.getX(i), 0, position.getZ(i), p, null, null, folds);
          position.setXYZ(i, p.x, p.y, p.z);
        }
        updateNormals(sheet);
        const place = (v: THREE.Vector3) => (pointOnSheet(sheet, v.x, v.z, H, p), p.clone());
        for (let t = 0; t < index.length; t += 3) {
          const tri = [at(t), at(t + 1), at(t + 2)];
          const mean = (list: THREE.Vector3[]) => new THREE.Vector3().add(list[0]).add(list[1]).add(list[2]).divideScalar(3);
          off = Math.max(off, mean(tri.map(place)).distanceTo(place(mean(tri))));
        }
      }
  let area = 0;
  for (let t = 0; t < index.length; t += 3) area += at(t + 1).sub(at(t)).cross(at(t + 2).sub(at(t))).length() / 2;
  check(Math.abs(area - 0.9 * 14) < 1e-6 && off < 1e-5, `The road lies on the paper over every crease, without a gap (off by ${off.toExponential(0)})`);
}

// ---------- the loss screen says what got through and where, nothing else ----------
{
  const line = leakLine([{ kind: 'beetle', way: 'bottom' }, { kind: 'hasami', way: 'top' }, { kind: 'beetle', way: 'bottom' }, { kind: 'glider', way: 'air' }]);
  check(line === '2× Käfer unter dem Blatt, Hasami auf dem Blatt, Papierflieger durch die Luft', `Leaks in one line -> ${line}`);
}

// ---------- paper that is drawn in mid move, bent, has no tear ----------
{
  const line = { px: -2, pz: 0, nx: -1, nz: 0 };
  const across = { px: 0, pz: 3, nx: 0, nz: 1 };
  const moves = { wall: [-0.1, 0.5, 1.04], flip: [-0.1, 0.3, 0.8, 1], pleat: [-0.1, 0.5, 1.04] };
  const STEP_LENGTH = 0.01;
  let jump = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const type of ['wall', 'flip', 'pleat'] as const)
    for (const progress of moves[type])
      for (const curl of [0.05, -0.03])
        // The rules themselves tear a flip whose crease runs up a standing wall, so that order is left out.
        for (const order of [[0], [0, 1], ...(type === 'flip' ? [] : [[1, 0]])]) {
          const folds = order.map((i) => [{ ...line, type, progress, curl }, { ...across, type: 'wall' as const, progress: 0.6, curl: 0.04 }][i]);
          updateFoldFrames(folds);
          for (const z of [-5, 1, 6])
            for (let x = -8; x < 8 - STEP_LENGTH; x += STEP_LENGTH) {
              evaluatePointThroughFolds(x, 0, z, a, null, folds.length, folds);
              evaluatePointThroughFolds(x + STEP_LENGTH, 0, z, b, null, folds.length, folds);
              jump = Math.max(jump, a.distanceTo(b));
            }
        }
  check(jump < 1.5 * STEP_LENGTH, `Bent paper in mid move stays in one piece (longest step ${(jump / STEP_LENGTH).toFixed(2)} of its flat length)`);
}

// ---------- level files: what a loaded level is, and what the door refuses ----------
{
  const SKIP = ['id', 'short', 'custom', 'roadTiles'];
  /** Every data field of a level in plain JSON, keys sorted, so two levels compare field by field. */
  const plain = (v: unknown): unknown =>
    v instanceof THREE.Vector2 ? [v.x, v.y]
    : v instanceof Set ? [...v].sort()
    : Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== undefined && !SKIP.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)]))
    : v;
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((k) => b.has(k));
  const differ: string[] = [];
  for (const l of CAMPAIGN) {
    const parsed = parseLevelFile(JSON.stringify(toLevelFile(l)));
    if (!parsed.ok) { differ.push(`${l.id}: refused, ${parsed.problems.join('; ')}`); continue; }
    const p = parsed.level;
    if (JSON.stringify(plain(p)) !== JSON.stringify(plain(l))) differ.push(`${l.id}: fields differ`);
    if (!same(p.roadTiles, l.roadTiles)) differ.push(`${l.id}: derived roadTiles differ from the authored ones`);
    if (!p.id.startsWith('custom:') || !p.custom) differ.push(`${l.id}: id ${p.id}`);
    const [a, b] = [l, p].map((on) => playPlan(on, SOLUTIONS[l.id]));
    if (a.won !== b.won || a.lives !== b.lives || a.gold !== b.gold || !a.won) differ.push(`${l.id}: solution plays ${JSON.stringify([a.won, a.lives, a.gold])} vs ${JSON.stringify([b.won, b.lives, b.gold])}`);
  }
  check(differ.length === 0, `Level files: all ${CAMPAIGN.length} campaign levels survive file and back, roadTiles derived, solutions play the same${differ.map((d) => `\n       ${d}`).join('')}`);

  const klippe = CAMPAIGN[0];
  const first = parseLevelFile(levelFileText(klippe));
  const again = first.ok && parseLevelFile(levelFileText(first.level));
  const squeezed = parseLevelFile(JSON.stringify(toLevelFile(klippe)));
  check(!!again && again.ok && first.ok && squeezed.ok && again.level.id === first.level.id && squeezed.level.id === first.level.id,
    `Level files: export of a loaded level loads under the same id, whatever the whitespace -> ${first.ok ? first.level.id : 'refused'}`);
  let freePlay = '';
  try {
    toLevelFile(LEVELS.find((l) => l.isRoguelike)!);
  } catch (e) {
    freePlay = (e as Error).message;
  }
  check(freePlay.includes('free play cannot be saved'), `Level files: free play has no file -> ${freePlay}`);
  const zweiTore = LEVELS.find((l) => l.id === 'zwei-tore')!;
  const zt = parseLevelFile(levelFileText(zweiTore));
  const ztAgain = zt.ok && parseLevelFile(levelFileText(zt.level));
  const quietGate = parseLevelFile(levelFileText({ ...zweiTore, waves: [{ ...zweiTore.waves[2], count: 0 }] }));
  check(zt.ok && JSON.stringify(plain(zt.level)) === JSON.stringify(plain(zweiTore)) && same(zt.level.roadTiles, zweiTore.roadTiles) && !!ztAgain && ztAgain.ok && ztAgain.level.id === zt.level.id && quietGate.ok,
    `Level files: zwei-tore, two roads and a wave through both gates, survives file and back under one id; a wave may leave one gate empty -> ${zt.ok ? zt.level.id : zt.problems.join('; ')}`);

  type FileJson = Record<string, any>;
  const wetLevel = CAMPAIGN.find((l) => l.wet?.size)!;
  const detoured = CAMPAIGN.find((l) => l.detours?.length)!;
  const base = (l = klippe) => JSON.parse(JSON.stringify(toLevelFile(l))) as FileJson;
  const road = [...klippe.roadTiles][0].split(',').map(Number);
  const wet = [...wetLevel.wet!][0].split(',').map(Number);
  const refusals: [string, string | ((f: FileJson) => unknown), string, Level?][] = [
    ['not JSON', '{ "format": "crease-level",', 'the file is not JSON'],
    ['too long', JSON.stringify(base()) + ' '.repeat(64 * 1024), 'larger than 64 KB'],
    ['not an object', '[1, 2]', 'not a JSON object'],
    ['wrong format', (f) => (f.format = 'crease-save'), 'format: must be "crease-level"'],
    ['newer version', (f) => (f.version = 2), 'made by a newer CREASE'],
    ['version 0', (f) => (f.version = 0), 'version: must be 1'],
    ['unknown key', (f) => (f.colour = 'red'), 'colour: unknown field'],
    ['unknown wave key', (f) => (f.waves[0].armour = 3), 'waves[0].armour: unknown field'],
    ['an id', (f) => (f.id = 'klippe'), 'id: not allowed'],
    ['isRoguelike', (f) => (f.isRoguelike = true), 'isRoguelike: not allowed'],
    ['advancedRules', (f) => (f.advancedRules = true), 'advancedRules: not allowed'],
    ['hasUnfoldingWings', (f) => (f.hasUnfoldingWings = true), 'hasUnfoldingWings: not allowed'],
    ['control character', (f) => (f.name = 'Kli\u0007ppe'), 'name: must not contain control characters'],
    ['markup in the goal', (f) => (f.goal = 'Halt <b>ihn</b> auf'), 'goal: must not contain control characters, "<" or ">"'],
    ['">" in a hint', (f) => (f.hints[1] = 'a > b'), 'hints[1]: must not contain'],
    ['long name', (f) => (f.name = 'x'.repeat(41)), 'name: must be a text of 1 to 40 characters'],
    ['empty name', (f) => (f.name = '  '), 'name: must be a text of 1 to 40 characters'],
    ['long goal', (f) => (f.goal = 'x'.repeat(301)), 'goal: must be a text of 1 to 300 characters'],
    ['long hint', (f) => (f.hints[0] = 'x'.repeat(401)), 'hints[0]: must be a text of 1 to 400 characters'],
    ['one hint', (f) => (f.hints = ['nur einer']), 'hints: must be a list of 2 to 3 entries'],
    ['four hints', (f) => (f.hints = ['a', 'b', 'c', 'd']), 'hints: must be a list of 2 to 3 entries'],
    ['infinite lives', (f) => (f.lives = '__INF__'), 'lives: must be a whole number from 1 to 20'],
    ['half a life', (f) => (f.lives = 2.5), 'lives: must be a whole number from 1 to 20'],
    ['lives as text', (f) => (f.lives = '3'), 'lives: must be a whole number from 1 to 20'],
    ['too much paper', (f) => (f.startPaper = 2001), 'startPaper: must be a whole number from 0 to 2000'],
    ['21 waves', (f) => (f.waves = Array(21).fill(f.waves[0])), 'waves: must be a list of 1 to 20 entries'],
    ['no waves', (f) => (f.waves = []), 'waves: must be a list of 1 to 20 entries'],
    ['61 enemies', (f) => (f.waves[0].count = 61), 'waves[0].count: must be a whole number from 0 to 60'],
    ['hp 5001', (f) => (f.waves[0].hp = 5001), 'waves[0].hp: must be a number from 1 to 5000'],
    ['speed 0.1', (f) => (f.waves[0].speed = 0.1), 'waves[0].speed: must be a number from 0.2 to 4'],
    ['interval 11', (f) => (f.waves[0].interval = 11), 'waves[0].interval: must be a number from 0.1 to 10'],
    ['chance 1.5', (f) => (f.waves[0].undersideChance = 1.5), 'waves[0].undersideChance: must be a number from 0 to 1'],
    ['missing hp', (f) => delete f.waves[0].hp, 'waves[0].hp: missing'],
    ['an empty wave', (f) => (f.waves[0].count = 0), 'waves[0]: a wave needs at least one enemy'],
    ['more specials than places', (f) => Object.assign(f.waves[0], { count: 3, boss: true, frogCount: 1, snailCount: 2 }), 'waves[0]: the boss, frogs, snails and chewers need 4 places, but count is 3'],
    ['more frogs than enemies', (f) => (f.waves[0].frogCount = f.waves[0].count + 1), 'waves[0].frogCount: more than count'],
    ['unknown tower', (f) => (f.towers[0].type = 'laser'), 'towers[0].type: must be one of'],
    ['unknown tower offered', (f) => (f.offer.towers = ['laser']), 'offer.towers[0]: unknown kind "laser"'],
    ['tower off the board', (f) => (f.towers[0].col = 8), 'towers[0].col: must be a whole number from 0 to 7'],
    ['tower on the road', (f) => ([f.towers[0].col, f.towers[0].row] = road), `towers[0]: stands on the road at tile ${road}`],
    ['tower on wet paper', (f) => f.towers.push({ col: wet[0], row: wet[1], type: 'watchtower' }), `stands on wet paper at tile ${wet}`, wetLevel],
    ['two towers on one tile', (f) => f.towers.push({ ...f.towers[0] }), `towers[${klippe.starterTowers.length}]: a second tower on tile`],
    ['facing 4', (f) => (f.towers[0].facing = 4), 'towers[0].facing: must be a whole number from 0 to 3'],
    ['a road of one point', (f) => (f.road = [f.road[0]]), 'road: must be a list of 2 to 100 entries'],
    ['a road off the sheet', (f) => (f.road[0] = [-9, f.road[0][1]]), 'road[0][0]: must be a number from -8 to 8'],
    ['a slanted road', (f) => (f.road[1] = [f.road[1][0] + 1, f.road[1][1] + 1]), 'runs neither along x nor along z'],
    ['a road that stands still', (f) => f.road.splice(1, 0, f.road[0]), 'road[1]: repeats the point before it'],
    ['a road end that barely enters its tile', (f) => (f.road[0] = [7, -6.05]), 'road[0]: this end barely enters tile 7,0'],
    ['six starter creases', (f) => (f.folds = ['wall x=-6', 'wall x=-4', 'wall x=-2', 'wall x=2', 'wall x=4', 'wall x=6']), 'folds: at most 5 creases'],
    ['two starter creases on one line', (f) => (f.folds = ['wall x=-4', 'pleat x=-4']), 'folds[1]: a second crease on the line of "wall x=-4"'],
    ['a starter flip over the gate', (f) => (f.folds = ['flip z=-6']), 'folds: "flip z=-6" would carry or cover the gate or the lotus'],
    ['a crease the sheet does not have', (f) => (f.offer.folds = ['wall x=3']), 'fold "wall x=3" is not a crease of the sheet'],
    ['a centre diagonal, which one?', (f) => f.offer.folds.push('wall d=0,0'), 'fold "wall d=0,0" could be either centre diagonal'],
    ['a boss kind without a boss', (f) => (f.waves[0].scorpionBoss = true), 'waves[0].scorpionBoss: needs "boss": true'],
    ['two boss kinds', (f) => Object.assign(f.waves[0], { boss: true, hasamiBoss: true, kamioruBoss: true }), 'waves[0]: one boss kind per wave'],
    ['a detour on a wall', (f) => (f.detours[0].fold = 'wall x=4'), 'detour 1 on "wall x=4": not a flip crease of the sheet', detoured],
    ['a slanted detour', (f) => (f.detours[0].road[1] = f.detours[0].road[0].map((v: number) => v - Math.sign(v || 1))), 'detours[0].road[1]: the segment to it runs neither along x nor along z', detoured],
    ['both road and roads', (f) => (f.road = f.roads[0]), 'roads: a file has either "road" or "roads", not both', zweiTore],
    ['roads with one road', (f) => (f.roads = [f.roads[0]]), 'roads: must be a list of 2 to 4 entries', zweiTore],
    ['five roads', (f) => (f.roads = Array(5).fill(f.roads[0])), 'roads: must be a list of 2 to 4 entries', zweiTore],
    ['a slanted second road', (f) => (f.roads[1][0] = [7, 3]), 'roads[1][1]: the segment to it runs neither along x nor along z', zweiTore],
    ['a second road that misses the lotus', (f) => (f.roads[1] = [[7, 3], [-1, 3]]), 'roads[1]: ends at (-1,3), not at the lotus', zweiTore],
    ['a wave through a gate the level lacks', (f) => (f.waves[0].road = 2), 'waves[0].road: 2 is not a road of this level', zweiTore],
    ['a wave through gate 5', (f) => (f.waves[0].road = 4), 'waves[0].road: must be a whole number from 0 to 3', zweiTore],
    ['gliders in a stream', (f) => (f.waves[2].also[0].gliderCount = 2), 'waves[2].also[0].gliderCount: unknown field', zweiTore],
    ['a stream in a stream', (f) => (f.waves[2].also[0].also = []), 'waves[2].also[0].also: unknown field', zweiTore],
    ['an empty also', (f) => (f.waves[2].also = []), 'waves[2].also: must be a list of 1 to 3 entries', zweiTore],
    ['four further streams', (f) => (f.waves[2].also = Array(4).fill(f.waves[2].also[0])), 'waves[2].also: must be a list of 1 to 3 entries', zweiTore],
    ['a stream without hp', (f) => delete f.waves[2].also[0].hp, 'waves[2].also[0].hp: missing', zweiTore],
    ['61 in a stream', (f) => (f.waves[2].also[0].count = 61), 'waves[2].also[0].count: must be a whole number from 0 to 60', zweiTore],
    ['more frogs than a stream has', (f) => (f.waves[2].also[0].frogCount = 7), 'waves[2].also[0].frogCount: more than count (6)', zweiTore],
    ['a stream boss with nobody walking', (f) => Object.assign(f.waves[2].also[0], { count: 0, boss: true }), 'waves[2].also[0]: a boss walks as one of count', zweiTore],
    ['two boss kinds in a stream', (f) => Object.assign(f.waves[2].also[0], { boss: true, scorpionBoss: true, hasamiBoss: true }), 'waves[2].also[0]: one boss kind per wave', zweiTore],
    ['more specials than a stream has places', (f) => Object.assign(f.waves[2].also[0], { count: 2, boss: true, frogCount: 1, snailCount: 1 }), 'waves[2].also[0]: the boss, frogs, snails and chewers need 3 places, but count is 2', zweiTore],
    ['Hasami in a stream', (f) => Object.assign(f.waves[2].also[0], { boss: true, hasamiBoss: true }), 'waves[2].also[0]: Hasami walks only in the first stream', zweiTore],
    ['detours on two roads', (f) => (f.detours = base(detoured).detours), 'detours: not supported yet on a level with several roads', zweiTore],
    ['nobody at either gate', (f) => Object.assign(f.waves[2], { count: 0, also: [{ ...f.waves[2].also[0], count: 0 }] }), 'waves[2]: a wave needs at least one enemy', zweiTore],
    ['a detour that misses the road', (f) => (f.detours[0].road = f.detours[0].road.map(([x, z]: number[]) => [x, z === 8 || z === -8 ? z : z + 2])), 'misses the main road', detoured],
  ];
  for (const [label, edit, expect, on] of refusals) {
    let text = typeof edit === 'string' ? edit : '';
    if (typeof edit !== 'string') {
      const f = base(on);
      edit(f);
      text = JSON.stringify(f).replace('"__INF__"', '1e999');
    }
    const r = parseLevelFile(text);
    check(!r.ok && r.problems.some((p) => p.includes(expect)), `Level file refused: ${label} -> ${r.ok ? 'loaded' : r.problems.join('; ')}`);
  }
  {
    const kinds = (w: Record<string, unknown>) => {
      const sim = createSim({ ...klippe, lives: 99, waves: [{ count: 6, hp: 50, speed: 1.4, interval: 0.3, boss: false, ...w }] }, ZERO_BONUSES, 1);
      sim.startWave();
      const seen: string[] = [];
      run(sim, 8, (events) => {
        for (const e of events) if (e.type === 'enemySpawned') seen.push(e.enemy.kind);
      });
      return seen.filter((k) => k !== 'beetle').sort().join(',');
    };
    const mixed = kinds({ frogCount: 2, snailCount: 2 });
    const bossed = kinds({ count: 2, frogCount: 1, boss: true });
    const sim = createSim({ ...klippe, lives: 99, waves: [{ count: 4, hp: 50, speed: 1.4, interval: 0.3, boss: false, chewerCount: 4, undersideChance: 0.5 }] }, ZERO_BONUSES, 1);
    sim.startWave();
    let sure = 0;
    run(sim, 8, (events) => {
      for (const e of events) if (e.type === 'enemySpawned' && e.enemy.isChewer && !e.enemy.isUnderside) sure++;
    });
    check(sure === 4, `A sure chewer stays a chewer whatever the underside roll -> ${sure} of 4`);
    check(mixed === 'frog,frog,snail,snail' && bossed === 'boss,frog', `Frogs, snails and the boss each get a place of their own in the wave -> ${mixed}; ${bossed}`);
  }
  const bracketed = base();
  bracketed.hints[0] = 'Schau auf [ 3, 1 ] und auf [3,1].';
  const kept = parseLevelFile(JSON.stringify(bracketed));
  const reloaded = kept.ok && parseLevelFile(levelFileText(kept.level));
  check(!!reloaded && reloaded.ok && reloaded.level.hints?.[0] === bracketed.hints[0], `Level files: text that looks like a pair survives export and reload unchanged -> ${reloaded && reloaded.ok ? reloaded.level.hints?.[0] : 'refused'}`);
}
{
  const example = readFileSync('docs/level-format.md', 'utf8').match(/```json\n([\s\S]*?)```/)![1];
  const parsed = parseLevelFile(example);
  const klippe = parseLevelFile(levelFileText(CAMPAIGN[0]));
  check(parsed.ok && klippe.ok && parsed.level.id === klippe.level.id, `Level files: the example in docs/level-format.md loads, and is Die Klippe -> ${parsed.ok ? parsed.level.id : parsed.problems.join('; ')}`);
  const twoRoads = parseLevelFile([...readFileSync('docs/level-format.md', 'utf8').matchAll(/```json\n([\s\S]*?)```/g)][1][1]);
  const zweiTore = parseLevelFile(levelFileText(LEVELS.find((l) => l.id === 'zwei-tore')!));
  check(twoRoads.ok && zweiTore.ok && twoRoads.level.id === zweiTore.level.id, `Level files: the two-road example in docs/level-format.md loads, and is Zwei Tore -> ${twoRoads.ok ? twoRoads.level.id : twoRoads.problems.join('; ')}`);
  const gateOne = JSON.parse(levelFileText(CAMPAIGN[0]));
  gateOne.waves[0].road = 0;
  const named = parseLevelFile(JSON.stringify(gateOne));
  check(named.ok && klippe.ok && named.level.id === klippe.level.id, `Level files: a wave that names gate 1 is the same level, with the same id, as one that leaves it out -> ${named.ok ? named.level.id : named.problems.join('; ')}`);
}

// ---------- the level editor's draft: every edit goes through the level file door ----------
{
  const fresh = tryDraft(templateFile('Neues Blatt', 'Halte die Käfer vom Lotus fern.'));
  check(fresh.ok, `Editor: a new sheet is a valid level -> ${fresh.ok ? fresh.draft.level.id : fresh.problems.join('; ')}`);
  const differ = CAMPAIGN.filter((l) => {
    const d = tryDraft(toLevelFile(l));
    return !d.ok || d.draft.text !== levelFileText(l);
  }).map((l) => l.id);
  check(differ.length === 0, `Editor: all ${CAMPAIGN.length} campaign files open and save unchanged, byte for byte${differ.map((d) => `\n       differs: ${d}`).join('')}`);
  const lost = CAMPAIGN.filter((l) => {
    const renamed = tryDraft(withText(toLevelFile(l), 'name', 'Umbenannt'));
    const back = renamed.ok && tryDraft(withText(renamed.draft.file, 'name', l.name));
    return !back || !back.ok || back.draft.text !== levelFileText(l);
  }).map((l) => l.id);
  check(lost.length === 0, `Editor: an edit and its undoing carry every other field of all ${CAMPAIGN.length} campaign files untouched${lost.map((d) => `\n       changed: ${d}`).join('')}`);

  const at = (col: number, row: number): Tile => ({ col, row });
  const drawn = [at(0, 0), at(0, 4), at(3, 4)].reduce<Tile[]>((points, tile) => stepRoad(points, tile)!, []);
  const slanted = stepRoad(drawn, at(5, 6));
  const back = stepRoad(drawn, at(3, 4));
  check(drawn.length === 3 && slanted === null && back?.length === 2 && back[1].row === 4 && roadTiles(drawn).size === 8,
    `Editor road: straight steps only, the last tile again takes it back -> ${drawn.length} points, slanted ${slanted}, ${roadTiles(drawn).size} tiles`);

  if (!fresh.ok) throw new Error('the template must load');
  const sheet = fresh.draft.file;
  const { file: rerouted, removed } = withRoad(sheet, [at(2, 0), at(2, 7)]);
  const r = tryDraft(rerouted);
  check(r.ok && removed.length === 1 && removed[0].col === 2 && removed[0].row === 3 && r.draft.file.towers.length === 0 && r.draft.level.roadTiles.has('2,5'),
    `Editor road: a new road takes the towers it runs over, and says which -> ${removed.map((tw) => `${tw.type} ${tw.col},${tw.row}`).join(', ')}`);

  const placed = tryDraft(withTower(sheet, at(5, 1), 'mortar'));
  const onRoad = tryDraft(withTower(sheet, at(1, 4), 'mortar'));
  const turned = placed.ok ? tryDraft(turnedTower(placed.draft.file, at(5, 1))) : placed;
  const gone = placed.ok ? tryDraft(withoutTower(placed.draft.file, at(5, 1))) : placed;
  check(placed.ok && towerAt(placed.draft.file, at(5, 1))?.type === 'mortar' && turned.ok && towerAt(turned.draft.file, at(5, 1))?.facing === 1
    && gone.ok && gone.draft.text === fresh.draft.text && !onRoad.ok && onRoad.problems.some((p) => p.includes('stands on the road at tile 1,4')),
    `Editor towers: place, turn and remove, refused on the road -> ${onRoad.ok ? 'placed on the road' : onRoad.problems.join('; ')}`);

  const long = tryDraft(withText(sheet, 'name', 'x'.repeat(41)));
  const named = tryDraft(withText(sheet, 'name', 'Mein Blatt'));
  check(!long.ok && long.problems.some((p) => p.includes('name: must be a text of 1 to 40 characters')) && named.ok && named.draft.level.name === 'Mein Blatt',
    `Editor name: over the cap refused, within it taken -> ${long.ok ? 'taken' : long.problems.join('; ')}`);

  const umleitung = openDraft(levelFileText(CAMPAIGN.find((l) => l.id === 'umleitung')!));
  if (!umleitung.ok) throw new Error('umleitung must load');
  const { file: straight } = withRoad(umleitung.draft.file, [at(0, 7), at(7, 7)]);
  const broken = tryDraft(straight);
  const fixed = tryDraft(withoutDetours(straight));
  check(!broken.ok && broken.problems.some((p) => p.startsWith('detour 1 on')) && fixed.ok && !fixed.draft.file.detours && fixed.draft.file.road?.length === 2,
    `Editor road: a road that breaks a kept detour is refused for the detour, and lands once detours are removed -> ${broken.ok ? 'landed' : broken.problems[0]}`);
}

// ---------- the level editor's roads and streams: several gates, one lotus ----------
{
  const opened = (file: LevelFile) => {
    const d = tryDraft(file);
    if (!d.ok) throw new Error(`the editor test's own edit was refused: ${d.problems.join('; ')}`);
    return d.draft;
  };
  const at = (col: number, row: number): Tile => ({ col, row });
  const sheet = opened(templateFile('Neues Blatt', 'Halte die Käfer vom Lotus fern.'));
  const two = opened(withRoad(sheet.file, [at(4, 0), at(4, 4)], 1).file);
  const three = opened(withRoad(two.file, [at(7, 4), at(4, 4)], 2).file);
  const gated = opened(withWave(withStreamAdded(withWave(three.file, 0, { road: 2 }), 0), 0, { road: 1 }, 1));
  const shifted = opened(withoutRoad(gated.file, 1));
  const back = opened(withoutRoad(withoutStream(shifted.file, 0, 1), 1));
  check(!two.file.road && roadsOf(two.file).length === 2 && two.level.roads[1].at(-1)!.equals(two.level.roads[0].at(-1)!) && touchesLotus(sheet.file, at(4, 4)) && !touchesLotus(sheet.file, at(4, 3))
    && shifted.file.waves[0].road === 1 && shifted.file.waves[0].also?.[0].road === undefined && roadsOf(shifted.file).length === 2 && back.text === sheet.text && !!back.file.road && !back.file.roads,
    `Editor roads: a new road ends at the lotus; removing one moves its streams to gate 1 and the later gates down; one road again is the sheet byte for byte -> ${JSON.stringify(shifted.file.waves[0])}`);

  const lead = opened(withBoss(withWave(sheet.file, 0, { gliderCount: 2 }), 0, 'hasami'));
  const pair = opened(withStreamAdded(lead.file, 0));
  const promoted = opened(withoutStream(pair.file, 0, 0));
  const undone = opened(withoutStream(pair.file, 0, 1));
  const copy = pair.file.waves[0].also?.[0];
  check(!!copy && !copy.boss && !('hasamiBoss' in copy) && !('gliderCount' in copy) && copy.count === 4 && promoted.file.waves[0].gliderCount === 2 && !promoted.file.waves[0].boss && !promoted.file.waves[0].also
    && undone.text === lead.text,
    `Editor streams: a new Zug copies the last without its boss, removing Zug 1 hands the gliders on, adding and removing gives the wave back -> ${JSON.stringify(pair.file.waves[0])}`);
}

// ---------- the level editor's waves, sheet, offer and undo, and its German words for the door's problems ----------
{
  const opened = (file: LevelFile) => {
    const d = tryDraft(file);
    if (!d.ok) throw new Error(`the editor test's own edit was refused: ${d.problems.join('; ')}`);
    return d.draft;
  };
  const german = (problems: string[]) => problems.map(inGerman);
  const sheet = opened(templateFile('Neues Blatt', 'Halte die Käfer vom Lotus fern.'));

  const two = tryDraft(withWaveAdded(sheet.file));
  const one = two.ok ? tryDraft(withoutWave(two.draft.file, 1)) : two;
  const none = tryDraft(withoutWave(sheet.file, 0));
  check(two.ok && two.draft.file.waves.length === 2 && JSON.stringify(two.draft.file.waves[1]) === JSON.stringify(sheet.file.waves[0])
    && one.ok && one.draft.text === sheet.text && !none.ok,
    `Editor waves: a new wave copies the last, removing it gives the sheet back, the last wave cannot go -> ${none.ok ? 'no wave left' : german(none.problems).join('; ')}`);

  const roomy = opened(withWave(sheet.file, 0, { count: 60, gliderCount: 1 })).file;
  const numbers = (Object.entries(WAVE_RULES) as [keyof Wave, NumberRule][]).filter(([, rule]) => rule.kind !== ('bool' as string));
  const wrong = numbers.flatMap(([k, rule]) => {
    const at = (v: number) => tryDraft(withWave(roomy, 0, { [k]: v }));
    const taken = [rule.min, rule.max].filter((v) => !at(v).ok).map((v) => `${k}=${v} refused`);
    const refused = [rule.min - 1, rule.max + 1, ...(rule.kind === 'int' ? [rule.min + 0.5] : [])].flatMap((v) => {
      const r = at(v);
      return r.ok ? [`${k}=${v} taken`] : r.problems.filter((p) => inGerman(p) === p).map((p) => `${k}=${v} not in German: ${p}`);
    });
    return [...taken, ...refused];
  });
  check(numbers.length === 11 && wrong.length === 0,
    `Editor waves: each of the ${numbers.length} numbers of a wave is taken at both ends of its range and refused past them, in German${wrong.map((w) => `\n       ${w}`).join('')}`);

  const kinds = ['scorpionBoss', 'hasamiBoss', 'kamioruBoss'] as const;
  const shapes: string[] = [];
  const bosses: BossChoice[] = ['scorpion', 'hasami', 'none', 'kamioru', 'boss', 'scorpion', 'none'];
  bosses.reduce((file, choice) => {
    const r = tryDraft(withBoss(file, 0, choice));
    if (!r.ok) {
      shapes.push(`${choice} refused: ${r.problems.join('; ')}`);
      return file;
    }
    const w = r.draft.file.waves[0];
    const named = kinds.filter((k) => k in w);
    if (bossOf(w) !== choice || w.boss !== (choice !== 'none') || named.length !== (choice === 'none' || choice === 'boss' ? 0 : 1) || named.some((k) => w[k] !== true)) {
      shapes.push(`${choice} wrote ${JSON.stringify(w)}`);
    }
    return r.draft.file;
  }, sheet.file);
  const lastNone = tryDraft(withBoss(withBoss(sheet.file, 0, 'kamioru'), 0, 'none'));
  check(shapes.length === 0 && lastNone.ok && lastNone.draft.text === sheet.text,
    `Editor waves: the boss select writes "boss" and at most one kind, and a wave without a boss again is the wave it was${shapes.map((s) => `\n       ${s}`).join('')}`);

  const frogs = tryDraft(withWave(sheet.file, 0, { frogCount: 5 }));
  const lone = tryDraft(withBoss(withWave(sheet.file, 0, { count: 0, gliderCount: 2 }), 0, 'boss'));
  check(!frogs.ok && german(frogs.problems).includes('Welle 1, davon Frösche: höchstens so viele wie die Anzahl (4).')
    && !lone.ok && german(lone.problems).some((p) => p.startsWith('Welle 1: Der Boss läuft als einer der Anzahl mit')),
    `Editor waves: more frogs than walk, or a boss with nobody walking, is refused in German -> ${[frogs, lone].flatMap((r) => (r.ok ? ['taken'] : german(r.problems))).join(' | ')}`);

  const paced = opened(withFields(sheet.file, { par: 30, maxTowers: 3, noPay: true, lockTowers: false, startPaper: 120, lives: 9 }));
  const unpaced = opened(withFields(paced.file, { par: undefined, maxTowers: undefined, noPay: undefined, lockTowers: true, startPaper: 0, lives: 5 }));
  const oneHint = tryDraft(withFields(sheet.file, { hints: ['Nur einer'] }));
  const twoHints = tryDraft(withFields(sheet.file, { hints: ['Erst das', 'dann das'] }));
  check(paced.level.par === 30 && paced.level.maxTowers === 3 && paced.level.noPay === true && paced.level.startGold === 120 && unpaced.text === sheet.text
    && !oneHint.ok && german(oneHint.problems).includes('Hinweise: keiner oder zwei bis drei.') && twoHints.ok && twoHints.draft.level.hints?.length === 2,
    `Editor sheet: paper, lives, par and the switches land, empty optional fields leave the file, one hint alone is refused -> ${oneHint.ok ? 'taken' : german(oneHint.problems).join('; ')}`);

  const wall = 'wall x=-4';
  const onlyNone = opened(withOffer(sheet.file, 'folds', []));
  const onlyWall = opened(toggledOffer(onlyNone.file, 'folds', wall));
  const wallOff = opened(toggledOffer(onlyWall.file, 'folds', wall));
  const all = opened(withOffer(wallOff.file, 'folds', null));
  const cut = opened(toggledOffer(withOffer(sheet.file, 'cuts', []), 'cuts', '3,6'));
  const near = nearestCrease('wall', -4.05, 3);
  const centre = ['wall', 'pleat', 'flip'].map((type) => nearestCrease(type as 'wall', 0.4, 0.4)?.key);
  check(JSON.stringify(onlyNone.level.allow) === '{"folds":[]}' && JSON.stringify(onlyWall.level.allow?.folds) === `["${wall}"]` && JSON.stringify(wallOff.level.allow) === '{"folds":[]}'
    && all.text === sheet.text && !all.file.offer && JSON.stringify(cut.file.offer) === '{"cuts":[[3,6]]}' && cut.level.allow?.kirigami?.[0] === '3,6'
    && near?.key === wall && centre.every((k) => k && !k.endsWith('d=0,0')),
    `Editor offer: a click adds or takes exactly its crease or tile, the last one out leaves "only these" with none, "all" brings the sheet back byte for byte -> ${centre.join(', ')}`);

  let history: History = NO_HISTORY;
  const texts = [sheet.text];
  for (const edit of [(f: LevelFile) => withWave(f, 0, { hp: 55 }), (f: LevelFile) => withFields(f, { lives: 9 }), (f: LevelFile) => withOffer(f, 'folds', [wall])]) {
    const next = opened(edit(opened(JSON.parse(texts[texts.length - 1])).file));
    history = committed(history, texts[texts.length - 1]);
    texts.push(next.text);
  }
  const u1 = stepped(history, texts[3], true);
  const u2 = u1 && stepped(u1.history, u1.text, true);
  const r1 = u2 && stepped(u2.history, u2.text, false);
  const edited = r1 && committed(r1.history, r1.text);
  const reopen = [u1, u2, r1].every((s) => s && openDraft(s.text).ok && (openDraft(s.text) as { draft: { text: string } }).draft.text === s.text);
  const capped = Array.from({ length: 150 }, (_, i) => `${i}`).reduce((h, text) => committed(h, text), NO_HISTORY);
  check(u1?.text === texts[2] && u2?.text === texts[1] && r1?.text === texts[2] && reopen && stepped(NO_HISTORY, sheet.text, true) === null
    && edited?.future.length === 0 && stepped(u2!.history, u2!.text, false)?.text === texts[2] && capped.past.length === 100 && capped.past[0] === '50',
    `Editor undo: two steps back and one forward give the texts byte for byte, a new edit drops the redo, the history keeps the last 100`);

  const umleitung = opened(toLevelFile(CAMPAIGN.find((l) => l.id === 'umleitung')!));
  const wetLevel = CAMPAIGN.find((l) => l.wet?.size)!;
  const wetFile = opened(toLevelFile(wetLevel)).file;
  const wetTile = [...wetLevel.wet!].map((k) => k.split(',').map(Number)).find(([col, row]) => !wetFile.towers.some((tw) => tw.col === col && tw.row === row))!;
  const placed = withTower(sheet.file, { col: 5, row: 1 }, 'mortar');
  const twoRoads = withRoad(sheet.file, [{ col: 4, row: 0 }, { col: 4, row: 4 }], 1).file;
  const streamed = withStreamAdded(sheet.file, 0);
  const provoked: [string, LevelFile][] = [
    ['tower on the road', withTower(sheet.file, { col: 1, row: 4 }, 'mortar')],
    ['tower on wet paper', withTower(wetFile, { col: wetTile[0], row: wetTile[1] }, 'mortar')],
    ['a second tower on a tile', withTower(placed, { col: 5, row: 1 }, 'crane')],
    ['a road end grazing a tile', { ...sheet.file, road: [[-6.05, 1], [1, 1]] }],
    ['a road that breaks a detour', withRoad(umleitung.file, [{ col: 0, row: 7 }, { col: 7, row: 7 }]).file],
    ['a detour whose fold is no longer offered', withOffer(umleitung.file, 'folds', [])],
    ['a starter flip over the gate', { ...sheet.file, folds: ['flip x=-6'] }],
    ['a road of 101 points', { ...sheet.file, road: Array.from({ length: 101 }, (_, i) => [i % 2 ? 1 : -7, 1]) }],
    ['no wave', withoutWave(sheet.file, 0)],
    ['21 waves', { ...sheet.file, waves: Array(21).fill(sheet.file.waves[0]) }],
    ['a wave without enemies', withWave(sheet.file, 0, { count: 0 })],
    ['a boss with nobody walking', withBoss(withWave(sheet.file, 0, { count: 0, gliderCount: 1 }), 0, 'scorpion')],
    ['more snails and chewers than walk', withWave(sheet.file, 0, { snailCount: 9, chewerCount: 9 })],
    ['frogs, snails and a boss that do not fit together', withBoss(withWave(sheet.file, 0, { count: 4, frogCount: 2, snailCount: 2 }), 0, 'scorpion')],
    ['wave numbers out of range', withWave(sheet.file, 0, { count: 1.5, hp: 0, speed: 9, interval: Number.NaN, undersideChance: 1.5, gliderCount: -1 })],
    ['sheet numbers out of range', withFields(sheet.file, { startPaper: -1, lives: 0, par: 2001, maxTowers: 65 })],
    ['an empty sheet number', withFields(sheet.file, { lives: Number.NaN })],
    ['one hint', withFields(sheet.file, { hints: ['Nur einer'] })],
    ['texts too long or empty', withFields(withText(sheet.file, 'name', 'x'.repeat(41)), { goal: '', hints: ['a', 'b'.repeat(401)] })],
    ['"<" in a text', withText(sheet.file, 'name', 'Blatt <b>')],
    ['a second road that misses the lotus', withRoad(sheet.file, [{ col: 4, row: 0 }, { col: 4, row: 2 }], 1).file],
    ['two roads on one tile', withRoad(sheet.file, [{ col: 2, row: 0 }, { col: 2, row: 4 }, { col: 4, row: 4 }], 1).file],
    ['a road 1 that moves the lotus', withRoad(twoRoads, [{ col: 0, row: 6 }, { col: 3, row: 6 }], 0).file],
    ['a second road on a level with detours', withRoad(umleitung.file, [{ col: 1, row: 5 }, { col: 2, row: 5 }], 1).file],
    ['Kami-Oru on two roads', withBoss(twoRoads, 0, 'kamioru')],
    ['Hasami in Zug 2', withBoss(streamed, 0, 'hasami', 1)],
    ['Kami-Oru in Zug 2', withBoss(streamed, 0, 'kamioru', 1)],
    ['stream numbers out of range', withWave(streamed, 0, { count: 1.5, hp: 0, speed: 9, interval: Number.NaN, undersideChance: 1.5 }, 1)],
    ['a stream boss with nobody walking', withBoss(withWave(streamed, 0, { count: 0 }, 1), 0, 'scorpion', 1)],
    ['more frogs in a stream than walk', withWave(streamed, 0, { frogCount: 5 }, 1)],
    ['a second road end grazing a tile', { ...twoRoads, roads: [roadsOf(twoRoads)[0], [[1, -6.05], [1, 1]]] }],
  ];
  const untranslated = provoked.flatMap(([what, file]) => {
    const r = tryDraft(file);
    return r.ok ? [`${what}: taken`] : r.problems.filter((p) => inGerman(p) === p).map((p) => `${what}: ${p}`);
  });
  check(untranslated.length === 0,
    `Editor words: every problem of ${provoked.length} kinds the editor can cause is said in German${untranslated.map((u) => `\n       ${u}`).join('')}`);
}

// ---------- every German text in the code has an English one ----------
{
  const english = { ...EN_DATA, ...EN_UI, ...EN_GAME };
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.startsWith('i18n'));
  const texts = [
    ...LEVELS.flatMap((l) => [l.name, l.goal, ...(l.hints ?? [])]),
    ...SHEETS.map((s) => s.name),
    ...UPGRADE_CARDS.flatMap((c) => [c.name, c.desc]), ...Object.values(CARD_TAGS),
    ...SHOP_ITEMS.flatMap((i) => [i.name, i.desc]), ...SHELVES.map(([, title]) => title),
    ...Object.values(SEAL_NAMES), ...Object.values(LEAK_NAMES), ...Object.values(LEAK_WAYS),
    ...Object.values(GUIDES).flat().map((step) => step.text),
  ];
  for (const f of files) for (const m of readFileSync(`src/${f}`, 'utf8').matchAll(/\bt\((?:[^()'"`]*\? )?'((?:[^'\\]|\\.)+)'(?: : '((?:[^'\\]|\\.)+)')?/g)) texts.push(...[m[1], m[2]].filter(Boolean).map((x) => x.replace(/\\'/g, "'")));
  // Texts kept in tables and translated later by key.
  for (const f of ['src/collectionData.ts', 'src/main.ts'])
    for (const m of readFileSync(f, 'utf8').matchAll(/^ +(?:(?:title|desc|note|blurb|tip): )?'([^'\n]* [^'\n]*)',$/gm)) texts.push(m[1]);
  for (const m of readFileSync('index.html', 'utf8').matchAll(/(?:title|aria-label)="([^"]+)"|<(?:button|h[1-3]|p|span|strong|dt)[^>]*>([A-ZÄÖÜ][^<&]*)</g)) texts.push((m[1] ?? m[2]).trim());
  const missing = [...new Set(texts)].filter((x) => !(x in english));
  check(missing.length === 0, `English entries for ${new Set(texts).size} texts${missing.map((m) => `\n       missing: ${m}`).join('')}`);
}

process.exit(failed > 0 ? 1 : 0);
