// The game rules, headless: createSim builds a level, step() advances it, the commands are the player's moves.
import * as THREE from 'three';
import { BOARD_SIZE, GRID_N, TILE_SIZE, TOWER_DEFS, pointToSegDist } from '../gameDefs.ts';
import type { TowerKey } from '../gameDefs.ts';
import { updateFoldFrames } from '../foldEngine.ts';
import type { FoldType } from '../foldEngine.ts';
import { streamsOf } from '../levels.ts';
import type { Level } from '../levels.ts';
import { HASAMI, KAMIORU, SNAIL, braceOf, crackTarget, creaseEnds, damageEnemy, dropClimbers, inAir, onSoakedPaper, shakeOff, spawnEnemy, spawnGlider, updateEnemies } from './enemies.ts';
import { bendsOf, createRoutes } from './route.ts';
import {
  FOLD_COST, FOLD_RULES, KIRIGAMI_COST, UPGRADE_COST, card, coversRoadEnd, roadEnds, creaseBlocker, creaseLines, evalFolds, flapInTheWay, foldLineKey, foldMaxUses, foldPrice, hasCard, isDuplicateFold, isOffered, isShut, towerLimitHit,
  isTileInBounds, maxCuts, maxFolds, mirrorAcross, mirrorTileOnRoad, onFlap, owns, refundFor, siteBlock, tileKey, tileToCenter, underFlap, workshop, wouldTear,
} from './rules.ts';
import { spawnInkBlotch, updateLight, updateProjectiles, updateTowers } from './towers.ts';
import type {
  AddFoldReason, Bonuses, CreaseLine, CutTarget, FoldCandidate, KirigamiReason, PaperTab, PlaceTowerReason, RemoveFoldReason, Result,
  SimEnemy, SimEvent, SimFold, SimState, SimTower, StartWaveReason, TileBiome, ToggleFoldReason, TowerReason, UpgradeReason,
} from './types.ts';

export const STEP = 1 / 60;

export const ZERO_BONUSES: Bonuses = { cards: {}, ink: 'indigo', masteryKills: {}, runKills: {}, owned: [], startPaper: 0, dev: false };

/** Seeded PRNG (mulberry32), the same generator the puzzle search used to seed Math.random. */
export function createRng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const emit = (s: SimState, e: SimEvent) => s.events.push(e);

function pay(s: SimState, price: number) {
  if (s.bonuses.dev) return;
  s.gold -= price;
  s.spent += price;
}

/** The tab tile just outside a gate or the lotus at the sheet's edge. */
function isEdgeTileBlockedByRoadEndpoint(level: Level, col: number, row: number) {
  const { x, z } = tileToCenter(col, row);
  return roadEnds(level).some((p) =>
    (row === -1 && p.y <= -5.5 && Math.abs(x - p.x) < 1.1) || (row === GRID_N && p.y >= 5.5 && Math.abs(x - p.x) < 1.1)
    || (col === -1 && p.x <= -5.5 && Math.abs(z - p.y) < 1.1) || (col === GRID_N && p.x >= 5.5 && Math.abs(z - p.y) < 1.1));
}

/** Unfolds a 1x1, 2x1 or 3x1 paper tab at a random free spot along an edge, never over a road's end or another tab. */
function unfoldTab(s: SimState, preferredBiome: TileBiome | null = null): PaperTab | null {
  const sizes = [1, 2, 2, 3];
  const chosenLen = sizes[Math.floor(s.rng() * sizes.length)];
  const edges = [
    { edge: 'left', label: 'links', axis: 'x' as const, hinge: -6, fixedCol: -1 },
    { edge: 'right', label: 'rechts', axis: 'x' as const, hinge: 6, fixedCol: GRID_N },
    { edge: 'top', label: 'oben', axis: 'z' as const, hinge: -6, fixedRow: -1 },
    { edge: 'bottom', label: 'unten', axis: 'z' as const, hinge: 6, fixedRow: GRID_N },
  ];
  for (const len of [chosenLen, 1]) {
    const candidates = [];
    for (const e of edges) {
      for (let start = 0; start <= GRID_N - len; start++) {
        const tiles = [];
        let ok = true;
        for (let k = 0; k < len; k++) {
          const col = e.fixedCol !== undefined ? e.fixedCol : start + k;
          const row = e.fixedRow !== undefined ? e.fixedRow : start + k;
          if (s.tileBiomes.has(tileKey(col, row)) || isEdgeTileBlockedByRoadEndpoint(s.level, col, row)) {
            ok = false;
            break;
          }
          tiles.push({ col, row });
        }
        if (ok) candidates.push({ ...e, start, len, tiles });
      }
    }
    if (candidates.length === 0) continue;
    const pick = candidates[Math.floor(s.rng() * candidates.length)];
    const biome: TileBiome = preferredBiome || (s.rng() < 0.5 ? 'vellum' : 'gold');
    const spanWorld = pick.len * TILE_SIZE;
    const spanCenter = -BOARD_SIZE / 2 + (pick.start + pick.len * 0.5) * TILE_SIZE;
    const cfg = {
      w: pick.axis === 'x' ? TILE_SIZE : spanWorld,
      d: pick.axis === 'x' ? spanWorld : TILE_SIZE,
      cx: pick.axis === 'x' ? (pick.edge === 'left' ? -7 : 7) : spanCenter,
      cz: pick.axis === 'z' ? (pick.edge === 'top' ? -7 : 7) : spanCenter,
      axis: pick.axis,
      hinge: pick.hinge,
      label: pick.label,
    };
    pick.tiles.forEach((t) => s.tileBiomes.set(tileKey(t.col, t.row), biome));
    const tab: PaperTab = { id: s.nextId++, edge: pick.edge, len: pick.len, tiles: pick.tiles, cfg, biome };
    s.tabs.push(tab);
    emit(s, { type: 'tabUnfolded', tab });
    return tab;
  }
  return null;
}

function spawnGoldSeals(s: SimState, count: number) {
  const freeTiles = [];
  for (let c = 0; c < GRID_N; c++) {
    for (let r = 0; r < GRID_N; r++) {
      const k = tileKey(c, r);
      if (!s.level.roadTiles.has(k) && !s.goldSeals.has(k)) freeTiles.push(k);
    }
  }
  const placed: string[] = [];
  for (let i = 0; i < count && freeTiles.length > 0; i++) {
    const k = freeTiles.splice(Math.floor(s.rng() * freeTiles.length), 1)[0];
    s.goldSeals.add(k);
    placed.push(k);
  }
  emit(s, { type: 'goldSealsPlaced', tiles: placed });
}

function addTower(s: SimState, col: number, row: number, type: TowerKey, facing: number, paid: boolean, free: boolean): SimTower {
  const { x, z } = tileToCenter(col, row);
  const tower: SimTower = {
    id: s.nextId++, col, row, x, z, type, level: 1, cooldown: 0, facing,
    worldPos: new THREE.Vector3(x, 0.03, z), quat: new THREE.Quaternion(), paid,
    // A puzzle's own brush keeps the ink its solution counts on; the effects of an ink card on hits come on top.
    ink: type === 'ink' ? (free ? 'indigo' : s.bonuses.ink) : null, kills: 0, wallBoost: false, dormant: undefined, cutTimer: 0,
    currentSide: 'top', snapFold: undefined, snapOpen: undefined,
  };
  s.towers.push(tower);
  emit(s, { type: 'towerPlaced', tower, free });
  return tower;
}

// ---------- commands ----------

function placeTower(s: SimState, col: number, row: number, type: TowerKey, facing = 0): Result<PlaceTowerReason, { tower: SimTower }> {
  const { dev } = s.bonuses;
  if (s.level.lockTowers && !dev) return { ok: false, reason: 'towersLocked' };
  if (!isOffered(s, 'towers', type)) return { ok: false, reason: 'notOffered' };
  if (!dev && towerLimitHit(s)) return { ok: false, reason: 'towerLimit' };
  if (!isTileInBounds(s, col, row)) return { ok: false, reason: 'outOfBounds' };
  if (s.level.roadTiles.has(tileKey(col, row))) return { ok: false, reason: 'road' };
  if (s.towers.some((t) => t.col === col && t.row === row)) return { ok: false, reason: 'occupied' };
  const site = siteBlock(s, type, col, row);
  if (site) return { ok: false, reason: site };
  if (!dev && s.gold < TOWER_DEFS[type].cost) return { ok: false, reason: 'noPaper' };
  pay(s, TOWER_DEFS[type].cost);
  return { ok: true, tower: addTower(s, col, row, type, facing, !dev, false) };
}

function unfoldTower(s: SimState, tower: SimTower): Result<TowerReason> {
  if (s.level.lockTowers && !s.bonuses.dev) return { ok: false, reason: 'towersLocked' };
  const idx = s.towers.indexOf(tower);
  if (idx === -1) return { ok: false, reason: 'unknownTower' };
  s.towers.splice(idx, 1);
  const refund = s.bonuses.dev ? null : refundFor(s, tower);
  s.gold += refund ?? 0;
  emit(s, { type: 'towerUnfolded', tower, refund });
  return { ok: true };
}

function upgradeTower(s: SimState, tower: SimTower): Result<UpgradeReason> {
  if (s.level.lockTowers && !s.bonuses.dev) return { ok: false, reason: 'towersLocked' };
  if (!s.towers.includes(tower)) return { ok: false, reason: 'unknownTower' };
  if (tower.level >= 3 || TOWER_DEFS[tower.type].glow) return { ok: false, reason: 'maxLevel' }; // a lantern has one size
  const cost = UPGRADE_COST[tower.level];
  if (!s.bonuses.dev && s.gold < cost) return { ok: false, reason: 'noPaper' };
  pay(s, cost);
  tower.level++;
  emit(s, { type: 'towerUpgraded', tower });
  return { ok: true };
}

function rotateTower(s: SimState, tower: SimTower): Result<TowerReason> {
  if (s.level.lockTowers && !s.bonuses.dev) return { ok: false, reason: 'towersLocked' };
  if (!s.towers.includes(tower)) return { ok: false, reason: 'unknownTower' };
  tower.facing = (tower.facing + 1) % 4;
  emit(s, { type: 'towerRotated', tower });
  return { ok: true };
}

function addFold(s: SimState, cand: FoldCandidate, type: FoldType): Result<AddFoldReason, { fold: SimFold }> {
  if (creaseBlocker(s, cand)) return { ok: false, reason: 'blockedByTower' };
  if (isDuplicateFold(s, cand)) return { ok: false, reason: 'duplicate' };
  if (wouldTear(s, cand, type)) return { ok: false, reason: 'wouldTear' };
  if (type === 'flip' && coversRoadEnd(s.level, cand)) return { ok: false, reason: 'coversRoadEnd' };
  if (type === 'flip' && s.towers.some((t) => mirrorTileOnRoad(s.level, cand, t.x, t.z))) return { ok: false, reason: 'flipLandsOnRoad' };
  if (type === 'flip' && flapInTheWay(s, cand)) return { ok: false, reason: 'flapInTheWay' };
  // Gold foil is too stiff to be flipped over.
  if (type === 'flip' && s.tabs.some((tab) => tab.biome === 'gold' && (tab.cfg.cx - cand.px) * cand.nx + (tab.cfg.cz - cand.pz) * cand.nz > 1.5)) {
    return { ok: false, reason: 'goldTooStiff' };
  }
  if (s.folds.length >= maxFolds(s)) return { ok: false, reason: 'maxFolds' };
  const wear = s.wear.get(foldLineKey(type, cand));
  if (wear && wear >= foldMaxUses(s)) return { ok: false, reason: 'tired' };
  if (s.limp.has(foldLineKey(type, cand))) return { ok: false, reason: 'limp' };
  if (s.cracked.has(foldLineKey(type, cand))) return { ok: false, reason: 'cracked' };
  const price = foldPrice(s, type);
  if (!s.bonuses.dev && s.gold < price) return { ok: false, reason: 'noPaper' };
  pay(s, price);

  const fold = foldSheet(s, cand, type, price, false);
  if (wear) fold.uses = wear + 1;
  return { ok: true, fold };
}

function foldSheet(s: SimState, cand: FoldCandidate, type: FoldType, paid: number, given: boolean): SimFold {
  const fold = {
    id: s.nextId++, type, px: cand.px, pz: cand.pz, nx: cand.nx, nz: cand.nz,
    paid, given, uses: 0, a: cand.a.clone(), b: cand.b.clone(),
    active: true, progress: given ? 1 : 0, cooldown: 0, stampFired: given, soak: 0,
  } as SimFold; // updateFoldFrames fills the world frame right below
  s.folds.push(fold);
  updateFoldFrames(s.folds);
  emit(s, { type: 'foldAdded', fold, index: s.folds.length - 1 });
  return fold;
}

const detourOf = (s: SimState, f: SimFold) => (f.type === 'flip' ? s.routes[0].detours.findIndex((d) => d.fold === foldLineKey('flip', f)) : -1);

/** Call before a fold opens or goes away, while it still counts as shut. */
function openUp(s: SimState, f: SimFold) {
  dropClimbers(s, f);
  if (!isShut(f)) return;
  shakeOff(s, f);
  const detour = detourOf(s, f);
  if (detour !== -1) emit(s, { type: 'routeChanged', detour, open: true });
}

function removeFold(s: SimState, index: number, torn = false): Result<RemoveFoldReason> {
  const f = s.folds[index];
  if (!f) return { ok: false, reason: 'noFold' };
  if (s.gameOver) return { ok: false, reason: 'gameOver' };
  if (f.given && !torn) return { ok: false, reason: 'given' };
  openUp(s, f);
  s.folds.splice(index, 1);
  if (s.waveActive && !torn && !s.level.advancedRules) s.wear.set(foldLineKey(f.type, f), f.uses + 1);
  const refund = s.bonuses.dev ? null : torn ? 0 : s.level.advancedRules ? Math.round(f.paid * FOLD_RULES.refund) : Math.round(FOLD_COST[f.type] * 0.7);
  s.gold += refund ?? 0;
  updateFoldFrames(s.folds);
  emit(s, { type: 'foldRemoved', fold: f, refund, torn });
  return { ok: true };
}

function toggleFold(s: SimState, index: number): Result<ToggleFoldReason, { torn: boolean }> {
  const f = s.folds[index];
  if (!f) return { ok: false, reason: 'noFold' };
  if (s.gameOver) return { ok: false, reason: 'gameOver' };
  if (!s.level.advancedRules && f.uses >= foldMaxUses(s)) return { ok: false, reason: 'tired' };
  if (!f.active && s.limp.has(foldLineKey(f.type, f))) return { ok: false, reason: 'limp' };
  if (s.cracked.has(foldLineKey(f.type, f))) return { ok: false, reason: 'cracked' };
  if (f.cooldown > 0) return { ok: false, reason: 'cooldown' };
  if (f.type === 'flip' && !f.active && flapInTheWay(s, f)) return { ok: false, reason: 'flapInTheWay' };
  let worn = false;
  if (s.level.advancedRules) {
    if (f.uses >= foldMaxUses(s)) {
      removeFold(s, index, true);
      return { ok: true, torn: true };
    }
    f.uses++;
    worn = f.uses >= foldMaxUses(s);
  } else if (s.waveActive) f.uses++;
  if (f.active) openUp(s, f);
  else {
    dropClimbers(s, f);
    f.stampFired = false;
  }
  f.active = !f.active;
  f.cooldown = owns(s, 'practiced-hand') ? (f.type === 'flip' ? 2.8 : 0.8) : f.type === 'flip' ? 3.8 : 1.1;
  // Not while paused, or a paused game could fire salvo after salvo.
  const salvo = hasCard(s, 'falz-salve') && !s.paused && s.waveActive;
  if (salvo) s.towers.forEach((t) => (t.cooldown = 0));
  emit(s, { type: 'foldToggled', fold: f, worn, salvo });
  return { ok: true, torn: false };
}

function cutKirigami(s: SimState, col: number, row: number): Result<KirigamiReason> {
  const key = tileKey(col, row);
  if (!isTileInBounds(s, col, row)) return { ok: false, reason: 'outOfBounds' };
  if (s.level.roadTiles.has(key)) return { ok: false, reason: 'road' };
  if (!isOffered(s, 'kirigami', key)) return { ok: false, reason: 'notOffered' };
  if (s.kirigami.has(key)) return { ok: false, reason: 'alreadyCut' };
  if (s.kirigami.size >= maxCuts(s)) return { ok: false, reason: 'maxCuts' };
  if (!s.bonuses.dev && s.gold < KIRIGAMI_COST) return { ok: false, reason: 'noPaper' };
  pay(s, KIRIGAMI_COST);
  const tile = { col, row, ...tileToCenter(col, row) };
  s.kirigami.set(key, tile);
  emit(s, { type: 'kirigamiCut', tile });
  return { ok: true };
}

function startWave(s: SimState): Result<StartWaveReason> {
  if (s.gameOver) return { ok: false, reason: 'gameOver' };
  if (s.waveActive) return { ok: false, reason: 'waveActive' };
  if (s.waveIndex >= s.level.waves.length) return { ok: false, reason: 'noWaves' };
  const w = s.level.waves[s.waveIndex];
  s.waveActive = true;
  s.spawns = streamsOf(w).map((st) => ({ left: st.count, timer: 0, bossSpawned: false }));
  s.glidersRemaining = w.gliderCount || 0;
  s.gliderTimer = 0.8;
  emit(s, { type: 'waveStarted', index: s.waveIndex });
  return { ok: true };
}

/** The moment a card is laid on the sheet; everything else about it is asked for where it counts. */
function layCard(s: SimState, id: string) {
  const { paper = 0, tabs = 0, goldTilesCount = 0 } = s.bonuses.cards[id] ?? {};
  s.gold += paper;
  for (let i = 0; i < tabs; i++) unfoldTab(s);
  if (goldTilesCount) spawnGoldSeals(s, goldTilesCount);
}

/** A card dealt in the middle of a run. */
function takeCard(s: SimState, id: string, bonuses: Bonuses) {
  setBonuses(s, bonuses);
  for (const t of s.towers) if (t.type === 'ink') t.ink = bonuses.ink;
  layCard(s, id);
  emit(s, { type: 'cardTaken', id });
}

function setBonuses(s: SimState, b: Bonuses) {
  s.bonuses = b;
  s.masteryKills = { ...b.masteryKills };
  s.runKills = { ...b.runKills };
}

// ---------- step ----------

/**
 * What shutting a flip along this crease would do right now. The view draws it before the player folds, stampFlip does it.
 * prints: wet ink and the spot where its mirror image lands across the crease (Rorschach). squashed: walkers under the flap on the main leg of any road, none while the stamp rests.
 */
export function stampTargets(s: SimState, f: CreaseLine, id = -1) {
  const prints = s.inkBlotches
    .filter((b) => !b.isRorschach && !b.stampedBy.has(id) && b.age <= b.dur * 0.85 && (onFlap(f, b.x, b.z) || underFlap(f, b.x, b.z)))
    .map((b) => ({ at: mirrorAcross(f, b.x, b.z), b }));
  const squashed = s.globalStampCd > 0 ? [] : s.enemies.filter((e) => {
    if (e.dead || inAir(e) || e.leg !== 'main') return false;
    const flat = s.routes[e.road].sample('main', e.dist);
    return underFlap(f, flat.x, flat.y);
  });
  return { prints, squashed };
}

function stampFlip(s: SimState, f: SimFold) {
  const { prints, squashed: under } = stampTargets(s, f, f.id);
  for (const { at, b } of prints) {
    b.stampedBy.add(f.id);
    spawnInkBlotch(s, at.x, at.y, b.side, true, b.ink, b.tower);
  }

  const span = (BOARD_SIZE / 2) * (Math.abs(f.nx) + Math.abs(f.nz)) - (f.px * f.nx + f.pz * f.nz); // crease to the farthest flap corner
  const center = new THREE.Vector3();
  evalFolds(s, f.px - f.nx * Math.min(2.0, span * 0.5), 0.08, f.pz - f.nz * Math.min(2.0, span * 0.5), center);

  let squashed: number | null = null;
  if (s.globalStampCd <= 0) {
    s.globalStampCd = 6.0;
    squashed = under.length;
    for (const e of under) {
      damageEnemy(s, e, card(s, 'falz-karton', 'stampDamage', 30));
      e.stunTimer = Math.max(e.stunTimer, card(s, 'falz-karton', 'stampStun', 0.85));
    }
  }
  emit(s, { type: 'foldStamped', fold: f, center, radius: Math.min(3.6, span * 0.9), mirrored: prints.length, squashed });
}

// Fold motion and cooldowns run on real time (rawDt): they keep going in pause and ignore the speed button.
function stepFolds(s: SimState, rawDt: number, dt: number) {
  if (s.globalStampCd > 0) s.globalStampCd = Math.max(0, s.globalStampCd - dt);
  let moved = false;
  for (const f of s.folds) {
    if (f.cooldown > 0) {
      f.cooldown = Math.max(0, f.cooldown - rawDt);
      if (f.cooldown === 0) emit(s, { type: 'foldReady', fold: f });
    }
    const wasShut = isShut(f);
    const target = f.active ? 1 : 0;
    if (Math.abs(target - f.progress) > 0.001) {
      if (f.type === 'flip') {
        // Linear in time; foldEngine applies the page-turn ease.
        const step = rawDt * 2.4;
        f.progress = target > f.progress ? Math.min(target, f.progress + step) : Math.max(target, f.progress - step);
      } else {
        f.progress += (target - f.progress) * Math.min(1, rawDt * 8.5);
        if (Math.abs(target - f.progress) < 0.002) f.progress = target;
      }
      moved = true;
    }
    // Closing a flip stamps once it is nearly shut; in pause it waits until the game runs again.
    if (f.type === 'flip' && f.active && f.progress >= 0.92 && !f.stampFired && !s.paused) {
      f.stampFired = true;
      stampFlip(s, f);
    }
    const detour = !wasShut && isShut(f) ? detourOf(s, f) : -1;
    if (detour !== -1) emit(s, { type: 'routeChanged', detour, open: false });
  }
  if (moved) updateFoldFrames(s.folds);
}

function stepWaves(s: SimState, dt: number) {
  if (!s.waveActive || s.gameOver) return;
  const wave = s.level.waves[s.waveIndex];
  if (s.glidersRemaining > 0) {
    s.gliderTimer -= dt;
    if (s.gliderTimer <= 0) {
      spawnGlider(s, wave, (wave.gliderCount || 0) - s.glidersRemaining);
      s.glidersRemaining--;
      s.gliderTimer = 1.65;
    }
  }
  const spawning = s.spawns.some((sp) => sp.left > 0);
  streamsOf(wave).forEach((st, i) => {
    const sp = s.spawns[i];
    if (sp.left <= 0 || (sp.timer -= dt) > 0) return;
    const makeBoss = st.boss && !sp.bossSpawned && (st.bossFirst ? sp.left === st.count : sp.left === 1);
    if (makeBoss) sp.bossSpawned = true;
    spawnEnemy(s, st, st.count - sp.left, makeBoss);
    sp.left--;
    sp.timer = st.interval;
  });
  if (spawning) return;
  if (s.glidersRemaining <= 0 && s.enemies.length === 0) {
    s.waveActive = false;
    s.waveIndex++;
    if (!s.level.noPay) s.gold += 55;
    if (!s.level.advancedRules) s.folds.forEach((f) => (f.uses = 0));
    s.wear.clear();
    // Free play unfolds a random tab after waves 2, 4 and 6.
    if (s.level.hasUnfoldingWings && (s.waveIndex === 2 || s.waveIndex === 4 || s.waveIndex === 6)) unfoldTab(s);
    emit(s, { type: 'waveCleared', index: s.waveIndex - 1, last: s.waveIndex >= s.level.waves.length });
  }
}

/** The crease nearest to him, open or shut; a bare sheet leaves him the tile of the nearest tower. Ties go to the older one. */
function pickCut(s: SimState, e: SimEnemy): CutTarget | null {
  const nearest = <T>(list: T[], distance: (item: T) => number) =>
    list.map((item) => ({ item, d: distance(item) })).reduce<{ item: T; d: number } | null>((best, x) => (best && best.d <= x.d ? best : x), null)?.item;
  const fold = nearest(s.folds, (f) => pointToSegDist(e.worldPos.x, e.worldPos.z, ...creaseEnds(s, f.a, f.b)));
  if (fold) return { fold, tower: null };
  const tower = nearest(s.towers, (t) => t.worldPos.distanceTo(e.worldPos));
  return tower ? { fold: null, tower } : null;
}

/** His clock never stops, not even under a flap or while he is stunned. */
function stepHasami(s: SimState, e: SimEnemy, dt: number) {
  e.cutTimer -= dt;
  if (e.cutTimer <= 0) {
    e.cutTimer += HASAMI.every;
    const target = pickCut(s, e);
    if (target) {
      e.tell = { ...target, phase: 0, hp: e.hp };
      emit(s, { type: 'bossTell', enemy: e, target });
    }
  }
  const { tell } = e;
  if (!tell) return;
  tell.phase = Math.min(1, tell.phase + dt / HASAMI.tell);
  if (tell.hp - e.hp >= e.maxHp * HASAMI.breakAt) {
    e.tell = null;
    e.stunTimer = Math.max(e.stunTimer, HASAMI.stun);
    emit(s, { type: 'bossBroken', enemy: e, target: tell });
  } else if (tell.fold ? !s.folds.includes(tell.fold) : !s.towers.includes(tell.tower)) {
    e.tell = null;
    e.stunTimer = Math.max(e.stunTimer, HASAMI.missStun);
    emit(s, { type: 'bossMissed', enemy: e, target: tell });
  } else if (tell.phase >= 1) {
    e.tell = null;
    emit(s, { type: 'bossCut', enemy: e, target: tell });
    if (tell.fold) removeFold(s, s.folds.indexOf(tell.fold), true);
    else tell.tower.cutTimer = HASAMI.tileSleep;
  }
}

/**
 * At each bend of his road he stands still while a crack runs along the crease nearest to him, then breaks it open: a standing fold falls flat,
 * and the line stays broken for as long as he lives. A wall braced by another holds, and his turn is spent.
 */
function stepKamioru(s: SimState, e: SimEnemy, dt: number) {
  const bends = bendsOf(s.routes[0].main);
  if (!e.tell && e.leg === 'main' && e.seals < bends.length && e.dist >= bends[e.seals]) {
    e.seals++;
    const fold = crackTarget(s, e);
    if (fold) {
      e.tell = { fold, tower: null, phase: 0, hp: e.hp };
      emit(s, { type: 'creaseCracking', enemy: e, fold });
    }
  }
  const fold = e.tell?.fold;
  if (!e.tell || !fold || (e.tell.phase += dt / KAMIORU.tell) < 1) return;
  e.tell = null;
  if (s.folds.includes(fold) && braceOf(s.folds, fold)) return emit(s, { type: 'wallHeld', fold, enemy: e });
  // Taken away while the crack ran: the line is broken all the same, so buying it again is no way round him.
  s.cracked.add(foldLineKey(fold.type, fold));
  const stood = s.folds.includes(fold) && fold.active;
  if (stood) {
    openUp(s, fold);
    fold.active = false;
  }
  emit(s, { type: 'creaseCracked', enemy: e, fold, stood });
}

/** What a snail left wet: a soaked crease opens by itself and stays limp for a while, and ink runs on soaked paper. */
function stepSoaked(s: SimState, dt: number) {
  for (const [key, left] of s.limp) {
    if (left > dt) {
      s.limp.set(key, left - dt);
      continue;
    }
    s.limp.delete(key);
    const dry = s.folds.find((f) => foldLineKey(f.type, f) === key);
    if (dry) emit(s, { type: 'creaseDry', fold: dry });
  }
  for (const f of s.folds) {
    if (f.soak <= 0 || (f.soak -= dt) > 0) continue;
    f.soak = 0;
    s.limp.set(foldLineKey(f.type, f), SNAIL.limp);
    // Like the scorpion's crush: no toggle of the player's, so it tires and tears nothing.
    if (f.active) {
      openUp(s, f);
      f.active = false;
    }
    emit(s, { type: 'creaseLimp', fold: f });
  }
  for (const b of s.inkBlotches) {
    if (b.ran || !onSoakedPaper(s, b.x, b.z, b.side)) continue;
    b.ran = b.wide = true;
    b.dur *= SNAIL.inkRun;
  }
}

function tick(s: SimState, dt: number) {
  s.time += dt;
  for (let i = s.inkBlotches.length - 1; i >= 0; i--) {
    const b = s.inkBlotches[i];
    b.age += dt;
    if (b.age >= b.dur) s.inkBlotches.splice(i, 1);
  }
  if (dt > 0) stepSoaked(s, dt);
  stepWaves(s, dt);
  updateEnemies(s, dt);
  updateTowers(s, dt);
  updateLight(s);
  updateProjectiles(s, dt);
  for (const e of s.enemies) if (e.kind === 'hasami' && !e.dead) stepHasami(s, e, dt);
  for (const e of s.enemies) if (e.kind === 'kamioru' && !e.dead) stepKamioru(s, e, dt);
  if (s.cracked.size && !s.enemies.some((e) => e.kind === 'kamioru' && !e.dead)) {
    s.cracked.clear();
    emit(s, { type: 'creasesMended' });
  }
}

/**
 * Advances by one fixed step of `rawDt` real seconds. 2x speed runs two game ticks of the same length rather than one
 * of double length, so a run plays the same at either speed; pause and game over run a zero tick that only follows the folds.
 */
function step(s: SimState, rawDt: number) {
  const ticks = s.paused || s.gameOver ? 0 : s.speedMult;
  stepFolds(s, rawDt, rawDt * ticks);
  if (ticks === 0) tick(s, 0);
  for (let i = 0; i < ticks && !s.gameOver; i++) tick(s, rawDt);
}

// ---------- the sim ----------

export function createSim(level: Level, bonuses: Bonuses, seed: number, starterFacing = 0) {
  const s: SimState = {
    level, bonuses, rng: createRng(seed), routes: createRoutes(level), events: [],
    gold: 0, spent: 0, lives: level.lives, waveIndex: 0, waveActive: false, paused: false, speedMult: 1,
    spawns: [], glidersRemaining: 0, gliderTimer: 0, globalStampCd: 0, gameOver: false,
    time: 0, folds: [], wear: new Map(), limp: new Map(), cracked: new Set(), towers: [], enemies: [], projectiles: [], inkBlotches: [],
    kirigami: new Map(), goldSeals: new Set(), tabs: [], tileBiomes: new Map(),
    masteryKills: { ...bonuses.masteryKills }, runKills: { ...bonuses.runKills }, nextId: 1,
  };
  if (bonuses.dev && level.hasUnfoldingWings) {
    unfoldTab(s, 'vellum');
    unfoldTab(s, 'gold');
    unfoldTab(s);
  }
  s.gold = level.startGold + (workshop(s, 'thick-paper') ? 15 : 0) + bonuses.startPaper;
  for (const st of level.starterTowers) {
    const type = st.type as TowerKey;
    if (isTileInBounds(s, st.col, st.row) && !level.roadTiles.has(tileKey(st.col, st.row)) && !s.towers.some((t) => t.col === st.col && t.row === st.row)) {
      addTower(s, st.col, st.row, type, st.facing ?? starterFacing, false, true);
    }
  }
  for (const key of level.starterFolds ?? []) {
    const type = key.split(' ')[0] as FoldType;
    foldSheet(s, creaseLines(type).find((c) => foldLineKey(type, c) === key)!, type, 0, true); // validateLevel knows every crease
  }
  for (const id of Object.keys(bonuses.cards)) layCard(s, id);

  return {
    state: s,
    /** Takes every event since the last call. */
    drain: () => s.events.splice(0),
    step: (rawDt: number) => step(s, rawDt),
    placeTower: (col: number, row: number, type: TowerKey, facing = 0) => placeTower(s, col, row, type, facing),
    unfoldTower: (tower: SimTower) => unfoldTower(s, tower),
    upgradeTower: (tower: SimTower) => upgradeTower(s, tower),
    rotateTower: (tower: SimTower) => rotateTower(s, tower),
    addFold: (cand: FoldCandidate, type: FoldType) => addFold(s, cand, type),
    toggleFold: (index: number) => toggleFold(s, index),
    removeFold: (index: number) => removeFold(s, index),
    cutKirigami: (col: number, row: number) => cutKirigami(s, col, row),
    startWave: () => startWave(s),
    takeCard: (id: string, b: Bonuses) => takeCard(s, id, b),
    setPaused: (paused: boolean) => void (s.paused = paused),
    setSpeed: (mult: 1 | 2) => void (s.speedMult = mult),
    /** Freezes the game. */
    endGame: () => void (s.gameOver = true),
    /** Shop purchases and a progress reset count at once, mid-level. */
    setBonuses: (b: Bonuses) => setBonuses(s, b),
  };
}

export type Sim = ReturnType<typeof createSim>;
