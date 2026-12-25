import * as THREE from 'three';

const _tmpV = new THREE.Vector3();
const _tmpP = new THREE.Vector3();
const _tmpN = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();
const _tmpUp = new THREE.Vector3();
const _base = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);

export type FoldType = 'wall' | 'flip' | 'pleat';

/** A crease as authored: plane point (px, pz), horizontal normal (nx, nz), fold progress 0..1. */
export interface FoldInput {
  type: FoldType;
  progress: number;
  px: number;
  pz: number;
  nx: number;
  nz: number;
  /**
   * Only on paper as it is drawn. Its progress is the share of the full angle and may run past 0 and 1 for a moment, and
   * the flap turns this many radians less with every unit from the crease, because far paper lags.
   */
  curl?: number;
}

/** A crease after updateFoldFrames: also carries its folded world-space frame. */
export interface Fold extends FoldInput {
  worldP: THREE.Vector3;
  worldN: THREE.Vector3;
  worldA: THREE.Vector3;
  worldUp: THREE.Vector3;
}

const RANK = { flip: 0, wall: 1, pleat: 2 };
let orderedFrom: FoldInput[] = [];
let ordered: FoldInput[] = [];

/**
 * Folds act in the order flip, wall, pleat, whatever order they were bought in: measured over every pair of creases,
 * this order keeps the sheet in one piece and the reverse tears it (a wall turns about its flat hinge, so it has to
 * come before a pleat shifts the paper and after a flip has laid its flap down).
 */
function inOrder(list: FoldInput[]) {
  if (list.every((f, i) => i === 0 || RANK[list[i - 1].type] <= RANK[f.type])) return list;
  if (orderedFrom.length !== list.length || list.some((f, i) => f !== orderedFrom[i])) {
    orderedFrom = [...list];
    ordered = [...list].sort((f, g) => RANK[f.type] - RANK[g.type]);
  }
  return ordered;
}

const FULL_TURN = { wall: Math.PI / 2, flip: Math.PI, pleat: 0.92 };
/** A crease that gives the wrong way stands up in a low ridge: the table is in the way of going down. */
const RIDGE_WIDTH = 2.4;
const RIDGE_HEIGHT = 4;

const _bend = { out: 0, up: 0, tilt: 0 };
/** Where a flap that leaves its crease at `angle` and turns `curl` less per unit is after `s` units. It never bends through the paper below. */
function bendFlap(s: number, angle: number, curl: number) {
  const stop = curl > 0 ? angle / curl : curl < 0 ? (angle - Math.PI) / curl : Infinity;
  const bent = Math.min(s, stop);
  const half = (curl * bent) / 2;
  const chord = Math.abs(half) < 1e-4 ? bent : (bent * Math.sin(half)) / half;
  _bend.tilt = angle - 2 * half;
  _bend.out = chord * Math.cos(angle - half) + (s - bent) * Math.cos(_bend.tilt);
  _bend.up = chord * Math.sin(angle - half) + (s - bent) * Math.sin(_bend.tilt);
  return _bend;
}

/** The moving flap of a drawn wall or flip. At rest it is the rigid flap of the rules. */
function placeOnDrawnFlap(f: Fold, curl: number, d: number, out: THREE.Vector3, quat: THREE.Quaternion | null) {
  const turn = Math.max(0, f.progress);
  if (d > 0.0001) {
    _tmpV.subVectors(out, f.worldP);
    const height = _tmpV.dot(f.worldUp);
    const { out: far, up, tilt } = bendFlap(d, turn * FULL_TURN[f.type], curl);
    const stack = f.type === 'flip' ? turn * 0.055 * Math.min(1, d / 0.12) : 0;
    out.copy(f.worldP)
      .addScaledVector(f.worldA, _tmpV.dot(f.worldA))
      .addScaledVector(f.worldN, far - Math.sin(tilt) * height)
      .addScaledVector(f.worldUp, up + Math.cos(tilt) * height + stack);
    quat?.premultiply(_tmpQ.setFromAxisAngle(f.worldA, tilt));
  }
  const near = 1 - Math.abs(d) / RIDGE_WIDTH;
  if (f.progress < 0 && near > 0) {
    const ridge = -f.progress * RIDGE_HEIGHT;
    out.addScaledVector(f.worldUp, ridge * near * near);
    quat?.premultiply(_tmpQ.setFromAxisAngle(f.worldA, (-Math.sign(d) * 2 * ridge * near) / RIDGE_WIDTH));
  }
}

/**
 * Evaluates a flat-sheet point (flatX, flatY, flatZ) and optional quaternion
 * through all active folds, including a watertight C0-continuous origami
 * corner-gusset solver whenever two perpendicular 90° walls cross (no torn corner!).
 */
export function evaluatePointThroughFolds(
  flatX: number,
  flatY: number,
  flatZ: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion | null = null,
  upToCount: number | null = null,
  foldsList: FoldInput[] = []
): void {
  foldsList = inOrder(foldsList);
  const count = upToCount === null ? foldsList.length : upToCount;
  outPos.set(flatX, flatY, flatZ);
  if (outQuat) outQuat.identity();

  // The first wall that lifted this point, and where the point was just before that wall,
  // so a crossing perpendicular wall forms a gusset on top of earlier folds (pleats) instead of tearing.
  let liftWall: Fold | null = null;

  for (let i = 0; i < count; i++) {
    const f = foldsList[i] as Fold; // updateFoldFrames has filled the world frame
    const { curl } = f;
    if (!curl && Math.abs(f.progress) <= 0.0005) continue;

    // A wall crossing the wall that already lifted this point: build the box-corner gusset.
    if (f.type === 'wall' && f.progress > 0 && liftWall && Math.abs(liftWall.nx * f.nx + liftWall.nz * f.nz) < 0.25) {
      const perp = liftWall;
      const d1 = (_base.x - perp.px) * perp.nx + (_base.z - perp.pz) * perp.nz;
      const d2 = (_base.x - f.px) * f.nx + (_base.z - f.pz) * f.nz;
      if (d2 > 0.0001) {
        // C0-continuous: at d2 = 0 it matches wall 1 alone, at d1 = 0 it matches wall 2 alone.
        const th1 = perp.progress * (Math.PI / 2);
        const th2 = f.progress * (Math.PI / 2);
        let h1 = d1 * Math.sin(th1);
        let r1 = d1 * Math.cos(th1);
        let h2 = d2 * Math.sin(th2);
        let r2 = d2 * Math.cos(th2);
        if (curl !== undefined) {
          ({ up: h1, out: r1 } = bendFlap(d1, th1, perp.curl ?? 0));
          ({ up: h2, out: r2 } = bendFlap(d2, th2, curl));
        }
        const minH = Math.min(h1, h2);
        const maxH = Math.max(h1, h2);

        // Corner hinge point under the base point.
        const cx = _base.x - d1 * perp.nx - d2 * f.nx;
        const cz = _base.z - d1 * perp.nz - d2 * f.nz;

        // Smooth diagonal rabbit-ear tuck inward along (-N1 - N2)
        const tuck = minH * 0.32;
        outPos.set(
          cx + (r1 - tuck) * perp.nx + (r2 - tuck) * f.nx,
          _base.y + maxH + minH * 0.28,
          cz + (r1 - tuck) * perp.nz + (r2 - tuck) * f.nz
        );
        if (outQuat) {
          const dom = h1 >= h2 ? perp : f;
          _tmpA.set(dom.nx, 0, dom.nz).cross(_Y).normalize();
          outQuat.setFromAxisAngle(_tmpA, h1 >= h2 ? th1 : th2);
        }
        continue;
      }
      // Not in the corner: wall 1's rotation left this point's distance to wall 2 unchanged,
      // so the plain rotation below is exact.
    }

    _tmpP.copy(f.worldP);
    _tmpN.copy(f.worldN);
    _tmpA.copy(f.worldA);
    _tmpUp.copy(f.worldUp);

    const dx = outPos.x - _tmpP.x;
    const dy = outPos.y - _tmpP.y;
    const dz = outPos.z - _tmpP.z;
    const d = dx * _tmpN.x + dy * _tmpN.y + dz * _tmpN.z;

    if (curl !== undefined && f.type !== 'pleat') {
      if (f.type === 'wall' && d > 0.0001 && !liftWall && f.progress > 0) {
        liftWall = f;
        _base.copy(outPos);
      }
      placeOnDrawnFlap(f, curl, d, outPos, outQuat);
    } else if (f.type === 'wall') {
      if (d > 0.0001) {
        const angle = f.progress * (Math.PI / 2);
        if (!liftWall) {
          liftWall = f;
          _base.copy(outPos);
        }
        _tmpQ.setFromAxisAngle(_tmpA, angle);
        _tmpV.set(dx, dy, dz).applyQuaternion(_tmpQ);
        outPos.copy(_tmpP).add(_tmpV);
        if (outQuat) outQuat.premultiply(_tmpQ);
      }
    } else if (f.type === 'flip') {
      if (d > 0.0001) {
        // Smooth S-curve for tactile page-turn feel
        const t = f.progress;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const angle = ease * Math.PI;
        _tmpQ.setFromAxisAngle(_tmpA, angle);
        _tmpV.set(dx, dy, dz).applyQuaternion(_tmpQ);
        outPos.copy(_tmpP).add(_tmpV);

        // Smooth paper-thickness stack offset (C0-continuous at d=0 so the crease stays crisp, no bulky ramp!)
        const edgeRamp = Math.min(1, d / 0.12);
        const stackLift = ease * 0.055 * edgeRamp;
        // Subtle organic page-turn arch ONLY mid-flip (0 at rest)
        const arch = Math.sin(ease * Math.PI) * Math.min(d, 2.5) * 0.08;
        outPos.addScaledVector(_tmpUp, stackLift + arch);

        if (outQuat) outQuat.premultiply(_tmpQ);
      }
    } else if (f.type === 'pleat') {
      const W = 1.5;
      const alpha = f.progress * 0.92;
      const cosA = Math.cos(alpha);
      const sinA = Math.sin(alpha);
      if (Math.abs(d) < W) {
        const shift = d * (cosA - 1);
        const bow = curl ? curl * 0.7 * Math.sin((Math.PI * Math.abs(d)) / W) : 0;
        const lift = (W - Math.abs(d)) * sinA + bow;
        outPos.addScaledVector(_tmpN, shift);
        outPos.addScaledVector(_tmpUp, lift);
        if (outQuat) {
          const tilt = d >= 0 ? -alpha : alpha;
          _tmpQ.setFromAxisAngle(_tmpA, tilt);
          outQuat.premultiply(_tmpQ);
        }
      } else if (d >= W) {
        outPos.addScaledVector(_tmpN, -W * (1 - cosA));
      } else {
        outPos.addScaledVector(_tmpN, W * (1 - cosA));
      }
    }
  }
}

export function updateFoldFrames(foldsList: FoldInput[] = []): void {
  foldsList = inOrder(foldsList);
  const q = new THREE.Quaternion();
  for (let i = 0; i < foldsList.length; i++) {
    const f = foldsList[i] as Fold;
    if (!f.worldP) {
      f.worldP = new THREE.Vector3();
      f.worldN = new THREE.Vector3();
      f.worldA = new THREE.Vector3();
      f.worldUp = new THREE.Vector3();
    }
    // For perpendicular walls, keep their crease frame anchored cleanly on the flat sheet!
    if (f.type === 'wall') {
      f.worldP.set(f.px, 0, f.pz);
      f.worldN.set(f.nx, 0, f.nz).normalize();
      f.worldUp.set(0, 1, 0);
      f.worldA.crossVectors(f.worldN, f.worldUp).normalize();
    } else {
      evaluatePointThroughFolds(f.px, 0, f.pz, f.worldP, q, i, foldsList);
      f.worldN.set(f.nx, 0, f.nz).applyQuaternion(q).normalize();
      f.worldUp.set(0, 1, 0).applyQuaternion(q).normalize();
      f.worldA.crossVectors(f.worldN, f.worldUp).normalize();
    }
  }
}
