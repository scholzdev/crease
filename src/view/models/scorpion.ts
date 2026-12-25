import * as THREE from 'three';
import { addHpBar, aim, bend, contactShadow, ENEMY_REST, Fold, fuse, gait, lerp, move, smooth, SOFT, v } from './kit.ts';
import type { EnemyState, Joint, Paint, V3 } from './kit.ts';

const RED: Paint = { color: 0xdb5840, cut: 0xffc4b0 };
const RED_DEEP: Paint = { color: 0x8e3020, cut: 0xd07a64 };
const BLACK: Paint = { color: 0x55565e, cut: 0x8a8c96 };
const PLATE = { crease: 0.007, wear: 0.4, tone: 0.24, from: 7 } as const;
const STRIP = [[1, 0.3], [0.55, 1], [-0.55, 1], [-1, 0.3], [-0.7, -1], [0.7, -1]] as const;
const SLEEVE = [[1, 0.12], [0.6, 0.86], [-0.6, 0.86], [-1, 0.12], [-0.62, -0.9], [0.62, -0.9]] as const;
const LIMB = { profile: STRIP, from: 30, wear: 0.25, crease: 0.006, lip: 0.014, tone: 0.24 } as const;

const STRIDE = 0.72;
const THIGH = 0.4;
const SHIN = 0.42;
const ANKLE = 0.1;
const LEGS = [
  { hip: v(0.2, 0.2, 0.3), foot: v(0.68, 0, 0.48) },
  { hip: v(0.23, 0.2, 0.14), foot: v(0.8, 0, 0.18) },
  { hip: v(0.23, 0.2, -0.04), foot: v(0.8, 0, -0.16) },
  { hip: v(0.2, 0.2, -0.22), foot: v(0.66, 0, -0.56) },
];
/** Tail segments: length, width, and the pitch in degrees (0 backwards, 90 up, 180 forwards) at rest, as tell and in the strike. */
const TAIL = [
  { len: 0.3, w: 0.35, rest: 38, tell: 30, strike: 95 },
  { len: 0.33, w: 0.34, rest: 66, tell: 46, strike: 125 },
  { len: 0.34, w: 0.32, rest: 93, tell: 72, strike: 158 },
  { len: 0.34, w: 0.295, rest: 122, tell: 112, strike: 195 },
  { len: 0.32, w: 0.27, rest: 154, tell: 160, strike: 222 },
  { len: 0.26, w: 0.235, rest: 190, tell: 208, strike: 245 },
];
const STING = { rest: 248, tell: 250, strike: 262 };
const TAIL_ROOT: V3 = [0, 0.33, -0.44];

const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];

/** Half width and height of the back along the body. */
const BACK = [[0.5, 0.2, 0.33], [0.33, 0.31, 0.43], [0.17, 0.345, 0.465], [0.03, 0.345, 0.475], [-0.11, 0.325, 0.47], [-0.24, 0.285, 0.45], [-0.36, 0.23, 0.425], [-0.48, 0.17, 0.4]] as const;

/** One armour plate bent over the body; its rear edge rests on top of the next plate. Every panel is pressed to a low pyramid. */
function foldPlate(f: Fold, i: number) {
  const row = ([z, w, h]: readonly [number, number, number], out: number, drop: number): V3[] =>
    [-1, -0.62, 0, 0.62, 1].map((u) => [u * (w + out), [0.17, h * 0.82, h + 0.015][2 - Math.round(Math.abs(u) * 2)] + out - (Math.abs(u) === 1 ? drop : 0), z - (1 - Math.abs(u)) * 0.02]);
  const front = row(BACK[i], 0, 0);
  const rear = row([BACK[i + 1][0] - 0.035, BACK[i + 1][1], BACK[i + 1][2]], 0.042, 0);
  const pts = [...front, ...rear];
  const faces: number[][] = [];
  for (let k = 0; k < 4; k++) {
    const q = [k, k + 1, k + 6, k + 5];
    const c = q.reduce((a, id) => a.add(v(...pts[id])), v(0, 0, 0)).divideScalar(4);
    const n = v(...pts[q[1]]).sub(v(...pts[q[0]])).cross(v(...pts[q[3]]).sub(v(...pts[q[0]]))).normalize();
    if (n.y < 0) n.negate();
    c.addScaledVector(n, 0.02);
    pts.push([c.x, c.y, c.z]);
    q.forEach((a, e) => faces.push([a, q[(e + 1) % 4], 10 + k]));
  }
  f.sheet(pts, faces, RED, { t: 0.024, toward: [0, 1, 0], back: RED_DEEP, ...PLATE });
}

function foldBody(f: Fold) {
  f.hull(both([[0.1, 0.1, 0.4], [0.16, 0.14, 0.46], [0.27, 0.2, 0.3], [0.2, 0.1, 0.1], [0.28, 0.22, -0.05], [0.14, 0.11, -0.35], [0.14, 0.24, -0.46], [0.14, 0.34, 0.3], [0.16, 0.38, 0], [0.1, 0.34, -0.42]]), BLACK, SOFT);
  for (let i = 1; i + 1 < BACK.length; i++) foldPlate(f, i);
  // Head shield: the widest plate, its front edge folded down.
  f.sheet(
    both([[0, 0.35, 0.52], [0.17, 0.3, 0.5], [0.3, 0.19, 0.44], [0.35, 0.165, 0.27], [0.2, 0.395, 0.27], [0, 0.475, 0.27], [0, 0.475, 0.4], [0.15, 0.26, 0.545], [0, 0.29, 0.57]]),
    [[0, 1, 6], [1, 4, 6], [4, 5, 6], [1, 2, 4], [2, 3, 4], [0, 8, 7, 1], [1, 7, 2], [9, 15, 10], [10, 15, 13], [13, 15, 14], [10, 13, 11], [11, 13, 12], [9, 10, 16, 17], [10, 11, 16]],
    RED,
    { t: 0.028, toward: [0, 1, 0.3], back: RED_DEEP, ...PLATE }
  );
  for (const s of [1, -1]) {
    f.hull([[s * 0.06, 0.4, 0.43], [s * 0.1, 0.385, 0.43], [s * 0.08, 0.385, 0.475], [s * 0.08, 0.44, 0.43], [s * 0.08, 0.4, 0.38]], BLACK, { crease: 0.004 }); // eye
    for (const [x, w] of [[0.04, 1], [0.11, 0.8]]) f.hull([[s * (x - 0.025), 0.24, 0.48], [s * (x + 0.025), 0.24, 0.48], [s * x, 0.19, 0.47], [s * x, 0.27, 0.52], [s * x * 0.7, 0.17, 0.48 + 0.14 * w]], RED, { crease: 0.004 }); // jaws
  }
}

function foldSleeve(f: Fold, len: number, w: number) {
  f.tube([{ z: -0.04, w: w * 0.7, h: w * 0.64 }, { z: len * 0.24, w, h: w * 0.94 }, { z: len * 0.7, w: w * 1.08, h: w }, { z: len + 0.02, w: w * 0.96, h: w * 0.88 }], RED, { profile: SLEEVE, openEnd: true, lip: 0.02, ...PLATE, from: 14, tone: 0.26, under: BLACK });
}

function foldSting(f: Fold) {
  f.hull(both([[0.05, 0, -0.04], [0, 0.06, -0.04], [0, -0.06, -0.04], [0.125, 0.02, 0.07], [0.06, 0.11, 0.06], [0.07, -0.085, 0.09], [0.09, 0.02, 0.17], [0, 0.085, 0.16], [0, -0.06, 0.2]]), BLACK, { crease: 0.006, tone: 0.24, wear: 0.6 });
  f.tube([{ z: 0.12, w: 0.1, h: 0.13, y: 0.01 }, { z: 0.24, w: 0.06, h: 0.07, y: 0.012 }, { z: 0.44, w: 0.004, h: 0.004, y: -0.045 }], BLACK, { profile: [[1, 0], [0, 1], [-1, 0], [0, -1]], crease: 0.005, wear: 0.8 });
}

const foldUpperArm = (f: Fold) => foldSleeve(f, 0.25, 0.19);
const foldForearm = (f: Fold) => foldSleeve(f, 0.24, 0.215);

/** Right claw along +Z: palm with the fixed outer finger; teeth on the inner edge. */
function foldPalm(f: Fold) {
  f.hull([[0.04, 0.05, -0.05], [-0.04, 0.05, -0.05], [0.04, -0.05, -0.05], [-0.04, -0.05, -0.05], [0.17, 0.02, 0.12], [-0.14, 0.0, 0.14], [0.05, 0.125, 0.13], [0.03, -0.1, 0.14], [0.14, 0.01, 0.32], [0.04, 0.06, 0.33], [-0.1, 0.02, 0.3], [-0.04, 0.085, 0.24], [0.05, -0.06, 0.32]], RED, { ...PLATE, tone: 0.26 });
  f.hull([[0.15, 0.015, 0.27], [0.02, 0.04, 0.3], [0.08, 0.075, 0.28], [0.08, -0.05, 0.28], [0.13, 0.02, 0.44], [0.07, 0.035, 0.45], [0.055, -0.01, 0.44], [0.045, 0.0, 0.64]], RED, PLATE);
  for (const z of [0.4, 0.48]) f.hull([[0.075, 0.03, z - 0.03], [0.075, 0.03, z + 0.03], [0.075, -0.02, z], [0.015, 0.005, z + 0.015]], RED, { crease: 0.003 });
}
/** Moving inner finger, joint at the origin. */
function foldFinger(f: Fold) {
  f.hull([[0.06, 0.02, -0.04], [-0.05, 0.015, -0.05], [0.0, 0.065, 0.0], [0.0, -0.045, 0.0], [-0.06, 0.01, 0.14], [0.012, 0.005, 0.14], [-0.022, 0.05, 0.13], [0.035, 0.0, 0.33]], RED, PLATE);
  f.hull([[-0.005, 0.03, 0.1], [-0.005, 0.03, 0.17], [-0.005, -0.015, 0.135], [0.055, 0.005, 0.145]], RED, { crease: 0.003 });
}

const foldThigh = (f: Fold) => f.tube([{ z: -0.06, w: 0.08, h: 0.1 }, { z: THIGH * 0.35, w: 0.095, h: 0.125 }, { z: THIGH, w: 0.08, h: 0.095 }, { z: THIGH + 0.04, w: 0.045, h: 0.05 }], BLACK, LIMB);
const foldShin = (f: Fold) => f.tube([{ z: -0.02, w: 0.058, h: 0.066 }, { z: SHIN * 0.3, w: 0.066, h: 0.076 }, { z: SHIN, w: 0.06, h: 0.066 }], BLACK, { ...LIMB, openEnd: true });
/** Ankle at the origin; the claw is a single point on the paper. */
const foldToe = (f: Fold) => f.hull([[0.022, 0.02, -0.03], [-0.022, 0.02, -0.03], [0.02, -0.03, -0.01], [-0.02, -0.03, -0.01], [0, 0.03, 0.02], [0, -ANKLE + 0.002, 0.1]], BLACK, { crease: 0.004, ...SOFT });

const UP = v(0, 1, 0);

/** Scorpion boss. Faces +Z, about 2.1 long; the tail arches over its back. */
export function createScorpionMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const rig = new THREE.Group();
  group.add(bodyGroup);
  bodyGroup.add(rig);

  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  const body = joint(rig, foldBody);
  const tail = TAIL.map((t) => ({ ...t, bone: joint(body, (f) => foldSleeve(f, t.len, t.w)) }));
  const sting = joint(body, foldSting);
  const arms = [1, -1].map((s) => {
    const root = new THREE.Group();
    root.position.set(s * 0.22, 0.23, 0.42);
    root.scale.x = s;
    body.add(root);
    const upper = joint(root, foldUpperArm);
    const fore = joint(upper, foldForearm);
    fore.position.z = 0.25;
    const palm = joint(fore, foldPalm);
    palm.position.z = 0.25;
    palm.scale.setScalar(1.2);
    const finger = joint(palm, foldFinger);
    finger.position.set(-0.07, 0, 0.29);
    return { s, upper, fore, palm, finger };
  });
  const legs = LEGS.flatMap((l, i) =>
    [1, -1].map((s) => ({ ...l, s, offset: (i % 2) * 0.5 + (s > 0 ? 0 : 0.5), thigh: joint(rig, foldThigh), shin: joint(rig, foldShin), toe: joint(rig, foldToe) }))
  );

  group.userData.animate = (st: EnemyState) => {
    // The tail coils back as the tell, whips over the head within the first fifth of the strike and swings home.
    const hit = st.strike > 0 ? (st.strike < 0.2 ? smooth(st.strike / 0.2) : 1 - smooth((st.strike - 0.35) / 0.65)) : 0;
    const tell = smooth(st.tell) * (st.strike > 0 ? 1 - smooth(st.strike / 0.2) : 1);
    const hurt = st.hurt ?? 0;
    const breathe = Math.sin(st.t * 1.7);
    body.position.set(0, 0.06 + 0.006 * breathe + 0.014 * Math.cos(st.phase * 2) * st.moving - 0.07 * st.crouch - 0.05 * tell + 0.02 * hit, -0.07 * tell + 0.1 * hit - 0.04 * hurt);
    body.rotation.set(-0.05 * tell + 0.12 * hit, 0.02 * Math.sin(st.phase) * st.moving, 0.02 * Math.sin(st.phase) * st.moving);

    const at = v(...TAIL_ROOT);
    const step = (deg: number) => v(0.05 * Math.sin(st.t * 1.1 + deg * 0.02) * (1 - hit), Math.sin(THREE.MathUtils.degToRad(deg)), -Math.cos(THREE.MathUtils.degToRad(deg)));
    const pitch = (p: { rest: number; tell: number; strike: number }, i: number) =>
      lerp(lerp(p.rest, p.tell, tell), p.strike, hit) + (3 * Math.sin(st.t * 1.5 - i * 0.6) + 3 * Math.sin(st.phase - i * 0.5) * st.moving) * (1 - hit) - 8 * hurt;
    tail.forEach((t, i) => {
      const dir = step(pitch(t, i));
      const next = at.clone().addScaledVector(dir, t.len);
      aim(t.bone, at, next, v(0, -dir.z, dir.y)); // a quarter turn ahead of the tail, so no sleeve flips at the top of the arch
      at.copy(next);
    });
    const dir = step(pitch(STING, 6));
    aim(sting, at, at.clone().add(dir), v(0, 0.2, 1));

    for (const { upper, fore, palm, finger } of arms) {
      const sway = 0.05 * Math.sin(st.t * 1.3) + 0.06 * Math.sin(st.phase) * st.moving;
      upper.rotation.set(-0.28 - 0.35 * tell, 1.16 - 0.25 * tell + sway, 0);
      fore.rotation.set(0.3 + 0.1 * tell, -0.72 - 0.15 * hit, 0);
      palm.rotation.set(0.1 - 0.15 * tell, -0.68 + 0.25 * tell - 0.15 * hit - sway, 0.25);
      finger.rotation.y = -(0.16 + 0.06 * Math.sin(st.t * 2.1) + 0.45 * tell) + 0.12 * hit;
    }

    body.updateMatrix();
    for (const l of legs) {
      const g = gait(st.phase, l.offset, STRIDE * st.moving, 0.6, 0.12 * st.moving);
      const hip = v(l.hip.x * l.s, l.hip.y, l.hip.z).applyMatrix4(body.matrix);
      const ankle = v(l.foot.x * l.s, ANKLE + g.lift, l.foot.z + g.dz);
      const knee = bend(hip, ankle, THIGH, SHIN, v(l.s * 0.35, 1, 0));
      const out = v(ankle.x - hip.x, 0, ankle.z - hip.z).normalize();
      aim(l.thigh, hip, knee, UP);
      aim(l.shin, knee, ankle, out);
      aim(l.toe, ankle, ankle.clone().add(out).add(v(0, -2 * g.lift, 0)), UP);
    }
  };
  group.userData.animate(ENEMY_REST);
  bodyGroup.add(fuse('scorpion', group, joints));
  group.add(contactShadow(0, 0, 0.85, 1.0, 0.85));
  addHpBar(group, 2.0, true);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE, sheetColor: RED.color });
  return group;
}
