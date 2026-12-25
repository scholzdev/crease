// Proves a level by playing it: the proof points of docs/studio-pass.md section 4. Only scripts import this file.
import * as THREE from 'three';
import { BOARD_SIZE, GRID_N, INK_KEYS, TILE_SIZE, TOWER_DEFS, pointToSegDist } from '../gameDefs.ts';
import type { InkKey, TowerKey } from '../gameDefs.ts';
import type { FoldType } from '../foldEngine.ts';
import { CAMPAIGN, streamsOf } from '../levels.ts';
import type { Level } from '../levels.ts';
import { UPGRADE_CARDS, cardPool } from '../upgradeCards.ts';
import type { UpgradeCard } from '../upgradeCards.ts';
import { ENEMIES, TOP_Y, gliderLane } from './enemies.ts';
import { MASTERY_THRESHOLDS, TOWER_LEVEL_CONFIG, masteryRangeMult } from './progression.ts';
import { createPath, roadTilesOf, validateLevel } from './route.ts';
import { FOLD_COST, KIRIGAMI_COST, candidateLines, creaseLines, evalFolds, foldLineKey, isTileInBounds, tileKey, tileToCenter } from './rules.ts';
import { STEP, ZERO_BONUSES, createRng, createSim } from './sim.ts';
import type { Sim } from './sim.ts';
import type { Solution } from './solutions.ts';
import { canSee, inLight, prismLight } from './towers.ts';
import type { Bonuses } from './types.ts';

const maxKills = (n: number) => Object.fromEntries(Object.keys(TOWER_DEFS).map((k) => [k, n]));
/** Everything a player can own in the campaign; main.ts leaves the free-play cards out there. */
export const MAX_BONUSES: Bonuses = {
  ...ZERO_BONUSES,
  cards: Object.fromEntries(UPGRADE_CARDS.filter((c) => !c.freePlay).map((c) => [c.id, c.values])),
  masteryKills: maxKills(MASTERY_THRESHOLDS.at(-1)!),
  runKills: maxKills(TOWER_LEVEL_CONFIG.killThresholds.at(-1)!),
  owned: ['big-sheet', 'practiced-hand', 'tough-paper', 'soft-fiber'],
  startPaper: 25,
};

// ---------- moves ----------

const FOLD_MOVE = /^(?:(open|shut|unfold|spam) )?((wall|pleat|flip) \S+)$/;
const SPOT_MOVE = /^(\w+)\((-?\d+),(-?\d+)(?:,([0-3]))?\)$/;
const moveOf = (action: string) => action.replace(/^@[\d.]+ /, '');
const timeOf = (action: string) => +(action.match(/^@([\d.]+) /)?.[1] ?? 0);
const isTimed = (action: string) => action.startsWith('@');
/** What a move acts on: the fold line or the tile. */
const subjectOf = (action: string) => {
  const move = moveOf(action);
  return move.match(FOLD_MOVE)?.[2] ?? move.match(SPOT_MOVE)?.slice(2, 4).join() ?? move;
};

const foldIndex = (sim: Sim, key: string) => sim.state.folds.findIndex((f) => foldLineKey(f.type, f) === key);

/** Makes one move; returns why it was refused, or null. */
export function doMove(sim: Sim, move: string): string | null {
  const reason = (r: { ok: true } | { ok: false; reason: string }) => (r.ok ? null : r.reason);
  const fold = move.match(FOLD_MOVE);
  if (fold) {
    const [, verb, key, type] = fold;
    if (!verb) {
      const line = creaseLines(type as FoldType).find((c) => foldLineKey(type as FoldType, c) === key);
      if (!line) return 'noSuchCrease';
      if (!candidateLines(sim.state, type as FoldType).some((c) => foldLineKey(type as FoldType, c) === key)) return 'notOffered';
      return reason(sim.addFold(line, type as FoldType));
    }
    const i = foldIndex(sim, key);
    if (i === -1) return 'noFold';
    if (verb === 'unfold') return reason(sim.removeFold(i));
    if (verb !== 'spam' && sim.state.folds[i].active === (verb === 'shut')) return `already ${verb}`;
    return reason(sim.toggleFold(i));
  }
  const spot = move.match(SPOT_MOVE);
  if (!spot) return 'unreadable move';
  const [, what, col, row, facing] = spot;
  if (what === 'kiri') return reason(sim.cutKirigami(+col, +row));
  if (what !== 'up' && what !== 'turn') return what in TOWER_DEFS ? reason(sim.placeTower(+col, +row, what as TowerKey, +(facing ?? 0))) : 'unreadable move';
  const tower = sim.state.towers.find((t) => t.col === +col && t.row === +row);
  if (!tower) return 'noTower';
  if (what === 'up') return reason(sim.upgradeTower(tower));
  while (tower.facing !== +(facing ?? 0)) {
    const r = sim.rotateTower(tower);
    if (!r.ok) return r.reason;
  }
  return null;
}

// ---------- playing a plan ----------

/** strokes: a spammed fold is left alone after this many toggles in a wave. */
export type PlayOptions = { bonuses?: Bonuses; speed?: 1 | 2; seed?: number; strokes?: number };

export interface Outcome {
  won: boolean;
  lives: number;
  gold: number;
  spent: number;
  /** Game seconds with a wave running. */
  time: number;
  timedOut: boolean;
  /** Moves that did not happen as written. */
  refused: string[];
  /** The moves that did happen, per wave, with '@' and the real time if the wave was running. */
  made: Solution;
  /** Moves that cost paper, or paid some back (negative price). */
  purchases: { wave: number; move: string; price: number }[];
  /** Paper in hand when the last wave started and never spent after that. */
  idlePaper: number;
}

const MAX_TIME = 600;

export function playPlan(level: Level, plan: Solution, { bonuses = ZERO_BONUSES, speed = 1, seed = 1, strokes = Infinity }: PlayOptions = {}): Outcome {
  const sim = createSim(level, bonuses, seed);
  const s = sim.state;
  const refused: string[] = [];
  const made: Solution = level.waves.map(() => []);
  const purchases: Outcome['purchases'] = [];
  let time = 0;
  let start = 0; // of the running wave
  let idlePaper = 0;

  const step = () => {
    sim.step(STEP);
    sim.drain();
  };
  const spamming = new Map<string, number>(); // the fold and its toggles so far in this wave
  const attempt = (action: string) => {
    const move = moveOf(action);
    const before = s.gold;
    const isSpam = move.startsWith('spam ');
    const why = isSpam ? (foldIndex(sim, subjectOf(move)) === -1 ? 'noFold' : null) : doMove(sim, move);
    if (why) return why;
    if (isSpam) spamming.set(subjectOf(move), 0);
    made[s.waveIndex].push(s.waveActive ? `@${+(time - start).toFixed(1)} ${move}` : move);
    if (s.gold !== before) {
      purchases.push({ wave: s.waveIndex, move, price: before - s.gold });
      idlePaper -= before - s.gold;
    }
    return null;
  };

  for (let wave = 0; wave < level.waves.length && !s.gameOver; wave++) {
    const todo: string[] = [];
    for (const action of plan[wave] ?? []) {
      const wait = action.match(/^wait ([\d.]+)$/);
      if (wait) {
        for (let i = 0; i < +wait[1] / STEP; i++) step();
        continue;
      }
      if (todo.length || isTimed(action)) {
        todo.push(action);
        continue;
      }
      let why = attempt(action);
      for (let i = 0; why === 'cooldown' && i < 600; i++) {
        step();
        why = attempt(action);
      }
      if (why) refused.push(`${action}: ${why}`);
      if (why === 'noPaper') todo.push(action); // the kills of the coming wave may pay for it
      // Let the paper settle, and a new flip stamp, before the wave.
      if (!why && FOLD_MOVE.test(action) && !action.startsWith('spam ')) for (let i = 0; i < 90; i++) step();
    }
    sim.setSpeed(speed);
    idlePaper = s.gold;
    start = time;
    sim.startWave();
    while (s.waveActive && !s.gameOver && time < MAX_TIME) {
      step();
      time += STEP * speed;
      if (!s.waveActive) break; // the wave's own pay comes too late for its moves
      while (todo.length && time - start >= timeOf(todo[0])) {
        const why = attempt(todo[0]);
        if (why === 'noPaper' || why === 'cooldown') break;
        const done = todo.shift()!;
        if (why) refused.push(`${done}: ${why}`);
      }
      for (const [key, n] of spamming) if (n < strokes && sim.toggleFold(foldIndex(sim, key)).ok) spamming.set(key, n + 1);
    }
    refused.push(...todo.map((a) => `${a}: wave ${wave + 1} was over first`));
    spamming.clear();
    if (time >= MAX_TIME) break;
  }
  return {
    won: !s.gameOver && s.waveIndex >= level.waves.length, lives: s.lives, gold: s.gold, spent: s.spent, time: +time.toFixed(4), timedOut: time >= MAX_TIME,
    refused, made, purchases, idlePaper: Math.max(0, idlePaper),
  };
}

// ---------- what the flat sheet says ----------

/** roadTiles is authored next to the roads; a tile missing from it lets towers stand on a road. */
export function roadTileProblems(level: Level) {
  const crossed = new Set(level.roads.flatMap((road) => [...roadTilesOf(road)]));
  const missing = [...crossed].filter((k) => !level.roadTiles.has(k));
  const extra = [...level.roadTiles].filter((k) => !crossed.has(k));
  return missing.length || extra.length ? [`roadTiles do not match the road: missing ${missing.join(' ') || 'none'}; not on it ${extra.join(' ') || 'none'}`] : [];
}

/** Road a chewer may still walk on top after the place where it stops to bite. */
const CHEW_ROOM = 0.5;
const allowedTowers = (level: Level) => (Object.keys(TOWER_DEFS) as TowerKey[]).filter((k) => level.allow?.towers?.includes(k) ?? true);
const cutsOffered = (level: Level, col: number, row: number) => level.allow?.kirigami?.includes(tileKey(col, row)) ?? true;
const hasInk = (level: Level) => level.starterTowers.some((t) => t.type === 'ink') || (!level.lockTowers && allowedTowers(level).includes('ink'));

/** Every tile a tower could stand on, tabs included. */
function freeTiles(level: Level, sim: Sim) {
  const tiles: { col: number; row: number }[] = [];
  for (let col = -1; col <= GRID_N; col++) {
    for (let row = -1; row <= GRID_N; row++) {
      if (isTileInBounds(sim.state, col, row) && !level.roadTiles.has(tileKey(col, row)) && !level.wet?.has(tileKey(col, row)) && !level.starterTowers.some((t) => t.col === col && t.row === row)) tiles.push({ col, row });
    }
  }
  return tiles;
}

/**
 * Lives that must be lost without a new fold and with every bonus, because no tower can hit those enemies at all.
 * Creases the sheet comes with are tried both ways, shut and open: opening one costs nothing.
 */
export function flatDenial(level: Level, seed = 1) {
  const mains = level.roads.map((road) => createPath(road));
  let gliderSeen = false;
  let lane = { site: '', reach: 0, gap: Infinity };
  const hits = mains.map(() => false);
  /** Per road, how far along it the first step lies that some tower can hit. */
  const firstHit = mains.map(() => Infinity);
  /** A lantern the sheet comes with shows a step of the road that a tower reaches: there the side of the paper hides nobody. */
  let litHit = false;
  const reasons = (level.starterFolds?.length ? ['shut', 'open'] : ['flat']).map((state) => {
    const sim = createSim(level, MAX_BONUSES, seed);
    if (state === 'open') {
      sim.state.folds.forEach((_, i) => sim.toggleFold(i));
      for (let i = 0; i < 120; i++) sim.step(STEP);
    }
    const roads = mains.map((main) => Array.from({ length: Math.ceil(main.length / 0.05) + 1 }, (_, i) => {
      const p = main.sample(i * 0.05);
      const at = new THREE.Vector3();
      evalFolds(sim.state, p.x, TOP_Y, p.y, at);
      return at;
    }));
    const sites = [
      ...level.starterTowers.map((t) => ({ ...t, type: t.type as TowerKey })),
      ...(level.lockTowers ? [] : freeTiles(level, sim).flatMap((t) => allowedTowers(level).map((type) => ({ ...t, type })))),
    ].filter(({ type }) => !TOWER_DEFS[type].onFold && TOWER_DEFS[type].damage > 0); // a pinwheel reaches, but wind alone stops nobody
    const lanterns = level.starterTowers.flatMap((t) => {
      const glow = TOWER_DEFS[t.type as TowerKey].glow;
      if (!glow) return [];
      const { x, z } = tileToCenter(t.col, t.row);
      const at = new THREE.Vector3();
      evalFolds(sim.state, x, 0.03, z, at);
      return [{ at, radius: glow.radius }];
    });
    const closest = mains.map(() => ({ site: '', reach: 0, gap: Infinity }));
    for (const { col, row, type } of sites) {
      const { x, z } = tileToCenter(col, row);
      const cut = cutsOffered(level, col, row);
      // 1.2: the front cone sees further.
      const reach = TOWER_DEFS[type].range * masteryRangeMult(MAX_BONUSES.masteryKills, type) * 1.2 * (cut ? 1.55 : 1);
      const gun = { type, col, row, level: level.lockTowers ? 1 : 3, worldPos: new THREE.Vector3(), quat: new THREE.Quaternion() };
      evalFolds(sim.state, x, cut ? 1.18 : 0.03, z, gun.worldPos, gun.quat);
      const inReach = (p: THREE.Vector3) => p.distanceTo(gun.worldPos) <= reach && canSee(sim.state, gun, p);
      // A prism also fires along the light it throws straight ahead, whichever way it is turned.
      const lights = type === 'prism' ? [0, 1, 2, 3].flatMap((facing) => prismLight(sim.state, gun, facing)) : [];
      roads.forEach((road, r) => {
        const gap = Math.min(...road.map((p) => p.distanceTo(gun.worldPos)));
        if (gap - reach < closest[r].gap - closest[r].reach) closest[r] = { site: `${type}(${col},${row})`, reach, gap };
        const first = road.findIndex((p) => inReach(p) || lights.some((beam) => inLight(beam, p.x, p.z)));
        if (first !== -1) firstHit[r] = Math.min(firstHit[r], first * 0.05);
        hits[r] ||= first !== -1;
        litHit ||= road.some((p) => inReach(p) && lanterns.some((l) => l.at.distanceTo(p) <= l.radius));
      });
      if (cut || !TOWER_DEFS[type].groundOnly) {
        const gapToLanes = Math.min(...[0, 1, 2, 3].map((i) => pointToSegDist(x, z, gliderLane(level, i).from, gliderLane(level, i).to)));
        if (gapToLanes - reach < lane.gap - lane.reach) lane = { site: `${type}(${col},${row})`, reach, gap: gapToLanes };
        gliderSeen ||= gapToLanes <= reach;
      }
    }
    const perRoad = closest.map((c, r) => {
      const blind = !hits[r] && c.gap <= c.reach;
      const how = c.site ? `${c.site} reaches ${c.reach.toFixed(2)} of ${c.gap.toFixed(2)} to ${mains.length > 1 ? `road ${r + 1}` : 'the road'}` : 'there is no tower';
      return `${how}${blind ? ', which the ridge hides' : ''}`;
    });
    return `${state === 'flat' ? '' : `ridge ${state}: `}${perRoad.join(', ')}`;
  });
  const gliders = level.waves.some((w) => w.gliderCount);
  const outOfReach = hits.map((hit) => !hit && !(gliders && gliderSeen));
  // Gliders that no tower reaches in the air get through even where the road is in reach: only a wall or a gust takes them down.
  const gusts = [...level.starterTowers.map((t) => t.type as TowerKey), ...(level.lockTowers ? [] : allowedTowers(level))].some((type) => TOWER_DEFS[type].gust);
  const flyersFree = !gliderSeen && !gusts;
  // Vellum sees through the sheet, and turquoise ink from a hit on top soaks through it. So does the light of a lantern: one that
  // stands where a tower reaches the road, or one the player may stand anywhere.
  const lanternFree = !level.lockTowers && allowedTowers(level).some((type) => TOWER_DEFS[type].glow);
  const sideHolds = !(!level.lockTowers && level.hasUnfoldingWings) && !(hasInk(level) && level.waves.flatMap(streamsOf).some((st) => st.undersideChance !== 1)) && !litHit && !lanternFree;
  let lives = 0;
  let dive = { at: Infinity, reach: Infinity };
  for (const w of level.waves) {
    for (const st of streamsOf(w)) {
      const r = st.road ?? 0;
      const below = sideHolds && st.undersideChance === 1;
      const boss = st.boss ? ENEMIES[st.scorpionBoss ? 'scorpion' : st.hasamiBoss ? 'hasami' : 'boss'].lives : 0;
      // Chewers that all bite through before the first step a tower reaches are below from there to the lotus. They stand still while they bite.
      const hole = st.chewAt === undefined ? Infinity : st.chewAt * mains[r].length + CHEW_ROOM;
      if (!outOfReach[r] && !below && sideHolds && hole < firstHit[r] && st.chewerCount) {
        lives += st.chewerCount;
        if (hole - CHEW_ROOM < dive.at) dive = { at: hole - CHEW_ROOM, reach: firstHit[r] };
      }
      if (outOfReach[r] || below) lives += st.count - (st.boss ? 1 : 0);
      if (outOfReach[r] || (below && !st.scorpionBoss && !st.hasamiBoss)) lives += boss;
    }
    if (outOfReach.every(Boolean) || flyersFree) lives += w.gliderCount ?? 0;
  }
  const reachText = reasons.join('; ');
  const inTheAir = `the gliders fly out of reach: ${lane.site ? `${lane.site} reaches ${lane.reach.toFixed(2)} of ${lane.gap.toFixed(2)} to their lanes` : 'no tower shoots into the air'}`;
  const under = dive.at < Infinity ? `: the chewers bite through ${dive.at.toFixed(1)} along the road, and no tower reaches it before ${dive.reach.toFixed(1)}` : '';
  return { lives, text: outOfReach.some(Boolean) ? `out of reach: ${reachText}` : gliders && flyersFree ? inTheAir : lives ? `on the other side of the paper${under}` : reachText };
}

// ---------- the search ----------

const random = (seed: number) => {
  const rng = createRng(seed);
  return { chance: (p: number) => rng() < p, pick: <T>(list: T[]): T => list[Math.floor(rng() * list.length)] };
};
const RANDOM_PLANS = 200;
const MAX_PAIRS = 400;
const RESTS = [0, 1.5, 3, 4.5, 6];
/** A player pauses between waves, and ink dries meanwhile. */
const PAUSES = [0, 3, 12];
/** The stamp's own 6 s cooldown makes the beat of a toggled flip matter, so rest for this long before each wave. */
const rested = (plan: Solution, seconds: number): Solution =>
  plan.map((moves) => [...moves.filter((m) => !m.startsWith('spam ')), `wait ${seconds}`, ...moves.filter((m) => m.startsWith('spam '))]);

/** Towers on the tiles that see the most road, best first, each faced along it. */
function greedyPlans(level: Level, sim: Sim): Solution[] {
  if (level.lockTowers) return [];
  const mains = level.roads.map((road) => createPath(road));
  const view = (col: number, row: number, type: TowerKey) => {
    const { x, z } = tileToCenter(col, row);
    const seen = [0, 0, 0, 0];
    for (const main of mains) {
      for (let d = 0; d <= main.length; d += 0.5) {
        const p = main.sample(d);
        const off = Math.hypot(p.x - x, p.y - z);
        [[0, 1], [1, 0], [0, -1], [-1, 0]].forEach(([fx, fz], i) => {
          const inCone = (p.x - x) * fx + (p.y - z) * fz >= off * 0.56;
          if (off <= TOWER_DEFS[type].range * (inCone ? 1.2 : 1)) seen[i] += inCone ? 1.35 : 1;
        });
      }
    }
    const score = Math.max(...seen);
    return { score, facing: seen.indexOf(score) };
  };
  const turns = level.starterTowers.map((t) => `turn(${t.col},${t.row},${view(t.col, t.row, t.type as TowerKey).facing})`);
  const everyWave = (moves: string[]) => level.waves.map(() => moves);
  const plans = [everyWave(turns)];
  for (const type of allowedTowers(level)) {
    const best = freeTiles(level, sim).map((t) => ({ ...t, ...view(t.col, t.row, type) })).sort((a, b) => b.score - a.score).slice(0, 12);
    const place = best.map((t) => `${type}(${t.col},${t.row},${t.facing})`);
    plans.push(everyWave([...turns, ...place]));
    // The third time round both upgrades are refused as maxLevel, which costs nothing.
    plans.push(everyWave([...turns, ...place.flatMap((p, i) => [p, `up(${best[i].col},${best[i].row})`, `up(${best[i].col},${best[i].row})`])]));
  }
  return plans;
}

/** Random moves before and during each wave. What the paper in hand cannot pay for waits, so every plan is within budget. */
function randomPlan(level: Level, sim: Sim, folds: string[], cuts: string[], seed: number, waves = level.waves.length): Solution {
  const { chance, pick } = random(seed);
  const tiles = level.lockTowers ? [] : freeTiles(level, sim);
  const towers = level.starterTowers.map((t) => `${t.col},${t.row}`);
  const bought = folds.length ? [...(level.starterFolds ?? [])] : [];
  const isOpen = new Set<string>();
  return Array.from({ length: waves }, () => {
    const moves = towers.filter(() => chance(0.4)).map((t) => `turn(${t},${pick([0, 1, 2, 3])})`);
    for (let n = pick([0, 1, 2, 3, 4]); n > 0; n--) {
      const at = chance(0.4) ? `@${pick([2, 4, 6, 9, 12, 16])} ` : '';
      const kinds = [...(folds.length ? ['fold'] : []), ...(bought.length ? ['toggle'] : []), ...(cuts.length ? ['cut'] : []), ...(tiles.length ? ['tower', 'tower', 'up'] : [])];
      if (!kinds.length) break;
      const kind = pick(kinds);
      if (kind === 'fold') {
        const key = pick(folds);
        bought.push(key);
        moves.push(at + key);
      } else if (kind === 'toggle') {
        const key = pick(bought);
        moves.push(`${at}${isOpen.has(key) ? 'shut' : 'open'} ${key}`);
        if (!isOpen.delete(key)) isOpen.add(key);
      } else if (kind === 'cut') moves.push(at + pick(cuts));
      else if (kind === 'tower' || !towers.length) {
        const { col, row } = pick(tiles);
        towers.push(`${col},${row}`);
        moves.push(`${at}${pick(allowedTowers(level))}(${col},${row},${pick([0, 1, 2, 3])})`);
      } else moves.push(`${at}up(${pick(towers)})`);
    }
    return [...moves.filter((m) => !isTimed(m)), ...moves.filter(isTimed).sort((a, b) => timeOf(a) - timeOf(b))];
  });
}

// ---------- the proof ----------

export type ProofPoint = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export interface Proof {
  failures: { point: ProofPoint; text: string }[];
  /** True but allowed: other folds that win, paper left over, the reason behind point 8. */
  notes: string[];
  jobs: number;
}

const show = (plan: Solution) => plan.map((moves, i) => (moves.length ? `${plan.length > 1 ? `W${i + 1} ` : ''}${moves.join(', ')}` : '')).filter(Boolean).join(' | ') || 'nothing';

/** Every card the campaign can have dealt before this level: after each solved level one from the pool of that moment (winLevel in main.ts looks at that level and the next). */
export function cardsBefore(level: Level): UpgradeCard[] {
  const sheets = CAMPAIGN.slice(0, CAMPAIGN.indexOf(level) + 1);
  return sheets.length < 2 ? [] : cardPool(() => false, { freePlay: false, ink: sheets.some(hasInk), goldRoad: sheets.some((l) => !!l.detours?.length) });
}

/** `wrong`: plans that must lose (WRONG_PLANS). `cards`: what the player may hold, for point 9. */
export function proveLevel(level: Level, solution: Solution | undefined, wrong: Solution[] = [], cards: UpgradeCard[] = cardsBefore(level)): Proof {
  const proof: Proof = { failures: [], notes: [], jobs: 0 };
  const fail = (point: ProofPoint, text: string) => void proof.failures.push({ point, text });

  const problems = validateLevel(level);
  [...problems, ...roadTileProblems(level)].forEach((p) => fail(1, p));
  if (problems.length) return proof;
  if (!solution) {
    fail(2, 'no authored solution in src/sim/solutions.ts');
    return proof;
  }

  // Where chance decides who walks below, who chews or where the tabs lie, one seed proves nothing.
  const isRandom = level.hasUnfoldingWings || level.waves.flatMap(streamsOf).some((w) => w.chewerChance || ((w.undersideChance ?? 0) > 0 && w.undersideChance! < 1));
  const seeds = isRandom ? [1, 2, 3, 4, 5] : [1];
  const run = (plan: Solution, opts: PlayOptions = {}) => {
    proof.jobs++;
    return playPlan(level, plan, opts);
  };
  /** How a plan that must lose got through, with the moves it really made, or null. */
  const survives = (plan: Solution, bonuses = ZERO_BONUSES, on = seeds) => {
    for (const seed of on) {
      const r = run(plan, { bonuses, seed });
      if (r.won || r.timedOut) return { made: r.made, how: r.won ? `${r.lives} lives left` : `still running after ${MAX_TIME} s` };
    }
    return null;
  };

  // 2: the solution
  const results = PAUSES.flatMap((pause) => seeds.flatMap((seed) => ([1, 2] as const).map((speed) => ({ pause, seed, speed, ...run(rested(solution, pause), { seed, speed }) }))));
  for (const r of results) {
    const where = `${r.speed}x${r.pause ? ` after a pause of ${r.pause} s` : ''}${seeds.length > 1 ? `, seed ${r.seed}` : ''}`;
    if (r.refused.length) fail(2, `${where}: ${r.refused.join('; ')}`);
    if (!r.won) fail(2, `the solution loses at ${where}${r.timedOut ? ' (timed out)' : ''}`);
    else if (r.lives < 2) fail(2, `the solution wins at ${where} with ${r.lives} of ${level.lives} lives, none to spare`);
  }

  const bigPurse = { ...ZERO_BONUSES, startPaper: 1e4 };
  const probe = createSim(level, bigPurse, 1);
  const folds = (['wall', 'pleat', 'flip'] as FoldType[])
    .flatMap((type) => candidateLines(probe.state, type).map((c) => foldLineKey(type, c)))
    .filter((key) => doMove(createSim(level, bigPurse, 1), key) === null);
  const cuts = [...level.starterTowers, ...(level.lockTowers ? [] : freeTiles(level, probe))].filter((t) => cutsOffered(level, t.col, t.row)).map((t) => `kiri(${t.col},${t.row})`);
  const maxEnvs = (hasInk(level) ? INK_KEYS : (['indigo'] as InkKey[])).map((ink) => ({ ...MAX_BONUSES, ink }));
  const played = new Set<string>();
  /** Plays every distinct plan once, on rotating seeds; returns the ones that did not lose. */
  const search = (plans: Solution[], bonuses: Bonuses) =>
    plans.flatMap((plan, i) => {
      const id = `${bonuses === ZERO_BONUSES ? 'zero' : bonuses.ink} ${JSON.stringify(plan.filter((w, k) => w.length || plan.slice(k).some((x) => x.length)))}`;
      if (played.has(id)) return [];
      played.add(id);
      const win = survives(plan, bonuses, [seeds[i % seeds.length]]);
      return win ? [{ ...win, text: `${show(win.made)} (${win.how})` }] : [];
    });
  const list = (wins: { text: string }[]) => {
    const texts = [...new Set(wins.map((w) => w.text))].sort((a, b) => a.length - b.length);
    return `${texts.slice(0, 5).join('; ')}${texts.length > 5 ? `; and ${texts.length - 5} more` : ''}`;
  };
  const randomPlans = (allFolds: string[], offset: number, waves?: number) =>
    Array.from({ length: RANDOM_PLANS }, (_, i) => randomPlan(level, probe, allFolds, cuts, offset + i, waves));

  // 3: no fold, every bonus
  const given = level.starterFolds ?? [];
  const opened = given.map((key) => `open ${key}`);
  const flat = [[], ...greedyPlans(level, probe)].flatMap((plan) => (given.length ? [plan, [[...opened, ...(plan[0] ?? [])], ...plan.slice(1)]] : [plan]));
  const flatRandom = randomPlans([], 1000);
  const flatWins = maxEnvs.flatMap((env, i) => search([...flat, ...flatRandom.filter((_, k) => k % maxEnvs.length === i)], env));
  if (flatWins.length) fail(3, `wins without a fold under maximum bonuses: ${list(flatWins)}`);

  // 4: every fold and cut of the solution is needed
  const actions = solution.flat();
  const papers = [...new Set(actions.filter((a) => /^(wall|pleat|flip|kiri)/.test(moveOf(a))).map(subjectOf))];
  if (papers.length > 1) {
    for (const paper of papers) {
      const without = solution.map((moves) => moves.filter((a) => subjectOf(a) !== paper));
      const win = RESTS.map((s) => survives(rested(without, s))).find((w) => w !== null);
      if (win) fail(4, `the solution wins without ${moveOf(actions.find((a) => subjectOf(a) === paper)!)} too: ${show(win.made)} (${win.how})`);
    }
  }

  // 5: nobody wins by acting once and watching the rest
  const papersOffered = [...folds, ...cuts, ...opened];
  const single = papersOffered.map((p): Solution => [[p]]);
  /** Turning a tower is free even where towers are locked, and the front cone hits harder and further. */
  const faced = (plan: Solution): Solution[] => [plan, ...(level.starterTowers.length ? [1, 2, 3] : []).map((f) => [[...level.starterTowers.map((t) => `turn(${t.col},${t.row},${f})`), ...plan[0]], ...plan.slice(1)])];
  const price = (p: string) => (p.startsWith('open') ? 0 : p.startsWith('kiri') ? KIRIGAMI_COST : FOLD_COST[p.split(' ')[0] as FoldType]);
  const pairsFor = (budget: number) => {
    const all = papersOffered.flatMap((a) => papersOffered.filter((b) => b !== a && price(a) + price(b) <= budget).map((b): Solution => [[a, b]]));
    const { pick } = random(7);
    if (all.length <= MAX_PAIRS) return all;
    proof.notes.push(`pairs on ${budget} paper: ${MAX_PAIRS} random ones of ${all.length}`);
    return Array.from({ length: MAX_PAIRS }, () => pick(all));
  };
  const openings = search([...(level.waves.length > 1 ? [...single.flatMap(faced), ...randomPlans(folds, 3000, 1)] : single), ...pairsFor(level.startGold)], ZERO_BONUSES);
  if (level.waves.length > 1) {
    const cutDown = [...faced(solution.slice(0, 1)), [solution[0].filter((a) => !isTimed(a))]];
    const win = cutDown.map((plan) => survives(plan)).find((w) => w !== null);
    if (win) fail(5, `the solution's first wave alone wins: ${show(win.made)} (${win.how})`);
    const late = search(level.waves.slice(1).flatMap((_, k) => papersOffered.map((p) => [...Array.from({ length: k + 1 }, (): string[] => []), [p]])), ZERO_BONUSES);
    const moments = ({ made }: { made: Solution }) => new Set(made.flatMap((moves, i) => moves.filter((m) => !moveOf(m).startsWith('turn')).map((m) => (isTimed(m) ? `${i} ${timeOf(m)}` : i)))).size;
    const lazy = [...openings, ...late].filter((w) => moments(w) < 2);
    const early = openings.filter((w) => moments(w) > 1);
    if (lazy.length) fail(5, `acting once and watching the rest wins: ${list(lazy)}`);
    if (early.length) proof.notes.push(`also won with every move in wave 1: ${list(early)}`);
  } else if (openings.length) proof.notes.push(`without bonuses these win too: ${list(openings)}`);

  // 6: no fold wins by toggling alone
  const spamWins = (bonuses: Bonuses, rests: number[]) =>
    [...folds, ...given].flatMap((key) => {
      const plan = level.waves.map((_, i) => [...(i || given.includes(key) ? [] : [key]), `spam ${key}`]);
      return search(rests.map((s) => rested(plan, s)), bonuses).slice(0, 1).map((w) => ({ ...w, key, text: `${key} (${w.how})` }));
    });
  for (const { key, text } of spamWins(ZERO_BONUSES, RESTS)) {
    if (actions.some((a) => moveOf(a) === `spam ${key}`)) continue;
    const isGoodLeftShut = survives([given.includes(key) ? [] : [key]]);
    if (isGoodLeftShut) proof.notes.push(`toggling ${text} wins, but so does leaving it shut`);
    else fail(6, `toggling one fold as fast as allowed wins: ${text}`);
  }
  // Nor on top of the solution's other moves. A start is luck, not mashing, if it also wins when it stops after as many toggles as the solution makes.
  for (const key of papers.filter((p) => folds.includes(p) && !actions.some((a) => moveOf(a) === `spam ${p}`))) {
    const w = solution.findIndex((moves) => moves.some((a) => moveOf(a) === key));
    const strokes = solution[w].filter((a) => /^(open|shut) /.test(moveOf(a)) && subjectOf(a) === key).length;
    const mash = (first: string[]) =>
      solution.map((moves, i) => [...(i === w ? first : i > w ? [`spam ${key}`] : []), ...moves.filter((a) => subjectOf(a) !== key)].sort((a, b) => (isTimed(a) ? timeOf(a) : -1) - (isTimed(b) ? timeOf(b) : -1)));
    const judge = (plan: Solution, speed: 1 | 2) => {
      const r = run(plan, { speed });
      return { late: r.refused.some((x) => x.includes(key) && x.endsWith('was over first')), win: r.won, mashed: r.won && !run(plan, { speed, strokes }).won };
    };
    const atOnce = ([1, 2] as const).flatMap((speed) => RESTS.flatMap((s) => [[`wait ${s}`, `@0 ${key}`, `@0 spam ${key}`], [key, `wait ${s}`, `spam ${key}`]].map((first) => ({ first, ...judge(mash(first), speed) })))).find((r) => r.mashed);
    if (atOnce) fail(6, `mashing ${key} from the start of wave ${w + 1} wins: ${atOnce.first.join(', ')}`);
    const shares = ([1, 2] as const).map((speed) => {
      const starts = [(t: number) => [`@${t} ${key}`, `@${t} spam ${key}`], (t: number) => [`@${t} ${key}`, `@${t + 3.8} spam ${key}`], (t: number) => [key, `@${t} spam ${key}`]].flatMap((first) => {
        const tried = [];
        for (let t = 0.25; t < 60; t += 0.5) {
          const r = judge(mash(first(t)), speed);
          if (r.late) break; // the wave was over before it began
          tried.push(r);
        }
        return tried;
      });
      const share = (n: number) => `${Math.round((100 * n) / starts.length)} %`;
      return `${speed}x ${share(starts.filter((r) => r.mashed).length)} by mashing, ${share(starts.filter((r) => r.win).length)} with lucky first strokes, of ${starts.length}`;
    });
    proof.notes.push(`mashing ${key} wins from this share of start moments: ${shares.join('; ')}`);
  }

  // 7: paper that is paid out buys something the solution needs
  const [first] = results;
  if (level.lockTowers && level.waves.length > 1 && !level.noPay) {
    let spent = 0;
    const paidOut = first.purchases.filter((p) => (spent += p.price) > level.startGold && p.price > 0);
    const needed = paidOut.filter(({ wave, move }) => {
      const at = solution[wave].findIndex((a) => moveOf(a) === move);
      return !survives(solution.map((moves, w) => moves.filter((a, i) => w < wave || (w === wave && i < at) || subjectOf(a) !== subjectOf(move))));
    });
    if (!needed.length) fail(7, `${first.idlePaper} paper in hand for the last wave and ${paidOut.length ? `${paidOut.map((p) => p.move).join(', ')} is not needed` : 'nothing it has to buy'}`);
    else proof.notes.push(`earned paper buys ${needed.map((p) => `${p.move} in wave ${p.wave + 1}`).join(', ')}; ${first.idlePaper} is never spent`);
  }

  // 8: geometry
  const denial = flatDenial(level);
  const flatText = `on the flat sheet no tower can stop enemies worth ${denial.lives} lives, ${level.lives} lose the level (${denial.text})`;
  if (denial.lives < level.lives) fail(8, flatText);
  else proof.notes.push(flatText);

  // 9: cards do not solve it. With every card in hand at once, flat still loses, every wrong plan still loses, and the solution keeps every life.
  if (cards.length) {
    // The brush has the colour of the ink card taken last, so every ink card's colour is tried, and indigo only without any.
    const inks = hasInk(level) ? cards.flatMap((c) => (c.inkColor ? [c.inkColor as InkKey] : [])) : [];
    for (const ink of inks.length ? inks : (['indigo'] as InkKey[])) {
      const bonuses: Bonuses = { ...ZERO_BONUSES, ink, cards: Object.fromEntries(cards.map((c) => [c.id, c.values])) };
      const hand = `with all ${cards.length} cards${inks.length ? ` and ${ink} ink` : ''}`;
      for (const speed of [1, 2] as const) {
        for (const plan of [[], ...(given.length ? [[opened]] : []), ...wrong]) {
          const win = seeds.map((seed) => run(plan, { bonuses, seed, speed })).find((r) => r.won || r.timedOut);
          if (win) fail(9, `${hand} at ${speed}x ${plan.some((moves) => moves.length) ? 'a wrong plan' : 'the flat sheet'} wins: ${show(win.made)} (${win.lives} lives left)`);
        }
        // A move the cards made needless ("the wave was over first") is no failure.
        const lost = seeds.map((seed) => run(solution, { bonuses, seed, speed })).find((r) => !r.won || r.lives < level.lives);
        if (lost) fail(9, `${hand} at ${speed}x the solution ${lost.won ? `keeps only ${lost.lives} of ${level.lives} lives` : 'loses'}`);
      }
    }
  }

  // Allowed, but worth knowing.
  const lucky = search(randomPlans(folds, 5000), ZERO_BONUSES);
  proof.notes.push(`${lucky.length} of ${RANDOM_PLANS} random plans with folds win without bonuses${lucky.length ? `, like ${lucky[0].text}` : ''}`);
  const rich = search([...single, ...pairsFor(level.startGold + MAX_BONUSES.startPaper)], maxEnvs[0]);
  if (rich.length) proof.notes.push(`under maximum bonuses these win: ${list(rich)}`);
  const richSpam = spamWins(maxEnvs[0], [0]);
  if (richSpam.length) proof.notes.push(`under maximum bonuses toggling wins with ${list(richSpam)}`);
  return proof;
}
