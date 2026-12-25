import * as THREE from 'three';
import { contactShadow, Fold, GOLD, lerp, part, SNOW } from './kit.ts';
import type { Paint, V3 } from './kit.ts';

const NAVY: Paint = { color: 0x4a5782, cut: 0x8f9cc0 };
const NAVY_DEEP: Paint = { color: 0x36406a, cut: 0x7d8ab0 };
const ROOF: Paint = { color: 0x5d6b9a, cut: 0xa3afd0 };
const GOLD_DEEP: Paint = { ...GOLD, color: 0xc98a1e };
const REACH = 0.775;

/** How far the roof has risen at x; it sweeps up at both ends. */
const sweep = (x: number) => 0.13 * Math.abs(x / REACH) ** 2.2;

/** Beam along X with a constant cross-section [y, z] that follows the sweep of the roof. */
function beam(f: Fold, reach: number, flare: number, section: [number, number][], paint: Paint, pick?: (side: number) => Paint | undefined) {
  const cuts = [-1, -0.62, -0.24, 0.24, 0.62, 1];
  f.loft(cuts.map((k) => section.map(([y, z]): V3 => [k * (reach + flare * y), y + 0.98 + sweep(k * reach), z])), paint, { crease: 0.008, tone: 0.06, from: 16, pick });
}

const ring = (n: number, r: number, x: number, y: number): V3[] => [...Array(n).keys()].map((i) => [x + Math.cos(((i + 0.5) * 2 * Math.PI) / n) * r, y, Math.sin(((i + 0.5) * 2 * Math.PI) / n) * r]);

function foldTorii(f: Fold) {
  for (const s of [1, -1]) {
    const foot = s * 0.46;
    const top = s * 0.385;
    const box = (r: number, y: number): V3[] => [[foot - r, y, -r], [foot + r, y, -r], [foot + r, y, r], [foot - r, y, r]];
    f.hull([...box(0.125, 0), ...box(0.125, 0.06), ...box(0.09, 0.1)], NAVY_DEEP, { crease: 0.008 });
    f.loft([ring(8, 0.088, foot, 0.08), ring(8, 0.084, lerp(foot, top, 0.14), 0.2)], NAVY_DEEP, { crease: 0.006 });
    f.loft([ring(8, 0.07, lerp(foot, top, 0.1), 0.16), ring(8, 0.058, top, 0.97)], NAVY, { crease: 0.007, tone: 0.2, pick: (side) => (side % 2 ? ROOF : NAVY) });
    // Wedges that lock the tie beam into the pillar.
    for (const k of [1, -1]) f.hull([[top + s * 0.005 + k * 0.05, 0.84, 0.045], [top + s * 0.005 + k * 0.05, 0.84, -0.045], [top + k * 0.15, 0.845, 0.035], [top + k * 0.15, 0.845, -0.035], [top + k * 0.05, 0.895, 0.04], [top + k * 0.05, 0.895, -0.04]], NAVY_DEEP, { crease: 0.005 });
  }
  const end = (x: number): V3[] => [[x, 0.74, 0.042], [x, 0.74, -0.042], [x, 0.845, -0.05], [x, 0.845, 0.05]];
  f.loft([end(-0.66), end(0.66)], NAVY, { crease: 0.008, pick: (side) => (side === 2 ? ROOF : NAVY) });

  beam(f, 0.67, 0.4, [[-0.03, 0.075], [-0.03, -0.075], [0.045, -0.085], [0.045, 0.085]], NAVY_DEEP);
  beam(f, 0.742, 0.3, [[0.04, 0.15], [0.04, -0.15], [0.064, -0.172], [0.064, 0.172]], SNOW);
  beam(f, 0.735, 0.3, [[0.062, 0.16], [0.062, -0.16], [0.115, -0.16], [0.155, 0], [0.115, 0.16]], NAVY, (side) => (side === 2 || side === 3 ? ROOF : NAVY));

  // Gold plaque, folded over the tie beam on both sides.
  for (const s of [1, -1]) {
    const z = s * 0.075;
    f.sheet([[-0.115, 0.97, z], [0.115, 0.97, z], [0.115, 0.73, z * 1.2], [0, 0.66, z * 1.35], [-0.115, 0.73, z * 1.2], [0, 0.83, z * 1.6]], [[0, 1, 5], [1, 2, 5], [4, 0, 5]], GOLD, { t: 0.02, toward: [0, 0, s], crease: 0.007 });
    f.sheet([[0.115, 0.73, z * 1.2], [0, 0.66, z * 1.35], [-0.115, 0.73, z * 1.2], [0, 0.83, z * 1.6]], [[0, 1, 3], [1, 2, 3]], GOLD_DEEP, { t: 0.02, toward: [0, 0, s], crease: 0.007 });
  }
}

/** Start of the road: navy torii with a white paper edge and a gold plaque. The road runs through it along Z. */
export function createToriiMesh(): THREE.Group {
  const group = new THREE.Group();
  group.add(part('torii', foldTorii));
  for (const s of [1, -1]) group.add(contactShadow(s * 0.46, 0, 0.24, 0.24, 0.9));
  return group;
}
