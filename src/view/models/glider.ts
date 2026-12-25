import * as THREE from 'three';
import { addHpBar, contactShadow, ENEMY_REST, Fold, fuse, smooth } from './kit.ts';
import type { EnemyState, Joint, Paint, V3 } from './kit.ts';

const BLACK: Paint = { color: 0x5c5f6f, cut: 0x8d91a0 };
const BLACK_DEEP: Paint = { color: 0x41434f, cut: 0x747785 };
const WHITE: Paint = { color: 0xfff6e8, cut: 0xffffff, gain: 1.2 };
const PLY = { t: 0.016, crease: 0.005, tone: 0.3, wear: 0.5 } as const;
const HINGE: V3 = [0.03, 0.05, 0];
const KEEL = 0.135;
const STRIDE = 0.42;

/** Nose, keel and the pair of tail fins. Everything lies left and right of one centre fold. */
function foldHull(f: Fold) {
  f.hull([[0.02, 0.058, 0.46], [-0.02, 0.058, 0.46], [0.02, 0.058, -0.66], [-0.02, 0.058, -0.66], [0, 0.02, 0.46], [0, 0.02, -0.66]], BLACK_DEEP, { crease: 0.003 });
  for (const s of [1, -1]) {
    // White keel: the sheet the plane is folded from, seen below the nose.
    f.sheet([[s * 0.014, 0.05, 0.56], [s * 0.03, 0.05, -0.56], [0, -KEEL + 0.03, -0.5], [0, -KEEL, 0.16], [0, -0.03, 0.56], [s * 0.07, -0.01, 0.2]], [[0, 5, 4], [0, 1, 5], [1, 2, 5], [2, 3, 5], [3, 4, 5]], WHITE, { ...PLY, toward: [s, -0.3, 0], tone: 0.12 });
    // Nose: two slim flaps with the slit of the centre fold between them.
    f.hull([[s * 0.006, 0.062, 0.36], [s * 0.1, 0.066, 0.26], [s * 0.05, 0.086, 0.36], [s * 0.004, 0.02, 0.78], [s * 0.012, 0.04, 0.78], [s * 0.006, -0.01, 0.42], [s * 0.07, 0.012, 0.36], [s * 0.006, 0.05, 0.2]], BLACK, { crease: 0.005, tone: 0.24, wear: 0.5 });
    // White flaps over the back, then the dark ones that carry the fins.
    f.sheet([[s * 0.018, 0.072, 0.14], [s * 0.1, 0.08, 0.05], [s * 0.2, 0.086, -0.2], [s * 0.018, 0.07, -0.2]], [[0, 1, 3], [1, 2, 3]], WHITE, { ...PLY, toward: [0, 1, 0], tone: 0.16 });
    f.sheet([[s * 0.016, 0.086, -0.12], [s * 0.15, 0.1, -0.16], [s * 0.24, 0.09, -0.36], [s * 0.13, 0.095, -0.6], [s * 0.016, 0.07, -0.7], [s * 0.11, 0.118, -0.36]], [[0, 1, 5], [1, 2, 5], [2, 3, 5], [3, 4, 5], [4, 0, 5]], BLACK, { ...PLY, toward: [0, 1, 0] });
    f.sheet([[s * 0.11, 0.11, -0.24], [s * 0.125, 0.095, -0.6], [s * 0.2, 0.33, -0.7], [s * 0.18, 0.3, -0.54]], [[0, 1, 3], [1, 2, 3]], BLACK, { ...PLY, toward: [s, 0.4, 0], back: BLACK_DEEP });
  }
}

/** Right wing, hinge at the origin: dark leading band over white paper, dark flap behind, tip turned up. */
function foldWing(f: Fold) {
  const at = (p: V3[]): V3[] => p.map(([x, y, z]): V3 => [x - HINGE[0], y - HINGE[1], z - HINGE[2]]);
  f.sheet(at([[0.02, 0.04, 0.4], [0.46, 0.066, -0.4], [0.02, 0.04, -0.45]]), [[0, 1, 2]], WHITE, { ...PLY, toward: [0, 1, 0], back: BLACK_DEEP, tone: 0.1 });
  f.sheet(at([[0.022, 0.054, 0.54], [0.28, 0.088, 0.01], [0.52, 0.096, -0.42], [0.51, 0.092, -0.56], [0.19, 0.08, -0.16], [0.022, 0.056, 0.02]]), [[0, 1, 4, 5], [1, 2, 3, 4]], BLACK, { ...PLY, toward: [0, 1, 0] });
  f.sheet(at([[0.022, 0.056, -0.16], [0.21, 0.074, -0.21], [0.48, 0.088, -0.56], [0.36, 0.08, -0.6], [0.022, 0.056, -0.52], [0.24, 0.09, -0.4]]), [[0, 1, 5], [1, 2, 5], [2, 3, 5], [3, 4, 5], [4, 0, 5]], BLACK, { ...PLY, toward: [0, 1, 0] });
  f.sheet(at([[0.512, 0.09, -0.4], [0.502, 0.088, -0.575], [0.585, 0.23, -0.68], [0.575, 0.2, -0.54]]), [[0, 1, 2, 3]], BLACK, { ...PLY, toward: [-1, 0.4, 0], back: BLACK_DEEP });
}

/**
 * Black paper plane. Faces +Z, 1.46 long. `air` 1 flies around the origin, `air` 0 rests on its keel with folded wings.
 */
export function createGliderMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  const hull = joint(bodyGroup, foldHull);
  const wings = [1, -1].map((s) => {
    const bone = joint(hull, foldWing);
    bone.position.set(s * HINGE[0], HINGE[1], HINGE[2]);
    bone.scale.x = s;
    return { s, bone };
  });
  const shadow = contactShadow(0, 0, 0.36, 0.72, 0.9);

  group.userData.animate = (st: EnemyState) => {
    const air = smooth(st.air);
    const hurt = st.hurt ?? 0;
    const bank = Math.sin(st.t * 2.3) * air;
    const hop = Math.abs(Math.sin(st.phase)) * st.moving * (1 - air);
    hull.position.set(0, (KEEL + 0.012) * (1 - air) + 0.05 * hop - 0.03 * st.crouch * (1 - air) + 0.02 * Math.sin(st.t * 1.7) * air, 0);
    hull.rotation.set(0.04 * Math.cos(st.t * 2.3) * air - 0.1 * hop + 0.2 * hurt, 0, 0.2 * bank + 0.16 * Math.sin(st.phase) * st.moving * (1 - air) + 0.25 * hurt);
    for (const { s, bone } of wings) {
      // Opposite flex steers the bank; on the ground both wings fold up around the keel.
      const flex = 0.05 + 0.025 * Math.sin(st.t * 5.2) - 0.1 * s * bank;
      bone.rotation.z = s * (air * flex + (1 - air) * (1.12 - 0.12 * hop + 0.02 * Math.sin(st.t * 2)));
      bone.rotation.x = -0.05 * s * bank;
    }
    shadow.visible = air < 0.98;
    shadow.scale.set(0.36 * (1 - air), 1, 0.72 * (1 - air));
  };
  group.userData.animate({ ...ENEMY_REST, air: 1 }); // occlusion belongs to the open wings
  bodyGroup.add(fuse('glider', group, joints, 0.55));
  group.userData.animate(ENEMY_REST);
  group.add(shadow);
  addHpBar(group, 0.62);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE, sheetColor: BLACK.color });
  return group;
}
