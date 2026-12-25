// Which sound answers which moment: sim events through one table, the interface through one click listener.
import { BOARD_SIZE, TOWER_DEFS } from '../gameDefs.ts';
import type { FoldType } from '../foldEngine.ts';
import { ENEMIES } from '../sim/enemies.ts';
import type { SimEvent, SimFold } from '../sim/types.ts';
import type { Desk, PlayOpts, SfxName } from './sfx.ts';

/**
 * What a busy wave repeats. Each group remembers how much it just played (`memory` seconds) and turns the next sound down
 * by that, so twenty shots a second are as loud as five; past `most` it stays quiet. A cue without a group is a front sound:
 * never thinned out, never pushed aside.
 */
const GROUPS = {
  shot: { memory: 0.4, most: 7 },
  hit: { memory: 0.3, most: 5 },
  kill: { memory: 0.4, most: 5 },
  step: { memory: 0.5, most: 3 },
};
type Group = keyof typeof GROUPS;

interface Cue extends Omit<PlayOpts, 'front' | 'pan'> {
  name: SfxName;
  at?: { x: number; z: number };
  group?: Group;
  /** Seconds that music and texture step back. */
  duck?: number;
}
type Cues = Cue | Cue[] | null;

const FOLD_SOUND: Record<FoldType, SfxName> = { wall: 'foldWall', pleat: 'foldPleat', flip: 'foldFlip' };

/** A big flap is deeper, slower and louder than a small corner. */
function flap(f: SimFold) {
  const share = ((BOARD_SIZE / 2) * (Math.abs(f.nx) + Math.abs(f.nz)) - (f.px * f.nx + f.pz * f.nz)) / BOARD_SIZE; // crease to the farthest flap corner
  return { at: { x: f.px, z: f.pz }, pitch: 1.2 - 0.4 * share, gain: 0.75 + 0.45 * share };
}

const CUES: { [T in SimEvent['type']]: (e: Extract<SimEvent, { type: T }>) => Cues } = {
  towerPlaced: (e) => (e.free ? null : { name: 'place', at: e.tower }),
  towerUnfolded: (e) => ({ name: 'takeDown', at: e.tower }),
  towerUpgraded: (e) => ({ name: 'upgrade', at: e.tower }),
  towerRotated: (e) => ({ name: 'rotate', at: e.tower }),
  towerDormant: (e) => ({ name: 'dormant', at: e.tower }),
  towerSnapped: (e) => ({ name: 'shot-snapper', at: e.tower }),
  towerGusted: (e) => ({ name: 'shot-pinwheel', at: e.tower }),
  towerFired: (e) => ({ name: `shot-${e.tower.type}`, at: e.tower, group: 'shot', pitch: e.boosted ? 1.08 : 1 }),
  prismFired: (e) => ({ name: 'shot-prism', at: e.tower, group: 'shot' }),
  pierceHit: (e) => ({ name: 'hit', at: e.pos, group: 'hit' }),
  splashHit: (e) => ({ name: e.color === TOWER_DEFS.ink.color ? 'splash' : 'burst', at: e.pos, group: 'hit' }),
  inkChained: (e) => ({ name: 'inkDrip', at: e.to, group: 'hit' }),

  enemySpawned: ({ enemy: e }) => {
    if (ENEMIES[e.kind].boss) return { name: 'bossArrive', at: e.worldPos };
    return { name: e.isFlying ? 'spawnGlider' : 'spawn', at: e.worldPos, group: 'step' };
  },
  enemyDied: ({ enemy: e }) => (ENEMIES[e.kind].boss ? { name: 'killBoss', at: e.worldPos } : { name: 'kill', at: e.worldPos, group: 'kill', pitch: e.isUnderside ? 0.86 : 1 }),
  enemyLeaked: (e) => ({ name: 'lifeLost', at: e.enemy.worldPos, gain: e.livesLost > 1 ? 1.25 : 1 }),
  enemyChewing: (e) => ({ name: 'chew', at: e }),
  enemyFell: (e) => ({ name: 'fall', at: e.enemy.worldPos }),
  enemyDived: (e) => ({ name: 'dive', at: e.enemy.worldPos }),
  enemyLit: (e) => ({ name: 'shot-lantern', at: e.enemy.worldPos, group: 'step' }),
  enemyCrouched: (e) => ({ name: 'frogCrouch', at: e.enemy.worldPos, group: 'step' }),
  enemyLeapt: (e) => ({ name: 'frogLeap', at: e.enemy.worldPos, group: 'step' }),
  creaseSoaked: ({ fold: f }) => ({ name: 'squelch', at: { x: f.px, z: f.pz } }),
  creaseLimp: ({ fold: f }) => [{ name: 'squelch', at: { x: f.px, z: f.pz }, pitch: 0.8 }, { name: 'foldOpen', ...flap(f), delay: 0.1 }],
  creaseDry: ({ fold: f }) => ({ name: 'foldReady', at: { x: f.px, z: f.pz }, pitch: 1.25, gain: 1.5 }),
  gliderCrashed: (e) => ({ name: 'crash', at: e.enemy.worldPos }),
  wallCrushed: (e) => ({ name: 'wallCrush', at: e.enemy.worldPos }),
  wallHeld: (e) => ({ name: 'wallHold', at: e.enemy.worldPos }),

  creaseCracking: (e) => ({ name: 'crackTell', at: e.enemy.worldPos, duck: 1.2 }),
  creaseCracked: ({ fold: f, stood }) => [{ name: 'foldTear', at: { x: f.px, z: f.pz }, pitch: 0.8 }, ...(stood ? [{ name: 'foldOpen' as const, ...flap(f), delay: 0.12 }] : [])],
  creasesMended: () => null,
  bossShed: (e) => [{ name: 'foldTear', at: e.enemy.worldPos, pitch: 1.3, duck: 0.4 }, { name: 'spawnGlider', at: e.enemy.worldPos, delay: 0.2 }],

  bossTell: (e) => ({ name: 'bossTell', at: e.enemy.worldPos, duck: 1.2 }),
  bossCut: (e) => ({ name: 'bossCut', at: e.enemy.worldPos, duck: 0.4 }),
  bossBroken: (e) => ({ name: 'bossBreak', at: e.enemy.worldPos, duck: 0.5 }),
  bossMissed: (e) => ({ name: 'bossMiss', at: e.enemy.worldPos }),

  foldAdded: ({ fold: f }) => f.given ? [] : [{ name: 'score', at: { x: f.px, z: f.pz } }, { name: FOLD_SOUND[f.type], ...flap(f) }],
  foldToggled: ({ fold: f, worn }) => {
    const cues: Cue[] = [{ name: f.active ? FOLD_SOUND[f.type] : 'foldOpen', ...flap(f) }];
    if (worn) cues.push({ name: 'foldWorn', at: { x: f.px, z: f.pz }, delay: 0.3 });
    return cues;
  },
  foldRemoved: ({ fold: f, torn }) => ({ name: torn ? 'foldTear' : 'foldOpen', ...flap(f) }),
  shakenOff: ({ fold: f }) => ({ name: 'fall', at: { x: f.px, z: f.pz }, delay: 0.1 }),
  routeChanged: (e) => ({ name: 'newWay', pitch: e.open ? 0.75 : 1, delay: 0.15 }), // a fourth lower when the old way is back
  foldReady: ({ fold: f }) => ({ name: 'foldReady', at: { x: f.px, z: f.pz } }),
  foldStamped: ({ fold, center, mirrored, squashed }) => {
    const cues: Cue[] = [{ name: 'stamp', ...flap(fold), at: center }];
    if (mirrored > 0) cues.push({ name: 'stampWet', at: center, delay: 0.07 });
    if (squashed) cues.push({ name: 'squash', at: center, delay: 0.02 });
    return cues;
  },
  kirigamiCut: (e) => ({ name: 'cut', at: e.tile }),
  tabUnfolded: ({ tab }) => ({ name: 'foldFlip', at: { x: tab.cfg.cx, z: tab.cfg.cz }, pitch: 1.15, gain: 0.8 }),
  goldSealsPlaced: (e) => (e.tiles.length ? { name: 'seal' } : null),
  cardTaken: () => null,

  waveStarted: () => ({ name: 'waveStart' }),
  // The last kill or leak comes in the same step; the melody waits for it.
  waveCleared: (e) => (e.last ? { name: 'win', delay: 0.35, duck: 3.2 } : { name: 'waveClear', delay: 0.25 }),
  gameLost: () => ({ name: 'lose', delay: 0.4, duck: 3.4 }),
};

export type UiSound = 'tap' | 'denied' | 'card' | 'page' | 'waveStart' | 'win' | 'lose' | 'seal';

export function createSounds(desk: () => Desk | null, hold: (secs: number) => void) {
  const recent: Record<Group, { load: number; at: number }> = { shot: { load: 0, at: 0 }, hit: { load: 0, at: 0 }, kill: { load: 0, at: 0 }, step: { load: 0, at: 0 } };

  /** How far to turn the next sound of this group down; 0 leaves it out. */
  function room(group: Group, now: number) {
    const r = recent[group], { memory, most } = GROUPS[group];
    r.load *= Math.exp((r.at - now) / memory);
    r.at = now;
    return r.load > most ? 0 : 1 / Math.sqrt(1 + r.load);
  }

  function play(from: string, { name, at, group, duck, gain = 1, ...opts }: Cue) {
    const out = desk();
    if (!out) return;
    const share = group ? room(group, out.now()) : 1;
    // The camera rests at 45 degrees, so right on screen is +x -z.
    const pan = at ? (0.6 * (at.x - at.z)) / BOARD_SIZE : 0;
    const played = share > 0 && out.play(name, { ...opts, gain: gain * share, pan, front: !group });
    if (played && group) recent[group].load++;
    if (played && duck) hold(duck);
    window.__sfxLog?.push({ t: out.now(), from, name, played });
  }

  return {
    playSimEvent(e: SimEvent) {
      const cues = (CUES[e.type] as (e: SimEvent) => Cues)(e);
      for (const c of cues === null ? [] : Array.isArray(cues) ? cues : [cues]) play(e.type, c);
    },
    playUi: (name: UiSound) => play('ui', { name }),
  };
}

/** First match wins. null: the sim event or the handler behind the button has its own sound. */
const CLICKS: [string, UiSound | null][] = [
  ['#btn-wave, #btn-flipview, .fold-btn', null],
  ['[data-buy].short', 'denied'],
  ['[data-buy]', 'seal'],
  ['[data-card], [data-reroll], [data-skip], .collection-item', 'card'],
  ['[data-act], [data-level], [data-map], [data-end], [data-ending], [data-shop], .stab, #btn-collection, #btn-menu, #btn-reset', 'page'],
  ['button', 'tap'],
];
/** One listener for every button there is or will be. */
export function listenForClicks(playUi: (name: UiSound) => void) {
  document.addEventListener('click', (e) => {
    const el = e.target as Element;
    const name = CLICKS.find(([selector]) => el.closest(selector))?.[1];
    // After the handlers: switching the sound on is heard, switching it off is not.
    if (name) setTimeout(() => playUi(name));
  }, true);
  // The volume slider answers with a sample when it is let go.
  document.addEventListener('change', (e) => { if ((e.target as Element).id === 'menu-vol-sfx') playUi('tap'); });
}
