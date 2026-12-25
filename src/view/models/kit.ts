// Fold kit: builds crisp paper geometry. Every crease is a real chamfer strip, every free edge a lighter cut rim,
// every facet has its own tone and its own patch of washi at one fixed texel density.
import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';

export type TowerState = { t: number; dt: number; charge: number; fire: number; lit: boolean };
/** phase is in radians; one full cycle (2 PI) moves the piece by `group.userData.stride` world units. */
export type EnemyState = {
  t: number; dt: number; moving: number; phase: number; crouch: number; air: number; tell: number; strike: number;
  /** 1 right after a hit, or held at 1 while dying. */
  hurt?: number;
  /** Off balance, back to 0 on its own: 1 reels backwards, -1 stumbles forwards. */
  stagger?: number;
  /** Where it aims, in radians to the left of its way. */
  look?: number;
};
export const TOWER_REST: TowerState = { t: 0, dt: 0, charge: 0, fire: 0, lit: false };
export const ENEMY_REST: EnemyState = { t: 0, dt: 0, moving: 0, phase: 0, crouch: 0, air: 0, tell: 0, strike: 0 };

export type V3 = readonly [number, number, number];
export type Paint = {
  color: number;
  /** 0 paper, 1 gold leaf, 2 glowing washi. */
  mat?: 0 | 1 | 2;
  /** Paint of sharp convex creases; default is a worn, lighter version of `color`. */
  crease?: Paint;
  /** Paint of the cut paper edge. */
  cut?: number;
  /** Brightness factor; above 1 for light papers, which get less ambient light here than the board does. */
  gain?: number;
};

export const GOLD: Paint = { color: 0xe9ab2e, cut: 0xffdf94, mat: 1 };
export const NAVY: Paint = { color: 0x667799, cut: 0x9dabc4 };
export const NAVY_DEEP: Paint = { color: 0x404e6c, cut: 0x8393b0 };
export const NAVY_GOLD: Paint = { color: 0x667799, crease: GOLD, cut: 0xd9a032 };
export const INDIGO: Paint = { color: 0x5a6b8d, cut: 0xb9c5d9 };
export const CREAM: Paint = { color: 0xffeed8, cut: 0xfffaf0, gain: 1.14 };
export const IVORY: Paint = { color: 0xf6eedc, cut: 0xffffff };
export const VERMILION: Paint = { color: 0xcf3a22, cut: 0xf3a58c };
export const OCHRE: Paint = { color: 0xbd8a34, cut: 0xf0cf8e };
/** White paper needs two whites: on alternating sides, or a white piece melts into the board. */
export const SNOW: Paint = { color: 0xfff8ec, cut: 0xffffff, gain: 1.4 };
export const SHADED: Paint = { color: 0xf5e9d5, cut: 0xfff6e6, gain: 1.18 };
export const TERRACOTTA: Paint = { color: 0xe67a60, cut: 0xf7b9a4 };
export const TERRACOTTA_DEEP: Paint = { color: 0xcf5a42, cut: 0xf09c84 };
export const HONEY: Paint = { color: 0xf0bb58, cut: 0xfbe0a4 };
export const HONEY_DEEP: Paint = { color: 0xd69a3a, cut: 0xf3cc84 };
export const SLATE: Paint = { color: 0x3d5a70, cut: 0xa4bccb };
export const INK: Paint = { color: 0x39425c, cut: 0x7784a0 };

/** Crease style for small or many-faceted parts: slight bends stay unmarked, the rest is a quiet line. */
export const SOFT = { from: 14, wear: 0.5 } as const;

const DEG = Math.PI / 180;
const TEXELS_PER_UNIT = 512;
const TEX = 1024;

export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- materials

function canvas2d(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2d canvas unavailable');
  return { c, ctx };
}

/** Tileable washi: albedo modulation plus a normal map derived from the same fibres. */
function washiTextures() {
  const { c, ctx } = canvas2d(TEX);
  const r = rng(7);
  ctx.fillStyle = 'rgb(222,222,222)';
  ctx.fillRect(0, 0, TEX, TEX);
  const wrapped = (x: number, y: number, pad: number, draw: (x: number, y: number) => void) => {
    for (const ox of [0, -TEX, TEX]) for (const oy of [0, -TEX, TEX]) {
      if (x + ox > -pad && x + ox < TEX + pad && y + oy > -pad && y + oy < TEX + pad) draw(x + ox, y + oy);
    }
  };
  for (let i = 0; i < 420; i++) {
    const rad = 18 + r() * 60;
    const light = r() > 0.5 ? 255 : 120;
    wrapped(r() * TEX, r() * TEX, rad, (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(${light},${light},${light},0.13)`);
      g.addColorStop(1, `rgba(${light},${light},${light},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const len = 8 + r() * r() * 70;
    const a = r() * Math.PI * 2;
    const bend = (r() - 0.5) * 1.2;
    const shade = r() > 0.3 ? 255 : 110;
    ctx.strokeStyle = `rgba(${shade},${shade},${shade},${(0.08 + r() * 0.2).toFixed(3)})`;
    ctx.lineWidth = 0.6 + r() * 0.8;
    wrapped(r() * TEX, r() * TEX, 80, (x, y) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a + bend) * len * 0.5, y + Math.sin(a + bend) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  const img = ctx.getImageData(0, 0, TEX, TEX);
  const h = new Float32Array(TEX * TEX);
  for (let i = 0; i < h.length; i++) {
    const n = (r() - 0.5) * 16;
    h[i] = img.data[i * 4] + n;
    for (let k = 0; k < 3; k++) img.data[i * 4 + k] = Math.min(255, Math.max(0, img.data[i * 4 + k] + n));
  }
  ctx.putImageData(img, 0, 0);

  const nrm = canvas2d(TEX);
  const out = nrm.ctx.createImageData(TEX, TEX);
  const at = (x: number, y: number) => h[((y + TEX) % TEX) * TEX + ((x + TEX) % TEX)];
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) / 110;
    const dy = (at(x, y + 1) - at(x, y - 1)) / 110;
    const l = 1 / Math.hypot(dx, dy, 1);
    out.data.set([(dx * l * 0.5 + 0.5) * 255, (dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], (y * TEX + x) * 4);
  }
  nrm.ctx.putImageData(out, 0, 0);

  const tex = (canvas: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16; // three clamps this to the device maximum on upload
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.userData.shared = true; // clones of the material, such as ownGlow's, still point here
    return t;
  };
  return { map: tex(c, true), normalMap: tex(nrm.c, false) };
}

/**
 * Share of the scene's ambient light (hemisphere + environment diffuse) that reaches folded paper.
 * The game's ambient is stronger than its key light and flattens facets; set to 1 once the light rig is fixed.
 */
export const paperAmbient = { value: 0.32 };
/** Brightness of the glowing washi, shared by all lanterns. */
const glowLevel = { value: 1 };
export const setGlow = (level: number) => void (glowLevel.value = level);

function withAmbient(m: THREE.MeshStandardMaterial, glow?: { value: number }) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPaperAmbient = paperAmbient;
    // Facet normals are exaggerated, so some tilt past the horizon; keep them facing the viewer or Fresnel turns them milky.
    shader.fragmentShader = `uniform float uPaperAmbient;\n${shader.fragmentShader
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nvec3 toEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);\nnormal = normalize(normal + toEye * max(0.0, 0.3 - dot(normal, toEye)));'
      )
      .replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\nirradiance *= uPaperAmbient;\niblIrradiance *= uPaperAmbient;\nradiance *= mix(0.2, 1.0, metalnessFactor);'
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= mix(0.45, 1.0, metalnessFactor);')}`;
    if (!glow) return;
    shader.uniforms.uGlow = glow;
    shader.fragmentShader = `uniform float uGlow;\n${shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor * uGlow;'
    )}`;
  };
  m.customProgramCacheKey = () => (glow ? 'foldkit-glow' : 'foldkit');
  m.userData.shared = true;
  return m;
}

let materials: THREE.MeshStandardMaterial[] | null = null;
/** Index = Paint.mat. Shared by every piece and instance. */
export function paperMaterials(): THREE.MeshStandardMaterial[] {
  if (materials) return materials;
  const { map, normalMap } = washiTextures();
  const base = { vertexColors: true, map, normalMap };
  materials = [
    withAmbient(new THREE.MeshStandardMaterial({ ...base, name: 'fold-paper', roughness: 0.82, normalScale: new THREE.Vector2(0.5, 0.5) })),
    withAmbient(new THREE.MeshStandardMaterial({ ...base, name: 'fold-gold', metalness: 0.6, roughness: 0.36, normalScale: new THREE.Vector2(0.7, 0.7) })),
    withAmbient(new THREE.MeshStandardMaterial({ ...base, name: 'fold-glow', roughness: 0.9, emissive: 0xffffff, emissiveMap: map }), glowLevel),
  ];
  return materials;
}

/** Gives one mesh a glow of its own (the shared one belongs to the lanterns). Returns its brightness. */
export function ownGlow(mesh: THREE.Mesh): { value: number } {
  const [paper, gold, glow] = paperMaterials();
  const level = { value: 0 };
  const own = withAmbient(glow.clone(), level);
  own.userData = {}; // not shared: whoever removes the piece disposes it
  mesh.material = [paper, gold, own];
  return level;
}

let poolMap: THREE.CanvasTexture | null = null;
/** Coloured light on the paper around a piece. A decal, so the board is never relit; set material.opacity. */
export function lightPool(color: number, radius: number) {
  if (!poolMap) {
    const { c, ctx } = canvas2d(128);
    const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 64);
    for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `rgba(255,255,255,${(0.8 * Math.pow(1 - i / 12, 2)).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    poolMap = new THREE.CanvasTexture(c);
    poolMap.colorSpace = THREE.SRGBColorSpace;
    poolMap.userData.shared = true; // every pool reuses it; only the material's tint and opacity differ
  }
  const m = new THREE.Mesh(SHADOW_GEO, new THREE.MeshBasicMaterial({ map: poolMap, color, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false }));
  m.position.y = 0.012;
  m.scale.set(radius, 1, radius);
  m.raycast = () => {}; // it is wider than the piece, or a click beside the piece would pick it
  Object.assign(m.userData, { noCrease: true, isContactShadow: true });
  return m;
}

// ---------------------------------------------------------------- folding

type Face = { v: number[]; paint: Paint; rim?: boolean };
type Solid = { p: THREE.Vector3[]; f: Face[]; width: number; sharp: number; from: number; wear: number; tone: number };
export type CreaseOpts = {
  /** Width of the crease chamfer on each side, in world units. */
  crease?: number;
  /** Creases bent less than this many degrees stay paper even when the paint asks for gold. */
  sharp?: number;
  /** Only folds bent more than this many degrees get a crease strip; raise it on small parts. */
  from?: number;
  /** Contrast of paper creases against their facet, 0..1. */
  wear?: number;
  /** How far the facets differ in tone; dark paper needs more. */
  tone?: number;
};
export type SheetOpts = CreaseOpts & {
  /** Paper thickness. */
  t?: number;
  back?: Paint;
  /** Turns every face so that its front looks this way; leave out for curled sheets. */
  toward?: V3;
};
export type Station = { z: number; w: number; h: number; x?: number; y?: number };
export type TubeOpts = CreaseOpts & {
  /** Cross-section as points in -1..1, counter-clockwise seen from +Z. */
  profile?: readonly (readonly [number, number])[];
  /** Turn every second ring by half a side, which gives diamond facets. */
  twist?: boolean;
  /** Open mouth with a visible paper edge at the start or end; otherwise the end is closed. */
  openStart?: boolean;
  openEnd?: boolean;
  lip?: number;
  under?: Paint;
  /** Paint per side column and station gap. */
  pick?: (side: number, gap: number) => Paint | undefined;
};

const HEX: readonly (readonly [number, number])[] = [[1, 0.1], [0.55, 0.82], [0, 1], [-0.55, 0.82], [-1, 0.1], [-0.5, -1], [0.5, -1]];
export const RIDGE: readonly (readonly [number, number])[] = [[1, -0.2], [0.5, 0.55], [0, 1], [-0.5, 0.55], [-1, -0.2], [0, -1]];

const toVec = (p: V3 | THREE.Vector3) => (p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2]));

export class Fold {
  private solids: Solid[] = [];
  private defaults: Required<CreaseOpts>;

  constructor(defaults: CreaseOpts = {}) {
    this.defaults = { crease: 0.009, sharp: 24, from: 5, wear: 1, tone: 0.14, ...defaults };
  }

  private push(p: THREE.Vector3[], f: Face[], o: CreaseOpts) {
    const d = this.defaults;
    this.solids.push({ p, f, width: o.crease ?? d.crease, sharp: o.sharp ?? d.sharp, from: o.from ?? d.from, wear: o.wear ?? d.wear, tone: o.tone ?? d.tone });
    return this;
  }

  /** A convex folded block: the facets are the hull of the points. */
  hull(points: readonly (V3 | THREE.Vector3)[], paint: Paint, o: CreaseOpts & { pick?: (n: THREE.Vector3, c: THREE.Vector3) => Paint | undefined } = {}) {
    const p = points.map(toVec);
    const hull = new ConvexHull().setFromPoints(p);
    const index = new Map(p.map((q, i) => [q, i]));
    const faces: Face[] = hull.faces.map((face) => {
      const ids: number[] = [];
      let e = face.edge;
      do {
        ids.push(index.get(e.head().point)!);
        e = e.next;
      } while (e !== face.edge);
      const c = ids.reduce((a, i) => a.add(p[i]), v(0, 0, 0)).divideScalar(ids.length);
      return { v: ids, paint: o.pick?.(face.normal, c) ?? paint };
    });
    return this.push(p, faces, o);
  }

  /** A folded sheet with thickness. Faces are counter-clockwise seen from the front. */
  sheet(points: readonly (V3 | THREE.Vector3)[], outline: readonly (readonly number[])[], paint: Paint, o: SheetOpts = {}) {
    const p = points.map(toVec);
    const front = o.toward && toVec(o.toward);
    // Mirrored halves list the points on the fold twice; they are one point, or the fold would show a cut edge.
    const one = p.map((q) => p.findIndex((other) => other.distanceToSquared(q) < 1e-8));
    const faces = outline.map((f) => f.map((i) => one[i])).map((f) => (front && polyNormal(f.map((i) => p[i])).dot(front) < 0 ? [...f].reverse() : f));
    const t = o.t ?? 0.024;
    const n = p.map(() => v(0, 0, 0));
    for (const f of faces) {
      const fn = polyNormal(f.map((i) => p[i]));
      for (const i of f) n[i].add(fn);
    }
    n.forEach((q) => q.normalize());
    const k = p.length;
    const all = [...p.map((q, i) => q.clone().addScaledVector(n[i], t / 2)), ...p.map((q, i) => q.clone().addScaledVector(n[i], -t / 2))];
    const out: Face[] = [];
    const edges = new Set(faces.flatMap((f) => f.map((a, i) => `${a},${f[(i + 1) % f.length]}`)));
    const cut: Paint = { color: paint.cut ?? paint.color, mat: 0, gain: paint.gain };
    for (const f of faces) {
      out.push({ v: [...f], paint });
      out.push({ v: f.map((i) => i + k).reverse(), paint: o.back ?? paint });
      f.forEach((a, i) => {
        const b = f[(i + 1) % f.length];
        if (!edges.has(`${b},${a}`)) out.push({ v: [b, a, a + k, b + k], paint: cut, rim: true });
      });
    }
    return this.push(all, out, o);
  }

  /** A folded tube along +Z through the stations. */
  tube(stations: readonly Station[], paint: Paint, o: TubeOpts = {}) {
    const prof = o.profile ?? HEX;
    const n = prof.length;
    const p: THREE.Vector3[] = [];
    const ringAt = (s: Station, half: boolean, scale = 1, z = s.z) => {
      const start = p.length;
      for (let i = 0; i < n; i++) {
        let [x, y] = prof[i];
        if (half) {
          const [bx, by] = prof[(i + 1) % n];
          const push = 1.04 / Math.max(0.5, Math.hypot((x + bx) / 2, (y + by) / 2) / ((Math.hypot(x, y) + Math.hypot(bx, by)) / 2));
          x = ((x + bx) / 2) * push;
          y = ((y + by) / 2) * push;
        }
        p.push(v((s.x ?? 0) + (x * s.w * scale) / 2, (s.y ?? 0) + (y * s.h * scale) / 2, z));
      }
      return start;
    };
    const f: Face[] = [];
    const halfAt = (k: number) => !!o.twist && k % 2 === 1;
    const rings = stations.map((s, k) => ringAt(s, halfAt(k)));
    for (let k = 0; k + 1 < rings.length; k++) {
      const a = rings[k];
      const b = rings[k + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const paintHere = o.pick?.(i, k) ?? paint;
        if (o.twist) {
          if (halfAt(k)) f.push({ v: [a + i, b + j, b + i], paint: paintHere }, { v: [a + i, a + j, b + j], paint: paintHere });
          else f.push({ v: [a + i, a + j, b + i], paint: paintHere }, { v: [a + j, b + j, b + i], paint: paintHere });
        } else if ((i + k) % 2) f.push({ v: [a + i, a + j, b + j], paint: paintHere }, { v: [a + i, b + j, b + i], paint: paintHere });
        else f.push({ v: [a + i, a + j, b + i], paint: paintHere }, { v: [a + j, b + j, b + i], paint: paintHere });
      }
    }
    const under = o.under ?? { color: shade(paint.color, 0.3) };
    const close = (k: number, atEnd: boolean, open?: boolean) => {
      const ids = [...Array(n).keys()].map((i) => rings[k] + i);
      if (!open) {
        f.push({ v: atEnd ? ids : ids.reverse(), paint });
        return;
      }
      const s = stations[k];
      const lip = o.lip ?? 0.022;
      const scale = 1 - (2 * lip) / Math.min(s.w, s.h);
      const inner = ringAt(s, halfAt(k), scale);
      const deep = ringAt(s, halfAt(k), scale * 0.92, s.z + (atEnd ? -1 : 1) * Math.min(s.w, s.h) * 0.45);
      const cut: Paint = { color: paint.cut ?? paint.color };
      const quad = (a: number, b: number, c: number, d: number) => (atEnd ? [a, b, c, d] : [d, c, b, a]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        f.push({ v: quad(rings[k] + i, rings[k] + j, inner + j, inner + i), paint: cut, rim: true });
        f.push({ v: quad(inner + i, inner + j, deep + j, deep + i), paint: under, rim: true });
      }
      const floor = [...Array(n).keys()].map((i) => deep + i);
      f.push({ v: atEnd ? floor : floor.reverse(), paint: under, rim: true });
    };
    close(0, false, o.openStart);
    close(rings.length - 1, true, o.openEnd);
    return this.push(p, f, o);
  }

  /** Skin over rings of equal length, closed at both ends. Ring direction does not matter. */
  loft(rings: readonly (readonly (V3 | THREE.Vector3)[])[], paint: Paint, o: CreaseOpts & { pick?: (side: number, gap: number) => Paint | undefined } = {}) {
    const n = rings[0].length;
    const p = rings.flatMap((ring) => ring.map(toVec));
    const f: Face[] = [];
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b, c, d] = [k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i];
      const here = o.pick?.(i, k) ?? paint;
      if (p[a].distanceTo(p[c]) < p[b].distanceTo(p[d])) f.push({ v: [a, b, c], paint: here }, { v: [a, c, d], paint: here });
      else f.push({ v: [a, b, d], paint: here }, { v: [b, c, d], paint: here });
    }
    const last = (rings.length - 1) * n;
    f.push({ v: [...Array(n).keys()].reverse(), paint: o.pick?.(0, 0) ?? paint }, { v: [...Array(n).keys()].map((i) => last + i), paint: o.pick?.(0, rings.length - 2) ?? paint });
    let volume = 0;
    for (const { v: ids } of f) for (let i = 1; i + 1 < ids.length; i++) volume += p[ids[0]].dot(p[ids[i]].clone().cross(p[ids[i + 1]]));
    if (volume < 0) for (const face of f) face.v.reverse();
    return this.push(p, f, o);
  }

  /** Copies another fold in, transformed. A mirroring matrix flips the winding back. */
  add(other: Fold, m: THREE.Matrix4) {
    const flip = m.determinant() < 0;
    for (const s of other.solids) {
      this.solids.push({
        ...s,
        p: s.p.map((q) => q.clone().applyMatrix4(m)),
        f: s.f.map((f) => ({ ...f, v: flip ? [...f.v].reverse() : f.v })),
      });
    }
    return this;
  }

  geometry(seed = 1): THREE.BufferGeometry {
    const out = [new Emitter(), new Emitter(), new Emitter()];
    const r = rng(seed);
    for (const s of this.solids) emitSolid(s, out, r);
    const g = new THREE.BufferGeometry();
    const join = (k: 'pos' | 'nrm' | 'uv' | 'col') => new Float32Array(out.flatMap((e) => e[k]));
    g.setAttribute('position', new THREE.BufferAttribute(join('pos'), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(join('nrm'), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(join('uv'), 2));
    g.setAttribute('color', new THREE.BufferAttribute(join('col'), 3));
    let start = 0;
    out.forEach((e, i) => {
      const count = e.pos.length / 3;
      if (count) g.addGroup(start, count, i);
      start += count;
    });
    g.userData.shared = true;
    return g;
  }
}

export const move = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | V3 = 1) =>
  new THREE.Matrix4().compose(v(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? v(s, s, s) : toVec(s));

export const square = (r: number, y: number): V3[] => [[r, y, r], [-r, y, r], [-r, y, -r], [r, y, -r]];

/** Four sides that only differ by a quarter turn; `other` takes every second one. */
export function fourSides(f: Fold, side: Fold, other = side) {
  for (let k = 0; k < 4; k++) f.add(k % 2 ? other : side, move(0, 0, 0, 0, (k * Math.PI) / 2));
}

function shade(hex: number, k: number): number {
  const c = new THREE.Color(hex);
  return c.setRGB(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)).getHex();
}

function polyNormal(pts: THREE.Vector3[]): THREE.Vector3 {
  const n = v(0, 0, 0);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  return n.lengthSq() > 1e-16 ? n.normalize() : n;
}

type UvFrame = { u: THREE.Vector3; w: THREE.Vector3; ou: number; ow: number };

class Emitter {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];

  poly(pts: THREE.Vector3[], color: THREE.Color, frame: UvFrame, shadeNormal?: THREE.Vector3) {
    const flat = polyNormal(pts);
    if (flat.lengthSq() < 0.5) return;
    const n = shadeNormal ?? flat;
    const k = TEXELS_PER_UNIT / TEX;
    for (let i = 1; i + 1 < pts.length; i++) {
      const tri = [pts[0], pts[i], pts[i + 1]];
      const area = tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0])).length();
      if (area < 1e-8) continue;
      for (const q of tri) {
        this.pos.push(q.x, q.y, q.z);
        this.nrm.push(n.x, n.y, n.z);
        this.uv.push(q.dot(frame.u) * k + frame.ou, q.dot(frame.w) * k + frame.ow);
        this.col.push(color.r, color.g, color.b);
      }
    }
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const colorOf = (p: Paint) => new THREE.Color(p.color).multiplyScalar(p.gain ?? 1);

/** Multiplies a colour by k and deepens its hue when k < 1, so shaded paper never turns grey. */
function darken(c: THREE.Color, k: number): THREE.Color {
  const top = Math.max(c.r, c.g, c.b, 1e-4);
  const p = Math.max(0, 1 - k) * 0.7;
  return c.setRGB(c.r * k * Math.pow(c.r / top, p), c.g * k * Math.pow(c.g / top, p), c.b * k * Math.pow(c.b / top, p));
}

function emitSolid(s: Solid, out: Emitter[], r: () => number) {
  const { p, f: faces } = s;
  // Weld by position so that separately listed points still share creases.
  const key = new Map<string, number>();
  const weld = p.map((q, i) => {
    const k = `${Math.round(q.x * 5e3)},${Math.round(q.y * 5e3)},${Math.round(q.z * 5e3)}`;
    if (!key.has(k)) key.set(k, i);
    return key.get(k)!;
  });
  const fs = faces
    .map((f) => {
      const ids = f.v.map((i) => weld[i]).filter((id, i, a) => id !== a[(i + 1) % a.length]);
      const pts = ids.map((i) => p[i]);
      const n = polyNormal(pts);
      let area = 0;
      let perimeter = 0;
      const c = pts.reduce((a, q) => a.add(q), v(0, 0, 0)).divideScalar(pts.length || 1);
      pts.forEach((q, i) => {
        const b = pts[(i + 1) % pts.length];
        perimeter += q.distanceTo(b);
        area += q.clone().sub(c).cross(b.clone().sub(c)).length() / 2;
      });
      return { ids, pts, n, c, paint: f.paint, cut: f.paint.color, rim: !!f.rim, width: f.rim ? 0 : Math.min(s.width, (0.32 * 2 * area) / (perimeter || 1)), area };
    })
    .filter((f) => f.ids.length >= 3 && f.area > 1e-7);

  const twin = new Map<string, number>();
  fs.forEach((f, i) => f.ids.forEach((a, k) => twin.set(`${a},${f.ids[(k + 1) % f.ids.length]}`, i)));

  type Edge = { g: number; angle: number; convex: boolean; on: boolean; bent: boolean; cut: boolean };
  const edgeOf = (fi: number, a: number, b: number): Edge | null => {
    const g = twin.get(`${b},${a}`);
    if (g === undefined) return null;
    const F = fs[fi];
    const G = fs[g];
    const angle = Math.acos(Math.min(1, Math.max(-1, F.n.dot(G.n)))) / DEG;
    const cut = F.rim !== G.rim;
    return { g, angle, convex: F.n.dot(G.c.clone().sub(p[a])) < 0, on: angle > (cut ? 5 : s.from) && !(F.rim && G.rim), bent: angle > 5 && !(F.rim && G.rim), cut };
  };

  // Corner of face fi at its k-th vertex after both adjacent creases are chamfered.
  const corners = fs.map((F, fi) =>
    F.ids.map((id, k) => {
      const m = F.ids.length;
      const prev = F.ids[(k + m - 1) % m];
      const next = F.ids[(k + 1) % m];
      const w0 = edgeOf(fi, prev, id)?.on ? F.width : 0;
      const w1 = edgeOf(fi, id, next)?.on ? F.width : 0;
      const q = p[id].clone();
      if (!w0 && !w1) return q;
      const u0 = p[id].clone().sub(p[prev]).normalize();
      const u1 = p[next].clone().sub(p[id]).normalize();
      const sin = F.n.dot(u0.clone().cross(u1));
      if (Math.abs(sin) < 0.02) return q.addScaledVector(F.n.clone().cross(u1), Math.max(w0, w1));
      return q.addScaledVector(u0, -w1 / sin).addScaledVector(u1, w0 / sin);
    })
  );

  const frames = fs.map((F) => {
    const u = p[F.ids[1]].clone().sub(p[F.ids[0]]).normalize();
    u.applyAxisAngle(F.n, r() * Math.PI * 2);
    return { u, w: F.n.clone().cross(u), ou: r(), ow: r() } satisfies UvFrame;
  });
  const tones = fs.map((F) => darken(colorOf(F.paint), F.rim ? 1 : 1 + (r() * 2 - 1) * s.tone));

  // The light rig barely separates neighbours that are bent by a few degrees, so each facet is shaded as if bent further.
  const shading = fs.map((F, fi) => {
    const avg = v(0, 0, 0);
    let count = 0;
    F.ids.forEach((a, k) => {
      const e = edgeOf(fi, a, F.ids[(k + 1) % F.ids.length]);
      if (!e?.bent || e.cut || e.angle > 70) return;
      avg.add(fs[e.g].n);
      count++;
    });
    return count ? F.n.clone().addScaledVector(avg.divideScalar(count).sub(F.n), -0.95).normalize() : F.n;
  });

  fs.forEach((F, fi) => out[F.paint.mat ?? 0].poly(corners[fi], tones[fi], frames[fi], shading[fi]));

  const creasePaint = (F: (typeof fs)[number], e: Edge): { mat: number; color: THREE.Color } => {
    const own = colorOf(F.paint);
    if (e.cut) return { mat: 0, color: new THREE.Color((F.rim ? F : fs[e.g]).cut) };
    if (!e.convex) return { mat: F.paint.mat ?? 0, color: darken(own, lerp(1, 0.55, s.wear)) };
    if (F.paint.crease && e.angle > s.sharp) return { mat: F.paint.crease.mat ?? 0, color: new THREE.Color(F.paint.crease.color) };
    return { mat: F.paint.mat ?? 0, color: own.multiplyScalar(lerp(1, lerp(1.15, 1.75, smooth((e.angle - 6) / 45)), s.wear)).lerp(WHITE, 0.035 * s.wear) };
  };

  fs.forEach((F, fi) => {
    F.ids.forEach((a, k) => {
      const b = F.ids[(k + 1) % F.ids.length];
      const e = edgeOf(fi, a, b);
      if (!e || fi > e.g) return;
      const G = fs[e.g];
      const gb = G.ids.indexOf(b);
      const ga = G.ids.indexOf(a);
      const { mat, color } = creasePaint(F, e);
      out[mat].poly([corners[fi][k], corners[e.g][ga], corners[e.g][gb], corners[fi][(k + 1) % F.ids.length]], color, frames[fi]);
    });
  });

  // Small facet closing each vertex where creases meet.
  const done = new Set<number>();
  fs.forEach((F, fi) =>
    F.ids.forEach((id) => {
      if (done.has(id)) return;
      done.add(id);
      const step = (at: number, dir: 1 | -1): number | undefined => {
        const ids = fs[at].ids;
        const k = ids.indexOf(id);
        const other = ids[(k + (dir === 1 ? 1 : ids.length - 1)) % ids.length];
        return dir === 1 ? twin.get(`${other},${id}`) : twin.get(`${id},${other}`);
      };
      let first = fi;
      for (let guard = 0; guard < 64; guard++) {
        const back = step(first, -1);
        if (back === undefined || back === fi) break;
        first = back;
      }
      const ring: number[] = [];
      let cur: number | undefined = first;
      while (cur !== undefined && ring.length < 64 && !ring.includes(cur)) {
        ring.push(cur);
        cur = step(cur, 1);
      }
      if (ring.length < 3) return;
      const pts = ring.map((g) => corners[g][fs[g].ids.indexOf(id)]).reverse();
      const gold = ring.map((g) => fs[g].paint.crease).find(Boolean);
      let sharpest = 0;
      for (const g of ring) for (const h of ring) sharpest = Math.max(sharpest, Math.acos(Math.min(1, Math.max(-1, fs[g].n.dot(fs[h].n)))) / DEG);
      const c = colorOf(gold && sharpest > s.sharp ? gold : fs[ring[0]].paint);
      out[gold && sharpest > s.sharp ? (gold.mat ?? 0) : (fs[ring[0]].paint.mat ?? 0)].poly(pts, gold ? c : c.multiplyScalar(lerp(1, 1.2, s.wear)), frames[ring[0]]);
    })
  );
}

// ---------------------------------------------------------------- pieces

const geoCache = new Map<string, THREE.BufferGeometry>();

const seedOf = (key: string) => [...key].reduce((seed, ch) => (seed * 31 + ch.charCodeAt(0)) | 0, 0);

/** One rigid part. The geometry is folded once per key and shared by every instance. */
export function part(key: string, build: (f: Fold) => void, defaults?: CreaseOpts): THREE.Mesh {
  let g = geoCache.get(key);
  if (!g) {
    const f = new Fold(defaults);
    build(f);
    g = f.geometry(seedOf(key));
    geoCache.set(key, g);
  }
  const m = new THREE.Mesh(g, paperMaterials());
  m.castShadow = m.receiveShadow = true;
  return m;
}

export type Joint = { bone: THREE.Bone; build: (f: Fold) => void };
const skins = new Map<string, { geo: THREE.BufferGeometry; inverses: THREE.Matrix4[]; sphere: THREE.Sphere }>();

/**
 * Folds all joints into one mesh, so a piece with many limbs costs one draw call per pass. Call it in the rest pose,
 * with `root` unparented. `root` must leave the scene as a whole: that frees the bone texture.
 */
export function fuse(key: string, root: THREE.Object3D, joints: readonly Joint[], occlusion = 0.7): THREE.SkinnedMesh {
  root.updateMatrixWorld(true);
  let skin = skins.get(key);
  if (!skin) {
    const parts = joints.map(({ bone, build }, i) => {
      const f = new Fold();
      build(f);
      return new Fold().add(f, bone.matrixWorld).geometry(seedOf(key) + i);
    });
    const geo = new THREE.BufferGeometry();
    const runs = paperMaterials().flatMap((_, mat) => parts.flatMap((g, i) => g.groups.filter((r) => r.materialIndex === mat).map((r) => ({ ...r, g, i, mat }))));
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) {
      const all = new Float32Array(runs.reduce((n, r) => n + r.count, 0) * size);
      let at = 0;
      for (const r of runs) {
        all.set((r.g.getAttribute(name).array as Float32Array).subarray(r.start * size, (r.start + r.count) * size), at);
        at += r.count * size;
      }
      geo.setAttribute(name, new THREE.BufferAttribute(all, size));
    }
    const count = geo.getAttribute('position').count;
    const index = new Uint8Array(count * 4);
    const weight = new Uint8Array(count * 4);
    let at = 0;
    for (const r of runs) {
      const last = geo.groups.at(-1);
      if (last?.materialIndex === r.mat) last.count += r.count;
      else geo.addGroup(at, r.count, r.mat);
      for (let k = at; k < at + r.count; k++) {
        index[k * 4] = r.i;
        weight[k * 4] = 255;
      }
      at += r.count;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
    geo.userData.shared = true;
    bakeOcclusion(new THREE.Group().add(new THREE.Mesh(geo)), occlusion);
    geo.computeBoundingSphere();
    const sphere = geo.boundingSphere!.clone();
    sphere.radius *= 1.3; // room for moving limbs
    skin = { geo, sphere, inverses: joints.map(({ bone }) => bone.matrixWorld.clone().invert()) };
    skins.set(key, skin);
  }
  const mesh = new THREE.SkinnedMesh(skin.geo, paperMaterials());
  const skeleton = new THREE.Skeleton(joints.map((j) => j.bone), skin.inverses);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.boundingSphere = skin.sphere.clone(); // three would measure every skinned vertex for each instance
  mesh.castShadow = mesh.receiveShadow = true;
  root.addEventListener('removed', () => skeleton.dispose()); // three builds it again if the piece comes back
  return mesh;
}

/** Bakes ambient occlusion of the rest pose into the vertex colours, once per geometry. */
export function bakeOcclusion(root: THREE.Object3D, strength = 0.7) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const meshes: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  let fresh = false;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.geometry.getAttribute('color')) return;
    const geo = o.geometry as THREE.BufferGeometry;
    fresh ||= !geo.userData.occluded;
    meshes.push({ geo, m: inv.clone().multiply(o.matrixWorld) });
  });
  if (!fresh) return;

  const box = new THREE.Box3();
  const q = v(0, 0, 0);
  for (const { geo, m } of meshes) {
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) box.expandByPoint(q.fromBufferAttribute(pos, i).applyMatrix4(m));
  }
  const size = box.getSize(v(0, 0, 0));
  const cell = Math.max(size.x, size.y, size.z) / 72;
  const nx = Math.ceil(size.x / cell) + 2;
  const ny = Math.ceil(size.y / cell) + 2;
  const nz = Math.ceil(size.z / cell) + 2;
  const grid = new Uint8Array(nx * ny * nz);
  const solidAt = (x: number, y: number, z: number) => {
    if (y < 0) return 1; // the board
    const i = Math.floor((x - box.min.x) / cell) + 1;
    const j = Math.floor((y - box.min.y) / cell) + 1;
    const k = Math.floor((z - box.min.z) / cell) + 1;
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? 0 : grid[i + nx * (j + ny * k)];
  };
  const [a, b, c] = [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)];
  for (const { geo, m } of meshes) {
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i).applyMatrix4(m);
      b.fromBufferAttribute(pos, i + 1).applyMatrix4(m);
      c.fromBufferAttribute(pos, i + 2).applyMatrix4(m);
      const n = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (cell * 0.6)) + 1;
      for (let s = 0; s <= n; s++) for (let t = 0; t <= n - s; t++) {
        q.copy(a).multiplyScalar((n - s - t) / n).addScaledVector(b, s / n).addScaledVector(c, t / n);
        const ix = Math.floor((q.x - box.min.x) / cell) + 1;
        const iy = Math.floor((q.y - box.min.y) / cell) + 1;
        const iz = Math.floor((q.z - box.min.z) / cell) + 1;
        grid[ix + nx * (iy + ny * iz)] = 1;
      }
    }
  }

  const dirs = [...Array(26).keys()].map((i) => {
    const y = 1 - (2 * (i + 0.5)) / 26;
    const s = Math.sqrt(1 - y * y);
    return v(Math.cos(i * 2.39996) * s, y, Math.sin(i * 2.39996) * s);
  });
  const REACH = 11;
  const nrm = v(0, 0, 0);
  const nm = new THREE.Matrix3();
  const tint = new THREE.Color();
  const memo = new Map<string, number>();
  for (const { geo, m } of meshes) {
    if (geo.userData.occluded) continue;
    geo.userData.occluded = true;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    const col = geo.getAttribute('color');
    nm.getNormalMatrix(m);
    for (let i = 0; i < pos.count; i++) {
      q.fromBufferAttribute(pos, i).applyMatrix4(m);
      nrm.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      const k = `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)},${nrm.x.toFixed(1)},${nrm.y.toFixed(1)},${nrm.z.toFixed(1)}`;
      let ao = memo.get(k);
      if (ao === undefined) {
        let hit = 0;
        let total = 0;
        for (const d of dirs) {
          const w = d.dot(nrm);
          if (w < 0.1) continue;
          total += w;
          for (let s = 1; s <= REACH; s++) {
            const l = cell * (s + 0.4);
            if (solidAt(q.x + nrm.x * cell * 1.5 + d.x * l, q.y + nrm.y * cell * 1.5 + d.y * l, q.z + nrm.z * cell * 1.5 + d.z * l)) {
              hit += w * (1 - (s - 1) / REACH);
              break;
            }
          }
        }
        ao = 1 - strength * (hit / total);
        memo.set(k, ao);
      }
      darken(tint.fromBufferAttribute(col, i), ao);
      col.setXYZ(i, tint.r, tint.g, tint.b);
    }
    col.needsUpdate = true;
  }
}

const SHADOW_GEO = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
SHADOW_GEO.userData.shared = true;
const shadowMats = new Map<number, THREE.MeshBasicMaterial>();

/** Contact blot that is darkest in the middle and gone at radius r. Same flags and height as the existing pieces. */
export function contactShadow(x: number, z: number, rx: number, rz = rx, strength = 0.8): THREE.Mesh {
  let mat = shadowMats.get(strength);
  if (!mat) {
    const { c, ctx } = canvas2d(128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 16; i++) g.addColorStop(i / 16, `rgba(26,20,16,${(strength * Math.pow(1 - i / 16, 1.8)).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    mat.userData.shared = true;
    shadowMats.set(strength, mat);
  }
  const m = new THREE.Mesh(SHADOW_GEO, mat);
  m.position.set(x, 0.014, z);
  m.scale.set(rx, 1, rz);
  m.userData.noCrease = true;
  m.userData.isContactShadow = true;
  return m;
}

const HP_ASPECT = 128 / 20;
const HP_EDGE = 3; // px of the 128 x 20 frame
let hpMats: { frame: THREE.SpriteMaterial; fill: THREE.SpriteMaterial } | null = null;
/** Washi with a thin navy outline, and flat vermilion; shared by every bar. They write depth, so bars in a crowd do not mix. */
function hpMaterials() {
  if (hpMats) return hpMats;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 20;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#242938';
  ctx.fillRect(0, 0, 128, 20);
  ctx.fillStyle = '#f7f0e2';
  ctx.fillRect(HP_EDGE, HP_EDGE, 128 - 2 * HP_EDGE, 20 - 2 * HP_EDGE);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.shared = true;
  hpMats = {
    frame: new THREE.SpriteMaterial({ map, toneMapped: false }),
    fill: new THREE.SpriteMaterial({ color: 0xb85346, toneMapped: false }),
  };
  hpMats.frame.userData.shared = hpMats.fill.userData.shared = true;
  return hpMats;
}

/** Small camera-facing HP bar, hidden at full health; units.ts sets the fill. */
export function addHpBar(group: THREE.Group, y: number, boss = false, width = boss ? 1.0 : 0.6) {
  const { frame, fill } = hpMaterials();
  const unit = width / 128;
  const maxWidth = width - 2 * HP_EDGE * unit;
  const hpBg = new THREE.Group();
  hpBg.visible = false;
  const bar = (mat: THREE.SpriteMaterial, w: number, h: number, order: number) => {
    const m = new THREE.Sprite(mat);
    m.geometry.userData.shared = true; // one quad for every sprite in three
    m.scale.set(w, h, 1);
    m.position.y = y;
    m.renderOrder = order;
    m.userData.noCrease = true;
    hpBg.add(m);
    return m;
  };
  bar(frame, width, width / HP_ASPECT, 10);
  const hpFill = bar(fill, maxWidth, width / HP_ASPECT - 2 * HP_EDGE * unit, 11);
  group.add(hpBg);
  Object.assign(group.userData, { hpBg, hpFill, maxWidth });
}

// ---------------------------------------------------------------- posing

const _m = new THREE.Matrix4();
const _x = v(0, 0, 0);
const _y = v(0, 0, 0);
const _z = v(0, 0, 0);

/** Puts an object at `from` with +Z pointing to `to` and +Y as close to `up` as possible. */
export function aim(o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3) {
  _z.copy(to).sub(from).normalize();
  _x.copy(up).cross(_z);
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0);
  _x.normalize();
  _y.copy(_z).cross(_x);
  o.position.copy(from);
  o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/** Joint of a two-bone chain from a to c, bent towards `pole`. Returns the joint; c is clamped into reach. */
export function bend(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const d = c.clone().sub(a);
  const len = Math.min(Math.max(d.length(), Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  d.normalize();
  c.copy(a).addScaledVector(d, len);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return a.clone().addScaledVector(d, x).addScaledVector(side, h);
}

/**
 * Foot of a walk cycle relative to its rest point: dz along the road and lift.
 * During stance the foot moves back exactly as fast as the body moves forward, so it stays planted.
 */
export function gait(phase: number, offset: number, stride: number, duty: number, lift: number) {
  const c = (((phase / (Math.PI * 2) + offset) % 1) + 1) % 1;
  if (c < duty) return { dz: stride * (duty / 2 - c), lift: 0 };
  const k = (c - duty) / (1 - duty);
  return { dz: stride * lerp(-duty / 2, duty / 2, smooth(k)), lift: Math.sin(k * Math.PI) * lift };
}

export function countTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.isContactShadow) return;
    const g = o.geometry as THREE.BufferGeometry;
    n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return n;
}
