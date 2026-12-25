// A thin flat band along a polyline on the sheet: show-through, landing preview and the route shimmer.
import * as THREE from 'three';
import { cutAlongGrid } from './sheetGrid.ts';

export interface Ribbon {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Lays the band on the paper, `y` above the flat sheet (negative on the back). */
  place(evalPoint: (x: number, y: number, z: number, out: THREE.Vector3) => void, y: number): void;
  dispose(): void;
}

/** The texture's u runs with the road, one repeat every `tile` units, or once over the whole length without it. */
export function createRibbon(points: THREE.Vector2[], width: number, map: THREE.Texture, tile?: number): Ribbon {
  const half = width / 2;
  const dirs = points.slice(1).map((p, i) => p.clone().sub(points[i]).normalize());

  // Cross sections, two edge points each. A bend has three, all sharing the inner corner; the outer corner is cut off like the paper road's.
  const rows: { edges: [THREE.Vector2, THREE.Vector2]; along: number }[] = [];
  const section = (p: THREE.Vector2, d: THREE.Vector2, shift: number, along: number) => {
    const at = (w: number) => new THREE.Vector2(p.x + d.x * shift - d.y * w, p.y + d.y * shift + d.x * w);
    rows.push({ edges: [at(-half), at(half)], along: along + shift });
  };
  let total = 0;
  points.forEach((p, i) => {
    if (i) total += p.distanceTo(points[i - 1]);
    const [d1, d2] = [dirs[i - 1], dirs[i]];
    if (!d1 || !d2) return section(p, d1 ?? d2, 0, total);
    const turn = d1.x * d2.y - d1.y * d2.x;
    const cut = half * Math.sqrt((1 - d1.dot(d2)) / (1 + d1.dot(d2)));
    section(p, d1, -cut, total);
    const { edges } = rows[rows.length - 1];
    rows.push({ edges: turn > 0 ? [p, edges[1]] : [edges[0], p], along: total });
    section(p, d2, cut, total);
  });

  const flat: number[] = [];
  const uv: number[] = [];
  const quads: number[][] = [];
  rows.forEach((row, i) => {
    row.edges.forEach((e, side) => {
      flat.push(e.x, 0, e.y);
      uv.push(row.along / (tile ?? total), side);
    });
    const at = i * 2;
    if (i) quads.push([at - 2, at - 1, at + 1, at]);
  });
  const index = cutAlongGrid(flat, uv, quads);

  const geo = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(flat.length), 3);
  geo.setAttribute('position', position);
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; // its vertices move with the folds
  const out = new THREE.Vector3();
  return {
    mesh,
    place(evalPoint, y) {
      for (let i = 0; i < position.count; i++) {
        evalPoint(flat[i * 3], y, flat[i * 3 + 2], out);
        position.setXYZ(i, out.x, out.y, out.z);
      }
      position.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Gold ink seen through the washi: soft body, dashed edges, faint arrows. One tile is 1.6 units long. */
export const createShowThroughTexture = () => {
  const tex = canvasTexture(256, 144, (ctx) => {
    ctx.filter = 'blur(2px)';
    ctx.fillStyle = 'rgba(176, 124, 34, 0.42)';
    ctx.fillRect(0, 12, 256, 120);
    ctx.strokeStyle = 'rgba(122, 78, 12, 0.95)';
    ctx.lineWidth = 8;
    ctx.setLineDash([42, 22]);
    for (const y of [14, 130]) {
      ctx.beginPath();
      ctx.moveTo(11, y);
      ctx.lineTo(267, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(91, 51);
    ctx.lineTo(168, 72);
    ctx.lineTo(91, 93);
    ctx.lineTo(111, 72);
    ctx.closePath();
    ctx.fillStyle = 'rgba(122, 78, 12, 0.95)';
    ctx.fill();
  });
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
};

/** One bright band with soft ends; move it along the road with the texture offset. */
export const createShimmerTexture = () =>
  canvasTexture(256, 32, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, 'rgba(255, 226, 140, 0)');
    g.addColorStop(0.35, 'rgba(255, 216, 112, 0)');
    g.addColorStop(0.6, 'rgba(255, 206, 96, 0.6)');
    g.addColorStop(0.65, 'rgba(255, 206, 96, 0)');
    g.addColorStop(1, 'rgba(255, 226, 140, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 32);
  });
