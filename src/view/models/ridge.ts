import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, HONEY, HONEY_DEEP, move, SHADED, smooth, square, TERRACOTTA, TERRACOTTA_DEEP, TOWER_REST, SNOW } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const LANCE: Paint = { color: 0xf08a70, cut: 0xfac4b0 };
const NECK = 0.92;

/** A point at angle a (0 = +Z), radius r. */
const around = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

function foldBase(f: Fold) {
  f.hull([...square(0.29, 0), ...square(0.27, 0.05)], SHADED, { crease: 0.006 });
  const side = (paint: Paint) => new Fold({ crease: 0.006, wear: 0.5 }).sheet([[-0.3, 0.02, 0.3], [0.3, 0.02, 0.3], [0.1, 0.1, 0.17], [-0.1, 0.1, 0.17]], [[0, 1, 2, 3]], paint, { t: 0.02, toward: [0, 1, 0.5] });
  fourSides(f, side(SNOW), side(SHADED));
}

/** Eight tall petals folded along their middle over a white core that shows between them. */
function foldBody(f: Fold) {
  const ring = (r: number, y: number) => [...Array(8).keys()].map((k) => around(((k + 0.5) * Math.PI) / 4, r, y));
  f.loft([ring(0.215, 0.06), ring(0.22, 0.3), ring(0.165, NECK + 0.02)], SNOW, { crease: 0.006, pick: (side) => (side % 2 ? SHADED : SNOW) });
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const p = (da: number, r: number, y: number) => around(a + da, r, y);
    f.sheet(
      [p(-0.1, 0.235, 0.07), p(0, 0.262, 0.05), p(0.1, 0.235, 0.07), p(-0.375, 0.246, 0.27), p(0, 0.27, 0.28), p(0.375, 0.246, 0.27), p(-0.33, 0.218, 0.54), p(0, 0.244, 0.57), p(0.33, 0.218, 0.54), p(0, 0.197, 0.9)],
      [[0, 1, 4, 3], [1, 2, 5, 4], [3, 4, 7, 6], [4, 5, 8, 7], [6, 7, 9], [7, 8, 9]],
      k % 2 ? TERRACOTTA_DEEP : TERRACOTTA,
      { t: 0.018, toward: around(a, 1, 0), crease: 0.006, from: 12 }
    );
  }
}

/** Faceted crown with a collar of ochre points; the neck joint is its origin. */
function foldCrown(f: Fold) {
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) * Math.PI) / 4;
    f.sheet([around(a - 0.39, 0.2, 0.06), around(a + 0.39, 0.2, 0.06), around(a, 0.262, -0.17), around(a, 0.225, 0.05)], [[0, 2, 3], [2, 1, 3]], k % 2 ? HONEY : HONEY_DEEP, { t: 0.016, toward: around(a, 1, 0.4), crease: 0.005 });
  }
  const ring = (r: number, y: number, turn: number) => [...Array(8).keys()].map((k) => around(((k + turn) * Math.PI) / 4, r, y));
  f.hull([...ring(0.19, 0.02, 0), ...ring(0.245, 0.15, 0.5), ...ring(0.16, 0.285, 0)], TERRACOTTA, { crease: 0.007, tone: 0.2, pick: (n, c) => (Math.round((Math.atan2(c.x, c.z) * 8) / Math.PI) & 1 || n.y < -0.2 ? TERRACOTTA_DEEP : TERRACOTTA) });
}

/** Two-ply lance: a roofed upper half over a deeper lower one. */
function foldLance(f: Fold) {
  for (const s of [1, -1]) {
    f.sheet([[0, 0.085, 0], [s * 0.1, -0.005, 0.02], [s * 0.065, -0.005, 0.15], [0, 0.06, 0.15], [0, -0.02, 0.33]], [[0, 1, 2, 3], [3, 2, 4]], s > 0 ? LANCE : TERRACOTTA, { t: 0.018, toward: [s, 1, 0], crease: 0.006 });
    f.sheet([[0, -0.09, 0], [s * 0.085, -0.01, 0.02], [0, -0.025, 0.28]], [[0, 1, 2]], TERRACOTTA_DEEP, { t: 0.016, toward: [s, -1, 0] });
  }
}

/** Crest fin along +Y, folded down its middle. */
const foldFeather = (length: number) => (f: Fold) => {
  for (const s of [1, -1]) {
    f.sheet([[0, 0, 0.07], [s * 0.03, 0, -0.04], [s * 0.045, length * 0.36, -0.07], [0, length * 0.34, 0.065], [0, length, -0.02]], [[0, 1, 2, 3], [3, 2, 4]], s > 0 ? HONEY : HONEY_DEEP, { t: 0.016, toward: [s, 0, 0.3], crease: 0.006 });
  }
};

/** Ridge warden: pleated terracotta tower, crowned head with a lance and an ochre crest. Only the head turns. */
export function createRidgeMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.position.y = NECK;
  group.add(head);
  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void, at: V3 = [0, 0, 0]) => {
    const bone = new THREE.Bone();
    bone.position.set(...at);
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  joint(group, foldBase);
  const body = joint(group, foldBody);
  const crown = joint(head, foldCrown);
  const lance = joint(crown, foldLance, [0, 0.16, 0.17]);
  const crest = [0.56, 0.26].map((length, i) => joint(crown, foldFeather(length), [0, 0.25 - 0.015 * i, 0.03 - 0.1 * i]));

  Object.assign(group.userData, { head, muzzleY: 1.08, sheetColor: TERRACOTTA.color });
  group.userData.animate = (s: TowerState) => {
    const charge = smooth(s.charge);
    const thrust = s.fire * s.fire;
    const aim = charge * (1 - s.fire);
    crown.position.set(0, 0.008 * Math.sin(s.t * 1.8) - 0.03 * aim, -0.07 * aim + 0.05 * thrust);
    crown.rotation.x = -0.16 * aim + 0.12 * thrust;
    lance.position.z = 0.17 - 0.06 * aim + 0.12 * thrust;
    lance.rotation.x = 0.3 * (1 - charge) * (1 - thrust);
    body.scale.set(1 + 0.05 * aim, 1 - 0.03 * aim + 0.02 * thrust, 1 + 0.05 * aim);
    // The crest opens like a cockatoo's while it aims and is swept back by the shot.
    crest.forEach((feather, i) => (feather.rotation.x = -0.16 - 0.4 * i + (0.34 - 0.1 * i) * aim - (0.55 - 0.1 * i) * thrust + 0.015 * Math.sin(s.t * 2.1 + i)));
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('ridge', group, joints, 0.6), contactShadow(0, 0, 0.52, 0.52, 0.9));
  return group;
}
