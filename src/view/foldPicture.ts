// Small SVG pictures of the sheet, drawn from the same fold maths and the same angle as the real one.
import * as THREE from 'three';
import { BOARD_SIZE } from '../gameDefs.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../foldEngine.ts';
import type { FoldInput, FoldType } from '../foldEngine.ts';
import type { Level } from '../levels.ts';
import { creaseLines, foldLineKey, tileToCenter } from '../sim/rules.ts';
import { toRestView } from './framing.ts';

type Line = Pick<FoldInput, 'type' | 'px' | 'pz' | 'nx' | 'nz'>;
type Flat = [x: number, z: number];

/** Where a crease of this type bends the paper, as distances from its line. */
const BENDS: Record<FoldType, number[]> = { wall: [0], flip: [0], pleat: [-1.5, 0, 1.5] };

/** The part of a convex polygon where from <= d <= to. */
function strip(poly: Flat[], d: (p: Flat) => number, from: number, to: number): Flat[] {
  const keep = (points: Flat[], side: (p: Flat) => number) =>
    points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length];
      const [a, b] = [side(p), side(q)];
      const cut: Flat[] = a * b < 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]] : [];
      return a >= 0 ? [p, ...cut] : cut;
    });
  return keep(keep(poly, (p) => d(p) - from), (p) => to - d(p));
}

const area = (pts: number[][]) => pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0);
const path = (pts: number[][]) => `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;

const svg = (half: number, body: string) =>
  `<svg class="sheet" viewBox="${[-1.46, -1.22, 2.92, 2.2].map((v) => (v * half).toFixed(2)).join(' ')}" stroke-width="${half * 0.055}" aria-hidden="true">${body}</svg>`;

/** The sheet with one crease, folded or flat. `half` zooms in: half the edge length of the piece of paper shown. */
export function foldPicture(line: Line, folded: boolean, half = BOARD_SIZE / 2): string {
  const fold: FoldInput = { ...line, progress: folded ? 1 : 0 };
  updateFoldFrames([fold]);
  const d = ([x, z]: Flat) => (x - line.px) * line.nx + (z - line.pz) * line.nz;
  const square: Flat[] = [[-half, -half], [half, -half], [half, half], [-half, half]];
  const at = new THREE.Vector3();
  const show = ([x, z]: Flat) => {
    evaluatePointThroughFolds(x, 0, z, at, null, null, [fold]);
    const { right, up, near } = toRestView(at);
    return [right, -up, near];
  };
  const edges = [-99, ...BENDS[line.type], 99];
  const faces = edges.slice(1).map((to, i) => {
    const flat = strip(square, d, edges[i], to);
    const pts = flat.map(show);
    // Seen from behind, a face winds the other way round.
    const back = area(pts) < 0;
    const moves = edges[i] >= 0 && line.type !== 'pleat';
    const cls = !folded ? (moves ? 'flap' : 'top') : back ? 'back' : moves || (line.type === 'pleat' && i === 2) ? 'lit' : line.type === 'pleat' && i === 1 ? 'shade' : 'top';
    return { pts, cls, near: line.type === 'flip' ? i : pts.reduce((s, p) => s + p[2], 0) / pts.length };
  });
  const body = faces.filter((f) => f.pts.length > 2).sort((a, b) => a.near - b.near).map((f) => `<path class="${f.cls}" d="${path(f.pts)}"/>`);
  const ends = strip(square, d, 0, 99).filter((p) => Math.abs(d(p)) < 1e-6).map(show);
  if (ends.length === 2) body.push(`<path class="crease${folded ? '' : ' open'}" d="${path(ends)}"/>`);
  return svg(half, body.join(''));
}

/** One tile cut on two sides and pulled up as a platform. */
export function kirigamiPicture(): string {
  const p = (x: number, y: number, z: number) => {
    const { right, up } = toRestView(at.set(x, y, z));
    return [right, -up];
  };
  const at = new THREE.Vector3();
  const [half, r, h] = [3, 1.15, 1.7];
  const quad = (cls: string, ...pts: number[][]) => `<path class="${cls}" d="${path(pts)}"/>`;
  return svg(half, [
    quad('top', p(-half, 0, -half), p(half, 0, -half), p(half, 0, half), p(-half, 0, half)),
    quad('shade', p(-r, 0, r), p(r, 0, r), p(r, h, r), p(-r, h, r)),
    quad('back', p(r, 0, r), p(r, 0, -r), p(r, h, -r), p(r, h, r)),
    quad('lit', p(-r, h, -r), p(r, h, -r), p(r, h, r), p(-r, h, r)),
    quad('crease', p(-r, h, r), p(r, h, r)),
  ].join(''));
}

const flatView = (x: number, z: number, y = 0) => {
  const { right, up } = toRestView(new THREE.Vector3(x, y, z));
  return [right, -up];
};
/** The two ends of a crease on the board, like 'wall x=-4'. */
export const creaseEnds = (key: string) => creaseLines(key.split(' ')[0] as FoldType).find((c) => foldLineKey(key.split(' ')[0] as FoldType, c) === key)!;
/** A crease drawn on the flat sheet, like 'wall x=-4'. */
function creaseMark(key: string, cls = 'crease') {
  const { a, b } = creaseEnds(key);
  return `<path class="${cls}" d="M${[a, b].map((p) => flatView(p.x, p.y).map((v) => v.toFixed(2)).join(' ')).join('L')}"/>`;
}
const H = BOARD_SIZE / 2;
const flatSheet = `<path class="top" d="${path([[-H, -H], [H, -H], [H, H], [-H, H]].map(([x, z]) => flatView(x, z)))}"/>`;

/** The sheet of a level as it lies on the desk: its roads from their gates to the lotus. `solved` adds the crease of its idea, which is the first fold it offers. */
export function levelPicture(level: Level, solved: boolean): string {
  const roads = level.roads.map((road) => road.map((p) => flatView(p.x, p.y)));
  const d = roads.map((road) => `M${road.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join('L')}`).join('');
  const lotus = roads[0][roads[0].length - 1];
  const at = ([x, y]: number[], cls: string, marks: string) => `<g class="${cls}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)})">${marks}</g>`;
  const wet = [...(level.wet ?? [])].map((key) => {
    const { x, z } = tileToCenter(...(key.split(',').map(Number) as [number, number]));
    return path([[x - 1, z - 1], [x + 1, z - 1], [x + 1, z + 1], [x - 1, z + 1]].map(([u, v]) => flatView(u, v)));
  }).join('');
  return svg(H, [
    flatSheet,
    wet && `<path class="wet" d="${wet}"/>`,
    `<path class="road-edge" d="${d}"/><path class="road" d="${d}"/>`,
    ...(level.starterFolds ?? []).map((key) => creaseMark(key, 'given')),
    solved && level.allow?.folds ? creaseMark(level.allow.folds[0]) : '',
    ...roads.map(([gate]) => at(gate, 'gate', '<path d="M-1.5-2.5Q0-2.1 1.5-2.5M-1.2-1.6H1.2M-.85-2.2V.3M.85-2.2V.3"/>')),
    at(lotus, 'lotus', '<path d="M0 .5C-1.7.5-2.1-.7-2-1.3-1.2-1.3-.7-.9-.5-.5-.8-1.3-.4-2 0-2.4.4-2 .8-1.3.5-.5.7-.9 1.2-1.3 2-1.3 2.1-.7 1.7.5 0 .5Z"/>'),
  ].join(''));
}
