import * as THREE from 'three';
import { addHpBar, aim, bend, contactShadow, ENEMY_REST, Fold, fuse, gait, GOLD, lerp, move, smooth, SOFT, v } from './kit.ts';
import type { EnemyState, Joint, Paint, V3 } from './kit.ts';

/** Papers and build of one kind of beetle. `key` names the shared geometry. */
export type BeetleLook = {
  key: string; shell: Paint; belly: Paint; seam: Paint; horn: Paint; leg: Paint;
  feeler?: Paint;
  /** What the head carries: a spike, a short two-pronged horn, a tall forked one with a second horn on the shield, or pincers. */
  front?: 'spike' | 'prongs' | 'kabuto' | 'mandibles';
  /** How far the wing cases gape at the shield, which shows more of the seam paper. */
  gape?: number;
  /** A fin of seam paper standing between the wing cases. */
  fin?: boolean;
  /** Facet contrast of the shell; pale paper needs less. */
  tone?: number;
  size?: number;
};
const CHARCOAL: Paint = { color: 0x64666f, cut: 0x84868f };
const CHARCOAL_DEEP: Paint = { color: 0x36373d, cut: 0x66686f };
const STANDARD: BeetleLook = { key: 'standard', shell: CHARCOAL, belly: CHARCOAL_DEEP, seam: { color: 0xffffff, cut: 0xffffff }, horn: { ...CHARCOAL, color: 0x7b7d86 }, leg: { color: 0x53555d, cut: 0x70727a } };

const TERRACOTTA: Paint = { color: 0xdb6048, cut: 0xf6b5a2 };
/** Ivory ghost with terracotta limbs, walks on the underside. */
export const UNDERSIDE: BeetleLook = {
  key: 'underside', shell: { color: 0xfff3e0, cut: 0xffffff, gain: 1.22 }, belly: { color: 0x9c4030, cut: 0xd07a66 }, seam: TERRACOTTA, horn: TERRACOTTA, leg: TERRACOTTA, front: 'prongs', gape: 0.045, tone: 0.16,
};
const SLATE: Paint = { color: 0x7f9cb4, cut: 0xbfd3e0 };
const HONEY: Paint = { color: 0xe9b04a, cut: 0xffe6b0 };
/** Slate stag beetle whose ochre mandibles chew through the paper. */
export const CHEWER: BeetleLook = {
  key: 'chewer', shell: SLATE, belly: { color: 0x46596b, cut: 0x8199ab }, seam: HONEY, horn: HONEY, leg: { color: 0x6f8ba3, cut: 0x9db6c8 }, feeler: HONEY, front: 'mandibles', gape: 0.06, fin: true,
};
/** Beetle boss: a third larger, edged in gold leaf. */
export const BEETLE_BOSS: BeetleLook = {
  key: 'boss', shell: { color: 0x5b5d67, crease: GOLD, cut: 0xe2a934 }, belly: CHARCOAL_DEEP, seam: GOLD, horn: { color: 0x73757f, crease: GOLD, cut: 0xe2a934 }, leg: { color: 0x4e5058, cut: 0xe2a934 }, front: 'kabuto', gape: 0.03, size: 1.27,
};

const STRIDE = 0.5;
const HINGE: V3 = [0.05, 0.4, -0.05]; // front inner corner of the wing case
const ANKLE = 0.035;
const LEGS = [
  { hip: v(0.15, 0.18, 0.19), foot: v(0.4, 0, 0.24), l1: 0.25, l2: 0.26, offset: 0 },
  { hip: v(0.18, 0.18, 0.0), foot: v(0.47, 0, -0.06), l1: 0.27, l2: 0.29, offset: 0.5 },
  { hip: v(0.17, 0.18, -0.2), foot: v(0.39, 0, -0.5), l1: 0.29, l2: 0.35, offset: 0 },
];

const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z])];
const MIRROR = [move(0, 0, 0), move(0, 0, 0, 0, 0, 0, [-1, 1, 1])];
const STRIP = [[1, 0.3], [0.55, 1], [-0.55, 1], [-1, 0.3], [-0.7, -1], [0.7, -1]] as const;
/** Outer shell: facets tell themselves apart by tone, creases stay faint. */
const PLATE = { wear: 0.28, from: 8, crease: 0.006, tone: 0.3 } as const;
const plate = (look: BeetleLook) => ({ ...PLATE, tone: look.tone ?? PLATE.tone });
const KEEL = [[1, -0.4], [0, 1], [-1, -0.4], [0, -0.9]] as const;
const LIMB = { profile: STRIP, from: 30, wear: 0.2, crease: 0.005, lip: 0.012, tone: 0.24 } as const;

function foldBody(f: Fold, look: BeetleLook) {
  f.hull(both([[0.15, 0.13, 0.2], [0.2, 0.15, -0.1], [0.13, 0.13, -0.46], [0.22, 0.24, -0.1], [0.2, 0.24, 0.16], [0.17, 0.24, -0.5], [0.07, 0.085, 0.1], [0.07, 0.085, -0.34], [0.05, 0.18, -0.6], [0.03, 0.4, -0.5], [0.09, 0.32, -0.49], [0.1, 0.35, -0.12]]), look.belly, SOFT);
  // Folded underwings, hidden until the wing cases open; their ridge is the white seam.
  for (const m of MIRROR) {
    f.add(
      new Fold(SOFT).sheet(
        [[0, 0.472, -0.085], [0, 0.497, -0.3], [0, 0.44, -0.55], [0.1, 0.37, -0.12], [0.12, 0.385, -0.3], [0.1, 0.34, -0.5], [0.2, 0.29, -0.14], [0.22, 0.27, -0.32], [0.16, 0.24, -0.52], [0, 0.3, -0.63]],
        [[2, 5, 9], [0, 3, 4, 1], [1, 4, 5, 2], [3, 6, 7, 4], [4, 7, 8, 5]],
        look.seam,
        { t: 0.02, toward: [0.4, 1, 0] }
      ),
      m
    );
  }
  // Neck shield: one folded sheet whose free edge covers the wing cases behind and the head in front.
  f.hull(both([[0.16, 0.2, 0.0], [0.19, 0.2, 0.14], [0.13, 0.19, 0.3], [0.1, 0.34, 0.02], [0.09, 0.34, 0.14], [0.06, 0.25, 0.3]]), look.belly, SOFT);
  f.sheet(
    both([[0, 0.43, -0.09], [0.14, 0.4, -0.07], [0.25, 0.28, -0.03], [0.275, 0.17, 0.09], [0.2, 0.17, 0.29], [0.09, 0.23, 0.36], [0, 0.25, 0.35], [0, 0.475, 0.06], [0.13, 0.4, 0.12]]),
    [[0, 1, 8, 7], [1, 2, 8], [2, 3, 8], [3, 4, 8], [4, 5, 8], [5, 6, 8], [6, 7, 8], [9, 16, 17, 10], [10, 17, 11], [11, 17, 12], [12, 17, 13], [13, 17, 14], [14, 17, 15], [15, 17, 16]],
    look.shell,
    { t: 0.03, toward: [0, 1, 0], ...plate(look) }
  );
  if (look.fin) f.hull([[0.045, 0.42, -0.1], [-0.045, 0.42, -0.1], [0, 0.485, -0.075], [0, 0.6, -0.25], [0.03, 0.44, -0.5], [-0.03, 0.44, -0.5], [0, 0.48, -0.53]], look.seam, { crease: 0.004, wear: 0.5 });
  if (look.front === 'kabuto') f.add(new Fold().tube([{ z: 0, w: 0.1, h: 0.1 }, { z: 0.1, w: 0.075, h: 0.08, y: 0.008 }, { z: 0.26, w: 0.006, h: 0.006, y: 0.07 }], look.horn, { profile: KEEL, from: 20, wear: 0.5, crease: 0.006 }), move(0, 0.4, 0.14, -0.5));
}

/** Head with jaw flaps and the horn, in its own space: the neck is at the origin. */
function foldHead(f: Fold, look: BeetleLook) {
  f.hull(both([[0.11, 0.0, -0.08], [0.1, -0.06, -0.06], [0.12, -0.02, 0.03], [0.07, 0.06, 0.0], [0.06, -0.06, 0.12], [0.065, 0.0, 0.13], [0.035, 0.045, 0.12]]), look.belly, SOFT);
  f.sheet(both([[0, 0.085, -0.04], [0.075, 0.06, -0.02], [0.09, 0.0, 0.05], [0.045, 0.0, 0.12], [0, 0.04, 0.13], [0, 0.085, 0.05]]), [[0, 1, 5], [1, 2, 5], [2, 3, 5], [3, 4, 5], [6, 11, 7], [7, 11, 8], [8, 11, 9], [9, 11, 10]], look.shell, { t: 0.022, toward: [0, 1, 0.2], ...plate(look) });
  for (const m of MIRROR) {
    f.add(new Fold(SOFT).hull([[0.1, 0.03, 0.02], [0.135, 0.005, 0.035], [0.12, 0.0, 0.075], [0.09, 0.03, 0.07], [0.11, -0.03, 0.04]], look.belly, { crease: 0.004 }), m); // eye
    f.add(new Fold(SOFT).hull([[0.03, -0.05, 0.1], [0.07, -0.05, 0.08], [0.05, -0.02, 0.13], [0.075, -0.045, 0.16], [0.04, -0.07, 0.235]], look.shell, { crease: 0.004 }), m); // jaw
  }
  if (look.front !== 'mandibles') foldHorn(f, look);
}

function foldHorn(f: Fold, look: BeetleLook) {
  const kind = look.front ?? 'spike';
  const base = new Fold().tube([{ z: 0.03, w: 0.1, h: 0.1, y: 0.035 }, { z: 0.15, w: 0.085, h: 0.088, y: 0.045 }, { z: 0.27, w: 0.075, h: 0.076, y: 0.07 }], look.horn, { profile: STRIP, openEnd: true, lip: 0.011, from: 20, wear: 0.5, crease: 0.005 });
  const spike = (len: number, w: number) => new Fold().tube([{ z: -0.04, w: 0.06, h: 0.06 }, { z: 0.06, w, h: w * 0.91 }, { z: len, w: 0.006, h: 0.006, y: 0.07 }], look.horn, { profile: KEEL, from: 20, wear: 0.6, crease: 0.005 });
  if (kind === 'spike') f.add(base, move(0, 0, 0)).add(spike(0.39, 0.088), move(0, 0.07, 0.235, -1.0));
  if (kind === 'prongs') {
    f.add(base, move(0, 0, 0));
    for (const s of [1, -1]) f.add(spike(0.36, 0.08), move(s * 0.018, 0.07, 0.24, -1.0, s * 0.42, s * -0.2));
  }
  if (kind === 'kabuto') {
    f.add(base, move(0, 0, 0, 0, 0, 0, 1.15));
    f.add(new Fold().tube([{ z: -0.03, w: 0.08, h: 0.08 }, { z: 0.1, w: 0.08, h: 0.085 }, { z: 0.27, w: 0.075, h: 0.08, y: 0.03 }], look.horn, { profile: STRIP, from: 20, wear: 0.5, crease: 0.006, openEnd: true, lip: 0.011 }), move(0, 0.085, 0.29, -0.85));
    for (const s of [1, -1]) f.add(spike(0.3, 0.085), move(s * 0.014, 0.28, 0.445, -1.05, s * 0.75, s * -0.3));
  }
}

/** Right mandible with its joint at the origin: out, forward and back in, two teeth on the inner edge. */
function foldMandible(f: Fold, look: BeetleLook) {
  const path: [number, number, number, number][] = [[-0.01, -0.04, 0.056, 0.052], [0.08, 0.08, 0.07, 0.064], [0.165, 0.21, 0.07, 0.06], [0.16, 0.34, 0.055, 0.048], [0.02, 0.52, 0.004, 0.006]];
  const rings = path.map(([x, z, w, h], i) => {
    const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
    const d = v(b[0] - a[0], 0, b[1] - a[1]).normalize();
    const at = (k: number, y: number): V3 => [x + d.z * k * w, y * h + 0.02 * Math.sin(i), z - d.x * k * w];
    return [at(1, -0.1), at(0.1, 1), at(-1, 0.1), at(-0.1, -1)];
  });
  f.loft(rings, look.horn, { crease: 0.006, wear: 0.5, tone: 0.2 });
  for (const [x, z, s] of [[0.105, 0.23, 1.15], [0.09, 0.355, 0.95]]) f.hull([[x + 0.03, 0.03, z - 0.035 * s], [x + 0.03, 0.03, z + 0.035 * s], [x + 0.03, -0.015, z], [x - 0.075 * s, 0.015, z + 0.03 * s]], look.horn, { crease: 0.004 });
}

/** Right wing case with its hinge at the origin. */
function foldCase(f: Fold, look: BeetleLook) {
  const g = look.gape ?? 0;
  const pts: V3[] = [
    [0.02 + g, 0.455, -0.07], [0.02 + g * 0.6, 0.48, -0.3], [0.02, 0.425, -0.54], [0.024, 0.3, -0.62],
    [0.16, 0.39, -0.04], [0.26, 0.25, -0.1], [0.29, 0.2, -0.3], [0.235, 0.19, -0.52], [0.11, 0.2, -0.65],
    [0.165, 0.425, -0.18], [0.16, 0.42, -0.42],
  ];
  f.sheet(
    pts.map(([x, y, z]): V3 => [x - HINGE[0], y - HINGE[1], z - HINGE[2]]),
    [[0, 4, 9], [4, 5, 9], [5, 6, 9], [6, 10, 9], [6, 7, 10], [7, 8, 10], [8, 3, 10], [3, 2, 10], [2, 1, 10], [1, 9, 10], [1, 0, 9]],
    look.shell,
    { t: 0.026, toward: [0.5, 1, -0.3], back: look.belly, ...plate(look) }
  );
}

function foldFeeler(f: Fold, look: BeetleLook) {
  f.tube([{ z: 0, w: 0.024, h: 0.024 }, { z: 0.09, w: 0.018, h: 0.018 }], look.feeler ?? look.leg, LIMB);
  f.hull([[0.014, 0, 0.08], [-0.014, 0, 0.08], [0.03, 0.004, 0.15], [-0.03, 0.004, 0.15], [0, 0.016, 0.13], [0, -0.012, 0.13], [0, 0.0, 0.175]], look.feeler ?? look.shell, { crease: 0.004, ...SOFT });
}

const foldFemur = (f: Fold, look: BeetleLook, len: number) =>
  f.tube([{ z: -0.05, w: 0.07, h: 0.08 }, { z: len * 0.4, w: 0.086, h: 0.1 }, { z: len - 0.02, w: 0.076, h: 0.084 }, { z: len + 0.035, w: 0.04, h: 0.045 }], look.leg, LIMB);

const foldTibia = (f: Fold, look: BeetleLook, len: number) =>
  f.tube([{ z: -0.015, w: 0.05, h: 0.055 }, { z: len * 0.3, w: 0.056, h: 0.06 }, { z: len + 0.005, w: 0.068, h: 0.07 }], look.leg, { ...LIMB, openEnd: true });

/** Ankle at the origin, two claws forward on the ground. */
function foldFoot(f: Fold, look: BeetleLook) {
  f.hull([[0.018, 0.014, -0.03], [-0.018, 0.014, -0.03], [0.02, -ANKLE + 0.002, -0.01], [-0.02, -ANKLE + 0.002, -0.01], [0.02, 0.0, 0.045], [-0.02, 0.0, 0.045], [0.02, -ANKLE + 0.002, 0.05], [-0.02, -ANKLE + 0.002, 0.05]], look.leg, { crease: 0.004, ...SOFT });
  for (const s of [1, -1]) f.hull([[s * 0.002, -0.006, 0.035], [s * 0.024, -0.008, 0.035], [s * 0.002, -ANKLE + 0.002, 0.035], [s * 0.026, -ANKLE + 0.002, 0.035], [s * 0.042, -ANKLE + 0.004, 0.125]], look.leg, { crease: 0.003, ...SOFT });
}

/** Rhinoceros beetle. Faces +Z, about 1.34 long. */
export function createBeetleMesh(look: BeetleLook = STANDARD): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const rig = new THREE.Group();
  const size = look.size ?? 1;
  group.add(bodyGroup);
  bodyGroup.add(rig);

  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold, look: BeetleLook) => void) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    joints.push({ bone, build: (f) => build(f, look) });
    return bone;
  };
  const body = joint(rig, foldBody);
  const head = joint(body, foldHead);
  head.position.set(0, 0.2, 0.33);
  const feelers = [1, -1].map((s) => {
    const bone = joint(head, foldFeeler);
    bone.position.set(s * 0.08, -0.01, 0.08);
    return { s, bone };
  });
  if (look.front === 'mandibles') head.scale.setScalar(1.2);
  const mandibles = look.front !== 'mandibles' ? [] : [1, -1].map((s) => {
    const bone = new THREE.Bone();
    head.add(bone);
    bone.position.set(s * 0.06, -0.015, 0.1);
    bone.scale.set(0.87 * s, 0.87, 0.87);
    return { s, bone };
  });
  const cases = [1, -1].map((s) => {
    const bone = joint(body, foldCase);
    bone.position.set(s * HINGE[0], HINGE[1], HINGE[2]);
    bone.scale.x = s;
    return { s, bone };
  });
  const legs = LEGS.flatMap((l) =>
    [1, -1].map((s) => ({
      ...l,
      s,
      offset: l.offset + (s > 0 ? 0 : 0.5), // tripod: front and rear of one side with the middle of the other
      femur: joint(rig, (f) => foldFemur(f, look, l.l1)),
      tibia: joint(rig, (f) => foldTibia(f, look, l.l2)),
      foot2: joint(rig, foldFoot),
    }))
  );

  for (const { bone } of mandibles) joints.push({ bone, build: (f) => foldMandible(f, look) });
  rig.scale.setScalar(size);

  const UP = v(0, 1, 0);
  group.userData.sheetColor = look.belly.color; // as dark as the shaded shell, so the crumpled ball is one paper
  group.userData.animate = (st: EnemyState) => {
    const open = smooth(Math.max(st.hurt ?? 0, st.air));
    const breathe = Math.sin(st.t * 2);
    body.position.set(0, 0.005 * breathe + 0.012 * Math.cos(st.phase * 2) * st.moving - 0.06 * st.crouch, 0);
    body.rotation.set(-0.03 * st.moving - 0.1 * open, 0.025 * Math.sin(st.phase) * st.moving, 0.03 * Math.sin(st.phase) * st.moving);
    head.rotation.x = 0.04 * Math.sin(st.t * 1.4) - 0.25 * st.tell + 0.3 * st.strike - 0.15 * open;
    for (const { s, bone } of feelers) {
      const w = Math.sin(st.t * 2.6 + s * 0.8);
      bone.rotation.set(-0.15 + 0.12 * w, s * (0.85 + 0.12 * w), 0);
    }
    // Wide open as the tell; through one strike they bite three times.
    const bite = Math.abs(Math.cos(st.strike * Math.PI * 3)) * (st.strike > 0 ? 1 : 0);
    const spread = 0.05 + 0.05 * Math.sin(st.t * 2.2) + 0.06 * Math.sin(st.phase * 2) * st.moving + lerp(0.42 * st.tell, 0.5 * bite - 0.28, st.strike > 0 ? 1 : 0);
    for (const { s, bone } of mandibles) bone.rotation.y = s * spread;
    for (const { s, bone } of cases) bone.rotation.set(0.34 * open, s * -0.42 * open, s * (0.12 * open + 0.02 * open * Math.sin(st.t * 50)));
    body.updateMatrix();
    for (const l of legs) {
      const g = gait(st.phase, l.offset, STRIDE * st.moving, 0.55, 0.09 * st.moving);
      const hip = v(l.hip.x * l.s, l.hip.y, l.hip.z).applyMatrix4(body.matrix);
      const ankle = v(l.foot.x * l.s, ANKLE + g.lift, l.foot.z + g.dz);
      const knee = bend(hip, ankle, l.l1, l.l2, v(l.s * 0.8, 0.8, 0));
      const out = v(ankle.x - hip.x, 0, ankle.z - hip.z).normalize();
      aim(l.femur, hip, knee, UP);
      aim(l.tibia, knee, ankle, out);
      aim(l.foot2, ankle, ankle.clone().add(out).add(v(0, -3 * g.lift, 0)), UP);
    }
  };
  group.userData.animate(ENEMY_REST);
  bodyGroup.add(fuse(`beetle/${look.key}`, group, joints));
  group.add(contactShadow(0, -0.08 * size, 0.5 * size, 0.68 * size, 0.95));
  addHpBar(group, 0.965 * size, false, 0.6 * size);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE * size });
  return group;
}
