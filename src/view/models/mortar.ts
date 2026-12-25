import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, lerp, smooth, square, TOWER_REST } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const OCHRE: Paint = { color: 0xf0b25e, cut: 0xffd08a, gain: 1.6 };
/** The walls left and right of a corner get two tones, so the corner stays readable. */
const SHADED: Paint = { color: 0xe8a450, cut: 0xf8c67c, gain: 1.35 };
const FLAP: Paint = { color: 0xf8b862, cut: 0xffd08a, gain: 1.2 };
const INSIDE: Paint = { color: 0xc48a44, gain: 1.15 };
const WHITE: Paint = { color: 0xfdebd0, cut: 0xf6ecd8, gain: 2.5 };
const STAR: Paint = { color: 0xffc23a, gain: 1.35 };

const FOOT = 0.465;
const RIM = 0.36;
const RIM_Y = 0.865;
const REACH = 0.335;
const BALL_Y = 0.73;
const BALL = 0.235;
const REST_LIFT = 0.2;
const DRAWN_LIFT = 1.2;

const wall = (y: number) => lerp(FOOT, RIM, y / RIM_Y);

function foldBox(f: Fold) {
  const inner = RIM - 0.032;
  f.loft([square(FOOT, 0), square(RIM, RIM_Y), square(inner, RIM_Y), square(inner - 0.03, 0.42)], OCHRE, {
    tone: 0,
    crease: 0.008,
    wear: 0.6,
    pick: (side, gap) => (gap === 0 ? (side % 2 ? SHADED : OCHRE) : gap === 1 ? { color: OCHRE.cut! } : INSIDE),
  });
  const panel = (paint: Paint) => {
    const knee: V3 = [0, 0.2, wall(0.2) + 0.055];
    return new Fold({ crease: 0.007, wear: 0.6 }).sheet(
      [[0.03 - FOOT, 0.01, FOOT + 0.012], [FOOT - 0.03, 0.01, FOOT + 0.012], knee, [0, 0.62, wall(0.62) + 0.022]],
      [[0, 1, 2], [0, 2, 3], [2, 1, 3]],
      paint,
      { t: 0.024, toward: [0, 0, 1], back: INSIDE }
    );
  };
  fourSides(f, panel(OCHRE), panel(SHADED));
}

/** One rim flap, hinged on x: a large ochre triangle over two points of the white lining. */
function foldFlap(f: Fold) {
  for (const s of [1, -1]) {
    f.sheet(
      [[s * 0.355, -0.03, 0.01], [s * 0.31, -0.03, 0.295], [0, -0.03, 0.15], [0, -0.03, 0.01], [s * 0.2, -0.055, 0.06]],
      [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]],
      WHITE,
      { t: 0.012, toward: [0, 1, 0], crease: 0.004, wear: 0.35, tone: 0.06 }
    );
  }
  f.sheet([[-RIM, -0.01, 0], [RIM, -0.01, 0], [0, 0.016, REACH], [0, 0.06, 0.07]], [[0, 2, 3], [3, 2, 1], [0, 3, 1]], FLAP, { t: 0.022, toward: [0, 1, 0], back: WHITE, crease: 0.007, wear: 0.6, tone: 0.2 });
}

/** Kusudama: one low pyramid on every face of an icosahedron. */
function foldBall(f: Fold) {
  const ico = new THREE.IcosahedronGeometry(BALL * 0.84, 0).getAttribute('position');
  for (let i = 0; i < ico.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(ico, i + k));
    const tip = a.clone().add(b).add(c).setLength(BALL);
    f.hull([a, b, c, tip, new THREE.Vector3()], STAR, { crease: 0.005, wear: 0.5, tone: 0.3 });
  }
}

/** Ochre masu box with a kusudama ball. The ball turns with the aim, the box leans towards it. */
export function createMortarMesh(): THREE.Group {
  const group = new THREE.Group();
  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: Joint['build']) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  const tilt = new THREE.Group();
  group.add(tilt);
  const body = joint(tilt, foldBox);
  body.rotation.y = Math.PI / 4; // one wall faces the camera, so all four flap points show
  const flaps = [0, 1, 2, 3].map((k) => {
    const flap = joint(body, foldFlap);
    const a = (k * Math.PI) / 2;
    flap.position.set(Math.sin(a) * RIM, RIM_Y, Math.cos(a) * RIM);
    flap.rotation.set(-REST_LIFT, a, 0, 'YXZ');
    return flap;
  });
  const head = new THREE.Group();
  body.add(head);
  const ball = joint(head, foldBall);
  ball.position.y = BALL_Y;

  let lean = 0;
  group.userData.animate = (s: TowerState) => {
    const firing = s.fire > 0;
    const shot = 1 - s.fire; // 0 when the ball leaves, 1 when all is calm again
    const drawn = Math.max(smooth(s.charge), firing ? 1 - smooth(shot / 0.1) : 0);
    // Thrown past the rest pose by the shot, then swinging out.
    const swing = firing ? smooth(shot / 0.1) * Math.cos((shot - 0.1) * 11) * (1 - shot) ** 2 : 0;
    const lift = lerp(REST_LIFT, DRAWN_LIFT, drawn) - 0.8 * swing + 0.015 * Math.sin(s.t * 1.5);
    for (const flap of flaps) flap.rotation.x = -lift;
    const kick = firing ? Math.sin(Math.min(1, shot / 0.5) * Math.PI) : 0;
    body.scale.set(1 + 0.05 * kick, 1 - 0.2 * kick, 1 + 0.05 * kick);
    const back = firing ? smooth((shot - 0.4) / 0.5) : 1;
    ball.scale.setScalar(Math.max(0.001, back));
    ball.position.y = BALL_Y - 0.2 * (1 - back) - 0.05 * drawn;
    ball.rotation.y = s.t * 0.25 + drawn * 0.8;
    const aim = head.rotation.y; // 0 until the first target, and on a wall, where the box stays upright
    lean += ((aim === 0 ? 0 : 0.18) - lean) * Math.min(1, s.dt * 8);
    const tip = lean * (1 + 0.5 * drawn - 1.3 * kick);
    tilt.rotation.set(tip * Math.cos(aim), 0, -tip * Math.sin(aim));
  };
  group.add(fuse('mortar', group, joints, 0.5));
  group.userData.animate(TOWER_REST);
  group.add(contactShadow(0, 0, 0.74, 0.74, 0.95));

  Object.assign(group.userData, { head, muzzleY: 0.94, sheetColor: OCHRE.color });
  return group;
}
