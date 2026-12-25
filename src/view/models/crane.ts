import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, lerp, move, smooth, SOFT, square, TOWER_REST } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const BLUE: Paint = { color: 0x7595b2, cut: 0xcfe0ec };
/** The sides left and right of a corner never get the same blue, so the corner stays sharp from afar. */
const BLUE_SHADE: Paint = { color: 0x5b7a98, cut: 0xb2c8d8 };
/** The bird is lighter than its plinth, so wings and neck stand out from above. */
const PLUME: Paint = { color: 0x7fa6c8, cut: 0xd5e5f0 };
const PLUME_SHADE: Paint = { color: 0x5f84a6, cut: 0xbfd3e2 };
const DEEP: Paint = { color: 0x2f4358, cut: 0x7f99ae };
const CREAM: Paint = { color: 0xfff0d6, cut: 0xffffff, gain: 1.2 };

const TOP = 0.42;
/** Steps of the plinth: half width, from, to. */
const TIERS = [[0.39, 0, 0.1], [0.3, 0.1, 0.19]] as const;
const NECK = 0.49;
const PERCH: V3 = [0, TOP + 0.02, 0];

function foldBase(f: Fold) {
  const build = (paint: Paint, inner: Paint) => {
    const side = new Fold({ crease: 0.006, wear: 0.5 });
    for (const [r, y0, y1] of TIERS) {
      const top = r - 0.045;
      side.hull([[-r, y0, r], [r, y0, r], [-top, y1, top], [top, y1, top], [0, y1, 0], [0, y0, 0]], paint, { wear: 0.35 });
      // A corner flap folded over each end of the step.
      for (const s of [1, -1]) side.sheet([[s * r, y0, r + 0.012], [s * top, y1, top + 0.014], [s * r * 0.42, y0, r + 0.012]], [[0, 1, 2]], inner, { t: 0.014, toward: [0, 0.3, 1] });
    }
    // Stairs: one strip pleated into treads, held by two cheeks.
    const n = 5;
    const pts: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const [y, z] = [lerp(0.195, 0, i / n), lerp(0.27, 0.46, i / n)];
      for (const [yy, zz] of i === n ? [[y, z]] : [[y, z], [y, z + 0.19 / n]]) pts.push([-0.08, yy, zz], [0.08, yy, zz]);
    }
    side.sheet(pts, [...Array(pts.length / 2 - 1).keys()].map((i) => [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]), paint, { t: 0.01, toward: [0, 1, 1], crease: 0.004, wear: 0.7 });
    for (const s of [1, -1]) side.hull([0.08, 0.115].flatMap((x): V3[] => [[s * x, 0, 0.26], [s * x, 0.205, 0.26], [s * x, 0.22, 0.295], [s * x, 0.035, 0.5], [s * x, 0, 0.5]]), s > 0 ? paint : inner, { crease: 0.005 });
    // Shaft: overlapping leaves with dark slits between them.
    const at = (u: number, h: number, out: number): V3 => {
      const r = lerp(0.21, 0.08, h) + out;
      return [u * r, lerp(0.19, TOP, h), r];
    };
    side.sheet([at(-0.62, 0, 0.004), at(0.62, 0, 0.004), at(0, 0.97, 0.004), at(0, 0, 0.028)], [[0, 3, 2], [3, 1, 2]], inner, { t: 0.016, toward: [0, 0, 1] });
    for (const s of [1, -1]) side.sheet([at(s, 0, 0.014), at(s, 1, 0.014), at(s * 0.2, 1, 0.014), at(s * 0.52, 0.4, 0.02), at(s * 0.7, 0, 0.014)], [[0, 1, 2, 3], [0, 3, 4]], paint, { t: 0.018, toward: [0, 0, 1] });
    return side;
  };
  f.hull([...square(0.19, 0.18), ...square(0.07, TOP)], DEEP, SOFT);
  fourSides(f, build(BLUE, BLUE_SHADE), build(BLUE_SHADE, BLUE));
}

const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];
const KEEL = [[1, 0.1], [0, 1], [-1, 0.1], [0, -1]] as const;

/** Breast, back and tail. The perch is at the origin. */
function foldBody(f: Fold) {
  f.hull(both([[0, -0.05, 0.02], [0.05, 0.0, 0.16], [0, 0.02, 0.27], [0.125, 0.15, 0.1], [0.11, 0.16, -0.13], [0, 0.25, 0.05], [0, 0.21, -0.17], [0.04, 0.02, -0.2]]), PLUME, { crease: 0.007, tone: 0.2 });
  // Breast flaps folded up over the wing roots.
  for (const s of [1, -1]) f.sheet([[s * 0.012, -0.04, 0.05], [s * 0.14, 0.1, 0.14], [s * 0.15, 0.2, -0.02], [s * 0.07, 0.06, -0.13]], [[0, 1, 2], [0, 2, 3]], s > 0 ? PLUME : PLUME_SHADE, { t: 0.018, toward: [s, 0, 0], crease: 0.006 });
  f.add(new Fold().tube([{ z: -0.04, w: 0.11, h: 0.17 }, { z: 0.22, w: 0.1, h: 0.12, y: 0.015 }, { z: 0.72, w: 0.005, h: 0.005, y: 0.03 }], PLUME, { profile: KEEL, crease: 0.006, wear: 0.6, tone: 0.2 }), move(0, 0.08, -0.14, 0.22, Math.PI));
}

/** One half of the neck along +Z, deeper than wide, with a sharp ridge. */
const foldNeck = (lower: boolean) => (f: Fold) =>
  f.tube(lower ? [{ z: -0.06, w: 0.12, h: 0.21 }, { z: 0.12, w: 0.116, h: 0.18 }, { z: NECK + 0.01, w: 0.088, h: 0.125 }] : [{ z: -0.03, w: 0.078, h: 0.11 }, { z: 0.12, w: 0.084, h: 0.108 }, { z: NECK + 0.02, w: 0.07, h: 0.088 }], PLUME, { profile: KEEL, openEnd: lower, lip: 0.01, crease: 0.006, wear: 0.6, tone: 0.22 });

/** Head with the long beak along +Z. */
function foldHead(f: Fold) {
  f.hull(both([[0.048, 0.02, -0.03], [0.044, 0.028, 0.06], [0.034, -0.045, -0.02], [0.026, -0.03, 0.12], [0, 0.066, 0.0], [0, 0.045, 0.1], [0, 0.04, -0.085]]), PLUME, { crease: 0.005, tone: 0.2 });
  f.hull(both([[0.017, 0.02, 0.07], [0, 0.044, 0.08], [0, -0.005, 0.1], [0, -0.028, 0.44]]), PLUME_SHADE, { crease: 0.004 });
  f.hull(both([[0.032, 0.0, 0.09], [0.022, -0.034, 0.1], [0, 0.01, 0.1], [0, -0.034, 0.425]]), CREAM, { crease: 0.003 });
}

/** Right wing in its own plane: X along the span, +Z the leading edge, four pleated feathers fanning out from the wrist. */
function foldWing(f: Fold) {
  const root: V3 = [0, 0, 0.12];
  const wrist: V3 = [0.3, 0.015, 0.19];
  const tips: V3[] = [[0.9, 0, -0.06], [0.76, 0, -0.25], [0.57, 0, -0.35], [0.37, 0, -0.4]];
  const dents: V3[] = [[0.71, -0.03, -0.16], [0.54, -0.035, -0.26], [0.36, -0.035, -0.32], [0.17, -0.03, -0.27]];
  const end: V3 = [0.0, 0, -0.19];
  const mix = (a: V3, b: V3, k: number, y: number): V3 => [lerp(a[0], b[0], k), y, lerp(a[2], b[2], k)];
  const pts: V3[] = [root, wrist, end, ...tips, ...dents, ...tips.map((t) => mix(wrist, t, 0.5, 0.028)), ...dents.map((d) => mix(wrist, d, 0.5, -0.03))];
  const [T, D, R, V] = [3, 7, 11, 15];
  const faces: number[][] = [];
  for (let i = 0; i < 4; i++) {
    faces.push([1, R + i, V + i], [R + i, T + i, D + i], [R + i, D + i, V + i]);
    if (i < 3) faces.push([1, V + i, R + i + 1], [V + i, D + i, T + i + 1], [V + i, T + i + 1, R + i + 1]);
  }
  faces.push([0, 1, V + 3], [0, V + 3, 2], [V + 3, D + 3, 2]);
  f.sheet(pts, faces, PLUME, { t: 0.02, toward: [0, 1, 0], back: PLUME_SHADE, crease: 0.007, tone: 0.26, wear: 0.6 });
  // The folded leading edge and the cream paper that shows behind it.
  f.hull([[0, 0.035, 0.13], [0, -0.03, 0.13], [0, 0, 0.075], [0.3, 0.04, 0.2], [0.3, -0.03, 0.2], [0.3, 0, 0.235], [0.28, 0, 0.12], [0.9, 0.004, -0.058], [0.9, -0.004, -0.058]], PLUME, { crease: 0.006 });
  f.sheet([[0.05, 0.028, 0.07], [0.3, 0.05, 0.135], [0.7, 0.034, 0.0], [0.3, 0.05, 0.085]], [[0, 1, 3], [1, 2, 3]], CREAM, { t: 0.01, toward: [0, 1, 0], crease: 0.003 });
}

/** Slate-blue crane on a stepped plinth. Faces +Z; the plinth stands still, the bird turns with the aim. */
export function createCraneMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.position.set(...PERCH);
  head.scale.setScalar(1.14);
  group.add(head);

  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void, x = 0, y = 0, z = 0) => {
    const bone = new THREE.Bone();
    bone.position.set(x, y, z);
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  joint(group, foldBase).scale.set(0.87, 1, 0.87);
  const body = joint(head, foldBody);
  const neck = joint(body, foldNeck(true), 0, 0.1, 0.15);
  const neck2 = joint(neck, foldNeck(false), 0, 0, NECK);
  const skull = joint(neck2, foldHead, 0, 0.005, NECK);
  const wings = [1, -1].map((s) => {
    const bone = joint(body, foldWing, s * 0.085, 0.15, 0.0);
    bone.scale.x = s;
    return { s, bone };
  });

  Object.assign(group.userData, { head, muzzleY: 1.05, sheetColor: BLUE.color });
  group.userData.animate = (s: TowerState) => {
    // At rest the neck stands tall in an S. It folds back while it draws; the beak darts out with the shot and comes home slowly.
    const since = 1 - s.fire;
    const dart = s.fire > 0 ? (since < 0.12 ? smooth(0.5 + since / 0.24) : 1 - smooth((since - 0.12) / 0.6)) : 0;
    const draw = smooth(s.charge) * (1 - dart);
    const breathe = Math.sin(s.t * 1.6);
    body.position.y = 0.004 * breathe;
    body.rotation.x = -0.1 * draw + 0.2 * dart;
    neck.rotation.x = -1.15 - 0.75 * draw + 0.35 * dart;
    neck2.rotation.x = -0.57 + 1.4 * draw + 0.5 * dart + 0.02 * breathe;
    skull.rotation.set(1.36 - 0.44 * draw - 0.64 * dart, 0.12 * Math.sin(s.t * 0.7) * (1 - dart) * (1 - draw), 0);
    for (const { s: side, bone } of wings) {
      const lift = 0.48 + 0.03 * breathe - 0.05 * draw - 0.28 * dart;
      bone.rotation.set(-0.62 + 0.3 * draw + 0.45 * dart, side * (0.85 - 0.4 * draw - 0.2 * dart), side * lift);
    }
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('crane', group, joints, 0.6), contactShadow(0, 0, 0.62, 0.62, 0.9));
  return group;
}
