import * as THREE from 'three';
import { contactShadow, Fold, fourSides, fuse, lerp, lightPool, move, ownGlow, part, smooth, SOFT, square, SHADED, TOWER_REST, SNOW } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';

const UNDER: Paint = { color: 0xc2b49c, cut: 0xfff6e6 };
/** Facets of the crystal from the top down, neighbours always differ; brightest around the light inside. */
const TEAL: Paint[] = [0x1a9bb5, 0x2fb2c6, 0x63cdd2, 0x1c9db4, 0x0f7f9a].map((color) => ({ color, mat: 2 }));

const RIM = 0.36;
const CRYSTAL_Y = 0.86;

/** Gold paper inside the base. It glows a little, or it would be brown in the shade of its box. */
function foldCore(f: Fold) {
  f.hull([...square(0.44, 0.01), ...square(0.27, RIM - 0.03)], { color: 0xf2ae36, mat: 2 }, { ...SOFT, tone: 0.2 });
}

/** Folded box of eight flaps with slits that show the gold paper inside. */
function foldBase(f: Fold) {
  const build = (paint: Paint, other: Paint) => {
    const side = new Fold({ crease: 0.007, wear: 0.5 });
    const at = (u: number, h: number, out = 0): V3 => {
      const r = lerp(0.49, 0.31, h) + out;
      return [u * r, h * RIM, r];
    };
    side.sheet([at(-0.8, 0), at(0.8, 0), at(0.2, 0.74, 0.004), at(0, 0.42, 0.034), at(-0.2, 0.74, 0.004)], [[0, 1, 3], [1, 2, 3], [2, 4, 3], [4, 0, 3]], other, { t: 0.02, toward: [0, 0.2, 1] });
    for (const s of [1, -1]) {
      side.sheet([at(s, 0, 0.012), at(s, 1, 0.012), at(s * 0.05, 1, 0.012), at(s * 0.34, 0.55, 0.036), at(s * 0.86, 0, 0.012)], [[0, 1, 3], [1, 2, 3], [0, 3, 4]], paint, { t: 0.022, toward: [0, 0.2, 1], back: UNDER });
      side.sheet([at(s, 1, 0.012), at(s * 0.05, 1, 0.012), [s * 0.09, RIM - 0.035, 0.12]], [[0, 1, 2]], other, { t: 0.016, toward: [0, 1, 0] });
    }
    return side;
  };
  fourSides(f, build(SNOW, SHADED), build(SHADED, SNOW));
}

/** Cut-paper petal in the XY plane, hinge at the origin: a frame with struts, the windows are real holes. */
function foldPetal(f: Fold, k: number) {
  const outer: [number, number][] = [[-0.1, 0], [0.1, 0], [0.18, 0.2], [0, 0.56], [-0.18, 0.2]];
  const inner: [number, number][] = [[-0.07, 0.034], [0.07, 0.034], [0.138, 0.197], [0, 0.475], [-0.138, 0.197]];
  const cup = ([x, y]: [number, number]): V3 => [x, y, 0.5 * Math.abs(x) * (0.2 + y) - 0.02 * Math.sin(y * 5)];
  const opts = { t: 0.018, toward: [0, 0, -1], back: SHADED, crease: 0.004, tone: 0.12 } as const;
  f.sheet([...outer, ...inner].map(cup), [0, 1, 2, 3, 4].map((i) => [i, (i + 1) % 5, 5 + ((i + 1) % 5), 5 + i]), k % 2 ? SHADED : SNOW, opts);
  const strut = (a: [number, number], b: [number, number], w: number) => {
    const n = [-(b[1] - a[1]), b[0] - a[0]].map((x) => (x * w) / Math.hypot(b[0] - a[0], b[1] - a[1]));
    f.sheet([cup([a[0] + n[0], a[1] + n[1]]), cup([a[0] - n[0], a[1] - n[1]]), cup([b[0] - n[0], b[1] - n[1]]), cup([b[0] + n[0], b[1] + n[1]])], [[0, 1, 2, 3]], SHADED, { ...opts, t: 0.012 });
  };
  strut([0, 0.03], [0, 0.49], 0.011);
  for (const s of [1, -1]) {
    strut([0, 0.04], [s * 0.145, 0.2], 0.011);
    strut([0, 0.28], [s * 0.145, 0.2], 0.01);
  }
}

/** Octagonal collar on four legs; it holds the crystal and turns with it. */
function foldCollar(f: Fold) {
  const ring = (r: number, y: number): V3[] => [...Array(8).keys()].map((i) => [Math.cos(((i + 0.5) * Math.PI) / 4) * r, y, Math.sin(((i + 0.5) * Math.PI) / 4) * r]);
  f.sheet([...ring(0.285, 0.68), ...ring(0.31, 0.775)], [...Array(8).keys()].map((i) => [i, 8 + i, 8 + ((i + 1) % 8), (i + 1) % 8]), SNOW, { t: 0.024, back: SHADED, crease: 0.006 });
  const leg = new Fold().sheet([[-0.05, 0.3, 0.2], [0.05, 0.3, 0.2], [0.038, 0.71, 0.262], [-0.038, 0.71, 0.262], [0, 0.5, 0.215]], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], SHADED, { t: 0.018, toward: [0, 0, 1], crease: 0.005 });
  for (let k = 0; k < 4; k++) f.add(leg, move(0, 0, 0, 0, (k * Math.PI) / 2));
}

/** Hexagonal crystal standing on its point, centre at the origin. */
function foldCrystal(f: Fold) {
  const ring = (r: number, y: number) => [...Array(6).keys()].map((i): V3 => [Math.cos((i * Math.PI) / 3) * r, y, Math.sin((i * Math.PI) / 3) * r]);
  f.hull([[0, 0.46, 0], ...ring(0.17, 0.22), ...ring(0.172, -0.2), [0, -0.43, 0]], TEAL[0], {
    crease: 0.006, wear: 0.8, tone: 0.1,
    pick: (n, c) => TEAL[(Math.round((Math.atan2(c.z, c.x) * 3) / Math.PI - 0.5) & 1) + (n.y > 0.3 ? 0 : n.y < -0.3 ? 3 : 1)],
  });
}

/** Laser prism: teal crystal in a white collar, ringed by eight cut-paper petals. The base stands still. */
export function createPrismMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  group.add(head);
  const joints: Joint[] = [];
  const joint = (parent: THREE.Object3D, build: (f: Fold) => void) => {
    const bone = new THREE.Bone();
    parent.add(bone);
    joints.push({ bone, build });
    return bone;
  };
  joint(group, foldBase);
  const collar = joint(head, foldCollar);
  const petals = [...Array(8).keys()].map((k) => {
    const pivot = new THREE.Group();
    const a = (k * Math.PI) / 4;
    const r = k % 2 ? 0.4 : 0.315;
    pivot.position.set(Math.sin(a) * r, RIM - 0.01, Math.cos(a) * r);
    pivot.rotation.y = a;
    pivot.scale.setScalar(k % 2 ? 1.12 : 0.9);
    group.add(pivot);
    return joint(pivot, (f) => foldPetal(f, k));
  });
  const core = part('prism/core', foldCore);
  ownGlow(core).value = 0.5;
  const crystal = part('prism/crystal', foldCrystal);
  const glow = ownGlow(crystal);
  head.add(crystal);
  const pool = lightPool(0x35c3d6, 1);

  Object.assign(group.userData, { head, muzzleY: 0.94, sheetColor: SNOW.color });
  group.userData.animate = (s: TowerState) => {
    const charge = smooth(s.charge);
    const flash = s.fire * s.fire;
    crystal.position.y = CRYSTAL_Y + 0.012 * Math.sin(s.t * 1.7) + 0.05 * charge - 0.05 * flash;
    crystal.rotation.y = s.t * 0.35;
    crystal.scale.setScalar(1 + 0.05 * flash);
    glow.value = 0.42 + 0.04 * Math.sin(s.t * 2.3) + 0.75 * charge + 1.1 * flash;
    pool.material.opacity = Math.min(1, 0.12 + 0.6 * charge + 0.8 * flash);
    pool.scale.setScalar(0.95 + 0.25 * charge + 0.35 * flash);
    collar.position.y = 0.02 * charge - 0.03 * flash;
    // The petals close in while the light gathers and are thrown open by the beam.
    petals.forEach((p, k) => (p.rotation.x = 0.5 + 0.02 * Math.sin(s.t * 1.4 + k) - 0.16 * charge + 0.45 * flash));
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('prism', group, joints, 0.5));
  crystal.geometry.userData.occluded = core.geometry.userData.occluded = true; // the light inside is not darkened by its cage
  group.add(core, contactShadow(0, 0, 0.78, 0.78, 0.9), pool);
  return group;
}
