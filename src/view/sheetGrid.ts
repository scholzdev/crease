// The triangle grid of the folded sheet. A road is cut along the lines of this grid and stands on its triangles, so it
// bends exactly where the paper bends: whatever corner the paper cuts, the road cuts too.
import * as THREE from 'three';
import { BOARD_SIZE } from '../gameDefs.ts';

/** Quarter tiles hit the feet of a pleat (1.5 off its crease), and the alternating diagonals every 45° crease. */
export const SHEET_CELL = 0.25;
const SEGS = BOARD_SIZE / SHEET_CELL;
const EPS = 1e-4;

/** Grid lines `x * a + z * b = k * step`. */
const LINES = [[1, 0, SHEET_CELL], [0, 1, SHEET_CELL], [1, 1, 2 * SHEET_CELL], [1, -1, 2 * SHEET_CELL]];

export function createSheetGeometry() {
  const geo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, SEGS, SEGS).rotateX(-Math.PI / 2);
  const index: number[] = [];
  for (let j = 0; j < SEGS; j++)
    for (let i = 0; i < SEGS; i++) {
      const a = i + j * (SEGS + 1), b = a + SEGS + 1, c = b + 1, d = a + 1;
      index.push(...((i + j) % 2 ? [a, b, d, b, c, d] : [a, b, c, a, c, d]));
    }
  return geo.setIndex(index);
}

/**
 * Cuts convex polygons (corner lists into `pos`, which holds flat x, height, flat z) along every grid line they cross.
 * Appends the new corners to `pos` and `uv` and returns the triangle index.
 */
export function cutAlongGrid(pos: number[], uv: number[], polys: number[][]): number[] {
  for (const [a, b, step] of LINES) {
    const cuts = new Map<string, number>(); // neighbours share their cut corners
    const cut = (v: number, w: number, t: number, k: number) => {
      const key = v < w ? `${v},${w},${k}` : `${w},${v},${k}`;
      let at = cuts.get(key);
      if (at === undefined) {
        at = pos.length / 3;
        for (const [list, size] of [[pos, 3], [uv, 2]] as const)
          for (let c = 0; c < size; c++) list.push(list[v * size + c] + (list[w * size + c] - list[v * size + c]) * t);
        cuts.set(key, at);
      }
      return at;
    };
    polys = polys.flatMap((poly) => {
      const pieces: number[][] = [];
      for (;;) {
        const s = poly.map((v) => (pos[v * 3] * a + pos[v * 3 + 2] * b) / step);
        const k = Math.floor(Math.min(...s) + EPS) + 1; // the lowest line above the lowest corner
        if (k > Math.max(...s) - EPS) return [...pieces, poly];
        const below: number[] = [], above: number[] = [];
        poly.forEach((v, i) => {
          const n = (i + 1) % poly.length;
          if (s[i] < k + EPS) below.push(v);
          if (s[i] > k - EPS) above.push(v);
          if (Math.min(s[i], s[n]) >= k - EPS || Math.max(s[i], s[n]) <= k + EPS) return;
          const c = cut(v, poly[n], (k - s[i]) / (s[n] - s[i]), k);
          below.push(c);
          above.push(c);
        });
        pieces.push(below);
        poly = above;
      }
    });
  }
  return polys.flatMap((poly) => poly.slice(2).flatMap((v, i) => [poly[0], poly[i + 1], v]));
}

/** computeVertexNormals of three.js without its per-corner calls: it was two thirds of the cost of a moving sheet. */
export function updateNormals({ index, attributes: { position, normal } }: THREE.BufferGeometry) {
  const p = position.array, n = normal.array, tris = index!.array;
  n.fill(0);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2];
    const vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z;
    n[b] += x; n[b + 1] += y; n[b + 2] += z;
    n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  for (let i = 0; i < n.length; i += 3) {
    const len = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (len < 1e-6) n[i + 1] = 1; // paper folded flat onto itself: both sides cancel out, and no normal renders black
    else { n[i] /= len; n[i + 1] /= len; n[i + 2] /= len; }
  }
  normal.needsUpdate = true;
}

/** The point `height` above the folded sheet `geo` at flat (x, z), square to the paper. */
export function pointOnSheet({ attributes: { position, normal } }: THREE.BufferGeometry, x: number, z: number, height: number, out: THREE.Vector3) {
  const gx = x / SHEET_CELL + SEGS / 2, gz = z / SHEET_CELL + SEGS / 2;
  const i = THREE.MathUtils.clamp(Math.floor(gx), 0, SEGS - 1), j = THREE.MathUtils.clamp(Math.floor(gz), 0, SEGS - 1);
  const fx = gx - i, fz = gz - j;
  const a = i + j * (SEGS + 1), b = a + SEGS + 1, c = b + 1, d = a + 1;
  out.set(0, 0, 0);
  const add = (v: number, w: number) => {
    out.x += w * (position.getX(v) + height * normal.getX(v));
    out.y += w * (position.getY(v) + height * normal.getY(v));
    out.z += w * (position.getZ(v) + height * normal.getZ(v));
  };
  if ((i + j) % 2 === 0) {
    add(a, 1 - Math.max(fx, fz));
    add(fz > fx ? b : d, Math.abs(fx - fz));
    add(c, Math.min(fx, fz));
  } else if (fx + fz <= 1) {
    add(a, 1 - fx - fz);
    add(b, fz);
    add(d, fx);
  } else {
    add(c, fx + fz - 1);
    add(b, 1 - fx);
    add(d, 1 - fz);
  }
}
