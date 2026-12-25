// Prices, caps and the board geometry rules the commands and the UI both ask about.
import * as THREE from 'three';
import { BOARD_SIZE, GRID_N, TILE_SIZE, TOWER_DEFS, pointToSegDist } from '../gameDefs.ts';
import type { TowerKey } from '../gameDefs.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../foldEngine.ts';
import type { FoldInput, FoldType } from '../foldEngine.ts';
import type { Level } from '../levels.ts';
import type { Biome, CreaseLine, FoldCandidate, Side, SimFold, SimState, SimTower, Surface } from './types.ts';

export const FOLD_COST: Record<FoldType, number> = { wall: 45, pleat: 65, flip: 80 };
export const KIRIGAMI_COST = 50;
/** How far from its middle an ink puddle works. */
export const INK_RADIUS = 1.35;
/** UPGRADE_COST[level] = price to fold a tower from that level to the next. */
export const UPGRADE_COST = [0, 55, 85];
/** perWave: tired paper, toggles a crease stands in one wave. The rest is the wear of free play. */
export const FOLD_RULES = { perWave: 2, maxUses: 3, priceStep: 0.25, refund: 0.5 };
/** Height of each tower model's muzzle above its base, at scale 1. */
export const MUZZLE_Y: Record<TowerKey, number> = {
  watchtower: 1.18, crane: 1.05, mortar: 0.94, prism: 0.94, ink: 1.45, ridge: 1.08, snapper: 0.88, stapler: 0.34, pinwheel: 1.2, lantern: 0.9,
};
const FLAT_BLOCKER_FOLDS: FoldType[] = ['wall', 'pleat', 'flip'];

export const tileKey = (col: number, row: number) => `${col},${row}`;

export function tileToCenter(col: number, row: number) {
  return {
    x: -BOARD_SIZE / 2 + TILE_SIZE * (col + 0.5),
    z: -BOARD_SIZE / 2 + TILE_SIZE * (row + 0.5),
  };
}

export const owns = (s: SimState, id: string) => s.bonuses.owned.includes(id);
// "Werkstatt" shelf: free play only, so the puzzle solutions stay exact.
export const workshop = (s: SimState, id: string) => !!s.level.advancedRules && owns(s, id);
export const hasCard = (s: SimState, id: string) => id in s.bonuses.cards;
export const card = (s: SimState, id: string, key: string, fallback: number) => s.bonuses.cards[id]?.[key] ?? fallback;

export function evalFolds(s: SimState, x: number, y: number, z: number, out: THREE.Vector3, quat: THREE.Quaternion | null = null) {
  evaluatePointThroughFolds(x, y, z, out, quat, null, s.folds);
}

// A puzzle may limit what it offers via level.allow = { folds, kirigami, towers }. An absent list allows everything.
export function isOffered(s: SimState, kind: 'towers' | 'folds' | 'kirigami', key: string) {
  const list = s.level.allow?.[kind];
  return s.bonuses.dev || !list || list.includes(key);
}

/** level.maxTowers counts bought towers only; the sheet's own towers and dev mode's are not paid for. */
export function towerLimitHit(s: SimState) {
  return s.towers.filter((t) => t.paid).length >= (s.level.maxTowers ?? Infinity);
}

// "wall x=-2", "pleat z=0", "flip d=3,-3"
export function foldLineKey(type: FoldType, c: CreaseLine) {
  const line = Math.abs(c.nx) === 1 ? `x=${c.px}` : Math.abs(c.nz) === 1 ? `z=${c.pz}` : `d=${c.px},${c.pz}`;
  return `${type} ${line}`;
}

/** Every snappable crease of this type on the sheet: horizontal, vertical and full 45° diagonals. */
export function creaseLines(foldType: FoldType) {
  const lines: FoldCandidate[] = [];
  const sq = Math.SQRT1_2;
  const H = BOARD_SIZE / 2;

  const pushDiagonalSum = (k: number) => {
    // x + z = k clipped to [-H, H] x [-H, H]
    const x1 = Math.max(-H, k - H);
    const x2 = Math.min(H, k + H);
    const a = new THREE.Vector2(x1, k - x1);
    const b = new THREE.Vector2(x2, k - x2);
    const sign = k < 0 ? -1 : 1;
    lines.push({ a, b, px: (a.x + b.x) * 0.5, pz: (a.y + b.y) * 0.5, nx: sign * sq, nz: sign * sq, label: `D+(${k})` });
  };
  const pushDiagonalDiff = (k: number) => {
    // x - z = k clipped to [-H, H] x [-H, H]
    const x1 = Math.max(-H, k - H);
    const x2 = Math.min(H, k + H);
    const a = new THREE.Vector2(x1, x1 - k);
    const b = new THREE.Vector2(x2, x2 - k);
    const sign = k < 0 ? -1 : 1;
    lines.push({ a, b, px: (a.x + b.x) * 0.5, pz: (a.y + b.y) * 0.5, nx: sign * sq, nz: -sign * sq, label: `D-(${k})` });
  };

  if (foldType === 'pleat') {
    for (let v = -(H - 4); v <= H - 4; v += 2) {
      lines.push({ a: new THREE.Vector2(v, -H), b: new THREE.Vector2(v, H), px: v, pz: 0, nx: 1, nz: 0, label: `V(${v})` });
      lines.push({ a: new THREE.Vector2(-H, v), b: new THREE.Vector2(H, v), px: 0, pz: v, nx: 0, nz: 1, label: `H(${v})` });
    }
    for (let k = -(H - 2); k <= H - 2; k += 2) {
      pushDiagonalSum(k);
      pushDiagonalDiff(k);
    }
  } else {
    // The flap is the side the normal points to: the side nearer the board edge.
    for (let v = -(H - 2); v <= H - 2; v += 2) {
      const sign = v <= 0 ? -1 : 1;
      lines.push({ a: new THREE.Vector2(v, -H), b: new THREE.Vector2(v, H), px: v, pz: 0, nx: sign, nz: 0 });
      lines.push({ a: new THREE.Vector2(-H, v), b: new THREE.Vector2(H, v), px: 0, pz: v, nx: 0, nz: sign });
    }
    for (let k = -(2 * H - 4); k <= 2 * H - 4; k += 2) {
      pushDiagonalSum(k);
      pushDiagonalDiff(k);
    }
  }
  return lines;
}

export const candidateLines = (s: SimState, foldType: FoldType) =>
  creaseLines(foldType).filter((c) => isOffered(s, 'folds', foldLineKey(foldType, c)));

export function tileBiome(s: SimState, col: number, row: number): Biome | null {
  if (col >= 0 && col < GRID_N && row >= 0 && row < GRID_N) return 'cream';
  return s.tileBiomes.get(tileKey(col, row)) || null;
}

export const isTileInBounds = (s: SimState, col: number, row: number) => tileBiome(s, col, row) !== null;

export function inFoldRegion(f: FoldInput, x: number, z: number) {
  const d = (x - f.px) * f.nx + (z - f.pz) * f.nz;
  return f.type === 'pleat' ? Math.abs(d) < 1.5 : d > 0.0001;
}

// shortcut: logische Position, gestapelte Falzen werden nicht verkettet, ausbauen wenn Stapel zählen
export function carrierFold(s: SimState, x: number, z: number, types: FoldType[], minProgress: number): SimFold | null {
  return s.folds.find((f) => types.includes(f.type) && f.progress >= minProgress && inFoldRegion(f, x, z)) || null;
}

export function towerSiteOk(s: SimState, type: TowerKey, x: number, z: number, minProgress = 0.7) {
  const def = TOWER_DEFS[type];
  if (def.onFold) return !!carrierFold(s, x, z, def.onFold, minProgress);
  if (def.flatOnly) return !carrierFold(s, x, z, FLAT_BLOCKER_FOLDS, 0.15);
  return true;
}

// ---------- what a shut flip covers ----------

const signedDist = (f: CreaseLine, x: number, z: number) => (x - f.px) * f.nx + (z - f.pz) * f.nz;

/** Where a flat point lands when the sheet is turned over along the crease. */
export function mirrorAcross(f: CreaseLine, x: number, z: number) {
  const d = signedDist(f, x, z);
  return new THREE.Vector2(x - 2 * d * f.nx, z - 2 * d * f.nz);
}

/** On the half that a flip along this crease turns over. */
export const onFlap = (f: CreaseLine, x: number, z: number) => signedDist(f, x, z) > 0.0001;

/** On the part of the sheet where that half comes to lie, up to the real paper edge. */
export function underFlap(f: CreaseLine, x: number, z: number) {
  if (onFlap(f, x, z)) return false;
  const m = mirrorAcross(f, x, z);
  return Math.max(Math.abs(m.x), Math.abs(m.y)) <= BOARD_SIZE / 2 + 0.0001;
}

const coveredBy = (f: CreaseLine, x: number, z: number) => onFlap(f, x, z) || underFlap(f, x, z);

/** How far the flap reaches from a point of its crease to the edge of the sheet: how high the paper of a raised wall stands there. */
export function flapDepth(f: CreaseLine, x: number, z: number) {
  const reach = (p: number, n: number) => (Math.abs(n) < 1e-6 ? Infinity : ((n > 0 ? BOARD_SIZE / 2 : -BOARD_SIZE / 2) - p) / n);
  return Math.min(reach(x, f.nx), reach(z, f.nz));
}

/** Whether two flaps would lie on each other. Flap plus landing place is always a rectangle of whole tiles, so tile centres decide. */
export function flapsCollide(a: CreaseLine, b: CreaseLine) {
  for (let i = 0; i < GRID_N * GRID_N; i++) {
    const { x, z } = tileToCenter(i % GRID_N, Math.floor(i / GRID_N));
    if (coveredBy(a, x, z) && coveredBy(b, x, z)) return true;
  }
  return false;
}

/** Flips are never stacked: a flap may only fall shut where no other flap lies. */
export const flapInTheWay = (s: SimState, line: CreaseLine) =>
  s.folds.some((f) => f !== line && f.type === 'flip' && f.active && flapsCollide(f, line));

const TEAR_STEP = 0.5;
const tearGrid: THREE.Vector3[] = [];

/** How far the folded sheet pulls two neighbouring points apart, as a multiple of their distance on the flat sheet. Paper gives 1. */
export function sheetStretch(lines: (CreaseLine & { type: FoldType })[]) {
  const folds = lines.map((f) => ({ type: f.type, px: f.px, pz: f.pz, nx: f.nx, nz: f.nz, progress: 1 }));
  updateFoldFrames(folds);
  const n = BOARD_SIZE / TEAR_STEP + 1;
  for (let i = 0; i < n * n; i++) {
    tearGrid[i] ??= new THREE.Vector3();
    evaluatePointThroughFolds(-BOARD_SIZE / 2 + (i % n) * TEAR_STEP, 0, -BOARD_SIZE / 2 + Math.floor(i / n) * TEAR_STEP, tearGrid[i], null, null, folds);
  }
  let worst = 1;
  for (let i = 0; i < n * n; i++) {
    const last = i % n === n - 1;
    if (!last) worst = Math.max(worst, tearGrid[i].distanceTo(tearGrid[i + 1]) / TEAR_STEP);
    if (i + n < n * n) worst = Math.max(worst, tearGrid[i].distanceTo(tearGrid[i + n]) / TEAR_STEP);
    if (!last && i + n < n * n) worst = Math.max(worst, tearGrid[i].distanceTo(tearGrid[i + n + 1]) / (TEAR_STEP * Math.SQRT2));
  }
  return worst;
}

/**
 * Paper does not stretch. A crease that would pull the sheet apart, with all the others up or with any one of them,
 * is refused: today that is a wall crossing another wall at 45 degrees. The limit leaves room for the small notch
 * where a pleat crosses another crease (1.34 at most).
 */
export const wouldTear = (s: SimState, line: CreaseLine, type: FoldType) =>
  [s.folds, ...s.folds.map((f) => [f])].some((others) => sheetStretch([...others, { ...line, type }]) > 1.5);

/** Shut for walkers and towers. An opening flip stops counting at once, so nobody steps onto a rising flap. */
export const isShut = (f: Pick<SimFold, 'type' | 'active' | 'progress'>) => f.type === 'flip' && f.active && f.progress >= 0.9;

/**
 * What became of one face of the flat sheet at a point: 'open' lies on top, 'covered' is pressed between two layers,
 * 'bottom' is the underside. Shut flips never overlap (flapInTheWay), so each is judged on its own.
 */
export function surfaceOf(s: SimState, x: number, z: number, face: Side): Surface {
  for (const f of s.folds) {
    if (!isShut(f)) continue;
    if (onFlap(f, x, z)) return face === 'top' ? 'covered' : 'open';
    if (face === 'top' && underFlap(f, x, z)) return 'covered';
  }
  return face === 'top' ? 'open' : 'bottom';
}

/** Every road's gate, then the lotus they share. */
export const roadEnds = (level: Level) => [...level.roads.map((road) => road[0]), level.roads[0][level.roads[0].length - 1]];

/** A flip must neither carry a gate or the lotus away nor bury them. */
export const coversRoadEnd = (level: Level, f: CreaseLine) => roadEnds(level).some((p) => coveredBy(f, p.x, p.y));

// A flip mirrors its flap, towers included; refuse one that would drop a tower onto the road.
// shortcut: tests each tower's flat tile only, not where an earlier wall or pleat has already carried it; fine while flips do not stack.
export function mirrorTileOnRoad(level: Level, f: CreaseLine, x: number, z: number) {
  if (!onFlap(f, x, z)) return false;
  const m = mirrorAcross(f, x, z);
  const col = Math.floor((m.x + BOARD_SIZE / 2) / TILE_SIZE);
  const row = Math.floor((m.y + BOARD_SIZE / 2) / TILE_SIZE);
  return level.roadTiles.has(tileKey(col, row));
}

/** Why a tower of this type may not stand on this tile right now, or null. */
export function siteBlock(s: SimState, type: TowerKey, col: number, row: number): 'flipLandsOnRoad' | 'badGround' | 'covered' | 'wet' | null {
  const { x, z } = tileToCenter(col, row);
  if (s.level.wet?.has(tileKey(col, row))) return 'wet';
  // Puzzles lock their towers, so only free play can add a tower after the flip exists.
  if (s.level.advancedRules && s.folds.some((f) => f.type === 'flip' && mirrorTileOnRoad(s.level, f, x, z))) return 'flipLandsOnRoad';
  // The snapper belongs on the flap and snaps when it opens.
  if (!TOWER_DEFS[type].snap && surfaceOf(s, x, z, 'top') === 'covered') return 'covered';
  return towerSiteOk(s, type, x, z) ? null : 'badGround';
}

export function creaseBlocker(s: SimState, cand: FoldCandidate): SimTower | null {
  return s.towers.find((t) => pointToSegDist(t.x, t.z, cand.a, cand.b) < 0.78) ?? null;
}

export const isDuplicateFold = (s: SimState, cand: CreaseLine) =>
  s.folds.some((f) => Math.hypot(f.px - cand.px, f.pz - cand.pz) < 0.15 && Math.abs(f.nx * cand.nx + f.nz * cand.nz) > 0.95);

// Shop upgrades from the "Falten" shelf apply in every level.
// shortcut: free play tears a worn crease, every other level tires it until the wave is over; one rule once free play is rebuilt.
export const foldMaxUses = (s: SimState) => (s.level.advancedRules ? FOLD_RULES.maxUses + (owns(s, 'tough-paper') ? 1 : 0) : FOLD_RULES.perWave);
const foldPriceStep = (s: SimState) => (owns(s, 'soft-fiber') ? 0.15 : FOLD_RULES.priceStep);

export function foldPrice(s: SimState, type: FoldType) {
  const base = FOLD_COST[type];
  return s.level.advancedRules ? Math.round(base * (1 + foldPriceStep(s) * s.folds.length)) : base;
}

export const maxFolds = (s: SimState) => (s.bonuses.dev ? 12 : workshop(s, 'big-sheet') ? 6 : 5);
export const maxCuts = (s: SimState) => (s.bonuses.dev ? 8 : 2);

// 75 % of what the player actually paid (90 % with the free-play shop bonus); free starter towers only refund their upgrades.
export function refundFor(s: SimState, tower: SimTower) {
  const upgradesSpent = UPGRADE_COST.slice(1, tower.level).reduce((a, b) => a + b, 0);
  const rate = workshop(s, 'clean-unfold') ? 0.9 : 0.75;
  return Math.round(((tower.paid ? TOWER_DEFS[tower.type].cost : 0) + upgradesSpent) * rate);
}
