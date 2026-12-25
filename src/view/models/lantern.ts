import * as THREE from 'three';
import { bakeOcclusion, contactShadow, Fold, fourSides, GOLD, IVORY, lerp, move, NAVY, NAVY_DEEP, NAVY_GOLD, part, setGlow, square, TOWER_REST, VERMILION } from './kit.ts';
import type { Paint, TowerState, V3 } from './kit.ts';

const BOTTOM = 0.26;
const TOP = 1.06;
const half = (y: number) => lerp(0.4, 0.46, (y - BOTTOM) / (TOP - BOTTOM)); // the box widens upwards

/** Folded bar between two points on the outside of the box, keel outwards. */
function bar(f: Fold, a: V3, b: V3, w: number, d: number, paint: Paint) {
  const along = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const out = new THREE.Vector3(0, 0, 1);
  const side = out.clone().cross(along).normalize().multiplyScalar(w / 2);
  const ring = (p: V3): V3[] => [[p[0] + side.x, p[1] + side.y, p[2]], [p[0] + side.x * 0.45, p[1] + side.y * 0.45, p[2] + d], [p[0] - side.x * 0.45, p[1] - side.y * 0.45, p[2] + d], [p[0] - side.x, p[1] - side.y, p[2]]];
  f.hull([...ring(a), ...ring(b)], paint, { crease: 0.007 });
}

function foldFrame(f: Fold) {
  const side = new Fold();
  side.sheet(
    [[-0.5, 0.0, 0.5], [0.5, 0, 0.5], [-0.2, 0.07, 0.5], [0.2, 0.07, 0.5], [0, 0.1, 0.53], [-0.44, 0.17, 0.44], [0.44, 0.17, 0.44], [0, 0.17, 0.47]],
    [[0, 2, 5], [2, 4, 7, 5], [4, 3, 6, 7], [3, 1, 6]],
    NAVY_GOLD,
    { t: 0.03, toward: [0, 0.2, 1] }
  );
  side.hull([[-0.45, 0.16, 0.45], [0.45, 0.16, 0.45], [0, 0.16, 0.485], [0.43, 0.24, 0.43], [-0.43, 0.24, 0.43], [0, 0.165, 0], [0, 0.24, 0]], NAVY);
  const y0 = BOTTOM;
  const y1 = TOP;
  bar(side, [-half(y0) - 0.02, y0, half(y0) - 0.015], [half(y0) + 0.02, y0, half(y0) - 0.015], 0.085, 0.055, NAVY);
  bar(side, [-half(y1) - 0.02, y1, half(y1) - 0.015], [half(y1) + 0.02, y1, half(y1) - 0.015], 0.085, 0.055, NAVY);
  for (const x of [-0.2, 0.2]) bar(side, [x * 0.92, y0, half(y0) + 0.004], [x * 1.06, y1, half(y1) + 0.004], 0.03, 0.02, NAVY_DEEP);
  for (const k of [0.27, 0.73]) {
    const y = lerp(y0, y1, k);
    bar(side, [-half(y), y, half(y) + 0.004], [half(y), y, half(y) + 0.004], 0.03, 0.02, NAVY_DEEP);
  }
  fourSides(f, side);
  for (let k = 0; k < 4; k++) {
    const post = new Fold().hull(
      [BOTTOM - 0.06, TOP + 0.06].flatMap((y): V3[] => {
        const h = half(y) + 0.035;
        return [[h, y, h], [h - 0.1, y, h], [h, y, h - 0.1], [h - 0.1, y, h - 0.05], [h - 0.05, y, h - 0.1], [h + 0.012, y, h - 0.04], [h - 0.04, y, h + 0.012]];
      }),
      NAVY_GOLD
    );
    f.add(post, move(0, 0, 0, 0, (k * Math.PI) / 2));
  }
}

function foldRoof(f: Fold) {
  const side = new Fold();
  const tier = (y: number, r: number, rise: number, inner: number, paint: Paint) =>
    side.sheet(
      [[-r, y + 0.075, r], [r, y + 0.075, r], [-r * 0.45, y, r * 0.97], [r * 0.45, y, r * 0.97], [0, y + 0.01, r], [-inner, y + rise, inner], [inner, y + rise, inner], [0, y + rise * 0.62, inner + 0.08]],
      [[0, 2, 5], [2, 7, 5], [2, 4, 7], [4, 3, 7], [3, 6, 7], [3, 1, 6], [5, 7, 6]],
      paint,
      { t: 0.032, toward: [0, 1, 0.6], back: VERMILION }
    );
  tier(TOP + 0.06, 0.61, 0.2, 0.28, NAVY_GOLD);
  tier(TOP + 0.21, 0.4, 0.22, 0.1, NAVY_GOLD);
  fourSides(f, side);
  f.hull([...square(0.44, TOP + 0.05), ...square(0.3, TOP + 0.2), ...square(0.1, TOP + 0.36)], NAVY_DEEP);
  f.hull([...square(0.12, TOP + 0.4), ...square(0.085, TOP + 0.47), ...square(0.12, TOP + 0.5), ...square(0.05, TOP + 0.53)], GOLD, { crease: 0.007 });
  f.hull([[0.07, TOP + 0.6, 0], [-0.07, TOP + 0.6, 0], [0, TOP + 0.6, 0.07], [0, TOP + 0.6, -0.07], [0, TOP + 0.51, 0], [0, TOP + 0.74, 0]], GOLD, { crease: 0.007 });
}

/** Washi panes, pleated once per lattice field; brighter in the middle where the flame sits. */
function foldPanes(f: Fold, lit: boolean) {
  const side = new Fold({ crease: 0.004 });
  const xs = [-1, -0.45, 0, 0.45, 1];
  const ys = [0, 0.27, 0.5, 0.73, 1];
  const at = (i: number, j: number): V3 => {
    const y = lerp(BOTTOM, TOP, ys[j]);
    const h = half(y);
    const belly = (i % 2 ? 0 : 0.004) + (j % 2 ? 0 : 0.006);
    return [xs[i] * h, y, h - 0.02 + belly];
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const heat = 1 - Math.hypot((xs[i] + xs[i + 1]) / 2, ((ys[j] + ys[j + 1]) / 2 - 0.42) * 1.8) * 0.62;
    const c = new THREE.Color(0xf06a10).lerp(new THREE.Color(0xffc04a), Math.max(0, heat)).multiplyScalar(lit ? 0.3 + heat * 0.55 : 0.8);
    if (!lit) c.lerp(new THREE.Color(0xfff0d0), 0.8);
    const corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    side.sheet(corners, (i + j) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]], { color: c.getHex(), mat: lit ? 2 : 0 }, { t: 0.012, toward: [0, 0, 1] });
  }
  fourSides(f, side);
}

/** Crest: a four-petal tato folded from vermilion and ivory. */
function foldCrest(f: Fold) {
  const crest = new Fold({ crease: 0.005 });
  for (let k = 0; k < 4; k++) {
    crest.add(
      new Fold({ crease: 0.005 }).sheet([[0, 0, 0.03], [0.04, 0.075, 0.018], [0, 0.15, 0.01], [-0.04, 0.075, 0.018], [0, 0.085, 0.036]], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], VERMILION, { t: 0.012, toward: [0, 0, 1] }),
      move(0, 0, 0, 0, 0, (k * Math.PI) / 2)
    );
  }
  crest.hull([[0.035, 0, 0.03], [-0.035, 0, 0.03], [0, 0.035, 0.03], [0, -0.035, 0.03], [0, 0, 0.055]], IVORY, { crease: 0.004 });
  const y = lerp(BOTTOM, TOP, 0.5);
  for (let k = 0; k < 4; k++) f.add(crest, move(0, 0, 0, 0, (k * Math.PI) / 2).multiply(move(0, y, half(y))));
}

const HALO_GEO = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
HALO_GEO.userData.shared = true;
let haloMat: THREE.MeshBasicMaterial | null = null;

/** Warm pool of light on the paper. A decal, so the board is never relit. */
function halo() {
  if (!haloMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('2d canvas unavailable');
    const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 64);
    for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `rgba(255,150,40,${(0.6 * Math.pow(1 - i / 12, 2)).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    haloMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false });
    haloMat.userData.shared = true;
  }
  const m = new THREE.Mesh(HALO_GEO, haloMat);
  m.position.y = 0.012;
  m.userData.noCrease = true;
  m.userData.isContactShadow = true;
  return m;
}

const SIZE = 1.12;

/** Andon: square paper lantern. `lit` switches the panes to glowing washi. */
export function createLanternMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  const roof = part('lantern/roof', foldRoof);
  const paneLit = part('lantern/panes-lit', (f) => foldPanes(f, true));
  const paneDim = part('lantern/panes-dim', (f) => foldPanes(f, false));
  paneLit.castShadow = false;
  const crest = part('lantern/crest', foldCrest);
  head.add(roof, paneLit, paneDim, crest);
  group.add(part('lantern/frame', foldFrame), head);
  for (const o of group.children) o.scale.setScalar(SIZE);
  paneLit.geometry.userData.occluded = true; // glowing paper is not darkened by its frame
  bakeOcclusion(group, 0.7);
  const glow = halo();
  group.add(contactShadow(0, 0, 0.82), glow);

  group.userData.head = head;
  group.userData.muzzleY = (SIZE * (BOTTOM + TOP)) / 2;
  group.userData.animate = (s: TowerState) => {
    const on = s.lit || s.fire > 0;
    paneLit.visible = glow.visible = on;
    paneDim.visible = !on;
    setGlow(0.94 + 0.04 * Math.sin(s.t * 7.3) + 0.03 * Math.sin(s.t * 12.1));
    glow.scale.setScalar(1.35 + 0.03 * Math.sin(s.t * 7.3) + 0.5 * s.fire + 0.15 * s.charge);
    roof.position.y = 0.006 + 0.006 * Math.sin(s.t * 1.8) + 0.05 * s.fire;
    roof.rotation.y = 0.01 * Math.sin(s.t * 1.1);
  };
  group.userData.animate(TOWER_REST);
  return group;
}
