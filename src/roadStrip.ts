import * as THREE from 'three';
import { getWashiImage } from './paperMaterials.ts';

type EvalPoint = (x: number, y: number, z: number, out: THREE.Vector3) => void;

export interface RoadStrip {
  group: THREE.Group;
  update(evalPoint: EvalPoint): void;
  dispose(): void;
}

export interface RoadStripOptions {
  width?: number;
  height?: number;
}

const PAPER_Y = 0.015; // flat height of the board surface used by updatePaperGeometry
const FLAP_LIFT = 0.006;
const BOTTOM = -0.002;
const INSET = 0.04;
const STEP = 0.2;
const ACROSS = 4;
const TILE = 3.2; // world length of one texture tile: chevrons at 1/4 and 3/4, cross-fold at the seam
const TEX_W = 1024;
const TEX_H = 288;
const SEG_COLORS = ['#8b7f74', '#7a868e'];
const BACK_TINT = '#d8c6ad';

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
    // embossed chevrons pointing along +u (the walking direction)
    ctx.lineJoin = 'round';
    for (const cx of [TEX_W * 0.25, TEX_W * 0.75]) {
      const chev = (dx: number, dy: number) => [[cx - 24 + dx, mid - 54 + dy], [cx + 22 + dx, mid + dy], [cx - 24 + dx, mid + 54 + dy]];
      if (bump) line(chev(0, 0), '#1a1a1a', 9);
      else {
        line(chev(2.5, 3), 'rgba(30,24,18,0.62)', 5);
        line(chev(-2, -2), 'rgba(255,252,245,0.62)', 4);
      }
    }
  }
  return canvas;
}

// Deterministic paper crinkle: a few millimetres of height so the light breaks on the ribbon like on real washi.
function crinkle(x: number, z: number): number {
  return 0.0045 * Math.sin(x * 7.3 + z * 2.1) * Math.cos(z * 6.1 - x * 1.7) + 0.002 * Math.sin(x * 17.9 - z * 13.3);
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
  idx: number[] = [];
  vert(x: number, y: number, z: number, u: number, v: number): number {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }
  /** Vertical wall hanging from `top` down to the paper along a polyline. */
  wall(pts: { x: number; z: number; u: number; v: number }[], top: number, bottom: number) {
    let prev = -1;
    for (const p of pts) {
      const t = this.vert(p.x, top, p.z, p.u, p.v);
      const b = this.vert(p.x, bottom, p.z, p.u, p.v);
      if (prev >= 0) this.quad(prev, prev + 1, b, t);
      prev = t;
    }
  }
}

export function createRoadStrip(roadPoints: THREE.Vector2[], opts: RoadStripOptions = {}): RoadStrip {
  const half = (opts.width ?? 0.9) / 2;
  const H = opts.height ?? 0.05;
  const HT = H + FLAP_LIFT;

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
  for (const hex of SEG_COLORS) {
    const back = new THREE.Color(hex).lerp(new THREE.Color(BACK_TINT), 0.16).getStyle();
    const mk = (base: string, emboss: boolean, bump: THREE.Texture) => {
      const map = canvasTex(paperCanvas(base, emboss, false), true);
      texs.push(map);
      const m = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
      mats.push(m);
      return m;
    };
    stripMats.push(mk(hex, true, bumpStrip));
    flapMats.push(mk(back, false, bumpFlap));
  }
  const creaseMat = new THREE.MeshStandardMaterial({ color: '#6a5d51', roughness: 1, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  mats.push(creaseMat);

  const finish = (b: Builder, mat: THREE.Material, shadow = true) => {
    const geo = new THREE.BufferGeometry();
    const base = new Float32Array(b.pos);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(base), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
    geo.setIndex(b.idx);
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
    const sS = (w: number) => (!startCorner ? INSET : startMit ? w * startMit.s2 : half);
    const sE = (w: number) => (!endCorner ? -INSET : endMit ? w * endMit.s1 : half);

    // Rows along the segment; at a 90-degree end, one extra row marks where the corner square begins.
    const lc = len + sE(0) - sS(0);
    const rows = Math.max(2, Math.ceil(lc / STEP));
    const fr: number[] = [];
    for (let r = 0; r <= rows; r++) fr.push(r / rows);
    const exitSide = endCorner && !endMit ? Math.sign(n.dot(dirs[i + 1])) : 0;
    let cutRow = rows;
    if (exitSide !== 0) {
      const fc = (lc - 2 * half) / lc;
      if (fc > 0.01 && fc < 0.99) {
        const at = fr.findIndex((f) => f > fc);
        fr.splice(at, 0, fc);
        cutRow = at;
      } else if (fc <= 0.01) cutRow = 0;
    }

    const b = new Builder();
    const grid: number[][] = [];
    const pt: { x: number; z: number; u: number; v: number }[][] = [];
    for (let r = 0; r < fr.length; r++) {
      grid.push([]);
      pt.push([]);
      for (let j = 0; j <= ACROSS; j++) {
        const w = -1 + (2 * j) / ACROSS;
        const s0 = sS(w);
        const along = s0 + fr[r] * (len + sE(w) - s0);
        const x = a.x + d.x * along + n.x * w * half;
        const z = a.y + d.y * along + n.y * w * half;
        const u = (along - len / 2) / TILE + 0.25;
        const v = (w + 1) / 2;
        grid[r].push(b.vert(x, H, z, u, v));
        pt[r].push({ x, z, u, v: w < 0 ? 0.02 : 0.98 });
        if (j === 0 || j === ACROSS) pt[r][j].v = j === 0 ? 0.02 : 0.98;
      }
    }
    for (let r = 0; r < fr.length - 1; r++)
      for (let j = 0; j < ACROSS; j++) b.quad(grid[r][j], grid[r][j + 1], grid[r + 1][j + 1], grid[r + 1][j]);

    for (const j of [0, ACROSS]) {
      const side = j === 0 ? -1 : 1;
      const upto = side === exitSide ? cutRow : fr.length - 1;
      b.wall(pt.slice(0, upto + 1).map((row) => row[j]), H, BOTTOM);
    }
    if (exitSide !== 0) b.wall(pt[fr.length - 1].map((p, j) => ({ ...p, v: j / ACROSS })), H, BOTTOM);
    finish(b, stripMats[i % 2]);

    // Folded flap over the corner square: triangle inner -> exit -> outer corner of the turn.
    if (endCorner && !endMit) {
      const d1 = d, d2 = dirs[i + 1];
      const at = (s: number, t: number) => new THREE.Vector2(bPt.x + half * (s * d1.x + t * d2.x), bPt.y + half * (s * d1.y + t * d2.y));
      const A = at(-1, 1), B = at(1, 1), C = at(1, -1);
      const uvOf = (q: THREE.Vector2) => {
        const rx = q.x - bPt.x, rz = q.y - bPt.y;
        return { u: (rx * d2.x + rz * d2.y) / TILE + 0.25, v: ((rx * d1.x + rz * d1.y) / half + 1) / 2 };
      };
      const f = new Builder();
      const N = 6;
      const tri: number[][] = [];
      for (let r = 0; r <= N; r++) {
        tri.push([]);
        const cnt = N - r;
        const lo = A.clone().lerp(C, r / N), hi = B.clone().lerp(C, r / N);
        for (let k = 0; k <= cnt; k++) {
          const q = cnt === 0 ? lo : lo.clone().lerp(hi, k / cnt);
          const { u, v } = uvOf(q);
          tri[r].push(f.vert(q.x, HT, q.y, u, v));
        }
      }
      for (let r = 0; r < N; r++) {
        const cnt = N - r;
        for (let k = 0; k < cnt; k++) {
          f.idx.push(tri[r][k], tri[r][k + 1], tri[r + 1][k]);
          if (k < cnt - 1) f.idx.push(tri[r][k + 1], tri[r + 1][k + 1], tri[r + 1][k]);
        }
      }
      const edgePts: { x: number; z: number; u: number; v: number }[] = [];
      for (let k = 0; k <= 4; k++) {
        const q = B.clone().lerp(C, k / 4);
        edgePts.push({ x: q.x, z: q.y, u: uvOf(q).u, v: 0.98 });
      }
      f.wall(edgePts, HT, H);
      finish(f, flapMats[(i + 1) % 2]);

      // Crease along the diagonal as a slim dark ribbon.
      const c = new Builder();
      const dv = C.clone().sub(A);
      const dl = dv.length();
      dv.divideScalar(dl);
      const cn = new THREE.Vector2(-dv.y, dv.x).multiplyScalar(0.008);
      const cr = 8;
      for (let r = 0; r <= cr; r++) {
        const q = A.clone().lerp(C, r / cr);
        c.vert(q.x + cn.x, HT + 0.0015, q.y + cn.y, 0, 0);
        c.vert(q.x - cn.x, HT + 0.0015, q.y - cn.y, 0, 0);
        if (r > 0) c.quad(2 * r - 2, 2 * r - 1, 2 * r + 1, 2 * r);
      }
      finish(c, creaseMat, false);
    }
  }

  const v = new THREE.Vector3();
  return {
    group,
    update(evalPoint) {
      for (const { geo, base } of pieces) {
        const arr = geo.attributes.position.array as Float32Array;
        for (let i = 0; i < base.length; i += 3) {
          const lift = base[i + 1] > 0.01 ? crinkle(base[i], base[i + 2]) : 0; // top faces only, walls keep their foot
          evalPoint(base[i], PAPER_Y + base[i + 1] + lift, base[i + 2], v);
          arr[i] = v.x;
          arr[i + 1] = v.y;
          arr[i + 2] = v.z;
        }
        geo.attributes.position.needsUpdate = true;
        geo.computeVertexNormals();
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
