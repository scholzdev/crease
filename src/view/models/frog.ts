import * as THREE from 'three';
import { addHpBar, aim, bakeOcclusion, bend, contactShadow, CREAM, ENEMY_REST, Fold, gait, INDIGO, INK, IVORY, lerp, move, part, RIDGE, SOFT, smooth, v } from './kit.ts';
import type { EnemyState, Paint, V3 } from './kit.ts';

const STRIDE = 0.9;
const THIGH = 0.4;
const SHANK = 0.42;
const ARM1 = 0.2;
const ARM2 = 0.23;
const SIT = 0.3; // chest up at rest, which shows the pale throat
const BACK: Paint = { color: 0x6d7f9f, cut: 0xccd5e4 };
const PALE: Paint = { ...CREAM, color: 0xf8e6bd };

const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];
const MIRROR = [move(0, 0, 0), move(0, 0, 0, 0, 0, 0, [-1, 1, 1])];

function foldBody(f: Fold) {
  f.hull(both([[0.08, 0.2, 0.575], [0.35, 0.2, 0.29], [0.27, 0.17, -0.1], [0.12, 0.15, -0.4], [0.17, 0.05, 0.16], [0.15, 0.05, -0.2], [0.07, 0.07, 0.4], [0.07, 0.245, 0.55], [0.32, 0.25, 0.26], [0.24, 0.24, -0.05]]), PALE);
  f.hull(both([[0.045, 0.24, 0.49], [0.16, 0.245, 0.41], [0.27, 0.245, 0.24], [0.05, 0.3, 0.41], [0.15, 0.32, 0.29], [0.04, 0.35, 0.26], [0.22, 0.29, 0.1], [0.06, 0.37, 0.02], [0.2, 0.2, -0.1]]), INDIGO);
  f.hull(both([[0.22, 0.2, 0.1], [0.19, 0.3, 0.06], [0.05, 0.37, 0.04], [0.21, 0.17, -0.14], [0.2, 0.26, -0.14], [0.04, 0.39, -0.14], [0.12, 0.26, -0.36], [0.1, 0.15, -0.42], [0.03, 0.22, -0.47]]), INDIGO);
  f.sheet(
    both([[0, 0.37, 0.12], [0.13, 0.34, 0.06], [0.2, 0.262, -0.1], [0.125, 0.272, -0.3], [0, 0.29, -0.41], [0, 0.43, -0.12], [0.1, 0.385, -0.08]]),
    [[0, 1, 6], [1, 2, 6], [2, 3, 6], [3, 4, 5, 6], [0, 6, 5], [7, 13, 8], [8, 13, 9], [9, 13, 10], [10, 13, 12, 11], [7, 12, 13]],
    BACK,
    { t: 0.024, toward: [0, 1, 0] }
  );
  f.sheet(both([[0, 0.36, -0.24], [0.15, 0.28, -0.26], [0.085, 0.2, -0.44], [0, 0.2, -0.54]]), [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6]], INDIGO, { t: 0.024, toward: [0, 1, 0] });
  for (const m of MIRROR) {
    f.add(new Fold(SOFT).hull([[0.06, 0.28, 0.34], [0.22, 0.24, 0.3], [0.25, 0.25, 0.14], [0.06, 0.31, 0.1], [0.09, 0.45, 0.25], [0.2, 0.43, 0.24], [0.17, 0.48, 0.16], [0.1, 0.46, 0.13]], BACK), m);
    f.add(new Fold({ crease: 0.005 }).hull([[0.12, 0.31, 0.345], [0.23, 0.29, 0.28], [0.235, 0.41, 0.235], [0.125, 0.43, 0.28], [0.195, 0.36, 0.34], [0.13, 0.36, 0.22], [0.265, 0.34, 0.2]], IVORY), m);
    f.add(new Fold({ crease: 0.004 }).hull([[0.155, 0.325, 0.345], [0.225, 0.315, 0.31], [0.23, 0.395, 0.275], [0.16, 0.4, 0.305], [0.2, 0.36, 0.365]], INK), m);
  }
}

/** Big folded haunch: a creased leaf that closes to a point at the knee. */
function foldThigh(f: Fold) {
  f.tube([{ z: -0.1, w: 0.1, h: 0.12 }, { z: 0.08, w: 0.27, h: 0.29 }, { z: 0.24, w: 0.25, h: 0.25 }, { z: THIGH, w: 0.12, h: 0.12 }, { z: THIGH + 0.07, w: 0.012, h: 0.012 }], BACK, { profile: RIDGE });
}

function foldShank(f: Fold) {
  f.tube([{ z: -0.07, w: 0.02, h: 0.02 }, { z: 0.04, w: 0.13, h: 0.14 }, { z: 0.16, w: 0.15, h: 0.16 }, { z: SHANK - 0.01, w: 0.07, h: 0.075 }], INDIGO, { profile: RIDGE });
}

/** Pleated webbed foot along +Z, heel at the origin. */
function foldFoot(f: Fold, size = 1) {
  const p = (x: number, y: number, z: number): V3 => [x * size, y * size + 0.012, z * size];
  f.sheet(
    [p(-0.035, 0.045, -0.03), p(0.035, 0.045, -0.03), p(0.15, 0, 0.17), p(0.07, 0.026, 0.14), p(0.045, 0, 0.27), p(0, 0.032, 0.17), p(-0.045, 0, 0.27), p(-0.07, 0.026, 0.14), p(-0.15, 0, 0.17), p(0, 0.055, 0.02)],
    [[1, 9, 3, 2], [9, 5, 4, 3], [9, 7, 6, 5], [9, 0, 8, 7], [0, 9, 1]],
    INDIGO,
    { t: 0.02, toward: [0, 1, 0] }
  );
}

function foldArm(f: Fold, len: number, w: number) {
  f.tube([{ z: -0.03, w: w * 0.9, h: w }, { z: len * 0.35, w: w * 1.15, h: w * 1.25 }, { z: len + 0.01, w: w * 0.8, h: w * 0.85 }], INDIGO, { profile: RIDGE, from: 40 });
}

/** Jumping frog. Faces +Z, about 1 long. `air` only poses the leap; the caller moves the group. */
export function createFrogMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const rig = new THREE.Group();
  group.add(bodyGroup);
  bodyGroup.add(rig);
  const body = part('frog/body', foldBody, SOFT);
  rig.add(body);

  const limbs = [1, -1].map((s) => {
    const hind = [part('frog/thigh', foldThigh, SOFT), part('frog/shank', foldShank, SOFT), part('frog/foot', (f) => foldFoot(f), SOFT)];
    const fore = [part('frog/arm-upper', (f) => foldArm(f, ARM1, 0.095), SOFT), part('frog/arm-lower', (f) => foldArm(f, ARM2, 0.075), SOFT), part('frog/hand', (f) => foldFoot(f, 0.62), SOFT)];
    rig.add(...hind, ...fore);
    return { s, hind, fore };
  });
  const shadow = contactShadow(0, -0.02, 0.5, 0.56, 0.75);

  const pitch = new THREE.Matrix4();
  const place = (p: THREE.Vector3) => p.applyMatrix4(pitch);
  const UP = v(0, 1, 0);
  group.userData.animate = (st: EnemyState) => {
    const air = smooth(st.air);
    const crouch = smooth(st.crouch) * (1 - air);
    const hop = gait(st.phase, 0, STRIDE * st.moving, 0.55, 1);
    const fly = Math.max(air, hop.lift * st.moving);
    // Walking is a row of small hops: the feet stand still while the body travels, then all swing forward at once.
    const push = st.moving * (1 - hop.lift) * 0.25;
    const breathe = Math.sin(st.t * 2.4) * 0.5 + 0.5;
    body.position.set(0, 0.035 * (1 - crouch) + 0.012 * breathe - 0.085 * crouch + 0.13 * hop.lift * st.moving + 0.1 * air, 0);
    body.rotation.x = -SIT * (1 - 0.6 * crouch) * (1 - fly) - 0.1 * push - 0.28 * fly + 0.1 * air;
    body.scale.set(1 + 0.015 * breathe + 0.05 * crouch, 1 - 0.06 * crouch, 1 - 0.04 * crouch + 0.06 * fly);
    body.updateMatrix();
    pitch.copy(body.matrix);

    for (const { s, hind, fore } of limbs) {
      const hip = place(v(s * 0.13, 0.22, -0.28));
      const heel = v(s * lerp(0.43, 0.2, fly), lerp(0.05, 0.16 + 0.1 * air, fly) , lerp(-0.36 + hop.dz, -0.86, fly));
      const knee = bend(hip, heel, THIGH, SHANK, v(s * 1.3, 0.45 - 0.2 * fly, 0.8));
      aim(hind[0], hip, knee, UP);
      aim(hind[1], knee, heel, v(s * 0.6, 1, -0.4));
      const toe = v(s * lerp(0.35, 0.1, fly), lerp(0, -0.45, fly), lerp(1, -0.9, fly));
      aim(hind[2], heel.clone().add(v(0, lerp(-0.05, 0, fly), 0.07 * fly)), heel.clone().add(toe), UP);

      const shoulder = place(v(s * 0.19, 0.19, 0.2));
      const hand = v(s * lerp(0.36, 0.24, fly), lerp(0.04, 0.12, fly), lerp(0.36 + hop.dz * 0.8, 0.56, fly));
      const elbow = bend(shoulder, hand, ARM1, ARM2, v(s, 0.4, -0.6));
      aim(fore[0], shoulder, elbow, UP);
      aim(fore[1], elbow, hand, UP);
      aim(fore[2], hand.clone().add(v(0, lerp(-0.04, 0, fly), 0)), hand.clone().add(v(s * 0.5, lerp(-0.04, -0.5, fly), 1)), UP);
    }
    shadow.scale.set(0.5 * (1 - 0.3 * fly), 1, 0.56 * (1 - 0.2 * fly));
  };
  group.userData.animate(ENEMY_REST);
  bakeOcclusion(group);
  group.add(shadow);
  addHpBar(group, 0.82);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE });
  return group;
}
