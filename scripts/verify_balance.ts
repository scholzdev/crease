import * as THREE from 'three';
import { LEVELS } from '../src/levels.ts';
import type { Level } from '../src/levels.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../src/foldEngine.ts';
import type { FoldType } from '../src/foldEngine.ts';
import { BOARD_SIZE, TOWER_DEFS, pointToSegDist } from '../src/gameDefs.ts';

type Fold = {
  id: number;
  type: FoldType;
  px: number;
  pz: number;
  nx: number;
  nz: number;
  flapSpan: number;
  a: THREE.Vector2;
  b: THREE.Vector2;
  active: boolean;
  progress: number;
  cooldown: number;
  stampFired: boolean;
  didOnce?: boolean;
  // Set by updateFoldFrames.
  worldN?: THREE.Vector3;
  worldP?: THREE.Vector3;
};

type TowerDef = (typeof TOWER_DEFS)[keyof typeof TOWER_DEFS];
type SimTower = {
  col: number;
  row: number;
  x: number;
  z: number;
  type: string;
  def: TowerDef;
  level: number;
  cooldown: number;
  worldPos: THREE.Vector3;
  currentSide: string;
};
type EnemyBase = {
  id: number;
  dist: number;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  isFlying: boolean;
  isBoss?: boolean;
  isScorpion?: boolean;
  isUnderside?: boolean;
  repelled?: boolean;
  currentSide: string;
  stunTimer: number;
  worldPos: THREE.Vector3;
  dead: boolean;
};
type Glider = EnemyBase & { isGlider: true; stuckTimer: number; glidePos: THREE.Vector3; glideGoal: THREE.Vector3 };
type Enemy = Glider | (EnemyBase & { isGlider: false });
type Projectile =
  | { pos: THREE.Vector3; dir: THREE.Vector3; flatDir: THREE.Vector3; speed: number; damage: number; pierce: true; side: string | null; hitIds: Set<number>; life: number }
  | { pos: THREE.Vector3; target: Enemy; speed: number; damage: number; pierce: false; isInk: boolean; side: string | null; splash: number; life: number };
type Blotch = { x: number; z: number; side: string; age: number; dur: number; isRorschach: boolean; stamped?: boolean };
type OnTick = (time: number, enemies: Enemy[], folds: Fold[]) => void;
type Ctx = {
  towers: SimTower[];
  folds: Fold[];
  kirigami: Set<string>;
  vellumTiles: Set<string>;
  makeFold: typeof makeFold;
  setOnTick: (fn: OnTick) => void;
};
type Setup = (ctx: Ctx) => void;

function makeFold(type: FoldType, px: number, pz: number, nx: number, nz: number, ax: number, az: number, bx: number, bz: number): Fold {
  const half = BOARD_SIZE / 2;
  const tx = nx > 0.1 ? (half - px) / nx : nx < -0.1 ? (-half - px) / nx : 99;
  const tz = nz > 0.1 ? (half - pz) / nz : nz < -0.1 ? (-half - pz) / nz : 99;
  return {
    id: Math.floor(Math.random() * 1e6),
    type,
    px,
    pz,
    nx,
    nz,
    flapSpan: Math.max(1.8, Math.min(tx, tz)),
    a: new THREE.Vector2(ax, az),
    b: new THREE.Vector2(bx, bz),
    active: true,
    progress: 1.0,
    cooldown: 0,
    stampFired: true,
  };
}

function simulate(level: Level, setupFn: Setup | null): number {
  const roadSegments: { a: THREE.Vector2; b: THREE.Vector2; len: number; startDist: number }[] = [];
  let totalRoadLength = 0;
  for (let i = 0; i < level.roadPoints.length - 1; i++) {
    const a = level.roadPoints[i];
    const b = level.roadPoints[i + 1];
    const len = a.distanceTo(b);
    roadSegments.push({ a, b, len, startDist: totalRoadLength });
    totalRoadLength += len;
  }
  const sampleRoadFlat = (dist: number) => {
    const d = Math.max(0, Math.min(dist, totalRoadLength));
    for (const seg of roadSegments) {
      if (d <= seg.startDist + seg.len) {
        const t = (d - seg.startDist) / seg.len;
        return new THREE.Vector2(seg.a.x + (seg.b.x - seg.a.x) * t, seg.a.y + (seg.b.y - seg.a.y) * t);
      }
    }
    return level.roadPoints[level.roadPoints.length - 1].clone();
  };

  const towers: SimTower[] = level.starterTowers.map((st) => ({
    col: st.col,
    row: st.row,
    x: -6 + 2 * (st.col + 0.5),
    z: -6 + 2 * (st.row + 0.5),
    type: st.type,
    def: TOWER_DEFS[st.type as keyof typeof TOWER_DEFS],
    level: 1,
    cooldown: 0,
    worldPos: new THREE.Vector3(),
    currentSide: 'top',
  }));
  const folds: Fold[] = [];
  const kirigami = new Set<string>();
  const vellumTiles = new Set<string>();
  const inkBlotches: Blotch[] = [];
  let onTick = null as OnTick | null; // assigned from a closure, which narrowing cannot see

  const ctx: Ctx = { towers, folds, kirigami, vellumTiles, makeFold, setOnTick: (fn) => (onTick = fn) };
  if (setupFn) setupFn(ctx);

  let lives = level.lives;
  let globalStampCd = 0;
  const dt = 0.04;
  const _q = new THREE.Quaternion();

  for (let wIdx = 0; wIdx < level.waves.length; wIdx++) {
    const wave = level.waves[wIdx];
    let spawnRem = wave.count;
    let spawnT = 0;
    let glidersRem = wave.gliderCount || 0;
    let gliderT = 0.8;
    let bossSpawned = false;
    const enemies: Enemy[] = [];
    const projectiles: Projectile[] = [];
    let nextId = 1;
    let time = 0;

    while ((spawnRem > 0 || glidersRem > 0 || enemies.length > 0) && lives > 0 && time < 180) {
      time += dt;
      if (globalStampCd > 0) globalStampCd = Math.max(0, globalStampCd - dt);
      for (const f of folds) {
        if (f.cooldown > 0) f.cooldown = Math.max(0, f.cooldown - dt);
        const target = f.active ? 1 : 0;
        f.progress += (target - f.progress) * Math.min(1, dt * 8.5);

        if (f.type === 'flip' && f.active && f.progress > 0.88 && !f.stampFired) {
          f.stampFired = true;
          // Rorschach mirror
          const newB: Blotch[] = [];
          for (const b of inkBlotches) {
            if (b.isRorschach || b.stamped) continue;
            const d = (b.x - f.px) * f.nx + (b.z - f.pz) * f.nz;
            if (Math.abs(d) <= f.flapSpan + 0.5) {
              b.stamped = true;
              newB.push({ x: b.x - 2 * d * f.nx, z: b.z - 2 * d * f.nz, side: b.side, age: 0, dur: 9.5, isRorschach: true });
            }
          }
          inkBlotches.push(...newB);

          if (globalStampCd <= 0) {
            globalStampCd = 9.0;
            enemies.forEach((e) => {
              if (e.dead || e.isFlying) return;
              const flat = sampleRoadFlat(e.dist);
              const d = (flat.x - f.px) * f.nx + (flat.y - f.pz) * f.nz;
              if (d <= 0.25 && d >= -(f.flapSpan + 0.25)) {
                e.hp -= 30;
                e.stunTimer = Math.max(e.stunTimer, 0.85);
                if (e.hp <= 0) e.dead = true;
              }
            });
          }
        }
      }
      if (onTick) onTick(time, enemies, folds);
      updateFoldFrames(folds);

      for (let i = inkBlotches.length - 1; i >= 0; i--) {
        inkBlotches[i].age += dt;
        if (inkBlotches[i].age >= inkBlotches[i].dur) inkBlotches.splice(i, 1);
      }

      if (glidersRem > 0) {
        gliderT -= dt;
        if (gliderT <= 0) {
          const slot = (wave.gliderCount || 0) - glidersRem;
          const endPt = level.roadPoints[level.roadPoints.length - 1];
          enemies.push({
            id: nextId++,
            dist: 0,
            hp: Math.round(wave.hp * 0.85),
            maxHp: Math.round(wave.hp * 0.85),
            baseSpeed: wave.speed * 1.15,
            isGlider: true,
            isFlying: true,
            stuckTimer: 0,
            glidePos: new THREE.Vector3(-4.2 + (slot % 4) * 2.4, 1.55, -6.1),
            glideGoal: new THREE.Vector3(endPt.x, 1.35, endPt.y - 0.3),
            currentSide: 'top',
            stunTimer: 0,
            worldPos: new THREE.Vector3(),
            dead: false,
          });
          glidersRem--;
          gliderT = 1.65;
        }
      }

      if (spawnRem > 0) {
        spawnT -= dt;
        if (spawnT <= 0) {
          const isBoss =
            wave.boss &&
            !bossSpawned &&
            (wave.bossFirst ? spawnRem === wave.count : spawnRem === 1);
          if (isBoss) bossSpawned = true;
          const isScorpion = isBoss && !!wave.scorpionBoss;
          const isUnderside = !isScorpion && (wave.undersideChance || 0) >= 0.99;
          const hp = isScorpion ? wave.hp * 4.8 : isBoss ? wave.hp * 3.4 : wave.hp;
          enemies.push({
            id: nextId++,
            dist: 0,
            hp,
            maxHp: hp,
            baseSpeed: isScorpion ? wave.speed * 0.64 : isBoss ? wave.speed * 0.72 : wave.speed,
            isBoss,
            isScorpion,
            isGlider: false,
            isFlying: false,
            isUnderside,
            currentSide: isUnderside ? 'bottom' : 'top',
            stunTimer: 0,
            worldPos: new THREE.Vector3(),
            dead: false,
          });
          spawnRem--;
          spawnT = wave.interval;
        }
      }

      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        if (e.dead) {
          enemies.splice(i, 1);
          continue;
        }
        if (e.isGlider && e.isFlying) {
          if (e.stuckTimer > 0) {
            e.stuckTimer -= dt;
            if (e.stuckTimer <= 0) {
              e.isFlying = false;
              let bestDist = 0, bestD = Infinity;
              for (let s = 0; s <= totalRoadLength; s += 0.5) {
                const pt = sampleRoadFlat(s);
                const dd = Math.hypot(pt.x - e.worldPos.x, pt.y - e.worldPos.z);
                if (dd < bestD) { bestD = dd; bestDist = s; }
              }
              e.dist = bestDist;
              e.stunTimer = 0.9;
            }
            continue;
          }
          const toGoal = new THREE.Vector3().subVectors(e.glideGoal, e.glidePos);
          if (toGoal.length() < 0.45) {
            enemies.splice(i, 1);
            lives -= 1;
            continue;
          }
          toGoal.normalize();
          e.glidePos.addScaledVector(toGoal, e.baseSpeed * dt);
          e.worldPos.copy(e.glidePos);
          for (const f of folds) {
            if (f.type !== 'wall' || f.progress < 0.65) continue;
            const wA = new THREE.Vector3(), wB = new THREE.Vector3();
            evaluatePointThroughFolds(f.a.x, 0, f.a.y, wA, null, null, folds);
            evaluatePointThroughFolds(f.b.x, 0, f.b.y, wB, null, null, folds);
            if (pointToSegDist(e.glidePos.x, e.glidePos.z, new THREE.Vector2(wA.x, wA.z), new THREE.Vector2(wB.x, wB.z)) < 0.72) {
              e.stuckTimer = 1.25;
              e.hp -= Math.round(e.maxHp * 0.72);
              if (e.hp <= 0) e.dead = true;
              break;
            }
          }
          continue;
        }

        if (e.stunTimer > 0) { e.stunTimer -= dt; continue; }
        const flatNow = sampleRoadFlat(e.dist);
        let speedMult = 1.0;
        for (const f of folds) {
          if (f.progress < 0.5) continue;
          const d = (flatNow.x - f.px) * f.nx + (flatNow.y - f.pz) * f.nz;
          if (f.type === 'pleat' && Math.abs(d) < 1.6) speedMult *= 0.5;
          if (f.type === 'flip' && d <= 0.2 && d >= -(f.flapSpan + 0.2)) speedMult *= 0.65;
        }
        for (const b of inkBlotches) {
          if (b.side === e.currentSide && Math.hypot(flatNow.x - b.x, flatNow.y - b.z) < 1.35) {
            speedMult *= 0.6;
            e.hp -= 15 * dt;
            if (e.hp <= 0) e.dead = true;
            break;
          }
        }
        if (e.isScorpion && !e.dead) {
          for (const f of folds) {
            if (f.type !== 'wall' || !f.active || f.progress < 0.7) continue;
            if (pointToSegDist(flatNow.x, flatNow.y, f.a, f.b) < 2.15) {
              const braced = folds.some((o) => o !== f && o.type === 'wall' && o.active && o.progress > 0.7 && Math.abs(f.nx * o.nx + f.nz * o.nz) < 0.35);
              if (!braced) { f.active = false; f.cooldown = 4.5; }
              else if (!e.repelled) { e.repelled = true; e.stunTimer = 1.6; e.hp -= 42; }
            }
          }
        }
        e.dist += e.baseSpeed * speedMult * dt;
        if (e.dist >= totalRoadLength) {
          enemies.splice(i, 1);
          lives -= e.isScorpion ? 4 : e.isBoss ? 3 : 1;
          continue;
        }
        const posFlat = sampleRoadFlat(e.dist);
        evaluatePointThroughFolds(posFlat.x, e.isUnderside ? -0.045 : 0.04, posFlat.y, e.worldPos, _q, null, folds);
        const sideN = new THREE.Vector3(0, e.isUnderside ? -1 : 1, 0).applyQuaternion(_q);
        e.currentSide = Math.abs(sideN.y) > 0.15 ? (sideN.y > 0 ? 'top' : 'bottom') : e.isUnderside ? 'bottom' : 'top';
      }

      for (const t of towers) {
        const key = `${t.col},${t.row}`;
        const hasKiri = kirigami.has(key);
        const onVellum = vellumTiles.has(key);
        evaluatePointThroughFolds(t.x, hasKiri ? 1.18 : 0.03, t.z, t.worldPos, _q, null, folds);
        const tUp = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
        t.currentSide = tUp.y >= -0.15 ? 'top' : 'bottom';

        let wallBoost = hasKiri;
        const wallDir = new THREE.Vector3(1, 0, 0);
        for (const f of folds) {
          if (f.progress < 0.7) continue;
          const d = (t.x - f.px) * f.nx + (t.z - f.pz) * f.nz;
          if (f.type === 'wall' && d > 0) { wallBoost = true; wallDir.set(-f.nx, 0, -f.nz); }
        }
        t.cooldown -= dt;
        if (t.cooldown > 0 || enemies.length === 0) continue;
        const effRange = t.def.range * (wallBoost ? (hasKiri ? 1.55 : 1.75) : 1.0);
        let best: Enemy | null = null;
        for (const e of enemies) {
          if (e.dead) continue;
          if (e.isFlying && !wallBoost && (t.type === 'mortar' || t.type === 'ink')) continue;
          if (!onVellum && e.currentSide !== t.currentSide) continue;
          if (t.worldPos.distanceTo(e.worldPos) <= effRange) {
            if (!best || e.dist > best.dist) best = e;
          }
        }
        if (best) {
          const dmg = Math.round(t.def.damage * (wallBoost ? 1.38 : 1));
          if (t.type === 'prism') {
            // Laser + bounce
            const origin = t.worldPos.clone().setY(Math.max(0.28, t.worldPos.y + 0.86));
            let rStart = origin.clone();
            let rDir = new THREE.Vector3(best.worldPos.x - origin.x, 0, best.worldPos.z - origin.z).normalize();
            let cDmg = dmg, lastW = -1;
            const hitSet = new Set<number>();
            for (let b = 0; b <= 2; b++) {
              let bestT = 11.5, bestW: Fold | null = null;
              if (b < 2) {
                for (const f of folds) {
                  if (f.id === lastW || f.type !== 'wall' || f.progress < 0.7) continue;
                  const denom = rDir.x * f.worldN!.x + rDir.z * f.worldN!.z;
                  if (Math.abs(denom) < 0.08) continue;
                  const tt = ((f.worldP!.x - rStart.x) * f.worldN!.x + (f.worldP!.z - rStart.z) * f.worldN!.z) / denom;
                  if (tt > 0.3 && tt < bestT) { bestT = tt; bestW = f; }
                }
              }
              const rEnd = rStart.clone().addScaledVector(rDir, bestT);
              const ab = new THREE.Vector3().subVectors(rEnd, rStart);
              const lenSq = ab.lengthSq() || 1;
              for (const e of enemies) {
                if (e.dead || hitSet.has(e.id) || (!onVellum && e.currentSide !== t.currentSide)) continue;
                const ap = new THREE.Vector3().subVectors(e.worldPos, rStart);
                const u = Math.max(0, Math.min(1, (ap.x * ab.x + ap.z * ab.z) / lenSq));
                if (Math.hypot(e.worldPos.x - (rStart.x + ab.x * u), e.worldPos.z - (rStart.z + ab.z * u)) < 0.92) {
                  hitSet.add(e.id);
                  e.hp -= cDmg;
                  if (e.hp <= 0) e.dead = true;
                }
              }
              if (!bestW) break;
              lastW = bestW.id;
              const n = bestW.worldN!.clone().setY(0).normalize();
              const dot = rDir.x * n.x + rDir.z * n.z;
              rDir = new THREE.Vector3(rDir.x - 2 * dot * n.x, 0, rDir.z - 2 * dot * n.z).normalize();
              rStart = rEnd;
              cDmg = Math.round(cDmg * 1.35);
            }
          } else if (wallBoost && t.type === 'mortar') {
            const origin = t.worldPos.clone().add(new THREE.Vector3(0, 0.85, 0));
            const aim = new THREE.Vector3().subVectors(best.worldPos, origin);
            const flatDir = new THREE.Vector3(aim.x, 0, aim.z).normalize();
            projectiles.push({ pos: origin, dir: aim.normalize(), flatDir, speed: 15.5, damage: dmg, pierce: true, side: onVellum ? null : t.currentSide, hitIds: new Set(), life: 1.5 });
          } else {
            projectiles.push({ pos: t.worldPos.clone().add(new THREE.Vector3(0, 0.9, 0)), target: best, speed: t.def.projSpeed * (wallBoost ? 1.2 : 1), damage: dmg, pierce: false, isInk: t.type === 'ink', side: onVellum ? null : t.currentSide, splash: t.def.splash, life: 2.0 });
          }
          t.cooldown = 1 / t.def.fireRate;
        }
      }

      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.life -= dt;
        if (p.life <= 0) { projectiles.splice(i, 1); continue; }
        if (p.pierce) {
          p.pos.addScaledVector(p.dir, p.speed * dt);
          if (p.pos.y <= 0.24 && p.dir.y < 0) { p.pos.y = 0.24; p.dir.copy(p.flatDir); }
          for (const e of enemies) {
            if (e.dead || p.hitIds.has(e.id) || (p.side && e.currentSide !== p.side)) continue;
            if (Math.hypot(p.pos.x - e.worldPos.x, p.pos.z - e.worldPos.z) < 1.05 && Math.abs(p.pos.y - e.worldPos.y) < 1.3) {
              p.hitIds.add(e.id);
              e.hp -= p.damage;
              if (e.hp <= 0) e.dead = true;
            }
          }
        } else {
          if (!p.target || p.target.dead) { projectiles.splice(i, 1); continue; }
          const toT = new THREE.Vector3().subVectors(p.target.worldPos, p.pos);
          if (toT.length() < 0.38) {
            if (p.isInk && !p.target.isFlying) {
              const fp = sampleRoadFlat(p.target.dist);
              inkBlotches.push({ x: fp.x, z: fp.y, side: p.target.currentSide, age: 0, dur: 9.5, isRorschach: false });
            }
            if (p.splash > 0) {
              for (const e of enemies) {
                if (!e.dead && (!p.side || e.currentSide === p.side) && e.worldPos.distanceTo(p.target.worldPos) <= p.splash) {
                  e.hp -= p.damage;
                  if (e.hp <= 0) e.dead = true;
                }
              }
            } else {
              p.target.hp -= p.damage;
              if (p.target.hp <= 0) p.target.dead = true;
            }
            projectiles.splice(i, 1);
          } else {
            toT.normalize();
            p.pos.addScaledVector(toT, p.speed * dt);
          }
        }
      }
    }
    if (lives <= 0) break;
  }
  return lives;
}

const byId = (id: string): Level => {
  const level = LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return level;
};

type Test = [label: string, level: Level, setup: Setup | null, shouldWin: boolean];

const tests: Test[] = [
  ['P1 No Fold (must LOSE)', byId('puzzle-1'), null, false],
  ['P1 With 90° Wall x=-2 (must WIN)', byId('puzzle-1'), (c) => c.folds.push(c.makeFold('wall', -2, 0, -1, 0, -2, -6, -2, 6)), true],

  ['P2 No Fold (must LOSE)', byId('puzzle-2'), null, false],
  ['P2 With Pleat x=0 (must WIN)', byId('puzzle-2'), (c) => c.folds.push(c.makeFold('pleat', 0, 0, 1, 0, 0, -6, 0, 6)), true],

  ['P3 No Fold (must LOSE)', byId('puzzle-3'), null, false],
  ['P3 With 180° Flip x=0 (must WIN)', byId('puzzle-3'), (c) => c.folds.push(c.makeFold('flip', 0, 0, 1, 0, 0, -6, 0, 6)), true],

  ['P4 No Fold (must LOSE)', byId('puzzle-4'), null, false],
  ['P4 Wall Only (must LOSE)', byId('puzzle-4'), (c) => c.folds.push(c.makeFold('wall', -2, 0, -1, 0, -2, -6, -2, 6)), false],
  ['P4 Pleat Only (must LOSE)', byId('puzzle-4'), (c) => c.folds.push(c.makeFold('pleat', 0, 0, 1, 0, 0, -6, 0, 6)), false],
  ['P4 Wall + Pleat Nested (must WIN)', byId('puzzle-4'), (c) => {
    c.folds.push(c.makeFold('wall', -2, 0, -1, 0, -2, -6, -2, 6));
    c.folds.push(c.makeFold('pleat', 0, 0, 1, 0, 0, -6, 0, 6));
  }, true],

  ['P5 No Fold (must LOSE)', byId('puzzle-5'), null, false],
  ['P5 With 45° Corner Mirror Wall (must WIN)', byId('puzzle-5'), (c) => {
    const s = Math.SQRT1_2;
    c.folds.push(c.makeFold('wall', 3, -3, s, -s, 0, -6, 6, 0));
  }, true],

  ['P6 No Fold (must LOSE)', byId('puzzle-6'), null, false],
  ['P6 Kirigami Only without Rorschach (must LOSE)', byId('puzzle-6'), (c) => c.kirigami.add('2,5'), false],
  ['P6 Kirigami + 180° Rorschach Flip (must WIN)', byId('puzzle-6'), (c) => {
    c.kirigami.add('2,5');
    // Fold right side (nx = +1) so left Ink + Mortar stay upright while wet ink stamps onto right road!
    const flip = c.makeFold('flip', 0, 0, 1, 0, 0, -6, 0, 6);
    flip.active = false;
    flip.progress = 0;
    c.folds.push(flip);
    c.setOnTick((t) => {
      if (t > 7.5 && t < 8.5 && !flip.didOnce) { flip.didOnce = true; flip.active = true; flip.stampFired = false; }
      if (t >= 11 && flip.active) { flip.active = false; }
    });
  }, true],

  // P6 is the only puzzle that allows flips; with the shop's "Geübte Hand" (2.4 s) flip spam alone must still lose.
  ...[3.2, 2.4].map((cd): Test => [`P6 Flip Spam ${cd} s without Kirigami (must LOSE)`, byId('puzzle-6'), (c) => {
    const flip = c.makeFold('flip', 0, 0, 1, 0, 0, -6, 0, 6);
    c.folds.push(flip);
    c.setOnTick(() => {
      if (flip.cooldown <= 0) { flip.active = !flip.active; flip.cooldown = cd; flip.stampFired = false; }
    });
  }, false]),

  ['P7 No Fold (must LOSE)', byId('puzzle-7'), null, false],
  ['P7 Single Unbraced Wall (must LOSE)', byId('puzzle-7'), (c) => c.folds.push(c.makeFold('wall', 4, 0, 1, 0, 4, -6, 4, 6)), false],
  ['P7 Braced L-Corner 2 Walls (must WIN)', byId('puzzle-7'), (c) => {
    c.folds.push(c.makeFold('wall', 4, 0, 1, 0, 4, -6, 4, 6));
    c.folds.push(c.makeFold('wall', 0, 4, 0, 1, -6, 4, 6, 4));
  }, true],

  ['P8 No Vellum Tower (must LOSE)', byId('puzzle-8'), null, false],
  ['P8 Prism on Vellum Tab (-1, 1) (must WIN)', byId('puzzle-8'), (c) => {
    c.vellumTiles.add('-1,1');
    c.towers.push({ col: -1, row: 1, x: -7, z: -3, type: 'prism', def: TOWER_DEFS.prism, level: 1, cooldown: 0, worldPos: new THREE.Vector3(), currentSide: 'top' });
  }, true],

  ['Free Play 3x 180° Flip Spam Cheese Only (must LOSE)', byId('sandbox'), (c) => {
    const f1 = c.makeFold('flip', 2, 0, 1, 0, 2, -6, 2, 6);
    const f2 = c.makeFold('flip', -2, 0, -1, 0, -2, -6, -2, 6);
    const f3 = c.makeFold('flip', 0, 2, 0, 1, -6, 2, 6, 2);
    c.folds.push(f1, f2, f3);
    c.setOnTick((t) => {
      for (const f of [f1, f2, f3]) {
        if (f.cooldown <= 0) {
          f.active = !f.active;
          f.cooldown = 3.2;
          f.stampFired = false;
        }
      }
    });
  }, false],
  // The shop's fold upgrades apply everywhere; the fastest flip cadence they allow must still not carry a run alone.
  ['Free Play 3x 180° Flip Spam with shop Geuebte Hand 2.4 s (must LOSE)', byId('sandbox'), (c) => {
    const f1 = c.makeFold('flip', 2, 0, 1, 0, 2, -6, 2, 6);
    const f2 = c.makeFold('flip', -2, 0, -1, 0, -2, -6, -2, 6);
    const f3 = c.makeFold('flip', 0, 2, 0, 1, -6, 2, 6, 2);
    c.folds.push(f1, f2, f3);
    c.setOnTick((t) => {
      for (const f of [f1, f2, f3]) {
        if (f.cooldown <= 0) {
          f.active = !f.active;
          f.cooldown = 2.4;
          f.stampFired = false;
        }
      }
    });
  }, false],
];

let failed = 0;
for (const [label, lvl, fn, shouldWin] of tests) {
  const remLives = simulate(lvl, fn);
  const won = remLives > 0;
  const ok = won === shouldWin;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${label} -> lives=${remLives}`);
}
process.exit(failed > 0 ? 1 : 0);
