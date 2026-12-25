import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, HONEY, HONEY_DEEP, lerp, NAVY_DEEP, SHADED, smooth, square, TERRACOTTA, TERRACOTTA_DEEP, TOWER_REST, SNOW } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const MAW: Paint = { ...NAVY_DEEP, color: 0x232b45 };
const HINGE = { y: 0.13, r: 0.43 };

/** Cream square with its corners folded up around a dark throat. */
function foldBase(f: Fold) {
  f.hull([...square(0.5, 0), ...square(0.43, 0.08)], SHADED, { crease: 0.007 });
  f.hull([...square(0.41, 0.06), ...square(0.39, 0.13)], MAW, { crease: 0.005, tone: 0.2 });
  const side = (paint: Paint) => new Fold({ crease: 0.007, wear: 0.5 }).sheet([[-0.52, 0.01, 0.52], [0.52, 0.01, 0.52], [0.4, 0.16, 0.42], [0, 0.11, 0.465], [-0.4, 0.16, 0.42]], [[0, 1, 3], [1, 2, 3], [4, 0, 3]], paint, { t: 0.022, toward: [0, 0.6, 1] });
  fourSides(f, side(SNOW), side(SHADED));
}

const CAP = { y: 0.45, z: -0.01 };
const SIDE: V3 = [0.23, CAP.y, CAP.z];
const INNER: V3 = [0, 0.45, -0.045];
const O = { t: 0.022, crease: 0.007, wear: 0.8 } as const;

/** Lower part of one cup of the fortune teller. Hinge at the origin, +Z points away from the mouth. */
const foldJaw = (light: Paint, deep: Paint) => (f: Fold) => {
  const ridge: V3 = [0, CAP.y, 0.1];
  f.sheet([ridge, SIDE, INNER, [-SIDE[0], SIDE[1], SIDE[2]]], [[0, 1, 2, 3]], SNOW, { ...O, toward: [0, 1, 0] });
  for (const s of [1, -1]) {
    const edge: V3 = [s * SIDE[0], SIDE[1], SIDE[2]];
    const wing: V3 = [s * 0.4, 0.29, -0.05];
    const foot: V3 = [s * 0.25, -0.01, 0.015];
    f.sheet([ridge, edge, wing, foot, [0, 0.22, 0.17], [0, -0.02, 0.06]], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 5, 4]], s > 0 ? light : deep, { ...O, toward: [s * 0.3, 0, 1], back: SHADED });
    // Inner half of the cup, and the teeth along the gum.
    const gum: V3 = [0, 0.13, -0.17];
    f.sheet([INNER, edge, wing, gum], [[0, 1, 3], [1, 2, 3]], s > 0 ? deep : light, { ...O, toward: [0, 0.2, -1], back: SHADED });
    const on = (k: number, lift: number): V3 => [lerp(gum[0], wing[0], k), lerp(gum[1], wing[1], k) + lift, lerp(gum[2], wing[2], k) - 0.012];
    for (const [a, b] of [[0.02, 0.36], [0.38, 0.7]]) f.sheet([on(a, 0.04), on(b, 0.04), [s * lerp(0, 0.4, (a + b) / 2), on((a + b) / 2, 0)[1], on((a + b) / 2, 0)[2] - 0.18 + 0.06 * a]], [[0, 1, 2]], SNOW, { ...O, t: 0.02, toward: [0, 1, -0.4] });
  }
};

/** Point of the cup, hinged on the line between its sides: bent out it is a petal, upright it closes the cup. */
const foldPoint = (light: Paint, deep: Paint) => (f: Fold) => {
  const at = ([x, y, z]: V3): V3 => [x, y - CAP.y, z - CAP.z];
  const ridge = at([0, CAP.y, 0.1]);
  const tip = at([0, 0.74, 0.03]);
  f.sheet([ridge, at(SIDE), at(INNER), at([-SIDE[0], SIDE[1], SIDE[2]])], [[0, 1, 2, 3]], SNOW, { ...O, t: 0.012, toward: [0, -1, 0] });
  for (const s of [1, -1]) {
    const edge = at([s * SIDE[0], SIDE[1], SIDE[2]]);
    f.sheet([tip, edge, ridge], [[0, 1, 2]], s > 0 ? light : deep, { ...O, toward: [s * 0.3, 0, 1] });
    f.sheet([tip, edge, at(INNER)], [[0, 1, 2]], s > 0 ? deep : light, { ...O, toward: [0, 0.2, -1] });
  }
};

/** Fortune-teller trap: four cups around a dark mouth that snap shut. It has no front and does not turn. */
export function createSnapperMesh(): THREE.Group {
  const group = new THREE.Group();
  const base = new THREE.Bone();
  group.add(base);
  const joints: Joint[] = [{ bone: base, build: foldBase }];
  const jaws = [...Array(4).keys()].map((k) => {
    const pivot = new THREE.Group();
    pivot.rotation.y = ((k + 0.5) * Math.PI) / 2; // on the corners, so the back cup stands up like a lid in the game view
    const bone = new THREE.Bone();
    bone.position.set(0, HINGE.y, HINGE.r);
    pivot.add(bone);
    group.add(pivot);
    const point = new THREE.Bone();
    point.position.set(0, CAP.y, CAP.z);
    bone.add(point);
    const paper = k % 2 ? ([TERRACOTTA, TERRACOTTA_DEEP] as const) : ([HONEY, HONEY_DEEP] as const);
    joints.push({ bone, build: foldJaw(...paper) }, { bone: point, build: foldPoint(...paper) });
    return { bone, point };
  });

  Object.assign(group.userData, { muzzleY: 0.88, sheetColor: HONEY.color });
  group.userData.animate = (s: TowerState) => {
    const since = 1 - s.fire;
    const shut = s.fire > 0 ? Math.min(1, 0.35 + since / 0.12) * (1 - smooth((since - 0.45) / 0.55)) : 0;
    const gape = smooth(s.charge) * (1 - shut);
    const rattle = shut * Math.max(0, 0.4 - since) * Math.sin(s.t * 60) * 0.08;
    jaws.forEach(({ bone, point }, k) => {
      // Positive tips the cup out, negative into the mouth. Opposite cups breathe together.
      const breathe = Math.sin(s.t * 1.6 + (k % 2) * 1.2);
      bone.rotation.x = 0.07 + 0.03 * breathe + 0.17 * gape - 0.63 * shut + rattle;
      bone.position.y = HINGE.y + 0.07 * shut;
      bone.scale.x = 0.96 + 0.04 * gape - 0.34 * shut; // closing pleats the cup, or neighbours would cut into each other
      point.rotation.x = (0.75 + 0.04 * breathe + 0.15 * gape) * (1 - shut);
    });
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('snapper', group, joints, 0.6), contactShadow(0, 0, 0.8, 0.8, 0.9));
  return group;
}
