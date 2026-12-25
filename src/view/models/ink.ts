import * as THREE from 'three';
import { contactShadow, Fold, fuse, GOLD, lerp, move, paperMaterials, part, smooth, SOFT, SHADED, TOWER_REST, SNOW } from './kit.ts';
import type { Joint, Paint, TowerState, V3 } from './kit.ts';
import type { InkColor } from '../../inkBrushVariants.ts';

const UNDER: Paint = { color: 0xa08d74, cut: 0xfff6e6 };

/** tip and tuft: the pleats of the brush and the folds between them. pool and ripple: the ink and its rings. */
const INKS: Record<InkColor, { tip: Paint; tuft: Paint; pool: Paint; ripple: Paint }> = {
  indigo: { tip: { color: 0x4556a0 }, tuft: { color: 0x2c3874 }, pool: { color: 0x18204c }, ripple: { color: 0x28357a } },
  red: { tip: { color: 0xc93a2c }, tuft: { color: 0x8f2219 }, pool: { color: 0x7c1610 }, ripple: { color: 0xa82c1f } },
  turquoise: { tip: { color: 0x35b3a8 }, tuft: { color: 0x1d7f7a }, pool: { color: 0x0f6c68 }, ripple: { color: 0x2a9d95 } },
  gold: { tip: GOLD, tuft: { ...GOLD, color: 0xb97c18 }, pool: { ...GOLD, color: 0xd79a24 }, ripple: { ...GOLD, color: 0xffcb55 } },
  ember: { tip: { color: 0x54423c }, tuft: { color: 0xff6a20, mat: 2 }, pool: { color: 0x3a2823 }, ripple: { color: 0xff7226, mat: 2 } },
};

let wet: THREE.MeshStandardMaterial[] | null = null;
/** The kit's papers with wet ink in place of plain paper. */
function wetMaterials() {
  if (!wet) {
    const ink = new THREE.MeshStandardMaterial({ name: 'fold-ink', vertexColors: true, roughness: 0.16, metalness: 0.1, envMapIntensity: 0.7 });
    ink.userData.shared = true;
    wet = [ink, ...paperMaterials().slice(1)];
  }
  return wet;
}

const RIM = 0.3;
const LEVEL = 0.2;
const hex = (r: number, y: number, turn = 0.5): V3[] => [...Array(6).keys()].map((i) => [Math.sin(((i + turn) * Math.PI) / 3) * r, y, Math.cos(((i + turn) * Math.PI) / 3) * r]);

/** Hexagonal inkwell: six pleated walls folded over at the rim. */
function foldWell(f: Fold) {
  const [low, high, lip, deep] = [hex(0.5, 0), hex(0.465, RIM), hex(0.425, RIM), hex(0.385, LEVEL - 0.06)];
  f.hull([...hex(0.46, 0.004), ...hex(0.42, LEVEL - 0.05)], UNDER, SOFT);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const mid = (a: V3, b: V3, k: number, y: number): V3 => [((a[0] + b[0]) / 2) * k, y, ((a[2] + b[2]) / 2) * k];
    const paint = i % 2 ? SHADED : SNOW;
    const out: V3 = mid(low[i], low[j], 1, 0);
    const wall = [low[i], low[j], high[j], high[i], mid(low[i], low[j], 1.045, 0.13), mid(high[i], high[j], 1, RIM)];
    f.sheet(wall, [[0, 1, 4], [1, 2, 4], [2, 5, 4], [5, 3, 4], [3, 0, 4]], paint, { t: 0.022, toward: out, crease: 0.007, wear: 0.6 });
    f.sheet([high[i], high[j], lip[j], lip[i]], [[0, 1, 2, 3]], i % 2 ? SNOW : SHADED, { t: 0.02, toward: [0, 1, 0], crease: 0.005 });
    f.sheet([lip[i], lip[j], deep[j], deep[i]], [[0, 1, 2, 3]], paint, { t: 0.016, toward: [-out[0], 0, -out[2]], crease: 0.005, tone: 0.2 });
  }
}

/** Brush along +Y with its balance point at the origin. */
const GRIP = 0.52;
const FERRULE = 0.21;
const six = [...Array(6).keys()].map((i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)] as const);
function foldHandle(f: Fold) {
  const up = move(0, 0, 0, -Math.PI / 2);
  f.add(new Fold().tube([{ z: -GRIP, w: 0.2, h: 0.2 }, { z: 0.02, w: 0.275, h: 0.275 }, { z: FERRULE, w: 0.2, h: 0.2 }], SNOW, { profile: six, crease: 0.008, wear: 0.7, pick: (side) => (side % 2 ? SHADED : SNOW) }), up);
  f.add(new Fold().tube([{ z: FERRULE - 0.045, w: 0.245, h: 0.245 }, { z: FERRULE + 0.15, w: 0.25, h: 0.25 }], GOLD, { profile: six, openStart: true, openEnd: true, lip: 0.014, crease: 0.006 }), up);
}

/** Pleated tuft, slightly twisted to its point. */
const foldTip = (ink: InkColor) => (f: Fold) => {
  const { tip, tuft } = INKS[ink];
  const n = 12;
  const rings = [[0.1, 0.085, 0.8], [0.27, 0.185, 0.66], [0.63, 0.004, 1]].map(([y, r, dent], k): V3[] =>
    [...Array(n).keys()].map((i) => {
      const a = (i * 2 * Math.PI) / n + k * 0.1;
      const q = i % 2 ? r * dent : r;
      return [Math.cos(a) * q, FERRULE + y, Math.sin(a) * q];
    })
  );
  f.loft(rings, tip, { crease: 0.006, wear: 0.5, tone: 0.12, from: 12, pick: (side) => (side % 2 ? tuft : tip) });
};

const foldPool = (ink: InkColor) => (f: Fold) => {
  const { pool, ripple } = INKS[ink];
  const o = { crease: 0.004, wear: 0.5, tone: 0.2 };
  f.hull([...hex(0.4, LEVEL - 0.03), ...hex(0.395, LEVEL)], pool, o);
  f.hull([...hex(0.29, LEVEL - 0.01, 0), ...hex(0.265, LEVEL + 0.007, 0)], ripple, o);
  f.hull([...hex(0.235, LEVEL - 0.01, 0), ...hex(0.225, LEVEL + 0.012, 0)], pool, o);
  f.hull([...hex(0.15, LEVEL - 0.01), ...hex(0.12, LEVEL + 0.022)], ripple, o);
};

/** Ink brush in its well. `userData.setInk` changes tuft and ink at any time. */
export function createInkMesh(ink: InkColor = 'indigo'): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  group.add(head);
  const well = new THREE.Bone();
  const brush = new THREE.Bone();
  group.add(well);
  head.add(brush);
  const joints: Joint[] = [{ bone: well, build: foldWell }, { bone: brush, build: foldHandle }];
  const tip = part(`ink/tip-${ink}`, foldTip(ink));
  brush.add(tip);
  const pool = part(`ink/pool-${ink}`, foldPool(ink));
  pool.material = wetMaterials();
  pool.castShadow = false;
  group.add(pool);

  const setInk = (key: InkColor) => {
    tip.geometry = part(`ink/tip-${key}`, foldTip(key)).geometry;
    pool.geometry = part(`ink/pool-${key}`, foldPool(key)).geometry;
  };
  Object.assign(group.userData, { head, muzzleY: 1.45, setInk, sheetColor: SNOW.color });

  const REST = { turn: -0.62, y: 0.6, z: -0.16 };
  const DIP = { turn: -2.86, y: 1.0, z: 0.16 };
  group.userData.animate = (s: TowerState) => {
    // Late in the charge the brush tips over backwards into the ink, then the shot flicks it up past the front.
    const over = smooth((s.charge - 0.4) / 0.4);
    const soak = smooth((s.charge - 0.75) / 0.25);
    let turn = lerp(REST.turn, DIP.turn, over) + 0.02 * Math.sin(s.t * 1.5);
    let y = lerp(REST.y, DIP.y, over) + 0.2 * Math.sin(over * Math.PI) - 0.045 * soak;
    let z = lerp(REST.z, DIP.z, over);
    if (s.fire > 0) {
      const since = 1 - s.fire;
      const whip = smooth(since / 0.22);
      const settle = smooth((since - 0.22) / 0.6);
      turn = lerp(lerp(2.3, 0.62, whip), REST.turn, settle);
      y = lerp(lerp(1.02, 0.86, whip), REST.y, settle) + 0.06 * Math.sin(settle * Math.PI);
      z = lerp(lerp(0.0, 0.1, whip), REST.z, settle);
    }
    brush.position.set(0, y, z);
    brush.rotation.x = turn;
    const wave = Math.max(soak, s.fire);
    pool.scale.y = 1 + 0.05 * wave * Math.sin(s.t * 14);
  };
  group.userData.animate(TOWER_REST);
  group.add(fuse('ink', group, joints, 0.6), contactShadow(0, 0, 0.78, 0.78, 0.9));
  return group;
}
