import * as THREE from 'three';
import { bakeOcclusion, contactShadow, CREAM, Fold, fourSides, GOLD, move, OCHRE, part, smooth, square, TOWER_REST } from './kit.ts';
import type { Paint, TowerState, V3 } from './kit.ts';

const S = 0.57; // half side of the square sheet the wheel is cut from
const HUB = new THREE.Vector3(0, 1.2, 0.16);
const TILT = -0.8; // leans the wheel back, nearly square to the game camera
const STAND_UP = -Math.PI / 2; // tubes are folded along +Z
const BASE: Paint = { ...OCHRE, crease: GOLD };
const RED: Paint = { color: 0xf0502c, cut: 0xfff3e2 };
const SQUARE = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

function foldStand(f: Fold) {
  const side = new Fold();
  side.sheet(
    [[-0.52, 0, 0.52], [0.52, 0, 0.52], [0, 0, 0.56], [-0.37, 0.17, 0.37], [0.37, 0.17, 0.37], [0, 0.14, 0.44]],
    [[0, 2, 5], [0, 5, 3], [2, 1, 5], [1, 4, 5]],
    BASE,
    { t: 0.028, toward: [0, 0.4, 1], wear: 0.6 }
  );
  side.sheet([[-0.39, 0.165, 0.39], [0.39, 0.165, 0.39], [0, 0.175, 0.44], [0.16, 0.225, 0.16], [-0.16, 0.225, 0.16]], [[0, 2, 4], [2, 3, 4], [2, 1, 3]], CREAM, { t: 0.024, toward: [0, 1, 0.5], wear: 0.6 });
  fourSides(f, side);
  f.hull([...square(0.19, 0.2), ...square(0.15, 0.27), ...square(0.05, 0.36)], BASE);
  f.add(new Fold({ crease: 0.007 }).tube([{ z: 0.28, w: 0.12, h: 0.12 }, { z: 0.52, w: 0.085, h: 0.085 }, { z: 1.02, w: 0.075, h: 0.075 }, { z: 1.09, w: 0.03, h: 0.03 }], GOLD, { profile: SQUARE }), move(0, 0, 0, STAND_UP));
}

/** A quarter of the sheet: the left half lies flat and shows red, the right corner is folded to the pin and shows the cream back. */
function foldBlade(f: Fold) {
  const E: V3 = [S * 0.55, S * 0.5, 0.075];
  const B: V3 = [S * 0.06, S, 0.05];
  f.sheet(
    [[0, 0, 0], [-S, S, 0], [-S * 0.5, S * 1.0, 0.035], B, E],
    [[0, 2, 1], [0, 3, 2], [0, 4, 3]],
    RED,
    { t: 0.022, toward: [0, 0, 1], back: CREAM, wear: 0.6 }
  );
  f.sheet([[0.012, 0.012, 0.16], [B[0], B[1], B[2] + 0.02], [E[0], E[1], E[2] + 0.02], [S * 0.22, S * 0.5, 0.2]], [[0, 2, 3], [2, 1, 3], [1, 0, 3]], CREAM, { t: 0.022, toward: [0, 0, 1], back: RED, wear: 0.5 });
}

function foldPin(f: Fold) {
  const ring = (r: number, z: number, n = 8): V3[] => [...Array(n).keys()].map((i): V3 => [Math.cos((i * 2 * Math.PI) / n) * r, Math.sin((i * 2 * Math.PI) / n) * r, z]);
  f.hull([...ring(0.1, 0.17), ...ring(0.085, 0.205), [0, 0, 0.26]], GOLD, { crease: 0.007 });
  f.tube([{ z: -0.2, w: 0.05, h: 0.05 }, { z: 0.18, w: 0.05, h: 0.05 }], GOLD, { crease: 0.006 });
}

/** Kazaguruma: one sheet cut along its diagonals, every second corner folded to the pin. Faces +Z. */
export function createPinwheelMesh(): THREE.Group {
  const group = new THREE.Group();
  const head = new THREE.Group();
  const lean = new THREE.Group();
  lean.position.copy(HUB);
  lean.rotation.x = TILT;
  const wheel = new THREE.Group();
  for (let k = 0; k < 4; k++) {
    const blade = part('pinwheel/blade', foldBlade);
    blade.rotation.z = (k * Math.PI) / 2;
    wheel.add(blade);
  }
  wheel.add(part('pinwheel/pin', foldPin));
  lean.add(wheel);
  head.add(lean);
  group.add(part('pinwheel/stand', foldStand), head);
  bakeOcclusion(group, 0.6);
  group.add(contactShadow(0, 0, 0.8));

  group.userData.head = head;
  group.userData.muzzleY = HUB.y;
  group.userData.animate = (s: TowerState) => {
    // The wheel repeats every quarter turn, so both resets (charge 1 to 0, fire 0 to 1) are invisible.
    const burst = smooth(1 - s.fire) * Math.PI * 4;
    wheel.rotation.z = -(s.t * 1.3 - smooth(s.charge) * (Math.PI / 2) + burst);
    lean.rotation.x = TILT - 0.06 * s.charge + 0.1 * Math.sin(Math.min(1, s.fire) * Math.PI);
    lean.rotation.z = Math.sin(s.t * 1.7) * 0.02;
  };
  group.userData.animate(TOWER_REST);
  return group;
}
