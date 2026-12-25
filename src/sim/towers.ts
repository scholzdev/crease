// Tower state on the folded sheet, targeting, firing, projectiles and ink puddles.
import * as THREE from 'three';
import { BOARD_SIZE, INK_TYPES, TILE_SIZE, TOWER_DEFS, pointToSegDist } from '../gameDefs.ts';
import type { InkKey, TowerDef } from '../gameDefs.ts';
import { evaluatePointThroughFolds } from '../foldEngine.ts';
import { applyInkCardEffects, carry, creaseEnds, damageEnemy, faceOf, fall, footY, groundGlider, inAir, wallUnder } from './enemies.ts';
import { masteryDamageMult, masteryRangeMult, runDamageMult, runRateMult } from './progression.ts';
import { MUZZLE_Y, card, carrierFold, evalFolds, flapDepth, hasCard, surfaceOf, tileBiome, tileKey, towerSiteOk } from './rules.ts';
import type { HomingProjectile, SimEnemy, SimFold, SimState, SimTower, Side } from './types.ts';

const _Y = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3();
const _toEnemy = new THREE.Vector3();

export function spawnInkBlotch(s: SimState, x: number, z: number, side: Side, isRorschach: boolean, ink: InkKey, tower: SimTower | null) {
  const inkDef = INK_TYPES[ink];
  s.inkBlotches.push({
    id: s.nextId++, x, z, side, age: 0,
    dur: inkDef.dur + (tower ? card(s, 'tinte-indigo', 'puddleDuration', 0) : 0),
    stampedBy: new Set(), isRorschach, ink, tower, wide: false, ran: false,
  });
  // Ember ignites nearby puddles on the same side: they turn into fresh ember.
  if (inkDef.igniteRadius) {
    for (const b of s.inkBlotches) {
      if (b.ink === ink || b.side !== side || Math.hypot(b.x - x, b.z - z) > inkDef.igniteRadius) continue;
      b.ink = ink;
      b.age = 0;
      b.dur = inkDef.dur;
    }
  }
}

/**
 * Whether a point lies in the light of a lantern. There the paper lets everything through: neither the other face nor a shut flap hides a walker.
 * Paper over the lantern does not put it out, so a flap can carry it; only Hasami's cut does.
 */
export const inGlow = (s: SimState, p: THREE.Vector3) =>
  s.towers.some((t) => {
    const glow = TOWER_DEFS[t.type].glow;
    return !!glow && !t.dormant && t.worldPos.distanceTo(p) <= glow.radius;
  });

/** Marks every walker that paper hides and a lantern shows (`lit`); the view draws exactly those through the paper. */
export function updateLight(s: SimState) {
  for (const e of s.enemies) {
    const lit = !e.dead && !e.isFlying && (e.covered || e.currentSide === 'bottom') && inGlow(s, e.worldPos);
    if (lit && !e.lit) s.events.push({ type: 'enemyLit', enemy: e });
    e.lit = lit;
  }
}

/** Alive, and either in a lantern's light or neither under a flap nor on the other side; a null side hits both. */
const canHit = (s: SimState, e: SimEnemy, side: Side | null) => !e.dead && ((!e.covered && (!side || e.currentSide === side)) || inGlow(s, e.worldPos));

export function towerDamageMults(s: SimState, t: SimTower) {
  const onGoldWing = tileBiome(s, t.col, t.row) === 'gold';
  return {
    lvlMult: (1 + (t.level - 1) * 0.4) * masteryDamageMult(s.masteryKills, t.type),
    sealMult: (s.goldSeals.has(tileKey(t.col, t.row)) ? 1.5 : 1) * (onGoldWing ? 1.5 : 1),
  };
}

/** What sight and aim need of a tower, so the view can ask for one that is not placed yet. */
export type Gun = Pick<SimTower, 'type' | 'level' | 'col' | 'row' | 'worldPos' | 'quat'>;

/** Muzzle in board space, at the settled model scale of the tower's level. */
function muzzle(t: Gun) {
  const scale = 1 + (t.level - 1) * 0.17;
  return new THREE.Vector3(0, MUZZLE_Y[t.type] * scale, 0).applyQuaternion(t.quat).add(t.worldPos);
}

/** A pleat as it stands on the folded sheet: `base` under the middle of its crest, `up` from there to the crest, `n` across it. */
function ridgeFrame(s: SimState, f: SimFold) {
  const base = new THREE.Vector3();
  const up = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  evaluatePointThroughFolds(f.px, 0, f.pz, base, quat, null, s.folds.filter((o) => o !== f));
  evalFolds(s, f.px, 0, f.pz, up);
  return { base, up: up.sub(base), n: new THREE.Vector3(f.nx, 0, f.nz).applyQuaternion(quat) };
}

/** How far along a straight line from `from` to `to` a ridge stops it (0..1), or null where it passes over the crest or stays on one side. */
function ridgeHit(s: SimState, from: THREE.Vector3, to: THREE.Vector3) {
  let hit: number | null = null;
  for (const f of s.folds) {
    if (f.type !== 'pleat' || f.progress < 0.05) continue;
    const { base, up, n } = ridgeFrame(s, f);
    const a = from.clone().sub(base);
    const b = to.clone().sub(base);
    const [da, db] = [a.dot(n), b.dot(n)];
    if (da * db >= 0 || Math.abs(db) < 0.05) continue; // whoever stands on the crest is seen from both sides
    const at = da / (da - db);
    const height = a.lerp(b, at).dot(up) / up.length();
    if (height > 0 && height < up.length()) hit = Math.min(hit ?? 1, at);
  }
  return hit;
}

/**
 * Whether a tower sees a point of the folded sheet. Only ridges get in the way: whatever lies beyond a wall's crease
 * rises with the wall, so a raised wall never stands between two places on the top side.
 */
export const canSee = (s: SimState, t: Gun, point: THREE.Vector3) =>
  !!TOWER_DEFS[t.type].lobs || tileBiome(s, t.col, t.row) === 'vellum' || ridgeHit(s, muzzle(t), point) === null;

function snapBurst(s: SimState, t: SimTower) {
  const snap = TOWER_DEFS[t.type].snap!; // only called for towers that have one
  const onVellum = tileBiome(s, t.col, t.row) === 'vellum';
  const { lvlMult, sealMult } = towerDamageMults(s, t);
  const dmg = Math.round(snap.damage * lvlMult * sealMult);
  const radius = snap.radius * (t.wallBoost ? 1.75 : 1);
  for (const e of s.enemies) {
    if (!canHit(s, e, onVellum ? null : t.currentSide)) continue;
    if (t.worldPos.distanceTo(e.worldPos) <= radius) damageEnemy(s, e, dmg, t);
  }
  s.events.push({ type: 'towerSnapped', tower: t, radius });
}

export type Beam = { a: THREE.Vector3; b: THREE.Vector3; bounce: number };

/** Whoever stands this close to the middle of the light is in it. */
export const BEAM_HALF = 0.92;
const BOUNCE_GAIN = 1.35;

const prismOrigin = (t: Gun) => {
  const origin = muzzle(t);
  origin.y = Math.max(0.28, origin.y);
  return origin;
};

/**
 * The way of a prism's light from `origin` along `dir`, level over the paper: straight to the edge of the sheet,
 * turned by the first two raised walls it meets and ended by a third, or by a ridge unless it shines `throughRidges`.
 */
export function prismPath(s: SimState, origin: THREE.Vector3, dir: THREE.Vector3, throughRidges: boolean): Beam[] {
  const beams: Beam[] = [];
  const edge = BOARD_SIZE / 2 + (s.tileBiomes.size ? TILE_SIZE : 0);
  const toEdge = (p: number, d: number) => (Math.abs(d) < 1e-6 ? Infinity : ((d > 0 ? edge : -edge) - p) / d);
  let from = origin.clone();
  let d = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  let lastWall: SimFold | null = null;
  for (let bounce = 0; bounce <= 2; bounce++) {
    let reach = Math.max(0.3, Math.min(toEdge(from.x, d.x), toEdge(from.z, d.z)));
    let wall: SimFold | null = null;
    for (const f of s.folds) {
      if (f === lastWall || f.type !== 'wall' || f.progress < 0.7 || !f.worldN) continue;
      const denom = d.x * f.worldN.x + d.z * f.worldN.z;
      if (Math.abs(denom) < 0.08) continue;
      const t = ((f.worldP.x - from.x) * f.worldN.x + (f.worldP.z - from.z) * f.worldN.z) / denom;
      if (t <= 0.3 || t >= reach) continue;
      const [wA, wB] = creaseEnds(s, f.a, f.b);
      const along = ((from.x + d.x * t - wA.x) * (wB.x - wA.x) + (from.z + d.z * t - wA.y) * (wB.y - wA.y)) / (wA.distanceToSquared(wB) || 1);
      // The paper has to stand as high as the light where they meet: the wall of a corner tapers to nothing at its ends.
      if (along < 0 || along > 1 || flapDepth(f, f.a.x + (f.b.x - f.a.x) * along, f.a.y + (f.b.y - f.a.y) * along) < from.y) continue;
      reach = t;
      wall = f;
    }
    const ridge = throughRidges ? null : ridgeHit(s, from, from.clone().addScaledVector(d, reach));
    if (ridge !== null) {
      reach *= ridge;
      wall = null;
    }
    const to = from.clone().addScaledVector(d, reach);
    beams.push({ a: from, b: to, bounce });
    if (!wall || bounce === 2) break;
    lastWall = wall;
    const n = wall.worldN.clone().setY(0).normalize();
    d = d.clone().addScaledVector(n, -2 * d.dot(n)).normalize();
    from = to;
  }
  return beams;
}

/** The light a prism throws straight ahead while nobody is in its ring. It fires along it as soon as somebody steps in. */
export function prismLight(s: SimState, t: Gun, facing: number): Beam[] {
  const ahead = new THREE.Vector3(0, 0, 1).applyAxisAngle(_Y, facing * (Math.PI / 2)).applyQuaternion(t.quat).setY(0);
  return ahead.lengthSq() < 0.1 ? [] : prismPath(s, prismOrigin(t), ahead, tileBiome(s, t.col, t.row) === 'vellum');
}

export const inLight = ({ a, b }: Beam, x: number, z: number) => pointToSegDist(x, z, new THREE.Vector2(a.x, a.z), new THREE.Vector2(b.x, b.z)) < BEAM_HALF;

/** One flash along `beams`: everybody in the light is hit once, harder after each mirror. False if it met nobody and had no `target` to flash at. */
function firePrism(s: SimState, tower: SimTower, beams: Beam[], dmg: number, target: SimEnemy | null) {
  const side = tileBiome(s, tower.col, tower.row) === 'vellum' ? null : tower.currentSide;
  const struck = new Map<SimEnemy, number>();
  for (const beam of beams) {
    for (const e of s.enemies) if (!struck.has(e) && canHit(s, e, side) && inLight(beam, e.worldPos.x, e.worldPos.z)) struck.set(e, beam.bounce);
  }
  const [first] = struck.keys();
  if (!target && !first) return false;
  const hits = [...struck].map(([e, bounce]) => ({ pos: e.worldPos.clone(), bounce }));
  const power = [dmg, Math.round(dmg * BOUNCE_GAIN), Math.round(Math.round(dmg * BOUNCE_GAIN) * BOUNCE_GAIN)];
  for (const [e, bounce] of struck) damageEnemy(s, e, power[bounce], tower);
  s.events.push({ type: 'prismFired', tower, target: target ?? first, beams, hits });
  return true;
}

function fireProjectile(s: SimState, tower: SimTower, target: SimEnemy, wallBoost: boolean, wallDir: THREE.Vector3, baseDmg: number, splash: number) {
  const def = TOWER_DEFS[tower.type];
  const origin = muzzle(tower);
  const damage = Math.round(baseDmg * (wallBoost ? 1.38 : 1));
  if ((wallBoost && tower.type === 'mortar') || def.pierce) {
    // Dive diagonally down from the wall onto the target, then skim flat across the paper, piercing the whole line.
    const aimVec = new THREE.Vector3().subVectors(target.worldPos, origin);
    const flatDir = new THREE.Vector3(aimVec.x, 0, aimVec.z);
    if (flatDir.lengthSq() < 0.01) flatDir.copy(wallDir).setY(0);
    flatDir.normalize();
    const projectile = {
      tower, pos: origin, dir: aimVec.normalize(), flatDir, speed: 15.5, damage, pierce: true as const,
      side: tower.currentSide, hitIds: new Set<number>(), life: 1.5, splash: 0, color: 0xc99649,
    };
    s.projectiles.push(projectile);
    s.events.push({ type: 'towerFired', tower, target, projectile, boosted: wallBoost });
  } else {
    const projectile: HomingProjectile = {
      tower, pos: origin, target, speed: def.projSpeed * (wallBoost ? 1.2 : 1), damage, pierce: false,
      isInk: tower.type === 'ink', side: tileBiome(s, tower.col, tower.row) === 'vellum' ? null : tower.currentSide,
      splash, slow: def.slow, color: def.color, life: 2.0,
    };
    s.projectiles.push(projectile);
    s.events.push({ type: 'towerFired', tower, target, projectile, boosted: wallBoost });
  }
}

/** Pushes a walker back along its road, but never behind where the last gust left it: wind slows, it does not hold. Returns how far it went. */
function pushBack(s: SimState, e: SimEnemy, by: number) {
  const floor = e.blownTo?.leg === e.leg ? e.blownTo.dist + 0.4 : 0;
  // Not back under the flap it came out from.
  const route = s.routes[e.road];
  const edge = e.leg === 'main' ? Math.max(0, ...route.detours.map((d) => d.to).filter((to) => to <= e.dist)) : 0;
  const dist = Math.max(e.dist - by, floor, edge);
  const at = route.sample(e.leg, dist);
  if (dist >= e.dist || surfaceOf(s, at.x, at.y, faceOf(e)) === 'covered') return 0;
  const went = e.dist - dist;
  e.dist = dist;
  e.blownTo = { leg: e.leg, dist };
  return went;
}

const _here = new THREE.Vector3();
const _there = new THREE.Vector3();
const _faceQuat = new THREE.Quaternion();
/** Less than this along the road is a crosswind: it moves nobody. */
const CROSSWIND = 0.15;
/** Wind that comes at the paper steeper than 30 degrees presses a climber onto it. */
const PRESSED = -0.5;

/**
 * The wind `_fwd` on one walker: the share of it that lies along the way it walks (a headwind is negative),
 * and whether it blows into the face of the paper it stands on.
 */
function windOn(s: SimState, e: SimEnemy) {
  const a = s.routes[e.road].sample(e.leg, e.dist);
  const b = s.routes[e.road].sample(e.leg, e.dist + 0.2);
  evalFolds(s, a.x, footY(e), a.y, _here, _faceQuat);
  evalFolds(s, b.x, footY(e), b.y, _there);
  const along = _there.sub(_here).normalize().dot(_fwd);
  const pressed = _here.set(0, faceOf(e) === 'bottom' ? -1 : 1, 0).applyQuaternion(_faceQuat).dot(_fwd) < PRESSED;
  return { along, pressed };
}

/**
 * One gust of a pinwheel over everything in its front cone; the wind blows the way the pinwheel faces (`_fwd`). False if there was nothing to blow at.
 * A walker goes along its road by the share of the wind that lies along its way: back in a headwind, on in a tailwind, nowhere in a crosswind.
 * Whoever hangs on a wall falls instead, unless the wind presses it onto that wall.
 */
function blow(s: SimState, tw: SimTower, gust: NonNullable<TowerDef['gust']>, reach: number, coneDotMin: number, high: boolean) {
  const shoved: { enemy: SimEnemy; by: number }[] = [];
  const inCone = (p: THREE.Vector3) => tw.worldPos.distanceTo(p) <= reach && _toEnemy.subVectors(p, tw.worldPos).normalize().dot(_fwd) >= coneDotMin && canSee(s, tw, p);
  const blown = s.enemies.filter((e) => {
    if (!canHit(s, e, tw.currentSide) || e.leap > 0 || !inCone(e.worldPos)) return false;
    if (e.isFlying) {
      groundGlider(s, e);
      return true;
    }
    const wind = windOn(s, e);
    const wall = wallUnder(s, e);
    if (wall && !wind.pressed && fall(s, e, wall)) return true;
    const push = (high ? gust.high : gust.push) * wind.along;
    if (s.time - e.blownAt < gust.again || Math.abs(push) < CROSSWIND) return false;
    const by = push < 0 ? -pushBack(s, e, -push) : push;
    if (!by) return false;
    if (by > 0) carry(s, e, by);
    e.blownAt = s.time;
    shoved.push({ enemy: e, by });
    return true;
  });
  const at = new THREE.Vector3();
  const puddles = s.inkBlotches.filter((b) => {
    evalFolds(s, b.x, 0, b.z, at);
    return !b.wide && b.side === tw.currentSide && inCone(at);
  });
  for (const b of puddles) b.wide = true;
  if (!blown.length && !puddles.length) return false;
  s.events.push({ type: 'towerGusted', tower: tw, blown, shoved, spread: puddles.length });
  return true;
}

const _evalQuat = new THREE.Quaternion();

export function updateTowers(s: SimState, dt: number) {
  for (const tw of s.towers) {
    const def = TOWER_DEFS[tw.type];
    const hasKirigami = s.kirigami.has(tileKey(tw.col, tw.row));
    const biome = tileBiome(s, tw.col, tw.row);
    const onVellum = biome === 'vellum';
    const onGoldWing = biome === 'gold';

    evalFolds(s, tw.x, hasKirigami ? 1.18 : 0.03, tw.z, tw.worldPos, _evalQuat);
    tw.quat.copy(_evalQuat);
    // A tower turned over by a flip faces the underside and shoots what walks there.
    tw.currentSide = new THREE.Vector3(0, 1, 0).applyQuaternion(_evalQuat).y >= -0.15 ? 'top' : 'bottom';

    let wallBoost = hasKirigami;
    const wallDir = new THREE.Vector3(1, 0, 0);
    for (const f of s.folds) {
      if (f.progress < 0.7) continue;
      if (f.type === 'wall' && (tw.x - f.px) * f.nx + (tw.z - f.pz) * f.nz > 0) {
        wallBoost = true;
        wallDir.set(-f.nx, 0, -f.nz);
      }
    }
    tw.wallBoost = wallBoost;

    // The snapper hangs on its hinge, so it stays awake while its fold is merely closing.
    const siteOk = towerSiteOk(s, tw.type, tw.x, tw.z, def.snap ? 0 : 0.7);
    const covered = !def.snap && !def.glow && surfaceOf(s, tw.x, tw.z, 'top') === 'covered';
    if ((!siteOk || covered) && tw.dormant === false) s.events.push({ type: 'towerDormant', tower: tw, covered });
    if (tw.cutTimer > 0) tw.cutTimer -= dt;
    tw.dormant = !siteOk || covered || tw.cutTimer > 0;

    if (def.snap) {
      const carrier = carrierFold(s, tw.x, tw.z, def.onFold!, 0);
      const open = !!carrier && carrier.progress >= 0.5;
      if (tw.snapFold !== carrier) {
        tw.snapFold = carrier;
        tw.snapOpen = carrier ? open : undefined;
      } else if (carrier && open !== tw.snapOpen && !s.paused) {
        tw.snapOpen = open;
        snapBurst(s, tw);
      }
    }

    if (s.paused || s.gameOver) continue;
    if (def.snap || def.glow || tw.dormant) continue;

    tw.cooldown -= dt;
    if (tw.cooldown > 0 || s.enemies.length === 0) continue;

    const effRange = def.range * (wallBoost ? (hasKirigami ? 1.55 : 1.75) : 1.0) * masteryRangeMult(s.masteryKills, tw.type);
    _fwd.set(0, 0, 1).applyAxisAngle(_Y, tw.facing * (Math.PI / 2)).applyQuaternion(tw.quat).normalize();
    const coneDotMin = Math.cos(((56 + card(s, 'gold-fokus-meister', 'frontFocusAngleBonusDeg', 0)) * Math.PI) / 180);
    if (def.gust) {
      if (blow(s, tw, def.gust, def.range * masteryRangeMult(s.masteryKills, tw.type), coneDotMin, wallBoost)) tw.cooldown = 1 / def.fireRate;
      continue;
    }
    let best: SimEnemy | null = null;
    let bestInCone = false;
    let bestLeft = Infinity;
    for (const e of s.enemies) {
      // Same-side rule; vellum towers shoot through the translucent sheet.
      if (!canHit(s, e, onVellum ? null : tw.currentSide)) continue;
      // Unboosted ground towers (mortar, ink, ridge) cannot hit what is in the air.
      if (inAir(e) && !wallBoost && def.groundOnly) continue;
      const distToE = tw.worldPos.distanceTo(e.worldPos);
      if (distToE > effRange * 1.2) continue;
      const inCone = _toEnemy.subVectors(e.worldPos, tw.worldPos).normalize().dot(_fwd) >= coneDotMin;
      if (!inCone && distToE > effRange) continue;
      // Enemies in the front cone first, then the one with the least road left to the lotus.
      const left = s.routes[e.road].remaining(e.leg, e.dist);
      if ((!best || (inCone && !bestInCone) || (inCone === bestInCone && left < bestLeft)) && canSee(s, tw, e.worldPos)) {
        best = e;
        bestLeft = left;
        bestInCone = inCone;
      }
    }
    if (!best && tw.type !== 'prism') continue;

    const { lvlMult, sealMult } = towerDamageMults(s, tw);
    // Straight ahead is the front too.
    const frontMult = bestInCone || !best ? card(s, 'gold-fokus-meister', 'frontFocusDmgMult', 1.35) : 1.0;
    const hasNeighbor = hasCard(s, 'gold-meister-falter') && s.towers.some((o) => o !== tw && Math.abs(o.col - tw.col) <= 1 && Math.abs(o.row - tw.row) <= 1);
    const neighborMult = hasNeighbor ? card(s, 'gold-meister-falter', 'adjacentFireRateMult', 1.2) : 1;
    const typeDmgMult = runDamageMult(s.runKills, tw.type);
    const rateMult = (1 + (tw.level - 1) * 0.15) * (onGoldWing ? 1.45 : 1) * neighborMult * runRateMult(s.runKills, tw.type);
    if (tw.type === 'prism') {
      const origin = prismOrigin(tw);
      const light = best ? prismPath(s, origin, _toEnemy.subVectors(best.worldPos, origin), onVellum) : prismLight(s, tw, tw.facing);
      if (!firePrism(s, tw, light, Math.round(def.damage * lvlMult * typeDmgMult * sealMult * frontMult * (wallBoost ? 1.38 : 1)), best)) continue;
    } else if (best) {
      const inkSplash = tw.type === 'ink' ? card(s, 'tinte-zinnober', 'inkSplashMult', 1) : 1;
      const splash = (bestInCone && tw.type === 'ink' ? def.splash * 1.25 : def.splash) * inkSplash;
      fireProjectile(s, tw, best, wallBoost, wallDir, Math.round(def.damage * lvlMult * typeDmgMult * sealMult * frontMult), splash);
    }
    tw.cooldown = 1 / (def.fireRate * rateMult);
  }
}

// Turquoise card: the hit jumps once to the nearest other enemy in range.
function chainInkHit(s: SimState, p: HomingProjectile) {
  let next: SimEnemy | null = null;
  let nd = card(s, 'tinte-tuerkis', 'chainRange', 0);
  for (const e of s.enemies) {
    if (e === p.target || !canHit(s, e, p.side)) continue;
    const d = e.worldPos.distanceTo(p.target.worldPos);
    if (d <= nd) {
      nd = d;
      next = e;
    }
  }
  if (!next) return;
  s.events.push({ type: 'inkChained', from: p.target.worldPos.clone(), to: next.worldPos.clone() });
  damageEnemy(s, next, p.damage * card(s, 'tinte-tuerkis', 'chainDmgMult', 0), p.tower);
  applyInkCardEffects(s, next);
}

export function updateProjectiles(s: SimState, dt: number) {
  if (s.paused || s.gameOver) return;
  for (let i = s.projectiles.length - 1; i >= 0; i--) {
    const p = s.projectiles[i];
    p.life -= dt;
    if (p.life <= 0) {
      s.projectiles.splice(i, 1);
      continue;
    }
    if (p.pierce) {
      p.pos.addScaledVector(p.dir, p.speed * dt);
      // Once the diving orb reaches paper height it skims straight along the paper.
      if (p.pos.y <= 0.24 && p.dir.y < 0) {
        p.pos.y = 0.24;
        p.dir.copy(p.flatDir);
      }
      for (const e of s.enemies) {
        if (p.hitIds.has(e.id) || !canHit(s, e, p.side)) continue;
        if (Math.hypot(p.pos.x - e.worldPos.x, p.pos.z - e.worldPos.z) < 1.05 && Math.abs(p.pos.y - e.worldPos.y) < 1.3) {
          p.hitIds.add(e.id);
          damageEnemy(s, e, p.damage, p.tower);
          s.events.push({ type: 'pierceHit', pos: e.worldPos.clone() });
        }
      }
      continue;
    }
    if (!canHit(s, p.target, null)) {
      s.projectiles.splice(i, 1);
      continue;
    }
    const toTarget = new THREE.Vector3().subVectors(p.target.worldPos, p.pos);
    if (toTarget.length() >= 0.38) {
      p.pos.addScaledVector(toTarget.normalize(), p.speed * dt);
      continue;
    }
    if (p.isInk && !inAir(p.target)) {
      const flat = s.routes[p.target.road].sample(p.target.leg, p.target.dist);
      spawnInkBlotch(s, flat.x, flat.y, faceOf(p.target), false, p.tower.ink || 'indigo', p.tower);
    }
    if (p.splash > 0) {
      s.events.push({ type: 'splashHit', pos: p.target.worldPos.clone(), color: p.color, radius: p.splash });
      for (const e of s.enemies) {
        if (canHit(s, e, p.side) && e.worldPos.distanceTo(p.target.worldPos) <= p.splash) {
          damageEnemy(s, e, p.damage, p.tower);
          if (p.isInk) applyInkCardEffects(s, e);
        }
      }
    } else {
      damageEnemy(s, p.target, p.damage, p.tower);
      if (p.slow && !p.target.dead) {
        p.target.slowMult = p.slow.mult;
        p.target.slowTimer = p.slow.time;
      }
      if (p.isInk) applyInkCardEffects(s, p.target);
    }
    if (p.isInk && hasCard(s, 'tinte-tuerkis')) chainInkHit(s, p);
    s.projectiles.splice(i, 1);
  }
}
