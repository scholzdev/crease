import * as THREE from 'three';
import { contactShadow, Fold, fuse, GOLD, lightPool, ownGlow, smooth, SNOW, TERRACOTTA, TERRACOTTA_DEEP } from './kit.ts';
import type { Joint, Paint, V3 } from './kit.ts';

/** hurt runs 1 to 0 after a lost life, glow is 0..1. */
export type LotusState = { t: number; hurt: number; glow: number };
export const LOTUS_REST: LotusState = { t: 0, hurt: 0, glow: 0 };

// The petals use the glowing paper; at glow 0 it looks like plain paper.
const lit = (paint: Paint, color = paint.color): Paint => ({ ...paint, color, mat: 2 });
type Ring = { light: Paint; deep: Paint; turn: number; r: number; y: number; length: number; width: number; lean: number };
const RINGS: Ring[] = [
  { light: lit(TERRACOTTA), deep: lit(TERRACOTTA_DEEP), turn: 0, r: 0.15, y: 0.045, length: 0.49, width: 0.165, lean: 1.3 },
  { light: lit(TERRACOTTA, 0xee8a6e), deep: lit(TERRACOTTA_DEEP, 0xd96a50), turn: 0.5, r: 0.14, y: 0.07, length: 0.42, width: 0.14, lean: 0.92 },
  { light: lit(SNOW), deep: lit(SNOW, 0xf3e4cc), turn: 0, r: 0.125, y: 0.08, length: 0.35, width: 0.11, lean: 0.78 },
  { light: lit(TERRACOTTA, 0xf29c80), deep: lit(TERRACOTTA_DEEP, 0xe07a5e), turn: 0.5, r: 0.115, y: 0.08, length: 0.28, width: 0.095, lean: 0.5 },
];

/** Petal standing along +Y, outside towards +Z, folded down the middle. */
const foldPetal = ({ light, deep, length: l, width: w }: Ring) => (f: Fold) => {
  for (const s of [1, -1]) {
    f.sheet(
      [[0, 0, 0.02], [s * 0.45 * w, 0, 0], [s * w, 0.52 * l, -0.045], [s * 0.62 * w, 0.82 * l, -0.035], [0, l, -0.01], [0, 0.5 * l, 0.035]],
      [[0, 1, 2, 5], [5, 2, 3], [5, 3, 4]],
      s > 0 ? light : deep,
      { t: 0.016, toward: [0, 0, 1], crease: 0.006, from: 8, back: s > 0 ? deep : light }
    );
  }
};

function foldBud(f: Fold) {
  const ring = (n: number, r: number, y: number, turn: number): V3[] => [...Array(n).keys()].map((i) => [Math.sin(((i + turn) * 2 * Math.PI) / n) * r, y, Math.cos(((i + turn) * 2 * Math.PI) / n) * r]);
  f.hull([...ring(8, 0.17, 0.005, 0), ...ring(8, 0.13, 0.08, 0)], TERRACOTTA_DEEP, { crease: 0.005 });
  f.hull([...ring(8, 0.085, 0.06, 0.5), ...ring(8, 0.155, 0.22, 0), ...ring(8, 0.13, 0.33, 0.5), [0, 0.47, 0]], { ...GOLD, color: 0xf7b443 }, { crease: 0.007 });
}

/** Goal of the road: terracotta lotus with a gold bud. It claps shut when a life is lost. */
export function createLotusMesh(): THREE.Group {
  const group = new THREE.Group();
  const bud = new THREE.Bone();
  group.add(bud);
  const joints: Joint[] = [{ bone: bud, build: foldBud }];
  const petals = RINGS.flatMap((ring, k) =>
    [...Array(8).keys()].map((i) => {
      const pivot = new THREE.Group();
      const a = ((i + ring.turn) * Math.PI) / 4;
      pivot.position.set(Math.sin(a) * ring.r, ring.y, Math.cos(a) * ring.r);
      pivot.rotation.y = a;
      const bone = new THREE.Bone();
      pivot.add(bone);
      group.add(pivot);
      joints.push({ bone, build: foldPetal(ring) });
      return { bone, lean: ring.lean, k, i };
    })
  );
  const animate = (s: LotusState) => {
    const since = 1 - s.hurt;
    const shut = s.hurt > 0 ? Math.min(1, 0.3 + since / 0.12) * (1 - smooth((since - 0.35) / 0.65)) : 0;
    const shiver = s.hurt * s.hurt * 0.07;
    for (const { bone, lean, k, i } of petals) {
      const sway = 0.018 * Math.sin(s.t * 1.3 + i * 0.8 + k);
      bone.rotation.x = lean * (1 - 0.72 * shut) + sway - 0.07 * s.glow * (1 - k / 4) + shiver * Math.sin(s.t * 45 + i * 2.4);
    }
    shadow.scale.copy(open).multiplyScalar(1 - 0.4 * shut);
    const breath = 0.9 + 0.1 * Math.sin(s.t * 2.2);
    glow.value = 0.95 * s.glow * breath * (1 - 0.9 * shut);
    pool.material.opacity = 0.75 * s.glow * breath * (1 - 0.9 * shut);
  };
  const shadow = contactShadow(0, 0, 0.72, 0.72, 0.8);
  const open = shadow.scale.clone();
  const pool = lightPool(0xffa65c, 1.15);
  let glow = { value: 0 };
  animate(LOTUS_REST);
  const mesh = fuse('lotus', group, joints, 0.6);
  glow = ownGlow(mesh);
  group.add(mesh, shadow, pool);
  group.userData.animate = animate;
  return group;
}
