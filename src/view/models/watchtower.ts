import * as THREE from 'three';
import { bakeOcclusion, contactShadow, Fold, fourSides, GOLD, part, square, TOWER_REST } from './kit.ts';
import type { Paint, TowerState, V3 } from './kit.ts';

const WHITE: Paint = { color: 0xfff8ec, cut: 0xffffff, gain: 1.4 };
/** The sides left and right of a corner never get the same white, or the pagoda melts into the cream board. */
const SHADED: Paint = { color: 0xf6e7cf, cut: 0xfff6e6, gain: 1.16 };
const UNDER: Paint = { color: 0xa08d74, cut: 0xc9b99f };
const PANEL: Paint = { color: 0xe0cba6 };
/** Foil on the eaves. */
const FOIL: Paint = { ...GOLD, color: 0xffc94a, gain: 1.15 };
const DOOR: Paint = { color: 0x8a6f50 };

/** y: eave height, r: half width at the eave, i: half width where the roof meets the next storey, rise: roof height. */
const ROOFS = [
  { y: 0.33, r: 0.64, i: 0.42, rise: 0.11, flare: 0.07 },
  { y: 0.67, r: 0.475, i: 0.32, rise: 0.1, flare: 0.06 },
  { y: 0.97, r: 0.365, i: 0.035, rise: 0.28, flare: 0.045 },
];
const STOREYS = [
  { y: 0, top: 0.4, w: 0.5 },
  { y: 0.42, top: 0.705, w: 0.385 },
  { y: 0.75, top: 1.015, w: 0.285 },
];
const APEX = 1.24;

function foldStorey(f: Fold, { y, top, w }: (typeof STOREYS)[number], ground: boolean) {
  f.hull([...square(w - 0.05, y), ...square(w - 0.05, top)], PANEL, { crease: 0.004 });
  const build = (paint: Paint, step = 0) => {
    const side = new Fold({ crease: 0.006, wear: 0.5 });
    const post = (x: number, half: number) =>
      side.hull([[x - half, y, w - 0.06], [x + half, y, w - 0.06], [x - half, y, w], [x + half, y, w], [x - half, top, w - 0.06], [x + half, top, w - 0.06], [x - half, top, w], [x + half, top, w]], paint);
    const door = w * 0.28;
    side.sheet([[-door, y, w - 0.044], [door, y, w - 0.044], [door, top, w - 0.044], [-door, top, w - 0.044]], [[0, 1, 2, 3]], DOOR, { t: 0.008, toward: [0, 0, 1] });
    post(-door - 0.025, 0.03);
    post(door + 0.025, 0.03);
    // Parapet above a roof, a folded sill on the ground.
    const h = (ground ? 0.035 : 0.045) + step;
    const out = ground ? 0.045 : 0.02;
    const bar = (x0: number, x1: number) =>
      side.hull([[x0, y, w - 0.03], [x1, y, w - 0.03], [x0, y, w + out], [x1, y, w + out], [x0, y + h, w + out * 0.6], [x1, y + h, w + out * 0.6], [x0, y + h, w - 0.03], [x1, y + h, w - 0.03]], paint);
    if (ground) {
      bar(-w - out, -door);
      bar(door, w + out);
    } else bar(-w - out, w + out);
    return side;
  };
  fourSides(f, build(WHITE), build(SHADED, 0.004)); // the step keeps crossing rails from z-fighting
  for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const c = (k: number, yy: number): V3[] => [[x * w, yy, z * w], [x * (w - k), yy, z * w], [x * w, yy, z * (w - k)], [x * (w - k), yy, z * (w - k)]];
    f.hull([...c(0.075, y), ...c(0.075, top)], WHITE, { crease: 0.008, wear: 0.6 });
  }
}

function foldRoof(f: Fold, { y, r, i, rise, flare }: (typeof ROOFS)[number]) {
  const top = y + rise;
  const tip: V3 = [r * 1.06, y + flare, r * 1.06];
  const dip: V3 = [r * 0.6, y, r];
  const mid: V3 = [0, y + 0.025, r * 0.985];
  const build = (paint: Paint) => {
    const side = new Fold({ crease: 0.007, wear: 0.55 });
    const m = (p: V3): V3 => [-p[0], p[1], p[2]];
    const hip: V3 = [(r + i) * 0.5, y + rise * 0.46, (r + i) * 0.5];
    const belly: V3 = [0, y + rise * 0.4, (r + i) * 0.5];
    side.sheet(
      [tip, dip, mid, m(dip), m(tip), hip, m(hip), belly, [i, top, i], [-i, top, i]],
      [[0, 5, 1], [1, 5, 7, 2], [2, 7, 6, 3], [3, 6, 4], [5, 8, 7], [7, 8, 9], [7, 9, 6]],
      paint,
      { t: 0.026, toward: [0, 1, 0.4], back: UNDER }
    );
    // Gold foil wrapped around the eave, leaning out so that it faces the key light.
    const low = (p: V3): V3 => [p[0] + Math.sign(p[0]) * 0.016, p[1] - 0.03, p[2] + 0.016];
    const high = (p: V3): V3 => [p[0] * 1.004, p[1] + 0.004, p[2] * 1.004];
    const edge = [m(tip), m(dip), mid, dip, tip];
    side.sheet([...edge.map(low), ...edge.map(high)], [[0, 1, 6, 5], [1, 2, 7, 6], [2, 3, 8, 7], [3, 4, 9, 8]], FOIL, { t: 0.016, toward: [0, 0, 1] });
    return side;
  };
  fourSides(f, build(WHITE), build(SHADED));
  f.hull([...square(r * 0.8, y + 0.03), ...square(i * 0.9, top - 0.03)], UNDER, { crease: 0.004 }); // closes the roof from below
}

function foldFinial(f: Fold) {
  f.hull([...square(0.075, 0), ...square(0.05, 0.035)], FOIL, { crease: 0.006 });
  f.hull([...square(0.022, 0.03), ...square(0.05, 0.08), [0, 0.155, 0]], WHITE, { crease: 0.006 });
}

/** Gold crown of a level 3 tower or a tower on gold leaf. */
function foldCrown(f: Fold) {
  f.hull([...square(0.2, -0.135), ...square(0.205, -0.115), ...square(0.06, 0.012)], GOLD, { crease: 0.007 });
  f.hull([...square(0.05, 0.005), ...square(0.085, 0.08), [0, 0.22, 0]], GOLD, { crease: 0.007 });
}

/** White stepped pagoda with gold eaves. The building stands still, only the finial turns with the aim. */
export function createWatchtowerMesh(): THREE.Group {
  const group = new THREE.Group();
  group.add(part('watchtower/storeys', (f) => STOREYS.forEach((s, i) => foldStorey(f, s, i === 0))));
  const roofs = ROOFS.map((r, i) => {
    const roof = part(`watchtower/roof-${i}`, (f) => foldRoof(f, r));
    group.add(roof);
    return roof;
  });
  const head = new THREE.Group();
  head.position.y = APEX;
  head.add(part('watchtower/finial', foldFinial));
  roofs[2].add(head);
  bakeOcclusion(group, 0.6);
  const pagodaCrown = part('watchtower/crown', foldCrown);
  pagodaCrown.visible = false;
  pagodaCrown.position.y = APEX;
  roofs[2].add(pagodaCrown); // not on the head: turned, it would cut through the square roof
  group.add(contactShadow(0, 0, 0.86, 0.86, 0.9));

  Object.assign(group.userData, { head, pagodaCrown, muzzleY: 1.18, sheetColor: WHITE.color });
  group.userData.animate = (s: TowerState) => {
    // The roofs settle while the tower draws, then the shot runs up through them.
    roofs.forEach((roof, i) => {
      const wave = THREE.MathUtils.clamp((1 - s.fire) * 1.7 - i * 0.28, 0, 1);
      const lift = s.fire > 0 ? Math.sin(wave * Math.PI) * (0.045 + 0.015 * i) : 0;
      roof.position.y = lift - 0.008 * s.charge + 0.002 * Math.sin(s.t * 1.6 - i * 0.7);
    });
  };
  group.userData.animate(TOWER_REST);
  return group;
}
