import * as THREE from 'three';
import { addHpBar, bakeOcclusion, contactShadow, CREAM, ENEMY_REST, Fold, GOLD, INK, lerp, move, OCHRE, part, SLATE, smooth, v } from './kit.ts';
import type { EnemyState, Paint, V3 } from './kit.ts';

const STRIDE = 0.34;
const STRIP_A: Paint = { ...OCHRE, color: 0xcf8426 };
const STRIP_B: Paint = { ...CREAM, color: 0xffe9cc };
const BODY: Paint = { ...SLATE, color: 0x5b7c96 };
const SOLE: Paint = { color: 0x9fb6c4, cut: 0xe2edf3 };

/** Spiral of pleated strips: every pleat starts wide, narrows, and disappears into the next one. */
function foldShell(f: Fold) {
  const PLEATS = 26;
  const SIDES = 7;
  const TURN = (Math.PI * 2) / 11;
  const ring = (k: number, swell: number): THREE.Vector3[] => {
    const shrink = Math.pow(0.923, k);
    const a = -0.55 + k * TURN; // starts at the mouth, low in front
    const mid = 0.232 * shrink;
    const r = 0.125 * shrink * swell;
    const center = v(0, Math.sin(a) * mid, Math.cos(a) * mid);
    const out = v(0, Math.sin(a), Math.cos(a));
    return [...Array(SIDES).keys()].map((i) => {
      const b = (i / SIDES) * Math.PI * 2;
      return center.clone().addScaledVector(out, Math.cos(b) * r * (i === 0 ? 1.16 : 1)).add(v(Math.sin(b) * r * 1.12, 0, 0));
    });
  };
  for (let k = 0; k < PLEATS; k++) {
    const paint = k % 2 ? STRIP_B : STRIP_A;
    f.loft([ring(k - 0.08, 0.72), ring(k, 1.1), ring(k + 0.16, 1.14), ring(k + 1.06, 0.9)], paint, {
      pick: (_, gap) => (gap === 0 ? { color: paint.cut! } : undefined),
      crease: 0.006,
    });
  }
  f.hull([[0.05, 0, 0.05], [-0.05, 0, 0.05], [0.05, 0, -0.05], [-0.05, 0, -0.05], [0.07, 0, 0], [-0.07, 0, 0], [0, 0.05, 0], [0, -0.05, 0]], GOLD, { crease: 0.006 });
}

/** Slug body along Z with a pleated skirt; the neck rises in front. */
function foldSlug(f: Fold) {
  const ring = (z: number, y: number, w: number, h: number, pitch = 0): V3[] =>
    ([[1, 0], [0.62, 0.72], [0, 1], [-0.62, 0.72], [-1, 0], [-0.6, -0.2], [0.6, -0.2]] as const).map(([x, u]): V3 => [x * w, y + u * h * Math.cos(pitch), z - u * h * Math.sin(pitch)]);
  f.loft(
    [ring(-0.6, 0.02, 0.012, 0.015), ring(-0.44, 0.045, 0.085, 0.09), ring(-0.22, 0.06, 0.15, 0.17), ring(0.02, 0.07, 0.175, 0.2), ring(0.19, 0.09, 0.155, 0.19, 0.3), ring(0.31, 0.18, 0.125, 0.17, 0.75), ring(0.39, 0.31, 0.11, 0.14, 0.95), ring(0.44, 0.4, 0.095, 0.11, 1.2)],
    BODY
  );
  for (const s of [1, -1]) {
    const pts: V3[] = [];
    const faces: number[][] = [];
    const n = 11;
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      const z = lerp(-0.62, 0.36, k);
      const w = 0.02 + 0.2 * Math.sin(Math.PI * Math.pow(k, 0.8)) + 0.05 * k * k;
      const up = i % 2 ? 0.035 : 0;
      pts.push([s * w * 0.3, 0.05 + up * 0.3, z], [s * (w + 0.03), 0.012 + up, z + (i % 2 ? 0.01 : -0.01)]);
      if (i) faces.push([i * 2 - 2, i * 2 - 1, i * 2], [i * 2 - 1, i * 2 + 1, i * 2]);
    }
    f.sheet(pts, faces, SOLE, { t: 0.018, toward: [0, 1, 0] });
  }
}

/** Face block, lip folds and two short feelers. The eye stalks are separate parts. */
function foldFace(f: Fold) {
  f.hull([[0.085, -0.06, -0.06], [-0.085, -0.06, -0.06], [0.1, 0.03, 0.0], [-0.1, 0.03, 0.0], [0.06, 0.1, -0.02], [-0.06, 0.1, -0.02], [0.065, 0.045, 0.11], [-0.065, 0.045, 0.11], [0.05, -0.05, 0.11], [-0.05, -0.05, 0.11], [0, 0.0, 0.145], [0, -0.1, 0.03]], BODY);
  f.sheet([[-0.06, -0.035, 0.13], [0.06, -0.035, 0.13], [0, -0.015, 0.165], [0.04, -0.1, 0.1], [-0.04, -0.1, 0.1]], [[0, 4, 2], [4, 3, 2], [3, 1, 2]], SOLE, { t: 0.016, toward: [0, 0, 1] });
  for (const s of [1, -1]) f.add(new Fold({ crease: 0.004 }).tube([{ z: 0, w: 0.034, h: 0.034 }, { z: 0.1, w: 0.016, h: 0.016 }], SOLE, { profile: [[1, 0], [0, 1], [-1, 0], [0, -1]] }), move(s * 0.045, 0.0, 0.12, 0.25, s * 0.55));
}

function foldStalk(f: Fold) {
  f.tube([{ z: -0.02, w: 0.062, h: 0.062 }, { z: 0.1, w: 0.05, h: 0.05 }, { z: 0.22, w: 0.042, h: 0.042 }, { z: 0.29, w: 0.055, h: 0.055 }], BODY, { twist: true, crease: 0.006 });
  f.hull([[0.045, 0, 0.32], [-0.045, 0, 0.32], [0, 0.045, 0.32], [0, -0.045, 0.32], [0.028, 0.028, 0.365], [-0.028, 0.028, 0.365], [0.028, -0.028, 0.365], [-0.028, -0.028, 0.365], [0, 0, 0.275]], INK, { crease: 0.005 });
}

/** Katatsumuri. Faces +Z, about 1.1 long. `crouch` pulls it into the shell. */
export function createSnailMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const rig = new THREE.Group();
  group.add(bodyGroup);
  bodyGroup.add(rig);
  const slug = part('snail/slug', foldSlug);
  const shell = new THREE.Group();
  const spiral = part('snail/shell', foldShell);
  spiral.scale.setScalar(1.22);
  shell.add(spiral);
  const face = new THREE.Group();
  face.add(part('snail/face', foldFace));
  face.scale.setScalar(1.22);
  const stalks = [1, -1].map((s) => {
    const m = part('snail/stalk', foldStalk);
    m.position.set(s * 0.05, 0.07, 0.02);
    face.add(m);
    return m;
  });
  rig.add(slug, shell, face);

  group.userData.animate = (st: EnemyState) => {
    const hide = smooth(st.crouch);
    // One wave per cycle: the foot stretches forward, then draws the shell after it.
    const wave = Math.sin(st.phase) * st.moving;
    const idle = Math.sin(st.t * 1.3);
    const len = 1 + 0.05 * wave + 0.006 * idle - 0.22 * hide;
    slug.scale.set(1 - 0.03 * wave, 1 - 0.04 * wave - 0.2 * hide, len);
    shell.position.set(0.03, 0.47 + 0.012 * Math.cos(st.phase) * st.moving + 0.004 * idle - 0.09 * hide, -0.1 - 0.03 * wave);
    shell.rotation.set(-0.1 - 0.05 * wave, 0.12, 0.42 + 0.02 * idle + 0.03 * wave);
    face.position.set(0, lerp(0.45 + 0.012 * idle, 0.2, hide), 0.47 * len - 0.12 * hide);
    face.rotation.x = 0.08 + 0.06 * Math.sin(st.t * 1.1) + 0.25 * hide;
    stalks.forEach((m, i) => {
      const s = i ? -1 : 1;
      const w = Math.sin(st.t * 1.9 + i * 1.7);
      m.rotation.set(-1.38 + 0.1 * w + 0.1 * wave, s * (0.34 + 0.06 * w), 0);
      m.scale.set(1, 1, 1 - 0.72 * hide);
    });
  };
  group.userData.animate(ENEMY_REST);
  bakeOcclusion(group);
  group.add(contactShadow(0, -0.1, 0.34, 0.66, 0.8));
  addHpBar(group, 1.05);
  Object.assign(group.userData, { bodyGroup, stride: STRIDE });
  return group;
}
