// Enemy table, spawning, damage and movement along the folded road.
import * as THREE from 'three';
import { INK_KEYS, INK_TYPES, pointToSegDist } from '../gameDefs.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../foldEngine.ts';
import type { FoldInput } from '../foldEngine.ts';
import type { Level, Wave, WaveStream } from '../levels.ts';
import { bendsOf, crossings } from './route.ts';
import type { RouteDetour } from './route.ts';
import { INK_RADIUS, card, evalFolds, flapDepth, foldLineKey, hasCard, isShut, onFlap, surfaceOf } from './rules.ts';
import type { EnemyKind, Side, SimEnemy, SimFold, SimState, SimTower } from './types.ts';

/** hp and speed are multiples of the wave's numbers; lives is what a leak costs. */
export const ENEMIES: Record<EnemyKind, { hp: number; speed: number; reward: number; lives: number; boss: boolean }> = {
  beetle: { hp: 1, speed: 1, reward: 14, lives: 1, boss: false },
  boss: { hp: 3.4, speed: 0.72, reward: 45, lives: 3, boss: true },
  scorpion: { hp: 4.8, speed: 0.64, reward: 65, lives: 4, boss: true },
  hasami: { hp: 9, speed: 0.45, reward: 65, lives: 4, boss: true },
  kamioru: { hp: 6, speed: 0.6, reward: 80, lives: 5, boss: true },
  glider: { hp: 0.85, speed: 1.15, reward: 14, lives: 1, boss: false },
  frog: { hp: 1, speed: 0.55, reward: 14, lives: 1, boss: false },
  snail: { hp: 3, speed: 0.45, reward: 28, lives: 2, boss: false },
};

/** Before an active wall or pleat on his road he crouches, then leaps `leap` along the road in `air` seconds, the crease in the middle. */
export const FROG = { crouch: 0.45, air: 0.5, leap: 2.6, height: 1.1 };

/** A crease it crosses goes limp `soak` s later and stays limp for `limp` s; its trail is the last `trail` of its road. */
export const SNAIL = { soak: 1.2, limp: 6, trail: 3, inkRun: 1.5 };

/** Every `every` s he picks a target and cuts it `tell` s later, unless he loses `breakAt` of his health first. */
export const HASAMI = { every: 9, tell: 2.6, breakAt: 0.12, stun: 1.5, missStun: 0.8, tileSleep: 6 };

/**
 * He stops at every bend of the main road, stands there for `tell` s and breaks open the crease nearest to him.
 * Each time his health falls to one of `sheds`, a skin comes off as `skin` gliders. A skin is thin: it has `skinHp` of a glider's health,
 * less than flying into a wall costs, so a wall tears it.
 */
export const KAMIORU = { tell: 3, sheds: [0.66, 0.33], skin: 3, skinHp: 0.7 };

/** Falling off a raised wall: from which height, damage per unit of it, seconds stunned, and how often one enemy can fall. */
export const FALL = { minHeight: 0.8, damage: 18, stun: 0.7, every: 4 };

/** Height of a walker over the flat sheet; on top it stands on the 0.065 road ribbon. */
export const TOP_Y = 0.075;
export const UNDER_Y = -0.045;
/** On a detour it stands on the gold ribbon, which is glued to the underside. */
export const DETOUR_Y = -0.058;

/** The face of the flat sheet an enemy walks on. */
export const faceOf = (e: SimEnemy): Side => (e.leg !== 'main' || e.isUnderside ? 'bottom' : 'top');
export const footY = (e: SimEnemy) => (e.leg !== 'main' ? DETOUR_Y : e.isUnderside ? UNDER_Y : TOP_Y);
/** Off the paper: a glider, or the frog in mid leap. Ground-only towers, stamps and gusts miss it. */
export const inAir = (e: SimEnemy) => e.isFlying || e.leap > 0;
/** How high the frog is over the paper right now. */
export const leapHeight = (e: SimEnemy) => (e.leap > 0 ? Math.sin(Math.PI * (1 - e.leap / FROG.air)) * FROG.height : 0);

const _evalPos = new THREE.Vector3();
const _up = new THREE.Vector3();
const _evalQuat = new THREE.Quaternion();

function newEnemy(s: SimState, kind: EnemyKind, hp: number, baseSpeed: number, fields: Partial<SimEnemy>): SimEnemy {
  return {
    id: s.nextId++, kind, road: 0, leg: 'main', dist: 0, hp, maxHp: hp, baseSpeed,
    isFlying: false, isUnderside: false, isChewer: false, hasChewed: false, chewAtDist: 0, chewTimer: 0,
    currentSide: 'top', covered: false, lit: false, stunTimer: 0, fellAt: -Infinity, blownAt: -Infinity, blownTo: null, crouch: 0, leap: 0, slowTimer: 0, slowMult: 1,
    worldPos: new THREE.Vector3(), dead: false,
    stuckTimer: 0, glidePos: new THREE.Vector3(), glideGoal: new THREE.Vector3(),
    inkVuln: 1, inkGold: 1, burnTimer: 0, burnDps: 0, paperBonus: 1, speedMult: 1, repelledWalls: new Set(), cutTimer: HASAMI.every, tell: null, seals: 0, skins: 0,
    ...fields,
  };
}

export type Place = 'boss' | 'frog' | 'snail' | 'chewer' | null;
/**
 * Who walks at each place in the row of a wave's `count`: the boss at its end (or first), then frogs, snails and sure chewers,
 * each kind spread evenly, the middle one of every count / n. A taken place gives way to the nearest free one; a kind with no
 * free place left loses the rest, which the level file refuses. The wave slip counts from this row too, so it cannot promise more.
 */
export function lineup(wave: WaveStream): Place[] {
  const row: Place[] = Array(wave.count).fill(null);
  if (wave.boss && wave.count) row[wave.bossFirst ? 0 : wave.count - 1] = 'boss';
  const kinds = [['frog', wave.frogCount], ['snail', wave.snailCount], ['chewer', wave.chewerCount]] as const;
  for (const [kind, n = 0] of kinds) {
    for (let j = 0; j < n; j++) {
      const ideal = Math.floor(((j + 0.5) * wave.count) / n);
      for (let d = 0; d < wave.count; d++) {
        const free = [ideal + d, ideal - d].find((i) => i >= 0 && i < wave.count && row[i] === null);
        if (free === undefined) continue;
        row[free] = kind;
        break;
      }
    }
  }
  return row;
}

/** The walker at place `at` of the stream's lineup. */
export function spawnEnemy(s: SimState, wave: WaveStream, at: number, isBoss: boolean) {
  const isScorpion = isBoss && !!wave.scorpionBoss;
  const isHasami = isBoss && !!wave.hasamiBoss;
  const isKamioru = isBoss && !!wave.kamioruBoss;
  const underRoll = !isScorpion && !isHasami && !isKamioru && s.rng() < (wave.undersideChance || 0);
  const isChewer = !underRoll && !isBoss && s.rng() < (wave.chewerChance || 0);
  const place = lineup(wave)[at];
  const road = wave.road ?? 0;
  // A sure chewer is one for certain: the underside roll does not take it. The rolls themselves stay, or every later one would move.
  const isUnderside = underRoll && place !== 'chewer';
  const special = isBoss ? null : place === 'frog' || place === 'snail' ? place : null;
  const kind: EnemyKind = isScorpion ? 'scorpion' : isHasami ? 'hasami' : isKamioru ? 'kamioru' : isBoss ? 'boss' : (special ?? 'beetle');
  const k = ENEMIES[kind];
  const e = newEnemy(s, kind, wave.hp * k.hp, wave.speed * k.speed, {
    road,
    isUnderside: isUnderside && !special,
    isChewer: (isChewer || (!isUnderside && !isBoss && place === 'chewer')) && !special,
    chewAtDist: s.routes[road].main.length * (wave.chewAt ?? 0.36 + s.rng() * 0.2),
    currentSide: isUnderside && !special ? 'bottom' : 'top',
  });
  s.enemies.push(e);
  s.events.push({ type: 'enemySpawned', enemy: e });
}

/** How high a glider flies over the flat sheet, give or take 0.1. */
export const GLIDE_Y = 1.48;
const FAR_EDGE = [0, 1, 2, 3].map((i) => new THREE.Vector2(-4.2 + i * 2.4, -6.1));

/** The straight line the glider of this slot flies, over road and folds alike: from where it takes off to just before the lotus. */
export function gliderLane(level: Level, slot: number) {
  const starts = level.gliderFrom ?? FAR_EDGE;
  const end = level.roads[0][level.roads[0].length - 1];
  return { from: starts[slot % starts.length], to: new THREE.Vector2(end.x, end.y - 0.3) };
}

export function spawnGlider(s: SimState, wave: Wave, slotIdx: number) {
  const { from, to } = gliderLane(s.level, slotIdx);
  const startPos = new THREE.Vector3(from.x, 1.55, from.y);
  const k = ENEMIES.glider;
  const e = newEnemy(s, 'glider', Math.round(wave.hp * k.hp), wave.speed * k.speed, {
    isFlying: true,
    glidePos: startPos.clone(),
    glideGoal: new THREE.Vector3(to.x, 1.35, to.y),
    worldPos: startPos.clone(),
  });
  s.enemies.push(e);
  s.events.push({ type: 'enemySpawned', enemy: e });
  return e;
}

/** Kami-Oru's skins come off by health, each as gliders on the level's next lanes. A blow that fells him takes the skins he still wore with it. */
function shedSkins(s: SimState, e: SimEnemy) {
  const wave = s.level.waves[s.waveIndex];
  while (wave && e.skins < KAMIORU.sheds.length && e.hp <= e.maxHp * KAMIORU.sheds[e.skins]) {
    const gliders = Array.from({ length: KAMIORU.skin }, (_, i) => spawnGlider(s, wave, e.skins * KAMIORU.skin + i));
    for (const g of gliders) g.hp = Math.round(g.maxHp * KAMIORU.skinHp);
    e.skins++;
    s.events.push({ type: 'bossShed', enemy: e, gliders });
  }
}

export function damageEnemy(s: SimState, e: SimEnemy, amount: number, source: SimTower | null = null) {
  if (e.dead) return;
  e.hp -= amount * e.inkVuln;
  if (e.kind === 'kamioru') shedSkins(s, e);
  if (e.hp > 0) return;
  e.dead = true;
  if (source) {
    source.kills++;
    s.masteryKills[source.type] = (s.masteryKills[source.type] ?? 0) + 1;
    s.runKills[source.type] = (s.runKills[source.type] ?? 0) + 1;
  }
  const reward = s.level.noPay ? 0 : Math.round(ENEMIES[e.kind].reward * card(s, 'gold-werkstatt', 'rewardMult', 1) * e.inkGold * e.paperBonus * foldPay(s, e, source));
  s.gold += reward;
  s.events.push({ type: 'enemyDied', enemy: e, killer: source, reward });
}

/** The fold cards: more paper for a kill that folded paper had a part in. The shares of every card that applies add up. */
function foldPay(s: SimState, e: SimEnemy, killer: SimTower | null) {
  const at = s.routes[e.road].sample(e.leg, e.dist);
  const off = (f: SimFold) => Math.abs((at.x - f.px) * f.nx + (at.y - f.pz) * f.nz);
  const folded = s.folds.filter((f) => f.progress >= 0.5);
  let share = 0;
  if (killer?.wallBoost) share += card(s, 'falz-scharfe-kante', 'wallPaper', 0);
  if (folded.some((f) => f.type === 'pleat' && off(f) < 1.6)) share += card(s, 'falz-feder-knick', 'ridgePaper', 0);
  if (e.leg !== 'main') share += card(s, 'falz-goldweg', 'goldRoadPaper', 0);
  if (e.fellAt > -Infinity) share += card(s, 'falz-fallhoehe', 'fallPaper', 0);
  if (!e.isFlying && folded.some((f) => off(f) < 0.55)) share += card(s, 'falz-papierschnitt', 'creasePaper', 0);
  return 1 + share;
}

// Ink cards: extra effects on every enemy an ink hit damages.
export function applyInkCardEffects(s: SimState, e: SimEnemy) {
  if (e.dead) return;
  const slow = card(s, 'tinte-zinnober', 'inkSlowFactor', 1);
  if (slow < 1) {
    e.slowMult = e.slowTimer > 0 ? Math.min(e.slowMult, slow) : slow;
    e.slowTimer = Math.max(e.slowTimer, 2);
  }
  if (hasCard(s, 'tinte-glut')) {
    e.burnDps = card(s, 'tinte-glut', 'burnDps', 0);
    e.burnTimer = card(s, 'tinte-glut', 'burnDuration', 0);
  }
  if (hasCard(s, 'tinte-gold')) e.paperBonus = 1 + card(s, 'tinte-gold', 'goldPaperBonus', 0);
}

function loseLives(s: SimState, e: SimEnemy, n: number) {
  s.lives = Math.max(0, s.lives - n);
  s.events.push({ type: 'enemyLeaked', enemy: e, livesLost: n });
  if (s.lives <= 0 && !s.gameOver) {
    s.gameOver = true;
    s.events.push({ type: 'gameLost' });
  }
}

const endsOn = (folds: FoldInput[], a: THREE.Vector2, b: THREE.Vector2) => {
  const wA = new THREE.Vector3();
  const wB = new THREE.Vector3();
  evaluatePointThroughFolds(a.x, 0, a.y, wA, null, null, folds);
  evaluatePointThroughFolds(b.x, 0, b.y, wB, null, null, folds);
  return [new THREE.Vector2(wA.x, wA.z), new THREE.Vector2(wB.x, wB.z)] as const;
};
/** Where the two ends of a crease lie on the folded sheet, seen from above. */
export const creaseEnds = (s: SimState, a: THREE.Vector2, b: THREE.Vector2) => endsOn(s.folds, a, b);

export type Crease = Pick<SimFold, 'type' | 'px' | 'pz' | 'nx' | 'nz' | 'a' | 'b'>;
/** The crease nearest to a place on the folded sheet, standing or lying, that is not `broken`. Ties go to the older one. */
function nearestCrease<F extends Crease>(folds: (F & FoldInput)[], broken: Set<string>, x: number, z: number) {
  let best: F | null = null;
  let off = Infinity;
  for (const f of folds) {
    if (broken.has(foldLineKey(f.type, f))) continue;
    const d = pointToSegDist(x, z, ...endsOn(folds, f.a, f.b));
    if (d < off) [best, off] = [f, d];
  }
  return best;
}

/** A copy of the sheet with every fold come to rest and `inHand` raised on it: it can be asked and folded further without touching the game. */
function sheetAtRest(s: SimState, inHand: Crease | null) {
  const sheet = [...s.folds, ...(inHand ? [{ ...inHand, active: true }] : [])].map((fold) => ({ fold: fold as Crease, type: fold.type, px: fold.px, pz: fold.pz, nx: fold.nx, nz: fold.nz, a: fold.a, b: fold.b, active: fold.active, progress: fold.active ? 1 : 0 }));
  updateFoldFrames(sheet);
  return sheet;
}

/** The crease Kami-Oru breaks from where he stands: the nearest one he has not broken yet. */
export const crackTarget = (s: SimState, e: SimEnemy) => nearestCrease(s.folds, s.cracked, e.worldPos.x, e.worldPos.z);

/**
 * What he does at each bend from number `done` on once every fold has come to rest: where he stands, the crease he breaks, the point
 * of it nearest to him, whether it stands and whether it holds. `inHand` is a crease the player is about to buy, counted as raised.
 * A crease he breaks lies flat for the bends after it. The view draws this before he comes; at the bend he picks by the same rule (crackTarget, braceOf).
 */
export function sealPlan(s: SimState, done = 0, inHand: Crease | null = null) {
  const broken = new Set(s.cracked);
  const sheet = sheetAtRest(s, inHand);
  // Kami-Oru walks only on a level with one road (validateLevel).
  const { main } = s.routes[0];
  return bendsOf(main).slice(done).map((dist) => {
    const flat = main.sample(dist);
    const at = new THREE.Vector3();
    evaluatePointThroughFolds(flat.x, TOP_Y, flat.y, at, null, null, sheet);
    const pick = nearestCrease(sheet, broken, at.x, at.z);
    if (!pick) return { at, fold: null, to: null, stood: false, holds: false };
    const [a, b] = endsOn(sheet, pick.a, pick.b);
    const to = a.clone().lerp(b, THREE.MathUtils.clamp(new THREE.Vector2(at.x, at.z).sub(a).dot(b.clone().sub(a)) / a.distanceToSquared(b), 0, 1));
    const stood = pick.active;
    const holds = !!braceOf(sheet, pick);
    if (!holds) {
      broken.add(foldLineKey(pick.type, pick));
      pick.active = false;
      pick.progress = 0;
      updateFoldFrames(sheet);
    }
    return { at, fold: pick.fold, to, stood, holds };
  });
}

/** The wall that braces this one: both stand, across each other. A wall that stands alone, a ridge and a flap have none. */
export const braceOf = <F extends Pick<SimFold, 'type' | 'active' | 'progress' | 'nx' | 'nz'>>(folds: F[], f: F) =>
  (f.type === 'wall' && f.active && f.progress >= 0.7 && folds.find((o) => o !== f && o.type === 'wall' && o.active && o.progress > 0.7 && Math.abs(f.nx * o.nx + f.nz * o.nz) < 0.35)) || null;

/** A glider out of the air, from a wall or a gust: it drops onto the nearest point of any road and walks on along that road. */
export function groundGlider(s: SimState, e: SimEnemy) {
  e.isFlying = false;
  e.stuckTimer = 0;
  const spots = s.routes.map((r) => r.main.nearest(e.worldPos.x, e.worldPos.z));
  e.road = spots.reduce((best, spot, i) => (spot.off < spots[best].off ? i : best), 0);
  e.dist = spots[e.road].dist;
  e.stunTimer = 0.9;
}

function updateGlider(s: SimState, e: SimEnemy, i: number, dt: number) {
  if (e.stuckTimer > 0) {
    e.stuckTimer -= dt;
    if (e.stuckTimer <= 0) groundGlider(s, e);
    return;
  }
  const toGoal = new THREE.Vector3().subVectors(e.glideGoal, e.glidePos);
  if (toGoal.length() < 0.45) {
    // Not marked dead, unlike a walker: a shot still in flight can kill it and pay out.
    s.enemies.splice(i, 1);
    loseLives(s, e, ENEMIES.glider.lives);
    return;
  }
  toGoal.normalize();
  e.glidePos.addScaledVector(toGoal, e.baseSpeed * dt);
  e.glidePos.y = GLIDE_Y + Math.sin(s.time * 5 + e.id) * 0.1;
  e.worldPos.copy(e.glidePos);

  if (!s.paused && wallInTheAir(s, e.glidePos.x, e.glidePos.z)) {
    e.stuckTimer = 1.25;
    s.events.push({ type: 'gliderCrashed', enemy: e });
    damageEnemy(s, e, Math.round(e.maxHp * 0.72));
  }
}

/** The raised wall a glider flies into at this place: its crease is right there, and its paper stands as high as a glider flies. */
export const wallInTheAir = (s: SimState, x: number, z: number) => wallAt<SimFold>(s.folds, x, z);
function wallAt<F extends Crease & FoldInput>(folds: F[], x: number, z: number) {
  return folds.find((f) => {
    if (f.type !== 'wall' || f.progress < 0.65) return false;
    const [a, b] = endsOn(folds, f.a, f.b);
    if (pointToSegDist(x, z, a, b) >= 0.72) return false;
    const along = THREE.MathUtils.clamp(((x - a.x) * (b.x - a.x) + (z - a.y) * (b.y - a.y)) / (a.distanceToSquared(b) || 1), 0, 1);
    return flapDepth(f, f.a.x + (f.b.x - f.a.x) * along, f.a.y + (f.b.y - f.a.y) * along) >= GLIDE_Y;
  }) ?? null;
}

/**
 * How far along its lane (0 to 1) the glider of this slot gets before a raised wall stops it. The view draws the lane that far.
 * `inHand` is a crease the player is about to buy, counted as raised.
 */
export function laneReach(s: SimState, slot: number, inHand: Crease | null = null) {
  const folds: (Crease & FoldInput)[] = inHand ? sheetAtRest(s, inHand) : s.folds;
  const { from, to } = gliderLane(s.level, slot);
  const steps = Math.ceil(from.distanceTo(to) / 0.1);
  for (let i = 0; i <= steps; i++) if (wallAt(folds, from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)) return i / steps;
  return 1;
}

/** Position, live side and cover of a walker, from its place on the road and the folds. */
export function standOnPaper(s: SimState, e: SimEnemy) {
  const at = s.routes[e.road].sample(e.leg, e.dist);
  const face = faceOf(e);
  evalFolds(s, at.x, footY(e), at.y, e.worldPos, _evalQuat);
  e.worldPos.y += leapHeight(e);
  e.covered = surfaceOf(s, at.x, at.y, face) === 'covered';
  _up.set(0, face === 'bottom' ? -1 : 1, 0).applyQuaternion(_evalQuat);
  // A vertical face (raised wall) is neither side, so the beetle keeps the face it walks on.
  e.currentSide = Math.abs(_up.y) > 0.15 ? (_up.y > 0 ? 'top' : 'bottom') : face;
}

const isOpenWay = (s: SimState, d: RouteDetour) => s.folds.some((f) => isShut(f) && foldLineKey('flip', f) === d.fold);

/** Walks `step` further: onto a detour whose flap is shut when it reaches the junction, and back onto the main road at its end. */
function walk(s: SimState, e: SimEnemy, step: number) {
  const { detours } = s.routes[e.road];
  const before = e.dist;
  e.dist += step;
  if (e.leg !== 'main') {
    const { path, to } = detours[e.leg];
    if (e.dist < path.length) return;
    e.dist += to - path.length;
    e.leg = 'main';
  } else if (!e.isUnderside && e.kind !== 'glider') {
    const way = detours.findIndex((d) => before < d.from && e.dist >= d.from && isOpenWay(s, d));
    if (way === -1) return;
    e.dist -= detours[way].from;
    e.leg = way;
  }
}

/** A tailwind carries it `step` on along its road, as if it had walked there. */
export function carry(s: SimState, e: SimEnemy, step: number) {
  const before = e.dist;
  walk(s, e, step);
  if (e.kind === 'snail') soakCreases(s, e, before);
  standOnPaper(s, e);
}

/** Opening a shut flip drops whoever walks on its back to the top side: detour walkers keep their fraction of the covered road. */
export function shakeOff(s: SimState, f: SimFold) {
  const fallen = s.enemies.filter((e) => {
    if (e.dead || e.isFlying) return false;
    if (e.leg !== 'main') {
      const { fold, path, from, to } = s.routes[e.road].detours[e.leg];
      if (fold !== foldLineKey('flip', f)) return false;
      e.dist = from + (e.dist / path.length) * (to - from);
      e.leg = 'main';
    } else {
      const at = s.routes[e.road].sample('main', e.dist);
      if (!e.isUnderside || !onFlap(f, at.x, at.y)) return false;
      e.isUnderside = false;
    }
    e.stunTimer = Math.max(e.stunTimer, 0.8);
    return true;
  });
  if (fallen.length) s.events.push({ type: 'shakenOff', fold: f, enemies: fallen });
}

const onWall = (s: SimState, e: SimEnemy, wall: SimFold) => {
  const at = s.routes[e.road].sample(e.leg, e.dist);
  return wall.type === 'wall' && wall.progress >= 0.05 && onFlap(wall, at.x, at.y);
};

/** The raised wall a walker hangs on, if any. */
export const wallUnder = (s: SimState, e: SimEnemy) => s.folds.find((f) => onWall(s, e, f)) ?? null;

/** One enemy off a raised wall, back to the crease where it stepped on. False if it does not hang high enough on it, or fell a moment ago. */
export function fall(s: SimState, e: SimEnemy, wall: SimFold) {
  const height = e.worldPos.y;
  if (e.dead || inAir(e) || height <= FALL.minHeight || s.time - e.fellAt < FALL.every || !onWall(s, e, wall)) return false;
  while (e.dist > 0 && onWall(s, e, wall)) e.dist = Math.max(0, e.dist - 0.05);
  e.fellAt = s.time;
  e.stunTimer = Math.max(e.stunTimer, FALL.stun);
  s.events.push({ type: 'enemyFell', enemy: e, fold: wall, from: e.worldPos.clone(), height });
  standOnPaper(s, e);
  damageEnemy(s, e, FALL.damage * height);
  return true;
}

/** Call before a wall opens, rises again or goes away: whoever climbs on it falls. */
export function dropClimbers(s: SimState, wall: SimFold) {
  for (const e of s.enemies) fall(s, e, wall);
}

const creased = (f: SimFold) => f.type !== 'flip' && f.active && f.progress >= 0.5;

/** A crease close enough ahead to leap. Not onto a gold road, whose junction he has to walk over, and not under a flap. */
function creaseAhead(s: SimState, e: SimEnemy) {
  if (e.leg !== 'main' || e.covered) return false;
  const { main, detours } = s.routes[e.road];
  if (!s.folds.some((f) => creased(f) && crossings(main, f).some((c) => c > e.dist && c - e.dist <= FROG.leap / 2))) return false;
  const landing = main.sample(e.dist + FROG.leap);
  return surfaceOf(s, landing.x, landing.y, 'top') !== 'covered' && !detours.some((d) => e.dist < d.from && d.from <= e.dist + FROG.leap && isOpenWay(s, d));
}

/** The frog before and over a crease: 'crouch' while he sits, 'air' after he has flown a step, null while he walks like anyone else. */
function leapStep(s: SimState, e: SimEnemy, dt: number) {
  if (e.leap > 0) {
    const step = Math.min(dt, e.leap);
    e.leap -= step;
    walk(s, e, (FROG.leap * step) / FROG.air);
    return 'air';
  }
  if (e.crouch <= 0) {
    if (!creaseAhead(s, e)) return null;
    e.crouch = FROG.crouch;
    s.events.push({ type: 'enemyCrouched', enemy: e });
    return 'crouch';
  }
  e.crouch -= dt;
  if (e.crouch > 0) return 'crouch';
  e.crouch = 0;
  e.leap = FROG.air;
  s.events.push({ type: 'enemyLeapt', enemy: e });
  return 'air';
}

/** A snail that just crawled from `before` to where it is soaks every dry, standing crease on the way. */
function soakCreases(s: SimState, e: SimEnemy, before: number) {
  if (e.leg !== 'main') return;
  for (const f of s.folds) {
    if (f.soak > 0 || !creased(f) || !crossings(s.routes[e.road].main, f).some((c) => before < c && c <= e.dist)) continue;
    f.soak = SNAIL.soak;
    s.events.push({ type: 'creaseSoaked', fold: f, enemy: e });
  }
}

/** Soaked paper: beside a crease that drips or lies limp, or on the trail right behind a snail. */
export function onSoakedPaper(s: SimState, x: number, z: number, side: Side) {
  if (s.folds.some((f) => (f.soak > 0 || s.limp.has(foldLineKey(f.type, f))) && pointToSegDist(x, z, f.a, f.b) < INK_RADIUS)) return true;
  return s.enemies.some((e) => {
    if (e.kind !== 'snail' || e.dead || faceOf(e) !== side) return false;
    for (let back = 0; back <= SNAIL.trail; back += 0.5) {
      const p = s.routes[e.road].sample(e.leg, Math.max(0, e.dist - back));
      if (Math.hypot(p.x - x, p.y - z) < INK_RADIUS) return true;
    }
    return false;
  });
}

export function updateEnemies(s: SimState, dt: number) {
  for (let i = s.enemies.length - 1; i >= 0; i--) {
    const e = s.enemies[i];
    if (e.dead) {
      s.enemies.splice(i, 1);
      continue;
    }
    if (e.kind === 'glider' && e.isFlying) {
      updateGlider(s, e, i, dt);
      continue;
    }

    const route = s.routes[e.road];
    if (e.stunTimer > 0) {
      e.stunTimer -= dt;
      standOnPaper(s, e); // the paper may move under it
      continue;
    }
    // Kami-Oru stands on his seal for as long as the crack runs.
    if (e.kind === 'kamioru' && e.tell) {
      standOnPaper(s, e);
      continue;
    }
    const leaping = e.kind === 'frog' ? leapStep(s, e, dt) : null;
    if (leaping) {
      if (leaping === 'air' && arrived(s, e, i)) continue;
      standOnPaper(s, e);
      continue;
    }

    // A chewer stops mid-road, bites a hole into the paper and dives onto the underside.
    if (e.isChewer && !e.hasChewed && e.leg === 'main' && e.dist >= e.chewAtDist) {
      if (e.chewTimer <= 0) {
        e.chewTimer = 0.65;
        const hole = route.sample(e.leg, e.dist);
        s.events.push({ type: 'enemyChewing', enemy: e, x: hole.x, z: hole.y });
      } else {
        e.chewTimer -= dt;
        if (e.chewTimer <= 0) {
          e.hasChewed = true;
          e.isUnderside = true;
          s.events.push({ type: 'enemyDived', enemy: e });
        }
        continue;
      }
    }

    const flatNow = route.sample(e.leg, e.dist);
    let speedMult = e.covered ? 0.65 : 1;

    for (const f of s.folds) {
      if (f.progress < 0.5) continue;
      const d = (flatNow.x - f.px) * f.nx + (flatNow.y - f.pz) * f.nz;
      if (f.type === 'pleat' && Math.abs(d) < 1.6) speedMult *= 0.5;
    }
    if (e.burnTimer > 0) {
      damageEnemy(s, e, e.burnDps * dt);
      e.burnTimer -= dt;
    }
    if (e.slowTimer > 0) {
      speedMult *= e.slowMult;
      e.slowTimer -= dt;
    }

    // Wet ink puddles: each ink counts once per enemy, its strongest slow / vuln / gold bonus wins and damage adds up.
    let inkMask = 0;
    let inkSlow = 1;
    let inkDps = 0;
    let inkSource: SimTower | null | undefined;
    e.inkVuln = 1;
    e.inkGold = 1;
    for (const b of s.inkBlotches) {
      const ink = INK_TYPES[b.ink];
      const bit = 1 << INK_KEYS.indexOf(b.ink);
      if (inkMask & bit) continue;
      if (!ink.bothSides && b.side !== faceOf(e)) continue;
      if (Math.hypot(flatNow.x - b.x, flatNow.y - b.z) >= INK_RADIUS * (b.wide ? SNAIL.inkRun : 1)) continue;
      inkMask |= bit;
      inkSlow = Math.min(inkSlow, ink.slow, b.tower ? card(s, 'tinte-indigo', 'puddleSlowFactor', 1) : 1);
      inkDps += ink.dps;
      inkSource ??= b.tower;
      e.inkVuln = Math.max(e.inkVuln, ink.vuln || 1);
      e.inkGold = Math.max(e.inkGold, ink.goldMult || 1);
    }
    speedMult *= inkSlow;
    if (inkDps > 0) damageEnemy(s, e, inkDps * dt, inkSource ?? null);

    // The scorpion flattens a single raised wall; two crossing walls (an L-corner) brace each other and throw him back.
    if (e.kind === 'scorpion' && !e.dead && !s.paused) {
      for (const f of s.folds) {
        if (f.type !== 'wall' || !f.active || f.progress < 0.7) continue;
        if (pointToSegDist(flatNow.x, flatNow.y, f.a, f.b) >= 2.15) continue;
        if (!braceOf(s.folds, f)) {
          dropClimbers(s, f);
          f.active = false;
          f.cooldown = 4.5;
          s.events.push({ type: 'wallCrushed', fold: f, enemy: e });
        } else if (!e.repelledWalls.has(f.id)) {
          e.repelledWalls.add(f.id);
          e.stunTimer = 1.6;
          damageEnemy(s, e, 42);
          s.events.push({ type: 'wallHeld', fold: f, enemy: e });
        }
      }
    }

    // Climbing folded paper slows (min 0.55x), sliding down speeds up (max 1.35x).
    if (!e.isFlying && s.folds.length > 0) {
      const flatAhead = route.sample(e.leg, e.dist + 0.2);
      evalFolds(s, flatNow.x, 0.02, flatNow.y, _evalPos);
      const yNow = _evalPos.y;
      evalFolds(s, flatAhead.x, 0.02, flatAhead.y, _evalPos);
      const slope = (_evalPos.y - yNow) / 0.2;
      if (slope > 0.08) speedMult *= Math.max(0.55, 1 - slope * 0.45);
      else if (slope < -0.08) speedMult *= Math.min(1.35, 1 + Math.abs(slope) * 0.35);
    }

    e.speedMult = speedMult;
    const before = e.dist;
    walk(s, e, e.baseSpeed * speedMult * dt);
    if (arrived(s, e, i)) continue;
    if (e.kind === 'snail') soakCreases(s, e, before);

    standOnPaper(s, e);
  }
}

/** At the end of the road it is gone and costs lives. */
function arrived(s: SimState, e: SimEnemy, i: number) {
  if (e.leg !== 'main' || e.dist < s.routes[e.road].main.length) return false;
  e.dead = true; // shots still in flight must not kill it again and pay out
  s.enemies.splice(i, 1);
  loseLives(s, e, ENEMIES[e.kind].lives);
  return true;
}
