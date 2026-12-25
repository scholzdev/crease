import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, HONEY, HONEY_DEEP, NAVY_DEEP, SHADED, smooth, square, TOWER_REST, SNOW } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const SLATE: Paint = { color: 0x6ea8c9, cut: 0xb9d6e6 };
const SLATE_DEEP: Paint = { color: 0x4d88ac, cut: 0x9cc3d8 };
const SLATE_TOP: Paint = { color: 0x94c6de, cut: 0xd2e6f0 };
const STEEL: Paint = { color: 0xd9dee2, cut: 0xffffff, gain: 1.2 };

/** Letter folded shut: four flaps that meet near the middle. */
function foldPlate(f: Fold) {
  f.hull([...square(0.49, 0), ...square(0.48, 0.03)], SHADED, { crease: 0.005 });
  const flap = (paint: Paint) => new Fold({ crease: 0.006, wear: 0.5 }).sheet([[-0.485, 0.035, 0.485], [0.485, 0.035, 0.485], [0, 0.075, 0.03]], [[0, 1, 2]], paint, { t: 0.018, toward: [0, 1, 0] });
  fourSides(f, flap(SNOW), flap(SHADED));
}

/** A folded trough along Z given as half cross-sections [z, half width, bottom, top]. */
function block(f: Fold, stations: [number, number, number, number][], side: Paint, top: Paint) {
  f.loft(stations.map(([z, w, low, high]): V3[] => [[w, low, z], [w, high - 0.03, z], [w * 0.62, high, z], [-w * 0.62, high, z], [-w, high - 0.03, z], [-w, low, z]]), side, { crease: 0.007, pick: (i) => (i === 2 ? top : i === 1 || i === 3 ? SLATE : side) });
}

function foldFoot(f: Fold) {
  block(f, [[-0.5, 0.1, 0.075, 0.16], [-0.36, 0.135, 0.075, 0.19], [0.3, 0.125, 0.075, 0.15], [0.56, 0.1, 0.075, 0.125]], SLATE_DEEP, SLATE);
  f.hull([[-0.07, 0.14, 0.34], [0.07, 0.14, 0.34], [0.06, 0.145, 0.5], [-0.06, 0.145, 0.5], [-0.05, 0.165, 0.37], [0.05, 0.165, 0.37], [0.045, 0.16, 0.47], [-0.045, 0.16, 0.47]], STEEL, { crease: 0.005 });
  // Ears that hold the hinge.
  for (const s of [1, -1]) f.sheet([[s * 0.145, 0.1, -0.5], [s * 0.145, 0.1, -0.2], [s * 0.14, 0.36, -0.36], [s * 0.14, 0.33, -0.45]], [[0, 1, 2, 3]], SLATE_DEEP, { t: 0.022, toward: [s, 0, 0] });
}

/** Upper arm, hinge at the origin, mouth towards +Z. */
function foldArm(f: Fold) {
  block(f, [[-0.1, 0.1, -0.06, 0.07], [0.02, 0.122, -0.05, 0.1], [0.62, 0.118, -0.05, 0.09], [0.85, 0.122, -0.06, 0.1], [0.96, 0.1, -0.1, 0.03]], SLATE_DEEP, SLATE_TOP);
  f.hull([[-0.085, -0.04, 0.1], [0.085, -0.04, 0.1], [0.085, -0.04, 0.9], [-0.085, -0.04, 0.9], [-0.07, -0.085, 0.12], [0.07, -0.085, 0.12], [0.07, -0.095, 0.9], [-0.07, -0.095, 0.9]], SNOW, { crease: 0.005 });
  // Steel nose where the staple comes out, with the next staple in it.
  f.hull([[-0.08, -0.12, 0.82], [0.08, -0.12, 0.82], [0.08, -0.12, 0.93], [-0.08, -0.12, 0.93], [-0.09, 0.0, 0.8], [0.09, 0.0, 0.8], [0.09, 0.0, 0.975], [-0.09, 0.0, 0.975]], STEEL, { crease: 0.006 });
  f.hull([[-0.06, 0.092, 0.16], [0.06, 0.092, 0.16], [0.06, 0.092, 0.58], [-0.06, 0.092, 0.58], [-0.06, 0.104, 0.16], [0.06, 0.104, 0.16], [0.06, 0.1, 0.58], [-0.06, 0.1, 0.58]], NAVY_DEEP, { crease: 0.003 });
}

/** Ochre lever, pivot at the origin near the nose, the folded grip at its far end. */
function foldLever(f: Fold) {
  const o = { t: 0.02, crease: 0.007 } as const;
  f.sheet([[-0.085, 0.02, 0.1], [0.085, 0.02, 0.1], [0.075, 0.07, -0.5], [-0.075, 0.07, -0.5], [0.095, 0.1, -0.68], [-0.095, 0.1, -0.68]], [[0, 1, 2, 3], [3, 2, 4, 5]], HONEY, { ...o, toward: [0, 1, 0], back: HONEY_DEEP });
  f.sheet([[0.095, 0.1, -0.68], [-0.095, 0.1, -0.68], [-0.08, 0.0, -0.73], [0.08, 0.0, -0.73]], [[0, 1, 2, 3]], HONEY_DEEP, { ...o, toward: [0, 0, -1] });
  for (const s of [1, -1]) f.sheet([[s * 0.085, 0.02, 0.1], [s * 0.075, 0.07, -0.5], [s * 0.07, -0.0, -0.44], [s * 0.085, -0.06, 0.04]], [[0, 1, 2, 3]], HONEY_DEEP, { ...o, toward: [s, 0, 0] });
}

/** Stapler on a folded letter. The machine turns, the letter stays. */
export function createStaplerMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  group.add(head);
  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void, at: V3 = [0, 0, 0]) => {
    const bone = new THREE.Bone();
    bone.position.set(...at);
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  joint(group, foldPlate);
  const foot = joint(head, foldFoot);
  const arm = joint(foot, foldArm, [0, 0.3, -0.38]);
  const lever = joint(arm, foldLever, [0, 0.11, 0.6]);

  Object.assign(group.userData, { head, muzzleY: 0.34, sheetColor: SLATE.color });
  group.userData.animate = (s: TowerState) => {
    const since = 1 - s.fire;
    const slam = s.fire > 0 ? Math.min(1, 0.5 + since / 0.1) * (1 - smooth((since - 0.3) / 0.7)) : 0;
    const cock = smooth(s.charge) * (1 - slam);
    // Open mouth 0.14, cocked 0.4, shut -0.03: the arm is down while the lever lies flat on it.
    arm.rotation.x = -(0.15 + 0.26 * cock - 0.17 * slam) + 0.008 * Math.sin(s.t * 1.7);
    lever.rotation.x = 0.36 + 0.16 * cock - 0.36 * slam;
    foot.position.y = s.fire > 0 ? 0.05 * Math.max(0, Math.sin((since - 0.1) * 9)) * Math.max(0, 1 - since * 2.2) : 0;
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('stapler', group, joints, 0.6), contactShadow(0, 0, 0.74, 0.74, 0.8));
  return group;
}
