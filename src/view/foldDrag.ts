// Folding by hand: press on a crease or a flap and pull. The paper follows with some resistance, past the take-over point it
// snaps and the sim gets its command; let go earlier and it springs back, and the sim never hears of it.
import * as THREE from 'three';
import { BOARD_SIZE, pointToSegDist } from '../gameDefs.ts';
import type { FoldType } from '../foldEngine.ts';
import { flapInTheWay, foldMaxUses, foldPrice, isDuplicateFold } from '../sim/rules.ts';
import type { Sim } from '../sim/sim.ts';
import type { FoldCandidate, SimFold } from '../sim/types.ts';
import { flapReach } from './paper.ts';
import type { Paper } from './paper.ts';

const TAKE_OVER = 0.55;
const KICK = 1.5;
/** Board units around a crease, or in from the free edge of an open flap, that can be grabbed. A finger is less exact. */
const NEAR = { mouse: 0.45, touch: 0.8 };
/** Pixels a press may wander and still be a click; the camera starts turning at the same distance. */
const SLOP = 6;
/** A pull this far off the way of the paper (as a cosine) turns the camera instead. With a fold in hand and the press on its line, almost any pull means the fold. */
const ALONG = { held: 0.5, inHand: 0.2 };
/** Shortest and longest pull for a whole fold, in pixels. */
const PULL = { min: 120, max: 220 };

type Line = SimFold | (FoldCandidate & { type: FoldType });
type Point = [number, number];
interface Pull {
  line: Line;
  isNew: boolean;
  grip: THREE.Vector2;
  onCrease: boolean;
  press: Point;
  /** Pressed, pulling, or over and only waiting for the pointer to go up. */
  stage: 'pressed' | 'pulling' | 'over';
  refuses: boolean;
  /** How far the pointer has gone along the pull, 0..1. */
  share: number;
}

interface Host {
  sim(): Sim;
  toScreen(p: THREE.Vector3): Point;
  /** Folds it in the game; false when refused, and then the player has been told why. */
  fold(line: Line, isNew: boolean): boolean;
  /** 0..1, how hard the paper is pulled; 0 is silence. */
  creak(strain: number): void;
}

const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
const across = (f: Line, x: number, z: number) => (x - f.px) * f.nx + (z - f.pz) * f.nz;

/** The flat point that follows a hand at (x, z). A crease does not move itself, so there it is a spot further out on the flap. */
export function gripOn(line: Line, x: number, z: number, onCrease: boolean) {
  const d = across(line, x, z);
  const out = line.type === 'pleat' ? 0 : onCrease ? Math.min(2.6, flapReach(line) * 0.7) : d;
  return new THREE.Vector2(x + line.nx * (out - d), z + line.nz * (out - d));
}

/** Whether the sim would say no right now. */
function refusal({ state: s, addFold }: Sim, line: Line, isNew: boolean) {
  if (!isNew) {
    const f = line as SimFold;
    return f.cooldown > 0 || (!s.level.advancedRules && f.uses >= foldMaxUses(s)) || (f.type === 'flip' && !f.active && flapInTheWay(s, f));
  }
  if (s.bonuses.dev) return false;
  // Paper is the last thing the sim asks for: with an empty purse it names any other reason and never folds.
  const { gold } = s;
  s.gold = -1;
  const r = addFold(line, line.type);
  s.gold = gold;
  return !r.ok && (r.reason !== 'noPaper' || gold < foldPrice(s, line.type));
}

export function createFoldDrag(paper: Paper, host: Host) {
  let pull: Pull | null = null;
  const _p = new THREE.Vector3();

  /** What a hand at this flat point of the sheet gets hold of: the crease of the fold in hand first, then what is already folded. */
  function grab(at: { x: number; z: number }, inHand: (FoldCandidate & { type: FoldType }) | null, near: number): { line: Line; isNew: boolean } | null {
    const s = host.sim().state;
    const { x, z } = at;
    if (inHand && pointToSegDist(x, z, inHand.a, inHand.b) < near && !isDuplicateFold(s, inHand)) return { line: inHand, isNew: true };
    const atEdge = Math.max(Math.abs(x), Math.abs(z)) > BOARD_SIZE / 2 - 2 * near;
    const line = s.folds.findLast((f) => {
      const d = across(f, x, z);
      const onFlap = f.type === 'pleat' ? Math.abs(d) < 1.5 : d > 0;
      return (onFlap && (f.active || (atEdge && f.type !== 'pleat'))) || pointToSegDist(x, z, f.a, f.b) < near;
    });
    return line ? { line, isNew: false } : null;
  }

  /**
   * The pull as the screen shows it: a straight way, because seen from the side the true arc of the grip doubles back on itself.
   * It leads to where the paper is when it takes over, or to where it ends if that looks further: one of the two is always in sight.
   */
  function way({ line, isNew, grip, onCrease }: Pull) {
    const from = !isNew && (line as SimFold).active ? 1 : 0;
    const at = (share: number) => host.toScreen(paper.trace(line, grip.x, grip.y, Math.abs(from - share), _p));
    const [x0, y0] = at(0);
    const [[ax, ay], [bx, by]] = [TAKE_OVER, 1].map((share) => at(share).map((v, i) => v - [x0, y0][i]));
    const [x, y] = Math.hypot(ax, ay) > Math.hypot(bx, by) ? [ax, ay] : [bx, by];
    const far = Math.hypot(x, y) || 1;
    return { ux: x / far, uy: y / far, length: THREE.MathUtils.clamp(far, PULL.min, onCrease ? PULL.max : Infinity) };
  }

  function end(p: Pull, kick = 0) {
    paper.letGo(p.line, kick);
    host.creak(0);
    p.stage = 'over';
  }

  return {
    grab,
    press(at: { x: number; z: number } | null, inHand: (FoldCandidate & { type: FoldType }) | null, x: number, y: number, pointer: 'mouse' | 'touch') {
      const got = at && grab(at, inHand, NEAR[pointer]);
      pull = null;
      if (!got) return;
      const { line } = got;
      const onCrease = line.type === 'pleat' || Math.abs(across(line, at.x, at.z)) < NEAR[pointer];
      pull = { ...got, grip: gripOn(line, at.x, at.z, onCrease), onCrease, press: [x, y], stage: 'pressed', refuses: false, share: 0 };
    },

    /** Says whether the hand has the paper, so nobody else may use this movement. */
    move(x: number, y: number): boolean {
      const p = pull;
      if (!p) return false;
      if (p.stage === 'over') return true;
      const sim = host.sim();
      const [dx, dy] = [x - p.press[0], y - p.press[1]];
      if (p.stage === 'pressed' && Math.hypot(dx, dy) <= SLOP) return false;
      if (!p.isNew && !sim.state.folds.includes(p.line as SimFold)) {
        end(p);
        return true;
      }
      const { ux, uy, length } = way(p);
      if (p.stage === 'pressed') {
        if (ux * dx + uy * dy < (p.isNew ? ALONG.inHand : ALONG.held) * Math.hypot(dx, dy)) {
          pull = null;
          return false;
        }
        p.stage = 'pulling';
        p.refuses = refusal(sim, p.line, p.isNew);
      }
      p.share = clamp01((ux * dx + uy * dy) / length);
      if (p.share >= TAKE_OVER) {
        const closing = p.isNew || !(p.line as SimFold).active;
        end(p, host.fold(p.line, p.isNew) ? (closing ? KICK : -KICK) : 0);
        return true;
      }
      // Stiff at first, then it gives.
      const given = p.refuses ? 0.15 * (1 - Math.exp(-3 * p.share)) : p.share * (0.4 + 0.6 * THREE.MathUtils.smoothstep(p.share, 0, 0.5));
      const strain = p.refuses ? p.share / TAKE_OVER : clamp01((p.share - given) / 0.08);
      const from = !p.isNew && (p.line as SimFold).active ? 1 : 0;
      paper.hold(p.line, { to: Math.abs(from - given), strain, refuses: p.refuses });
      host.creak(0.15 + (0.85 * p.share) / TAKE_OVER);
      return true;
    },

    /** The pointer is up, or gone. Says whether it had the paper. */
    release(): boolean {
      const p = pull;
      pull = null;
      if (!p || p.stage === 'pressed') return false;
      if (p.stage === 'pulling') {
        end(p);
        if (p.refuses && p.share > 0.15) host.fold(p.line, p.isNew); // refused again, this time aloud
      }
      return true;
    },
  };
}
