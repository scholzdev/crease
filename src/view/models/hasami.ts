import * as THREE from 'three';
import { canvasTexture } from '../ribbon.ts';
import { drawScissorHalf } from '../scissors.ts';
import { addHpBar, aim, bend, contactShadow, ENEMY_REST, Fold, fuse, gait, GOLD, INK, lerp, move, NAVY, NAVY_DEEP, part, SOFT, smooth, v, VERMILION } from './kit.ts';
import type { EnemyState, Joint, Paint, V3 } from './kit.ts';

const STRIDE = 0.9;
const HIP = v(0, 0.66, 0);
const COXA = 0.44;
const FEMUR = 0.56;
const BLADE = 0.86;
const LEG1 = 0.5;
const LEG2 = 0.62;
const THORAX = 1.24; // stretch of the folded thorax along its axis
const SEAL: Paint = { ...VERMILION, color: 0xd93a1e };
const BELLY: Paint = { ...NAVY_DEEP };
const WING_UNDER: Paint = { color: 0x46536e, cut: 0x9dabc4 };

/** Four flat sides and no crease strips on the small bends, so limbs read as folded strips. */
const LIMB = { profile: [[1, 0.25], [0.5, 1], [-0.5, 1], [-1, 0.25], [-0.6, -1], [0.6, -1]], from: 30, wear: 0.45, crease: 0.006 } as const;

const mirrorX = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];

function foldHead(f: Fold) {
  f.hull(mirrorX([[0.06, 0.12, -0.1], [0.12, 0.1, 0.0], [0.1, 0.03, 0.12], [0.05, -0.12, 0.17], [0.022, -0.22, 0.15], [0.02, -0.19, 0.05], [0.08, -0.04, -0.07], [0, 0.02, 0.17]]), NAVY);
  f.hull(mirrorX([[0.05, 0.17, -0.08], [0.1, 0.145, -0.01], [0.04, 0.07, 0.155], [0.015, 0.0, 0.19], [0, 0.16, 0.05]]), NAVY);
  for (const s of [1, -1]) {
    const side = move(0, 0, 0, 0, 0, 0, [s, 1, 1]);
    f.add(
      new Fold(SOFT).hull(
        [[0.09, 0.1, 0.02], [0.15, 0.19, -0.05], [0.24, 0.18, -0.04], [0.285, 0.1, 0.0], [0.25, 0.02, 0.05], [0.16, -0.055, 0.08], [0.1, -0.03, 0.1], [0.17, 0.09, 0.14], [0.17, 0.06, -0.09]],
        INK
      ),
      side
    );
    f.add(new Fold(SOFT).sheet([[0.1, 0.13, 0.06], [0.16, 0.21, -0.02], [0.25, 0.2, -0.02], [0.17, 0.15, 0.08]], [[0, 1, 3], [1, 2, 3]], NAVY, { t: 0.02, toward: [0, 1, 0.5] }), side);
    f.add(new Fold(SOFT).hull([[0.02, -0.18, 0.16], [0.07, -0.16, 0.13], [0.03, -0.17, 0.08], [0.035, -0.34, 0.19], [0.06, -0.25, 0.18]], NAVY_DEEP), side);
    f.add(new Fold(SOFT).sheet([[0.07, 0.0, 0.14], [0.14, -0.06, 0.1], [0.07, -0.18, 0.15], [0.03, -0.1, 0.195]], [[0, 1, 3], [1, 2, 3]], NAVY, { t: 0.018, toward: [0.5, 0, 1] }), side);
  }
}

function foldAntenna(f: Fold) {
  f.tube([{ z: 0, w: 0.05, h: 0.06 }, { z: 0.14, w: 0.042, h: 0.05 }, { z: 0.34, w: 0.034, h: 0.04, y: 0.012 }], NAVY, LIMB);
  f.add(new Fold({ crease: 0.005 }).tube([{ z: -0.02, w: 0.04, h: 0.05 }, { z: 0.18, w: 0.03, h: 0.036 }, { z: 0.36, w: 0.006, h: 0.006 }], NAVY_DEEP, LIMB), move(0, 0.012, 0.33, -0.55));
}

/** Raised prothorax along +Z, three plates tucked into each other, with side flaps. */
function foldThorax(f: Fold) {
  const o = { openStart: true, openEnd: true, lip: 0.02 };
  f.tube([{ z: -0.06, w: 0.2, h: 0.2 }, { z: 0.98, w: 0.12, h: 0.13 }], NAVY_DEEP);
  f.tube([{ z: -0.02, w: 0.34, h: 0.3 }, { z: 0.13, w: 0.3, h: 0.29 }, { z: 0.3, w: 0.21, h: 0.23 }], NAVY, o);
  f.tube([{ z: 0.24, w: 0.25, h: 0.25 }, { z: 0.38, w: 0.24, h: 0.25 }, { z: 0.56, w: 0.2, h: 0.21 }], NAVY, o);
  f.tube([{ z: 0.49, w: 0.25, h: 0.24 }, { z: 0.59, w: 0.28, h: 0.27 }, { z: 0.72, w: 0.16, h: 0.17 }], NAVY, o);
  for (const s of [1, -1]) {
    const flap = new Fold(SOFT).sheet(
      [[0.04, 0.155, 0.02], [0.16, 0.07, 0.0], [0.05, 0.15, 0.5], [0.15, 0.03, 0.3], [0.17, -0.05, 0.1], [0.12, 0.06, 0.66], [0.03, 0.15, 0.7]],
      [[0, 1, 3, 2], [1, 4, 3], [2, 3, 5], [2, 5, 6]],
      NAVY,
      { t: 0.022, toward: [1, 1, 0] }
    );
    f.add(flap, move(0, 0, 0, 0, 0, 0, [s, 1, 1]));
  }
}

function foldAbdomen(f: Fold) {
  const seg = (z: number, w: number, h: number, w2: number, h2: number, y: number) =>
    f.add(
      new Fold(SOFT).tube([{ z: 0, w: w * 0.92, h: h * 0.92 }, { z: 0.1, w, h }, { z: 0.27, w: w2, h: h2 }], BELLY, { openEnd: true, lip: 0.02, twist: true }),
      move(0, y, z, 0, Math.PI)
    );
  seg(0.02, 0.28, 0.28, 0.33, 0.31, 0.02);
  seg(-0.2, 0.36, 0.33, 0.41, 0.35, 0.0);
  seg(-0.42, 0.42, 0.35, 0.42, 0.34, -0.01);
  seg(-0.64, 0.4, 0.32, 0.36, 0.28, 0.0);
  seg(-0.84, 0.34, 0.26, 0.24, 0.2, 0.02);
  f.hull([[0.11, 0.03, -1.04], [-0.11, 0.03, -1.04], [0, 0.11, -1.04], [0, -0.05, -1.04], [0, 0.06, -1.3]], BELLY);
}

/** Left wing case: a long folded leaf with a raised spine, over a lighter second leaf. */
function foldWing(f: Fold) {
  f.sheet(
    [[0.0, 0.0, 0.03], [0.16, -0.06, 0.0], [0.23, -0.11, -0.3], [0.235, -0.1, -0.7], [0.12, -0.02, -1.22], [0.015, 0.03, -0.9], [0.005, 0.05, -0.4], [0.1, 0.05, -0.24], [0.125, 0.035, -0.68]],
    [[0, 1, 7], [1, 2, 7], [2, 8, 7], [2, 3, 8], [3, 4, 8], [4, 5, 8], [5, 6, 8], [6, 7, 8], [0, 7, 6]],
    NAVY,
    { t: 0.026, toward: [0, 1, 0], }
  );
  f.sheet(
    [[0.04, -0.06, -0.1], [0.25, -0.17, -0.16], [0.3, -0.18, -0.55], [0.2, -0.1, -1.04], [0.06, -0.04, -1.04], [0.16, -0.06, -0.58]],
    [[0, 1, 5], [1, 2, 5], [2, 3, 5], [3, 4, 5], [4, 0, 5]],
    WING_UNDER,
    { t: 0.022, toward: [0, 1, 0], }
  );
}

function foldCoxa(f: Fold) {
  f.tube([{ z: -0.04, w: 0.12, h: 0.15 }, { z: 0.1, w: 0.15, h: 0.19 }, { z: 0.28, w: 0.12, h: 0.15 }, { z: COXA - 0.02, w: 0.1, h: 0.11 }], NAVY, { openEnd: true, ...LIMB });
  f.add(new Fold({ ...SOFT, crease: 0.008 }).hull([[0.055, 0, -0.06], [-0.055, 0, -0.06], [0, 0.06, -0.05], [0, -0.06, -0.05], [0.045, 0, 0.06], [-0.045, 0, 0.06], [0, 0.05, 0.06], [0, -0.05, 0.06]], NAVY_DEEP), move(0, 0, COXA));
}

/** Scissor seal drawn with folded strips: two crossed blades and two finger rings. */
function foldSeal(f: Fold, x: number) {
  const s = new Fold(SOFT);
  const strip = (a: readonly [number, number], b: readonly [number, number], wa: number, wb: number) => {
    const d = new THREE.Vector2(b[0] - a[0], b[1] - a[1]).normalize();
    const n = [-d.y, d.x];
    s.sheet(
      [[0, a[1] + n[1] * wa, a[0] + n[0] * wa], [0, a[1] - n[1] * wa, a[0] - n[0] * wa], [0, b[1] - n[1] * wb, b[0] - n[0] * wb], [0, b[1] + n[1] * wb, b[0] + n[0] * wb]],
      [[0, 1, 2, 3]],
      SEAL,
      { t: 0.012, toward: [1, 0, 0] }
    );
  };
  strip([-0.03, -0.028], [0.12, 0.05], 0.014, 0.003);
  strip([-0.03, 0.028], [0.12, -0.05], 0.014, 0.003);
  for (const side of [1, -1]) {
    const c = [-0.058, side * 0.04];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const b = ((i + 1) * Math.PI) / 3;
      strip([c[0] + Math.cos(a) * 0.03, c[1] + Math.sin(a) * 0.03], [c[0] + Math.cos(b) * 0.03, c[1] + Math.sin(b) * 0.03], 0.008, 0.008);
    }
  }
  f.add(s, move(x, -0.002, 0.28));
}

/** Raptorial femur along +Z: a deep folded plate, saw teeth below, the seal on both flanks. */
function foldFemur(f: Fold) {
  const ring = (x: number, k: number): V3[] => ([[0, 0.045], [0.12, 0.1], [0.34, 0.095], [0.52, 0.05], [FEMUR, 0.0], [0.5, -0.06], [0.32, -0.105], [0.12, -0.11], [0, -0.04]] as const).map(([z, y]): V3 => [x, y * k, 0.28 + (z - 0.28) * lerp(1, k, 0.4)]);
  f.hull([...ring(0.03, 1), ...ring(-0.03, 1), ...ring(0.058, 0.72), ...ring(-0.058, 0.72)], NAVY);
  for (let i = 0; i < 6; i++) {
    const z = 0.1 + i * 0.068;
    const l = i % 2 ? 0.075 : 0.055;
    f.hull([[0.02, -0.08, z], [-0.02, -0.08, z], [0.02, -0.08, z + 0.056], [-0.02, -0.08, z + 0.056], [0, -0.1 - l, z + 0.05]], NAVY_DEEP, { crease: 0.005 });
  }
  foldSeal(f, 0.066);
  foldSeal(f, -0.066);
}

/** Scissor blade along +Z, curved down, with a bevelled gold cutting edge on the inside (-Y). */
function foldBlade(f: Fold) {
  f.tube(
    [
      { z: -0.02, w: 0.085, h: 0.1 },
      { z: 0.1, w: 0.1, h: 0.18, y: 0.012 },
      { z: 0.32, w: 0.095, h: 0.2, y: 0.025 },
      { z: 0.54, w: 0.075, h: 0.16, y: 0.0 },
      { z: 0.72, w: 0.05, h: 0.1, y: -0.05 },
      { z: BLADE, w: 0.008, h: 0.012, y: -0.12 },
    ],
    NAVY,
    {
      profile: [[0.35, 1], [-0.35, 1], [-1, 0.45], [-0.95, 0.12], [0, -1], [0.95, 0.12], [1, 0.45]],
      pick: (side, gap) => (gap > 0 && (side === 3 || side === 4) ? { ...GOLD, cut: 0xffe2a0 } : undefined),
      
    }
  );
  const oct = (x: number, r: number): V3[] => [...Array(8).keys()].map((i): V3 => [x, Math.sin((i * Math.PI) / 4) * r, Math.cos((i * Math.PI) / 4) * r]);
  f.hull([...oct(0.066, 0.05), ...oct(-0.066, 0.05), ...oct(0.085, 0.025), ...oct(-0.085, 0.025)], GOLD, { crease: 0.006 });
}

function foldLegUpper(f: Fold) {
  f.tube([{ z: -0.03, w: 0.1, h: 0.12 }, { z: 0.12, w: 0.12, h: 0.16 }, { z: 0.32, w: 0.095, h: 0.12 }, { z: LEG1 + 0.02, w: 0.085, h: 0.1 }], NAVY, { openEnd: true, ...LIMB });
}
function foldLegLower(f: Fold) {
  f.tube([{ z: 0.14, w: 0.066, h: 0.07 }, { z: 0.36, w: 0.066, h: 0.078 }, { z: LEG2 - 0.03, w: 0.052, h: 0.058 }], NAVY_DEEP, LIMB);
  f.tube([{ z: -0.05, w: 0.074, h: 0.08 }, { z: 0.05, w: 0.092, h: 0.105 }, { z: 0.22, w: 0.084, h: 0.09 }], NAVY, { openEnd: true, lip: 0.012, ...LIMB });
}
function foldFoot(f: Fold) {
  f.hull([[0.03, 0.05, -0.03], [-0.03, 0.05, -0.03], [0.035, 0, -0.035], [-0.035, 0, -0.035], [0.03, 0.035, 0.06], [-0.03, 0.035, 0.06], [0.035, 0, 0.07], [-0.035, 0, 0.07]], NAVY, { crease: 0.006 });
  for (const s of [1, -1]) f.hull([[s * 0.005, 0.03, 0.05], [s * 0.035, 0.03, 0.05], [s * 0.005, 0, 0.05], [s * 0.04, 0, 0.05], [s * 0.05, 0.004, 0.17]], NAVY_DEEP, { crease: 0.005 });
}

type Arm = { coxa: V3; femur: V3; blade: V3 };
const REST: Arm = { coxa: [0.42, -0.8, 0.42], femur: [0.16, 0.3, 0.94], blade: [0.04, -0.9, 0.42] };
/** Threat display: arms spread wide, so both blades stand clear of the face from every side. */
const TELL: Arm = { coxa: [0.95, 0.22, 0.1], femur: [0.72, 0.74, 0.0], blade: [0.12, 0.98, 0.2] };
const STRIKE: Arm = { coxa: [0.3, -0.42, 0.85], femur: [-0.22, -0.12, 0.97], blade: [-0.62, -0.42, 0.66] };
/** A broken cut throws both arms open and up. */
const FLUNG: Arm = { coxa: [0.98, 0.35, -0.3], femur: [0.8, 0.5, -0.4], blade: [0.75, 0.6, -0.5] };

const LEGS = [
  { hip: v(0.13, 0.6, 0.06), foot: v(0.62, 0, 0.42), offset: 0 },
  { hip: v(0.14, 0.6, -0.16), foot: v(0.7, 0, -0.62), offset: 0.5 },
];

let gaugeMats: { frame: THREE.SpriteMaterial; fill: THREE.SpriteMaterial } | null = null;
/** Above the health bar while he is about to cut: the gold runs out with every hit, and empty means the cut is broken. */
function addBreakGauge(group: THREE.Group, y: number) {
  if (!gaugeMats) {
    const map = canvasTexture(512, 128, (ctx) => {
      ctx.lineWidth = 12;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#242938';
      ctx.fillStyle = '#fff6e4';
      ctx.beginPath();
      ctx.roundRect(70, 34, 434, 60, 12);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(64, 64, 56, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (const upper of [false, true]) drawScissorHalf(ctx, 72, 64, 0.34, 0.38, upper);
      ctx.strokeStyle = '#fff6e4';
      ctx.lineWidth = 22;
      const strike = () => {
        ctx.beginPath();
        ctx.moveTo(28, 100);
        ctx.lineTo(100, 28);
        ctx.stroke();
      };
      strike();
      ctx.strokeStyle = '#d93a1e';
      ctx.lineWidth = 11;
      strike();
    });
    const flat = { toneMapped: false, depthTest: false };
    gaugeMats = { frame: new THREE.SpriteMaterial({ map, ...flat }), fill: new THREE.SpriteMaterial({ color: 0xe9a52a, ...flat }) };
    map.userData.shared = gaugeMats.frame.userData.shared = gaugeMats.fill.userData.shared = true;
  }
  const gauge = new THREE.Group();
  gauge.visible = false;
  const unit = 1.76 / 512;
  const frame = new THREE.Sprite(gaugeMats.frame);
  frame.scale.set(512 * unit, 128 * unit, 1);
  const fill = new THREE.Sprite(gaugeMats.fill);
  frame.renderOrder = 12;
  fill.renderOrder = 13;
  for (const sprite of [frame, fill]) sprite.position.y = y;
  gauge.add(frame, fill);
  group.add(gauge);
  /** `left` is the share of the damage that is still missing, null outside a tell. */
  group.userData.showBreak = (left: number | null) => {
    gauge.visible = left !== null;
    if (left === null) return;
    const share = left > 0 ? Math.max(0.1, left) : 0.0001; // empty only once the cut is broken
    fill.scale.set(share * 360 * unit, 46 * unit, 1);
    fill.center.x = 124 / 360 / share; // keeps its left end 124 px left of the frame's middle, whichever way he faces
  };
}

/** Hasami, the scissor mantis. Faces +Z, about 2.2 long. */
export function createHasamiMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const rig = new THREE.Group();
  bodyGroup.add(rig);
  const trunk = new THREE.Group();
  trunk.position.copy(HIP);
  rig.add(trunk);

  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    const soft = (f: Fold) => {
      const own = new Fold(SOFT);
      build(own);
      f.add(own, new THREE.Matrix4());
    };
    joints.push({ bone, build: soft });
    return bone;
  };

  const abdomen = joint(trunk, foldAbdomen);
  const wings = [1, -1].map((s) => {
    const w = joint(abdomen, foldWing);
    w.scale.x = s;
    w.position.set(s * 0.005, s > 0 ? 0.175 : 0.15, -0.02);
    return w;
  });

  const upper = new THREE.Group();
  trunk.add(upper);
  const thorax = joint(upper, foldThorax);
  thorax.scale.z = THORAX;
  const neck = new THREE.Vector3();
  const headPivot = joint(upper, foldHead);
  headPivot.scale.setScalar(1.12);
  const antennae = [1, -1].map((s) => {
    const a = joint(headPivot, foldAntenna);
    a.position.set(s * 0.06, 0.15, 0.0);
    return a;
  });

  const arms = [1, -1].map((s) => ({ s, parts: [foldCoxa, foldFemur, foldBlade].map((build) => joint(upper, build)) }));

  const legs = LEGS.flatMap((l, i) =>
    [1, -1].map((s) => ({ ...l, s, parts: [foldLegUpper, foldLegLower, foldFoot].map((build) => joint(rig, build)), offset: (l.offset + (s > 0 ? 0 : 0.5)) % 1, rear: i === 1 }))
  );

  const dir = (pose: (k: keyof Arm) => V3, k: keyof Arm, s: number) => {
    const d = pose(k);
    return v(d[0] * s, d[1], d[2]).normalize();
  };
  const UP = v(0, 1, 0);

  group.userData.animate = (st: EnemyState) => {
    const tell = smooth(st.tell);
    const strike = smooth(st.strike);
    const stagger = st.stagger ?? 0;
    const reel = smooth(Math.max(0, stagger));
    const trip = smooth(Math.max(0, -stagger));
    const sway = Math.sin(st.t * 13) * (reel + trip);
    const breathe = Math.sin(st.t * 1.6);
    const bob = Math.sin(st.phase * 2) * 0.018 * st.moving;
    trunk.position.set(Math.sin(st.t * 0.9) * 0.02 * (1 - st.moving), HIP.y + bob + breathe * 0.008 - 0.05 * strike - 0.1 * st.crouch - 0.14 * trip, HIP.z + 0.16 * strike - 0.08 * tell - 0.22 * reel + 0.26 * trip);
    trunk.rotation.set(-0.1 * tell + 0.14 * strike - 0.5 * reel + 0.4 * trip, 0, 0.2 * sway);
    upper.rotation.y = (st.look ?? 0) * Math.max(tell, strike);
    abdomen.rotation.x = -0.03 + 0.02 * breathe - 0.06 * tell;
    wings.forEach((w, i) => {
      const s = i ? -1 : 1;
      w.rotation.set(0.02 - 0.05 * tell, s * (0.085 + 0.42 * tell + 0.75 * reel), s * (0.02 * breathe - 0.06 + 0.1 * tell + 0.3 * reel));
    });

    const lean = lerp(lerp(0.5, 0.3, tell), 0.88, strike) + breathe * 0.012;
    neck.set(0, Math.cos(lean), Math.sin(lean));
    aim(thorax, v(0, 0, 0), neck, v(0, Math.sin(lean), -Math.cos(lean)));
    const along = (d: number, out: number) => v(0, 0.02, 0).addScaledVector(neck, d).add(v(0, out * Math.sin(lean), -out * Math.cos(lean)));
    headPivot.position.copy(along(0.95 * THORAX, 0.0));
    headPivot.rotation.set(-0.16 - 0.1 * tell + 0.3 * strike, Math.sin(st.t * 0.7) * 0.14 * (1 - tell), Math.sin(st.t * 0.53) * 0.09);
    antennae.forEach((a, i) => {
      const s = i ? -1 : 1;
      const w = Math.sin(st.t * 2.1 + i * 1.9) * 0.08;
      a.rotation.set(-1.25 + w + 0.4 * strike, s * (0.75 + w * 0.5), 0);
    });

    for (const { s, parts } of arms) {
      const pose = (k: keyof Arm): V3 => [0, 1, 2].map((i) => lerp(lerp(lerp(REST[k][i], TELL[k][i], tell), STRIKE[k][i], strike), FLUNG[k][i], reel)) as unknown as V3;
      const drift = Math.sin(st.t * 1.3 + s) * 0.03 * (1 - strike);
      const shoulder = along(0.62 * THORAX, -0.06).add(v(s * 0.11, 0, 0));
      const elbow = shoulder.clone().addScaledVector(dir(pose, 'coxa', s), COXA);
      const knee = elbow.clone().addScaledVector(dir(pose, 'femur', s).add(v(0, drift, 0)).normalize(), FEMUR);
      const tip = knee.clone().addScaledVector(dir(pose, 'blade', s).add(v(0, drift, drift)).normalize(), BLADE);
      aim(parts[0], shoulder, elbow, v(s * 0.6, 0, 1));
      aim(parts[1], elbow, knee, UP);
      aim(parts[2], knee, tip, v(0, 0.5, 1));
    }

    for (const l of legs) {
      const g = gait(st.phase, l.offset, STRIDE * st.moving, 0.62, 0.16 * st.moving);
      const hip = l.hip.clone().multiply(v(l.s, 1, 1)).add(trunk.position).sub(HIP);
      const foot = v(l.foot.x * l.s, g.lift, l.foot.z + g.dz + 0.1 * sway * l.s);
      const ankle = foot.clone().add(v(0, 0.045, 0));
      const knee = bend(hip, ankle, LEG1, LEG2, v(l.s * 0.75, 1, l.rear ? -0.25 : 0.2));
      const out = v(l.s, 0, l.rear ? -0.5 : 0.5);
      aim(l.parts[0], hip, knee, UP);
      aim(l.parts[1], knee, ankle, out);
      aim(l.parts[2], v(ankle.x, ankle.y - 0.045, ankle.z), ankle.clone().add(v(out.x, -0.045 - g.lift * 1.2, out.z)), UP);
    }
  };
  group.userData.animate(ENEMY_REST);
  bodyGroup.add(fuse('hasami', group, joints));
  group.add(contactShadow(0, -0.1, 0.62, 0.95, 0.5));
  addHpBar(group, 2.2, true);
  addBreakGauge(group, 2.52);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE, height: 1.5 });
  return group;
}

/** One of his blades on its own, for when he falls apart. */
export const createScissorBlade = () => part('hasami/scissor', foldBlade, SOFT);
