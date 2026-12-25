// The road and its detours as flat polylines in sheet coordinates (Vector2 x = world x, y = world z), walked by arc length.
import * as THREE from 'three';
import { BOARD_SIZE, TILE_SIZE } from '../gameDefs.ts';
import { streamsOf } from '../levels.ts';
import type { Level } from '../levels.ts';
import { coversRoadEnd, creaseLines, flapsCollide, foldLineKey, mirrorAcross, onFlap, tileKey, underFlap } from './rules.ts';
import type { CreaseLine, FoldCandidate } from './types.ts';

export interface Path {
  points: THREE.Vector2[];
  length: number;
  sample(dist: number): THREE.Vector2;
  /** The path point nearest to (x, z): its arc length and how far away it is. */
  nearest(x: number, z: number): { dist: number; off: number };
}

/** The road someone walks on: the main road or the index of a detour. */
export type Leg = 'main' | number;

export interface RouteDetour {
  fold: string;
  line: FoldCandidate;
  path: Path;
  /** Arc lengths on the main road where the shut flap's edge lies: walkers leave at `from` and return at `to`. */
  from: number;
  to: number;
}

export interface Route {
  main: Path;
  detours: RouteDetour[];
  sample(leg: Leg, dist: number): THREE.Vector2;
  /** Road left to the lotus, on the current leg and whatever follows it. */
  remaining(leg: Leg, dist: number): number;
}

export function createPath(points: THREE.Vector2[]): Path {
  const segments: { a: THREE.Vector2; b: THREE.Vector2; len: number; startDist: number }[] = [];
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = points[i].distanceTo(points[i + 1]);
    segments.push({ a: points[i], b: points[i + 1], len, startDist: length });
    length += len;
  }
  const sample = (dist: number) => {
    const d = Math.max(0, Math.min(dist, length));
    for (const seg of segments) {
      if (d <= seg.startDist + seg.len) {
        const t = (d - seg.startDist) / seg.len;
        return new THREE.Vector2(seg.a.x + (seg.b.x - seg.a.x) * t, seg.a.y + (seg.b.y - seg.a.y) * t);
      }
    }
    return points[points.length - 1].clone();
  };
  const nearest = (x: number, z: number) => {
    let best = { dist: 0, off: Infinity };
    for (const { a, b, len, startDist } of segments) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.y) * (b.y - a.y)) / (len * len)));
      const off = Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - z);
      if (off < best.off - 1e-9) best = { dist: startDist + t * len, off };
    }
    return best;
  };
  return { points, length, sample, nearest };
}

/** How far along a path each of its bends lies. */
export function bendsOf({ points }: Path) {
  const at: number[] = [];
  let dist = 0;
  for (let i = 1; i < points.length - 1; i++) at.push((dist += points[i].distanceTo(points[i - 1])));
  return at;
}

/** Arc lengths at which a path crosses a crease line. */
export function crossings({ points }: Path, c: CreaseLine) {
  const at: number[] = [];
  let start = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [da, db] = [points[i], points[i + 1]].map((p) => (p.x - c.px) * c.nx + (p.y - c.pz) * c.nz);
    const len = points[i].distanceTo(points[i + 1]);
    if (da < 0 !== db < 0) at.push(start + (len * da) / (da - db));
    start += len;
  }
  return at;
}

const landedEnds = (line: FoldCandidate, points: THREE.Vector2[], main: Path) =>
  [points[0], points[points.length - 1]].map((p) => {
    const m = mirrorAcross(line, p.x, p.y);
    return main.nearest(m.x, m.y);
  });

const flipLine = (key: string) => creaseLines('flip').find((c) => foldLineKey('flip', c) === key);

/** One route per road, in the order of level.roads; only road 0 has detours. */
export function createRoutes(level: Level): Route[] {
  return level.roads.map((points, road) => {
    const main = createPath(points);
    const detours = (road === 0 ? (level.detours ?? []) : []).map(({ fold, points }): RouteDetour => {
      const line = flipLine(fold);
      if (!line) throw new Error(`${level.id}: detour on unknown crease "${fold}"`);
      const [from, to] = landedEnds(line, points, main);
      return { fold, line, path: createPath(points), from: from.dist, to: to.dist };
    });
    return {
      main,
      detours,
      sample: (leg: Leg, dist: number) => (leg === 'main' ? main : detours[leg].path).sample(dist),
      remaining: (leg: Leg, dist: number) => (leg === 'main' ? main.length - dist : detours[leg].path.length - dist + main.length - detours[leg].to),
    };
  });
}

/** The tiles a road crosses, 'col,row'; no tower may stand on them. */
export function roadTilesOf(roadPoints: THREE.Vector2[]): Set<string> {
  const main = createPath(roadPoints);
  const index = (v: number) => Math.floor((v + BOARD_SIZE / 2) / TILE_SIZE);
  const crossed = new Set<string>();
  for (let d = 0.1; d < main.length - 0.05; d += 0.1) {
    const p = main.sample(d);
    // A road along a tile border belongs to the tiles on both sides.
    for (const side of [-0.01, 0.01]) crossed.add(tileKey(index(p.x + side), index(p.y + side)));
  }
  return crossed;
}

const EDGE = 8;

const tileOf = (v: number) => Math.floor((v + BOARD_SIZE / 2) / TILE_SIZE);
/** The tiles a point touches, also where it lies on a tile edge. */
const tilesAt = (p: THREE.Vector2) => [-0.01, 0.01].flatMap((dx) => [-0.01, 0.01].map((dz) => tileKey(tileOf(p.x + dx), tileOf(p.y + dz))));

/** Everything geometrically wrong with a level's roads, streams, folds and detours; empty when it is sound. */
export function validateLevel(level: Level): string[] {
  const problems: string[] = [];
  const several = level.roads.length > 1;
  const lotus = level.roads[0][level.roads[0].length - 1];
  const lotusTiles = new Set(tilesAt(lotus));
  const tiles = level.roads.map((road) => roadTilesOf(road));
  level.roads.forEach((road, r) => {
    const name = several ? `roads[${r}]` : 'road';
    const end = road[road.length - 1];
    if (end.distanceTo(lotus) > 1e-6) problems.push(`${name}: ends at (${end.x},${end.y}), not at the lotus (${lotus.x},${lotus.y}) where the first road ends`);
    // The road's tiles come from sampling it a step in from each end; an end that only grazes its tile would leave that tile free for a tower.
    // A road's own tiles, not every road's: a stub inside the lotus tile, or a gate on another road, has none of its own to enter.
    if (r && [...tiles[r]].every((k) => lotusTiles.has(k))) problems.push(`${name}: has no tile of its own before the lotus`);
    for (const i of [0, road.length - 1]) {
      const near = tilesAt(road[i]);
      if (!near.some((k) => tiles[r].has(k))) problems.push(`${name}[${i}]: this end barely enters tile ${near[0]}; put it on a tile centre line or a tile edge`);
    }
    tiles.slice(0, r).forEach((other, o) => {
      const shared = [...tiles[r]].filter((k) => other.has(k) && !lotusTiles.has(k));
      if (shared.length) problems.push(`roads[${o}] and roads[${r}] share tile ${shared.join(' ')}: roads meet only at the lotus`);
    });
  });
  level.waves.forEach((w, i) => streamsOf(w).forEach((st, j) => {
    const name = j ? `waves[${i}].also[${j - 1}]` : `waves[${i}]`;
    if (st.road !== undefined && !(Number.isInteger(st.road) && st.road >= 0 && st.road < level.roads.length)) problems.push(`${name}.road: ${st.road} is not a road of this level, which has ${level.roads.length}`);
    if (j && st.kamioruBoss) problems.push(`${name}: Kami-Oru walks only in the first stream of a wave`);
    // The cut show draws one telling Hasami at a time; two in one wave would cut unseen.
    if (j && st.hasamiBoss) problems.push(`${name}: Hasami walks only in the first stream of a wave`);
    if (several && st.kamioruBoss) problems.push(`${name}: Kami-Oru is not supported yet on a level with several roads`);
  }));
  if (several && level.detours?.length) problems.push('detours: not supported yet on a level with several roads');
  for (const key of [...(level.allow?.folds ?? []), ...(level.starterFolds ?? [])]) {
    const type = key.split(' ')[0];
    const known = (type === 'wall' || type === 'pleat' || type === 'flip') && creaseLines(type).some((c) => foldLineKey(type, c) === key);
    if (!known) problems.push(`fold "${key}" is not a crease of the sheet`);
  }
  const main = createPath(level.roads[0]);
  (level.detours ?? []).forEach(({ fold, points }, i) => {
    const bad = (text: string) => problems.push(`detour ${i + 1} on "${fold}": ${text}`);
    const line = flipLine(fold);
    if (!line) return bad('not a flip crease of the sheet');
    if (points.length < 2) return bad('needs at least two points');
    if (level.allow?.folds && !level.allow.folds.includes(fold)) bad('the level does not offer this fold');
    if (coversRoadEnd(level, line)) bad('the flap carries or covers the gate or the lotus');
    for (const other of level.detours!.slice(0, i)) {
      const otherLine = flipLine(other.fold);
      if (otherLine && flapsCollide(line, otherLine)) bad(`the flap would lie on the flap of "${other.fold}"`);
    }
    points.forEach((p) => {
      if (!onFlap(line, p.x, p.y) || Math.max(Math.abs(p.x), Math.abs(p.y)) > EDGE) bad(`point (${p.x},${p.y}) lies outside the flap`);
    });
    for (const p of [points[0], points[points.length - 1]]) {
      if (Math.abs(Math.max(Math.abs(p.x), Math.abs(p.y)) - EDGE) > 1e-6) bad(`end (${p.x},${p.y}) is not on the flap's free edge`);
    }
    const [from, to] = landedEnds(line, points, main);
    for (const end of [from, to]) if (end.off > 0.05) bad(`an end misses the main road by ${end.off.toFixed(2)}`);
    if (from.dist >= to.dist) return bad('runs against the road');
    const steps = Math.ceil((to.dist - from.dist) / 0.05);
    for (let k = 0; k <= steps; k++) {
      const p = main.sample(from.dist + ((to.dist - from.dist) * k) / steps);
      if (underFlap(line, p.x, p.y)) continue;
      bad(`the main road at (${p.x.toFixed(2)},${p.y.toFixed(2)}) is not under the flap`);
      break;
    }
    for (const dist of [from.dist - 0.1, to.dist + 0.1]) {
      const p = main.sample(dist);
      if (underFlap(line, p.x, p.y)) bad(`the main road runs on under the flap past the junction at (${p.x.toFixed(2)},${p.y.toFixed(2)})`);
    }
  });
  return problems;
}
