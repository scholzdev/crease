import * as THREE from 'three';
import { getWashiImage } from './paperMaterials.ts';
import { cutAlongGrid, updateNormals } from './view/sheetGrid.ts';

type EvalPoint = (x: number, y: number, z: number, out: THREE.Vector3) => void;

export interface RoadStrip {
  group: THREE.Group;
  update(evalPoint: EvalPoint): void;
  dispose(): void;
}

export interface RoadStripOptions {
  width?: number;
  height?: number;
  /** Gold kinpaku paper with dark edges and clear arrows, ending flush at both ends: a road printed on the back. */
  gold?: boolean;
  /** Glued to the underside of the sheet. */
  under?: boolean;
}

const PAPER_Y = 0.015; // flat height of the board surface used by updatePaperGeometry
const TENT = 0.014; // the folded corner rises to a soft ridge along its middle crease
const BOTTOM = -0.002;
const UNDER_Y = -0.028; // flat height of the sheet's back
const INSET = 0.04;
const TILE = 3.2; // world length of one texture tile: chevrons at 1/4 and 3/4, cross-fold at the seam
const TEX_W = 1024;
const TEX_H = 288;
const SEG_COLORS = ['#a99a93', '#7f8995']; // taupe and slate, as in road_2_folded_ribbon
const GOLD_COLORS = ['#e3b04b', '#d9a23c'];

function goldCanvas(base: string, emboss: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  // gold leaf: overlapping torn squares, some brighter, some worn
  for (let k = 0; k < 90; k++) {
    const size = 40 + Math.random() * 90;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,232,160,0.13)' : 'rgba(140,86,14,0.09)';
    ctx.fillRect(Math.random() * TEX_W - 40, Math.random() * TEX_H - 40, size, size);
  }
  ctx.fillStyle = '#7a4c10';
  ctx.fillRect(0, 0, TEX_W, 24);
  ctx.fillRect(0, TEX_H - 24, TEX_W, 24);
  ctx.fillStyle = 'rgba(255,240,190,0.75)';
  ctx.fillRect(0, 24, TEX_W, 5);
  ctx.fillRect(0, TEX_H - 29, TEX_W, 5);
  if (!emboss) return canvas;
  ctx.strokeStyle = ctx.fillStyle = '#7a4c10';
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let x = TEX_W / 8; x < TEX_W; x += TEX_W / 4) {
    ctx.beginPath();
    // Long and narrow: the slanted camera would turn a short head into a triangle that points sideways.
    ctx.moveTo(x - 74, TEX_H / 2 - 42);
    ctx.lineTo(x + 80, TEX_H / 2);
    ctx.lineTo(x - 74, TEX_H / 2 + 42);
    ctx.lineTo(x - 34, TEX_H / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  return canvas;
}

function paperCanvas(base: string, emboss: boolean, bump: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.fillStyle = bump ? '#808080' : base;
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  const washi = bump ? null : getWashiImage();
  if (washi) {
    const img = washi as HTMLImageElement;
    const sw = img.width || TEX_W;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(washi, 0, 0, sw, (sw * TEX_H) / TEX_W, 0, 0, TEX_W, TEX_H);
    ctx.restore();
  }

  ctx.lineCap = 'round';
  for (let k = 0; k < 900; k++) {
    const x = Math.random() * TEX_W;
    const y = Math.random() * TEX_H;
    const a = Math.random() * Math.PI;
    const l = 6 + Math.random() * 24;
    const light = Math.random() > 0.5;
    ctx.strokeStyle = bump
      ? light ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'
      : light ? 'rgba(255,250,240,0.16)' : 'rgba(60,50,40,0.14)';
    ctx.lineWidth = 0.6 + Math.random() * 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  const line = (pts: number[][], style: string, lw: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  };

  // Edge bands: what the side walls sample (v near 0 / 1).
  const edge = bump ? '#404040' : 'rgba(35,28,22,0.38)';
  line([[0, 3], [TEX_W, 3]], edge, 8);
  line([[0, TEX_H - 3], [TEX_W, TEX_H - 3]], edge, 8);
  if (!bump) {
    line([[0, 9], [TEX_W, 9]], 'rgba(255,250,240,0.35)', 2);
    line([[0, TEX_H - 9], [TEX_W, TEX_H - 9]], 'rgba(255,250,240,0.22)', 2);
  }

  if (emboss) {
    const mid = TEX_H / 2;
    // centre valley crease
    if (bump) line([[0, mid], [TEX_W, mid]], '#585858', 4);
    else {
      line([[0, mid], [TEX_W, mid]], 'rgba(40,32,26,0.16)', 2);
      line([[0, mid + 2.5], [TEX_W, mid + 2.5]], 'rgba(255,250,240,0.22)', 1.5);
    }
    // cross fold at the tile seam (half on each edge so the repeat closes it)
    for (const x of [0, TEX_W]) {
      if (bump) line([[x, 0], [x, TEX_H]], '#606060', 6);
      else {
        line([[x, 0], [x, TEX_H]], 'rgba(40,32,26,0.14)', 4);
        line([[x + 3, 0], [x + 3, TEX_H]], 'rgba(255,250,240,0.2)', 2);
      }
    }
    // lengthwise hem crease near one edge
    const hem = TEX_H * 0.22;
    if (bump) line([[0, hem], [TEX_W, hem]], '#5a5a5a', 3);
    else {
      line([[0, hem], [TEX_W, hem]], 'rgba(40,32,26,0.13)', 2);
      line([[0, hem + 2], [TEX_W, hem + 2]], 'rgba(255,250,240,0.28)', 1.5);
    }
    // small pressed crease arrows along the centre, pointing the walking direction (+u)
    ctx.lineJoin = 'round';
    for (const cx of [TEX_W * 0.25, TEX_W * 0.75]) {
      const shaft = (dx: number, dy: number) => [[cx - 60 + dx, mid + dy], [cx + 26 + dx, mid + dy]];
      const head = (dx: number, dy: number) => [[cx + 6 + dx, mid - 16 + dy], [cx + 26 + dx, mid + dy], [cx + 6 + dx, mid + 16 + dy]];
      if (bump) {
        line(shaft(0, 0), '#3a3a3a', 4);
        line(head(0, 0), '#3a3a3a', 4);
      } else {
        for (const f of [shaft, head]) {
          line(f(1, 1.5), 'rgba(40,32,26,0.24)', 2);
          line(f(-1, -1), 'rgba(255,250,240,0.4)', 1.5);
        }
      }
    }
  }
  return canvas;
}

function canvasTex(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

interface Piece {
  geo: THREE.BufferGeometry;
  base: Float32Array; // flat x, height offset above the paper, z
}

class Builder {
  pos: number[] = [];
  uv: number[] = [];
  polys: number[][] = [];
  vert(x: number, y: number, z: number, u: number, v: number): number {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.polys.push([a, b, c, d]);
  }
  /** Vertical wall hanging from `top` down to the paper along a polyline. */
  wall(pts: { x: number; y?: number; z: number; u: number; v: number }[], top: number, bottom: number) {
    let prev = -1;
    for (const p of pts) {
      const t = this.vert(p.x, p.y ?? top, p.z, p.u, p.v);
      const b = this.vert(p.x, bottom, p.z, p.u, p.v);
      if (prev >= 0) this.quad(prev, prev + 1, b, t);
      prev = t;
    }
  }
}

export function createRoadStrip(roadPoints: THREE.Vector2[], opts: RoadStripOptions = {}): RoadStrip {
  const half = (opts.width ?? 0.9) / 2;
  const H = opts.height ?? 0.05;
  const tent = opts.gold ? 0.004 : TENT;
  const inset = opts.gold ? 0 : INSET;

  const group = new THREE.Group();
  const pieces: Piece[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const bumpStrip = canvasTex(paperCanvas('', true, true), false);
  const bumpFlap = canvasTex(paperCanvas('', false, true), false);
  texs.push(bumpStrip, bumpFlap);
  const stripMats: THREE.MeshStandardMaterial[] = [];
  const flapMats: THREE.MeshStandardMaterial[] = [];
  for (const hex of opts.gold ? GOLD_COLORS : SEG_COLORS) {
    const mk = (base: string, emboss: boolean, bump: THREE.Texture) => {
      const map = canvasTex(opts.gold ? goldCanvas(base, emboss) : paperCanvas(base, emboss, false), true);
      texs.push(map);
      const m = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.0, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
      if (opts.gold) Object.assign(m, { bumpMap: null, roughness: 0.5, metalness: 0.22 });
      mats.push(m);
      return m;
    };
    stripMats.push(mk(hex, true, bumpStrip));
    flapMats.push(mk(hex, false, bumpFlap));
  }

  const finish = (b: Builder, mat: THREE.Material, shadow = true) => {
    const index = cutAlongGrid(b.pos, b.uv, b.polys); // appends to pos and uv
    const geo = new THREE.BufferGeometry();
    const base = new Float32Array(b.pos);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(base), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(base.length), 3));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // vertices move with the folds
    group.add(mesh);
    geos.push(geo);
    pieces.push({ geo, base });
  };

  const P = roadPoints;
  const last = P.length - 1;
  const dirs: THREE.Vector2[] = [];
  for (let i = 0; i < last; i++) dirs.push(P[i + 1].clone().sub(P[i]).normalize());

  // Per-corner mitre shifts (used for non-90 turns) and 90-degree flag.
  const is90 = (k: number) => Math.abs(dirs[k - 1].dot(dirs[k])) < 0.01;
  const mitre = (k: number) => {
    const d1 = dirs[k - 1], d2 = dirs[k];
    const n1 = new THREE.Vector2(-d1.y, d1.x), n2 = new THREE.Vector2(-d2.y, d2.x);
    const m = n1.clone().add(n2);
    if (m.length() < 1e-3) return { s1: 0, s2: 0 };
    m.normalize();
    const len = Math.min(half * 3, half / Math.max(0.2, m.dot(n1)));
    m.multiplyScalar(len);
    return { s1: m.dot(d1), s2: m.dot(d2) };
  };

  for (let i = 0; i < last; i++) {
    const a = P[i], bPt = P[i + 1], d = dirs[i];
    const n = new THREE.Vector2(-d.y, d.x);
    const len = a.distanceTo(bPt);
    const startCorner = i > 0;
    const endCorner = i < last - 1;
    const startMit = startCorner && !is90(i) ? mitre(i) : null;
    const endMit = endCorner && !is90(i + 1) ? mitre(i + 1) : null;
    const sS = (w: number) => (!startCorner ? inset : startMit ? w * startMit.s2 : half);
    const sE = (w: number) => (!endCorner ? -inset : endMit ? w * endMit.s1 : -half);

    const b = new Builder();
    const grid: number[][] = [];
    const pt: { x: number; z: number; u: number; v: number }[][] = [];
    for (const r of [0, 1]) {
      grid.push([]);
      pt.push([]);
      for (const w of [-1, 1]) {
        const along = r ? len + sE(w) : sS(w);
        const x = a.x + d.x * along + n.x * w * half;
        const z = a.y + d.y * along + n.y * w * half;
        const u = (along - len / 2) / TILE + 0.25;
        grid[r].push(b.vert(x, H, z, u, (w + 1) / 2));
        pt[r].push({ x, z, u, v: w < 0 ? 0.02 : 0.98 });
      }
    }
    b.quad(grid[0][0], grid[0][1], grid[1][1], grid[1][0]);
    for (const j of [0, 1]) b.wall(pt.map((row) => row[j]), H, BOTTOM);
    if (opts.gold) for (const r of [startCorner ? -1 : 0, endCorner ? -1 : 1]) if (r >= 0) b.wall(pt[r], H, BOTTOM);
    finish(b, stripMats[i % 2]);

    // 90-degree corner, folded like road_2: the outer corner is folded under along the diagonal, leaving a
    // triangle whose middle crease (inner corner -> chamfer midpoint) rises to a soft ridge. Each half takes the colour
    // of the strip it continues.
    if (endCorner && !endMit) {
      const d1 = d, d2 = dirs[i + 1];
      const at = (s: number, t: number, y: number) =>
        new THREE.Vector3(bPt.x + half * (s * d1.x + t * d2.x), y, bPt.y + half * (s * d1.y + t * d2.y));
      const I = at(-1, 1, H), A = at(-1, -1, H), M = at(0, 0, H + tent), Bq = at(1, 1, H);
      // Distance from the cut outer corner, so its dark edge runs on around the bend.
      const cutDist = (q: THREE.Vector3) => ((q.x - bPt.x) * (d2.x - d1.x) + (q.z - bPt.y) * (d2.y - d1.y)) / Math.SQRT2;
      const fill = (f: Builder, p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3) => {
        // Wind counter-clockwise seen from above, so the face normals point up.
        if (p1.clone().sub(p0).cross(p2.clone().sub(p0)).y < 0) [p1, p2] = [p2, p1];
        f.polys.push([p0, p1, p2].map((q) => f.vert(q.x, q.y, q.z, q.x / TILE, opts.gold ? Math.max(0.02, cutDist(q) / (2 * half)) : q.z / TILE)));
      };
      const edge = (p: THREE.Vector3, q: THREE.Vector3) =>
        [p, q].map(({ x, y, z }) => ({ x, y, z, u: x / TILE, v: 0.98 }));
      for (const [p, mat] of [[A, flapMats[i % 2]], [Bq, flapMats[(i + 1) % 2]]] as const) {
        const f = new Builder();
        fill(f, I, p, M);
        f.wall(edge(p, M), H, BOTTOM);
        finish(f, mat);
      }
    }
  }

  const v = new THREE.Vector3();
  return {
    group,
    update(evalPoint) {
      for (const { geo, base } of pieces) {
        const arr = geo.attributes.position.array as Float32Array;
        for (let i = 0; i < base.length; i += 3) {
          evalPoint(base[i], opts.under ? UNDER_Y - base[i + 1] : PAPER_Y + base[i + 1], base[i + 2], v);
          arr[i] = v.x;
          arr[i + 1] = v.y;
          arr[i + 2] = v.z;
        }
        geo.attributes.position.needsUpdate = true;
        updateNormals(geo);
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
