import * as THREE from 'three';
import { addHpBar, aim, bakeOcclusion, bend, contactShadow, ENEMY_REST, Fold, gait, GOLD, IVORY, lerp, move, NAVY, NAVY_DEEP, NAVY_GOLD, part, RIDGE, smooth, SOFT, v, VERMILION } from './kit.ts';
import type { EnemyState, Paint, V3 } from './kit.ts';

const STRIDE = 1.1;
const HIP = v(0, 0.84, -0.5);
const UPPER_ARM = 0.46;
const FOREARM = 0.5;
const THIGH = 0.46;
const SHIN = 0.46;
const TAIL = 9;
const NECK = 5;
/** Navy that is only gilded on its cut edges, for the many facets of tubes. */
const PLATE: Paint = { ...NAVY, cut: 0xe2ad3c };
const MEMBRANE: Paint = { color: 0x5c6c8c, cut: 0xe2ad3c };
const EMBER: Paint = { color: 0xffa41c, mat: 2 };
const SEAL: Paint = { ...VERMILION, color: 0xd5321b, cut: 0xf0977c };

const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];
const MIRROR = [move(0, 0, 0), move(0, 0, 0, 0, 0, 0, [-1, 1, 1])];
const UP = v(0, 1, 0);

/** Thorn plate: a folded triangle standing on the ridge, gilded along its spine. */
const thorn = (f: Fold, x: number, y: number, z: number, w: number, h: number, back: number) =>
  f.hull([[x - w / 2, y, z], [x + w / 2, y, z], [x, y, z + w * 0.9], [x, y - 0.01, z - w * 1.1], [x, y + h, z - back], [x, y + h * 0.45, z - back * 0.2 - w * 0.75]], NAVY_GOLD, { crease: 0.007, sharp: 40 });

/** Trunk from the hip (origin) to the chest at +Z: four plates, each covering the one behind it. */
function foldTrunk(f: Fold) {
  const plate = (z: number, len: number, w: number, h: number, w2: number, h2: number, y: number) =>
    f.add(
      new Fold().tube([{ z: 0, w: w * 0.8, h: h * 0.82 }, { z: len * 0.3, w, h }, { z: len, w: w2, h: h2 }], PLATE, { profile: [[1, 0.1], [0.7, 0.72], [0, 1], [-0.7, 0.72], [-1, 0.1], [-0.62, -0.75], [0, -1], [0.62, -0.75]], openEnd: true, lip: 0.026, ...SOFT }),
      move(0, y, z, 0, Math.PI)
    );
  f.hull(both([[0.14, 0.1, -0.16], [0.16, -0.12, -0.1], [0.2, 0.0, 0.8], [0.16, 0.2, 0.75], [0.12, -0.22, 0.75], [0.14, 0.16, 0.2]]), NAVY_DEEP);
  plate(0.2, 0.36, 0.44, 0.44, 0.4, 0.42, 0);
  plate(0.46, 0.36, 0.5, 0.52, 0.5, 0.5, 0.01);
  plate(0.72, 0.36, 0.6, 0.6, 0.6, 0.58, 0.03);
  plate(0.97, 0.34, 0.46, 0.5, 0.66, 0.64, 0.08);
  for (const m of MIRROR) {
    f.add(new Fold().sheet([[0.06, 0.34, 0.86], [0.26, 0.3, 0.92], [0.36, 0.14, 0.82], [0.33, 0.1, 0.5], [0.2, 0.29, 0.46], [0.26, 0.27, 0.7]], [[0, 5, 1], [1, 5, 2], [2, 5, 3], [3, 5, 4], [4, 5, 0]], NAVY_GOLD, { t: 0.028, toward: [1, 1, 0], sharp: 18 }), m);
    f.add(new Fold().sheet([[0.2, 0.22, 0.3], [0.28, 0.06, 0.3], [0.24, -0.06, 0.0], [0.17, 0.16, -0.12], [0.27, 0.12, 0.1]], [[0, 4, 1], [1, 4, 2], [2, 4, 3], [3, 4, 0]], NAVY_GOLD, { t: 0.028, toward: [1, 1, 0], sharp: 18 }), m);
  }
  for (let i = 0; i < 4; i++) {
    const z = 0.98 - i * 0.16;
    const y = -0.08 - i * 0.07;
    const w = 0.2 - i * 0.012;
    f.sheet([[-w, y + 0.1, z - 0.02], [0, y + 0.07, z + 0.07], [w, y + 0.1, z - 0.02], [w * 0.8, y - 0.06, z - 0.07], [0, y - 0.11, z], [-w * 0.8, y - 0.06, z - 0.07]], [[0, 5, 4, 1], [1, 4, 3, 2]], NAVY_GOLD, { t: 0.026, toward: [0, -0.3, 1], sharp: 18 });
  }
  const spikes: [number, number, number][] = [[0.0, 0.2, 0.17], [0.2, 0.25, 0.2], [0.42, 0.28, 0.23], [0.63, 0.31, 0.25], [0.84, 0.33, 0.22]];
  for (const [z, y, h] of spikes) thorn(f, 0, y - 0.03, z, 0.1, h, 0.11);
}

/** One sleeve of neck or tail, unit length and width; it widens towards +Z and swallows the next one. */
function foldSleeve(f: Fold) {
  f.tube([{ z: -0.12, w: 0.72, h: 0.7 }, { z: 0.3, w: 0.92, h: 0.9 }, { z: 1.12, w: 1.04, h: 1.02 }], PLATE, { profile: [[1, 0], [0.62, 0.78], [0, 1], [-0.62, 0.78], [-1, 0], [-0.5, -0.9], [0.5, -0.9]], openEnd: true, lip: 0.07, crease: 0.035, ...SOFT });
  f.hull([[0.16, 0.42, 0.25], [-0.16, 0.42, 0.25], [0, 0.4, 0.0], [0, 0.46, 0.95], [0, 1.02, 0.98], [0.1, 0.48, 0.75], [-0.1, 0.48, 0.75]], NAVY_GOLD, { crease: 0.03, sharp: 40 });
}

function foldTailBlade(f: Fold) {
  f.sheet([[0, 0.02, -0.06], [0.07, 0, 0.02], [0.15, -0.01, 0.13], [0, 0.015, 0.44], [-0.07, 0, 0.02], [-0.15, -0.01, 0.13], [0, 0.05, 0.12]], [[0, 1, 6], [1, 2, 6], [2, 3, 6], [3, 5, 6], [5, 4, 6], [4, 0, 6]], NAVY_GOLD, { t: 0.03, toward: [0, 1, 0], sharp: 10 });
  f.sheet([[0, 0.02, 0.0], [0, 0.14, 0.1], [0, 0.02, 0.34], [0, -0.1, 0.1]], [[0, 1, 2, 3]], NAVY_GOLD, { t: 0.026 });
}

function foldSkull(f: Fold) {
  f.hull(both([[0.1, 0.1, -0.18], [0.16, 0.0, -0.14], [0.11, -0.07, -0.1], [0.07, 0.165, -0.06], [0.16, 0.1, 0.05], [0.18, 0.0, 0.04], [0.09, 0.115, 0.16], [0.11, -0.04, 0.16]]), NAVY, { sharp: 30 });
  f.hull(both([[0.105, 0.085, 0.1], [0.12, -0.025, 0.1], [0.05, 0.13, 0.12], [0.07, 0.055, 0.36], [0.085, -0.02, 0.38], [0.03, 0.085, 0.36]]), NAVY_GOLD, { sharp: 30 });
  f.hull(both([[0.068, 0.07, 0.33], [0.088, -0.025, 0.35], [0.04, 0.105, 0.38], [0.045, 0.05, 0.47], [0.05, -0.02, 0.48], [0.02, 0.085, 0.45]]), NAVY, { sharp: 30 });
  f.sheet([[-0.1, -0.045, 0.06], [0.1, -0.045, 0.06], [0.06, -0.035, 0.44], [-0.06, -0.035, 0.44]], [[0, 1, 2, 3]], EMBER, { t: 0.016, toward: [0, -1, 0] });
  for (const m of MIRROR) {
    f.add(new Fold().sheet([[0.05, 0.17, 0.02], [0.2, 0.15, -0.05], [0.185, 0.085, 0.12], [0.07, 0.1, 0.27], [0.13, 0.15, 0.06]], [[0, 4, 1], [1, 4, 2], [2, 4, 3], [3, 4, 0]], NAVY_GOLD, { t: 0.024, toward: [0.3, 1, 0.2], sharp: 14 }), m);
    f.add(new Fold({ crease: 0.004 }).hull([[0.13, 0.082, 0.235], [0.222, 0.084, 0.07], [0.19, 0.02, 0.1], [0.135, 0.035, 0.215], [0.1, 0.05, 0.12]], EMBER), m);
    f.add(new Fold({ crease: 0.004 }).hull([[0.052, 0.07, 0.44], [0.07, 0.055, 0.4], [0.06, 0.04, 0.44], [0.03, 0.055, 0.42]], NAVY_DEEP), m);
    for (const [y, z, l, o] of [[0.07, -0.08, 0.3, 0.12], [-0.005, -0.06, 0.27, 0.15], [-0.06, -0.02, 0.2, 0.11]] as const) {
      f.add(new Fold({ crease: 0.007 }).hull([[0.11, y + 0.035, z], [0.11, y - 0.035, z], [0.18, y, z + 0.03], [0.1, y, z + 0.08], [0.15 + o, y + 0.05, z - l]], NAVY_GOLD, { sharp: 40 }), m);
    }
    for (let i = 0; i < 5; i++) {
      const z = 0.13 + i * 0.07;
      const x = lerp(0.1, 0.06, i / 4);
      const l = i % 2 ? 0.05 : i === 4 ? 0.1 : 0.075;
      f.add(new Fold({ crease: 0.003 }).hull([[x - 0.014, -0.03, z - 0.018], [x + 0.016, -0.03, z - 0.018], [x, -0.03, z + 0.022], [x, -0.03 - l, z + 0.006]], IVORY), m);
    }
  }
  thorn(f, 0, 0.14, -0.06, 0.08, 0.17, 0.14);
  thorn(f, 0, 0.1, -0.17, 0.07, 0.14, 0.12);
  const seal = new Fold({ crease: 0.004 });
  seal.sheet([[-0.062, 0, 0.062], [0.062, 0, 0.062], [0.062, 0, -0.062], [-0.062, 0, -0.062]], [[0, 1, 2, 3]], SEAL, { t: 0.02, toward: [0, 1, 0] });
  const stroke = (x: number, z: number, w: number, d: number) => seal.hull([[x - w, 0.008, z - d], [x + w, 0.008, z - d], [x + w, 0.008, z + d], [x - w, 0.008, z + d], [x - w * 0.6, 0.016, z - d * 0.6], [x + w * 0.6, 0.016, z - d * 0.6], [x + w * 0.6, 0.016, z + d * 0.6], [x - w * 0.6, 0.016, z + d * 0.6]], IVORY, { crease: 0.001 });
  stroke(0, -0.036, 0.042, 0.006);
  stroke(0, 0.0, 0.034, 0.006);
  stroke(0, 0.0, 0.006, 0.042);
  stroke(-0.03, 0.034, 0.012, 0.006);
  stroke(0.03, 0.034, 0.012, 0.006);
  f.add(seal, move(0, 0.152, 0.055, 0.3));
}

/** Lower jaw, hinge at the origin. */
function foldJaw(f: Fold) {
  f.hull(both([[0.12, 0.02, -0.06], [0.125, -0.02, 0.06], [0.075, 0.0, 0.36], [0.06, -0.06, 0.1], [0.04, -0.055, 0.32], [0.035, 0.005, 0.43], [0.02, -0.045, 0.4]]), NAVY_GOLD, { sharp: 30 });
  f.sheet([[-0.085, 0.022, 0.0], [0.085, 0.022, 0.0], [0.05, 0.016, 0.38], [-0.05, 0.016, 0.38], [0, 0.012, 0.2]], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], EMBER, { t: 0.016, toward: [0, 1, 0] });
  f.hull([[0, -0.05, 0.36], [0.02, -0.04, 0.3], [-0.02, -0.04, 0.3], [0, -0.14, 0.33]], NAVY_GOLD, { crease: 0.005 });
  for (const m of MIRROR) {
    for (let i = 0; i < 4; i++) {
      const z = 0.14 + i * 0.08;
      const x = lerp(0.088, 0.045, i / 3);
      f.add(new Fold({ crease: 0.003 }).hull([[x - 0.013, 0.01, z - 0.016], [x + 0.014, 0.01, z - 0.016], [x, 0.01, z + 0.02], [x, i === 3 ? 0.11 : 0.07, z]], IVORY), m);
    }
  }
}

/** Horn along +Z: three sleeves, each bent a little further up. */
function foldHorn(f: Fold) {
  const o = { profile: RIDGE, crease: 0.006, openEnd: true, lip: 0.01 } as const;
  f.tube([{ z: -0.04, w: 0.1, h: 0.11 }, { z: 0.06, w: 0.095, h: 0.1 }, { z: 0.16, w: 0.08, h: 0.085 }], PLATE, o);
  f.add(new Fold().tube([{ z: -0.03, w: 0.062, h: 0.066 }, { z: 0.05, w: 0.074, h: 0.08 }, { z: 0.17, w: 0.058, h: 0.06 }], PLATE, o), move(0, 0, 0.15, -0.28));
  f.add(new Fold().tube([{ z: -0.03, w: 0.044, h: 0.048 }, { z: 0.05, w: 0.05, h: 0.056 }, { z: 0.26, w: 0.004, h: 0.004 }], NAVY_GOLD, { profile: RIDGE, crease: 0.005, sharp: 45 }), move(0, 0.045, 0.31, -0.52));
}

/** Left wing in its own plane: X along the span, +Z the leading edge, ribs raised, membrane pleated between them. */
function foldWing(f: Fold) {
  const root: V3 = [0, 0, 0.06];
  const elbow: V3 = [0.4, 0.02, 0.3];
  const wrist: V3 = [0.76, 0.03, 0.46];
  const tips: V3[] = [[1.62, 0, 0.2], [1.5, 0, -0.34], [1.12, 0, -0.74], [0.62, 0, -0.8]];
  const end: V3 = [0.06, 0, -0.42];
  const dents: V3[] = [[1.36, -0.06, -0.02], [1.12, -0.07, -0.42], [0.78, -0.07, -0.62], [0.34, -0.06, -0.54]];
  const mix = (a: V3, b: V3, k: number, y: number): V3 => [lerp(a[0], b[0], k), y, lerp(a[2], b[2], k)];
  const ribs = tips.map((t) => mix(wrist, t, 0.55, 0.035));
  const folds = dents.map((d, i) => mix(i === 3 ? elbow : wrist, d, 0.5, -0.035));
  const pts: V3[] = [root, elbow, wrist, end, ...tips, ...dents, ...ribs, ...folds];
  const [T, D, R, F] = [4, 8, 12, 16];
  const faces: number[][] = [];
  for (let i = 0; i < 3; i++) faces.push([2, R + i, F + i], [R + i, T + i, D + i], [R + i, D + i, F + i], [2, F + i, R + i + 1], [F + i, D + i, R + i + 1], [D + i, T + i + 1, R + i + 1]);
  faces.push([1, 2, R + 3], [1, R + 3, F + 3], [R + 3, T + 3, D + 3], [R + 3, D + 3, F + 3], [0, 1, F + 3], [F + 3, D + 3, 3], [0, F + 3, 3]);
  f.sheet(pts, faces, MEMBRANE, { t: 0.026, toward: [0, 1, 0], crease: 0.012 });

  const bone = (a: V3, b: V3, w0: number, w1: number, paint: Paint, crease = 0.006) => {
    const d = v(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const n = [-d.z, d.x];
    const ring = (p: V3, w: number): V3[] => [[p[0] + n[0] * w, p[1], p[2] + n[1] * w], [p[0] - n[0] * w, p[1], p[2] - n[1] * w], [p[0], p[1] + w * 1.15, p[2]], [p[0], p[1] - w * 1.15, p[2]]];
    f.hull([...ring(a, w0), ...ring(b, w1)], paint, { crease, sharp: 50 });
  };
  tips.forEach((t, i) => {
    bone(wrist, ribs[i], 0.034, 0.026, GOLD);
    bone(ribs[i], [t[0], 0.004, t[2]], 0.026, 0.006, GOLD);
  });
  const arm = (a: V3, b: V3, w: number) => {
    const t = new Fold().tube([{ z: -0.05, w: w * 0.85, h: w * 0.95 }, { z: 0.12, w: w * 1.15, h: w * 1.25 }, { z: v(...a).distanceTo(v(...b)) + 0.02, w: w * 0.82, h: w * 0.9 }], PLATE, { openEnd: true, twist: true, lip: 0.014, ...SOFT });
    const o = new THREE.Object3D();
    aim(o, v(...a), v(...b), UP);
    o.updateMatrix();
    f.add(t, o.matrix);
  };
  arm(root, elbow, 0.17);
  arm(elbow, wrist, 0.13);
  f.hull([[0.7, 0.03, 0.42], [0.82, 0.03, 0.42], [0.76, 0.1, 0.43], [0.76, -0.04, 0.43], [0.72, 0.03, 0.5], [0.82, 0.03, 0.5]], NAVY);
  f.hull([[0.73, 0.03, 0.46], [0.8, 0.03, 0.46], [0.765, 0.075, 0.46], [0.765, -0.015, 0.46], [0.83, 0.04, 0.68]], GOLD, { crease: 0.006 });
}

function foldLimb(f: Fold, len: number, w: number, h: number, tail: number) {
  f.tube([{ z: -0.06, w: w * 0.75, h: h * 0.75 }, { z: len * 0.28, w, h }, { z: len * 0.68, w: lerp(w, tail, 0.6), h: lerp(h, tail, 0.6) }, { z: len + 0.03, w: tail, h: tail }], PLATE, { openEnd: true, twist: true, lip: 0.018, ...SOFT });
}

/** Thigh shield: an extra folded leaf over the outside of a limb. */
function foldShield(f: Fold, len: number, w: number, h: number) {
  f.sheet([[0, h * 0.56, -0.08], [w * 0.5, h * 0.2, 0.0], [w * 0.52, h * 0.12, len * 0.5], [0, h * 0.44, len * 0.86], [-w * 0.5, h * 0.2, 0.0], [-w * 0.52, h * 0.12, len * 0.5], [0, h * 0.62, len * 0.26]], [[0, 1, 6], [1, 2, 6], [2, 3, 6], [3, 5, 6], [5, 4, 6], [4, 0, 6]], NAVY_GOLD, { t: 0.026, toward: [0, 1, 0], sharp: 22 });
}

/** Foot or hand with four clawed toes and a heel spur, sole at y = 0, pointing to +Z. */
function foldPaw(f: Fold, reach: number) {
  f.hull(both([[0.07, 0.13, -0.07], [0.09, 0.02, -0.08], [0.115, 0.03, 0.07], [0.06, 0.125, 0.04]]), NAVY_GOLD, { sharp: 40 });
  for (let i = 0; i < 4; i++) {
    const a = (i - 1.5) * 0.42;
    const toe = new Fold({ crease: 0.007 });
    toe.hull([[0.04, 0.02, 0], [-0.04, 0.02, 0], [0.032, 0.1, 0], [-0.032, 0.1, 0], [0.034, 0.035, reach * 0.55], [-0.034, 0.035, reach * 0.55], [0, 0.125, reach * 0.42]], NAVY_GOLD, { sharp: 62 });
    toe.hull([[0.032, 0.02, reach * 0.48], [-0.032, 0.02, reach * 0.48], [0, 0.105, reach * 0.5], [0, 0.07, reach * 0.8], [0, 0.0, reach * 1.18]], NAVY_GOLD, { sharp: 50 });
    f.add(toe, move(Math.sin(a) * 0.06, 0, 0.03, 0, a));
  }
  f.hull([[0.03, 0.05, -0.05], [-0.03, 0.05, -0.05], [0, 0.11, -0.05], [0, 0.01, -0.21]], NAVY_GOLD, { crease: 0.006, sharp: 50 });
}

type Leg = { s: number; front: boolean; root: THREE.Vector3; foot: THREE.Vector3; offset: number; parts: THREE.Object3D[]; blot: THREE.Mesh };

/** Kami-Oru, the folding dragon. Faces +Z, about 3 long. */
export function createKamioruMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const rig = new THREE.Group();
  group.add(bodyGroup);
  bodyGroup.add(rig);

  const trunk = new THREE.Group();
  trunk.add(part('kamioru/trunk', foldTrunk));
  rig.add(trunk);
  const wings = [1, -1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.17, 0.27, 0.66);
    const wing = part('kamioru/wing', foldWing);
    wing.scale.x = s;
    pivot.add(wing);
    trunk.add(pivot);
    return { s, pivot };
  });

  const chain = (n: number) =>
    [...Array(n).keys()].map(() => {
      const m = part('kamioru/sleeve', foldSleeve);
      rig.add(m);
      return m;
    });
  const tail = chain(TAIL);
  const blade = part('kamioru/tail-blade', foldTailBlade);
  rig.add(blade);
  const neck = chain(NECK);

  const head = new THREE.Group();
  const jaw = part('kamioru/jaw', foldJaw);
  jaw.position.set(0, -0.06, 0.0);
  head.add(part('kamioru/skull', foldSkull), jaw);
  for (const s of [1, -1]) {
    const horn = part('kamioru/horn', foldHorn);
    horn.position.set(s * 0.085, 0.12, -0.08);
    horn.rotation.set(-0.95, Math.PI - s * 0.34, 0);
    horn.scale.setScalar(1.15);
    head.add(horn);
  }
  head.scale.setScalar(1.16);
  rig.add(head);

  const legs: Leg[] = [];
  for (const front of [true, false]) for (const s of [1, -1]) {
    const upper = new THREE.Group();
    const lower = new THREE.Group();
    if (front) {
      upper.add(part('kamioru/arm-upper', (f) => { foldLimb(f, UPPER_ARM, 0.23, 0.27, 0.15); foldShield(f, UPPER_ARM, 0.27, 0.3); }));
      lower.add(part('kamioru/arm-lower', (f) => {
        foldLimb(f, FOREARM, 0.19, 0.21, 0.13);
        foldShield(f, FOREARM * 0.8, 0.21, 0.24);
        f.hull([[0.04, 0.04, 0.0], [-0.04, 0.04, 0.0], [0, 0.04, 0.12], [0, 0.1, 0.02], [0, 0.13, -0.2]], NAVY_GOLD, { crease: 0.007, sharp: 50 });
      }));
    } else {
      upper.add(part('kamioru/thigh', (f) => { foldLimb(f, THIGH, 0.31, 0.4, 0.18); foldShield(f, THIGH, 0.36, 0.44); }));
      lower.add(part('kamioru/shin', (f) => { foldLimb(f, SHIN, 0.19, 0.22, 0.12); foldShield(f, SHIN * 0.75, 0.2, 0.25); }));
    }
    const paw = front ? part('kamioru/hand', (f) => foldPaw(f, 0.27)) : part('kamioru/foot', (f) => foldPaw(f, 0.23));
    rig.add(upper, lower, paw);
    const blot = contactShadow(0, 0, 0.26, 0.26, 0.9);
    group.add(blot);
    legs.push({
      s,
      front,
      root: front ? v(s * 0.27, 0.02, 0.8) : v(s * 0.2, -0.02, 0.06),
      foot: front ? v(s * 0.47, 0, 0.5) : v(s * 0.44, 0, -0.56),
      offset: (front ? 0.25 : 0) + (s > 0 ? 0 : 0.5),
      parts: [upper, lower, paw],
      blot,
    });
  }

  const pts: THREE.Vector3[] = [];
  group.userData.animate = (st: EnemyState) => {
    // The strike slams the hands down in its first third, then drags the paper back.
    const strike = smooth(st.strike / 0.35);
    const pull = smooth((st.strike - 0.35) / 0.65);
    const tell = smooth(st.tell) * (1 - strike);
    const breathe = Math.sin(st.t * 1.5);
    const bob = Math.cos(st.phase * 2) * 0.022 * st.moving;
    trunk.position.set(0, HIP.y + bob + 0.01 * breathe - 0.04 * tell - 0.1 * strike - 0.06 * pull - 0.1 * st.crouch, HIP.z - 0.1 * tell + 0.16 * strike - 0.42 * pull);
    trunk.rotation.set(-0.06 - 0.95 * tell + 0.2 * strike - 0.08 * pull + 0.012 * breathe, 0, Math.sin(st.phase) * 0.03 * st.moving);
    trunk.updateMatrix();
    const onTrunk = (p: THREE.Vector3) => p.applyMatrix4(trunk.matrix);

    for (const { s, pivot } of wings) {
      const beat = Math.sin(st.t * 1.5 + 0.6) * 0.05 + Math.sin(st.phase) * 0.05 * st.moving;
      pivot.rotation.order = 'YZX';
      pivot.rotation.set(-0.2 - 0.25 * tell - 0.25 * pull, s * (0.3 - 0.25 * tell + 0.55 * strike), s * (1.3 + beat - 0.82 * tell - 0.45 * strike + 0.2 * pull));
    }

    const chest = onTrunk(v(0, 0.12, 0.88));
    const skull = v(0.04 * Math.sin(st.t * 0.7), lerp(lerp(1.3, 2.28, tell), lerp(0.92, 1.12, pull), strike) + 0.015 * breathe + bob, lerp(lerp(1.02, 0.62, tell), lerp(1.2, 0.86, pull), strike));
    const lift = onTrunk(v(0, 0.52, 1.02));
    const behind = skull.clone().add(v(0, lerp(0.1, 0.02, tell), lerp(-0.26, -0.24, tell)));
    const curve = new THREE.CubicBezierCurve3(chest, lift, behind.clone().add(v(0, 0.12, -0.06)), behind);
    for (let i = 0; i <= NECK; i++) pts[i] = curve.getPoint(1 - i / NECK);
    neck.forEach((m, i) => {
      aim(m, pts[i], pts[i + 1], UP);
      const w = lerp(0.25, 0.42, i / (NECK - 1));
      m.scale.set(w, w * 1.02, pts[i].distanceTo(pts[i + 1]));
    });
    head.position.copy(skull);
    head.rotation.set(0.3 + 0.2 * tell + 0.1 * strike - 0.2 * pull + 0.03 * Math.sin(st.t * 1.1), 0.1 * Math.sin(st.t * 0.6) * (1 - tell), 0.05 * Math.sin(st.t * 0.8));
    jaw.rotation.x = 0.42 + 0.06 * breathe + 0.3 * tell + 0.12 * strike;

    const at = onTrunk(v(0, 0.03, -0.1));
    let yaw = 0;
    let pitch = 0.1 + 0.2 * tell - 0.35 * pull;
    let last = at.clone();
    tail.forEach((m, i) => {
      const k = i / (TAIL - 1);
      const len = lerp(0.155, 0.1, k);
      yaw += 0.085 + Math.sin(st.t * 1.2 - i * 0.55) * 0.045 + Math.sin(st.phase - i * 0.6) * 0.05 * st.moving;
      pitch += i < 5 ? 0.085 : -0.14;
      const next = last.clone().add(v(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(len));
      next.y = Math.max(next.y, 0.1);
      aim(m, last, next, UP);
      const w = lerp(0.37, 0.1, Math.pow(k, 0.8));
      m.scale.set(w, w * 0.95, len);
      last = next;
      if (i === TAIL - 1) aim(blade, next, next.clone().add(v(Math.sin(yaw), 0.12, -Math.cos(yaw))), UP);
    });

    for (const l of legs) {
      const g = gait(st.phase, l.offset, STRIDE * st.moving, 0.66, 0.2 * st.moving);
      const root = onTrunk(l.root.clone());
      const foot = v(l.foot.x, g.lift, l.foot.z + g.dz);
      let curl = g.lift * 1.6;
      if (l.front) {
        foot.lerp(v(l.s * 0.5, 1.5, 0.95), tell);
        foot.lerp(v(l.s * 0.34, 0.0, lerp(1.3, 0.8, pull)), strike);
        curl += 0.9 * tell;
      }
      const wrist = foot.clone().add(v(0, 0.11, -0.02));
      const joint = bend(root, wrist, l.front ? UPPER_ARM : THIGH, l.front ? FOREARM : SHIN, l.front ? v(l.s * 0.9, 0.1, -0.8) : v(l.s * 0.7, 0.35, 1));
      const ahead = v(l.s * (l.front ? 0.16 : 0.22), 0, 1);
      aim(l.parts[0], root, joint, l.front ? v(l.s, 0.5, 0.3) : v(l.s, 0.6, 0));
      aim(l.parts[1], joint, wrist, l.front ? v(l.s * 0.5, 0.4, -1) : v(l.s * 0.5, 0.3, 1));
      const sole = wrist.clone().add(v(0, -0.11, 0));
      aim(l.parts[2], sole, sole.clone().add(ahead).add(v(0, -curl, 0)), UP);
      l.blot.position.x = foot.x;
      l.blot.position.z = foot.z + 0.06;
      l.blot.scale.setScalar(Math.max(0.001, 0.26 * (1 - 1.6 * foot.y)));
    }
  };
  group.userData.animate(ENEMY_REST);
  bakeOcclusion(group);
  group.add(contactShadow(0, -0.1, 0.55, 1.0, 0.4));
  addHpBar(group, 2.35, true);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE, height: 1.6 });
  return group;
}
