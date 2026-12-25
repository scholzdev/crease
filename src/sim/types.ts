// Data shapes of the headless simulation. Plain objects plus THREE math; no meshes, no DOM.
import type * as THREE from 'three';
import type { Fold } from '../foldEngine.ts';
import type { InkKey, TowerKey } from '../gameDefs.ts';
import type { Level } from '../levels.ts';
import type { Leg, Route } from './route.ts';

export type Side = 'top' | 'bottom';
/** See surfaceOf in rules.ts. */
export type Surface = 'open' | 'covered' | 'bottom';
export type TileBiome = 'vellum' | 'gold';
export type Biome = 'cream' | TileBiome;
export type EnemyKind = 'beetle' | 'boss' | 'scorpion' | 'glider' | 'hasami' | 'kamioru' | 'frog' | 'snail';

/** Everything from outside the level that changes the rules: upgrade cards, mastery, run progression, shop, dev cheats. */
export interface Bonuses {
  /** Owned upgrade cards: card id -> its values. */
  cards: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Ink of newly placed ink towers. */
  ink: InkKey;
  masteryKills: Partial<Record<TowerKey, number>>;
  runKills: Partial<Record<TowerKey, number>>;
  /** Owned shop item ids. */
  owned: readonly string[];
  /** Extra start paper (the reward draft's skip bonus). */
  startPaper: number;
  /** `?dev`: infinite paper, every move offered, higher caps. */
  dev: boolean;
}

/** A snappable crease line. */
export interface FoldCandidate {
  a: THREE.Vector2;
  b: THREE.Vector2;
  px: number;
  pz: number;
  nx: number;
  nz: number;
  label?: string;
}
export type CreaseLine = Pick<FoldCandidate, 'px' | 'pz' | 'nx' | 'nz'>;

export interface SimFold extends Fold {
  id: number;
  paid: number;
  /** The sheet came with it (level.starterFolds). */
  given: boolean;
  uses: number;
  a: THREE.Vector2;
  b: THREE.Vector2;
  active: boolean;
  cooldown: number;
  stampFired: boolean;
  /** Seconds until a crease a snail crossed goes limp; 0 while it is dry. */
  soak: number;
}

export interface SimTower {
  id: number;
  col: number;
  row: number;
  x: number;
  z: number;
  type: TowerKey;
  level: number;
  cooldown: number;
  /** Quarter turns. */
  facing: number;
  worldPos: THREE.Vector3;
  /** Orientation of the paper under the tower, without its facing. */
  quat: THREE.Quaternion;
  paid: boolean;
  ink: InkKey | null;
  kills: number;
  wallBoost: boolean;
  /** undefined until the first step, so a tower placed on bad ground does not announce it. */
  dormant: boolean | undefined;
  /** Seconds its tile stays cut by Hasami; it sleeps that long. */
  cutTimer: number;
  currentSide: Side;
  snapFold: SimFold | null | undefined;
  snapOpen: boolean | undefined;
}

/** Hasami marks a crease, or the tile of a tower when the sheet has no crease. Kami-Oru marks a crease he is about to break open. */
export type CutTarget = { fold: SimFold; tower: null } | { fold: null; tower: SimTower };
export type CutTell = CutTarget & {
  /** 0 when he starts to draw the line, 1 when he cuts. */
  phase: number;
  /** His health when the tell began. */
  hp: number;
};

export interface SimEnemy {
  id: number;
  kind: EnemyKind;
  /** Index into routes: the road it walks. */
  road: number;
  leg: Leg;
  /** Arc length on the current leg. */
  dist: number;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  isFlying: boolean;
  isUnderside: boolean;
  isChewer: boolean;
  hasChewed: boolean;
  chewAtDist: number;
  chewTimer: number;
  currentSide: Side;
  /** Pressed under a shut flap: nothing can hit it, unless a lantern shines there. */
  covered: boolean;
  /** Hidden by paper, on its other face or under a flap, and in a lantern's light: every tower can hit it, and its shape shows through. */
  lit: boolean;
  stunTimer: number;
  /** Game time of its last fall off a wall. */
  fellAt: number;
  /** Game time a gust last moved it, and where a headwind left it: the next one leaves it further on. */
  blownAt: number;
  blownTo: { leg: Leg; dist: number } | null;
  /** The frog: seconds left of his crouch before a crease, then seconds left in the air. */
  crouch: number;
  leap: number;
  slowTimer: number;
  slowMult: number;
  worldPos: THREE.Vector3;
  dead: boolean;
  stuckTimer: number;
  glidePos: THREE.Vector3;
  glideGoal: THREE.Vector3;
  inkVuln: number;
  inkGold: number;
  burnTimer: number;
  burnDps: number;
  paperBonus: number;
  speedMult: number;
  repelledWalls: Set<number>;
  /** Hasami: game seconds until he picks his next cut. */
  cutTimer: number;
  tell: CutTell | null;
  /** Kami-Oru: how many bends of the road he has stopped at, and how many skins he has shed. */
  seals: number;
  skins: number;
}

interface ProjectileBase {
  tower: SimTower;
  pos: THREE.Vector3;
  speed: number;
  damage: number;
  side: Side | null;
  splash: number;
  color: number;
  life: number;
}
export interface PiercingProjectile extends ProjectileBase {
  pierce: true;
  dir: THREE.Vector3;
  flatDir: THREE.Vector3;
  hitIds: Set<number>;
}
export interface HomingProjectile extends ProjectileBase {
  pierce: false;
  target: SimEnemy;
  isInk: boolean;
  slow: { mult: number; time: number } | undefined;
}
export type SimProjectile = PiercingProjectile | HomingProjectile;

export interface InkBlotch {
  id: number;
  x: number;
  z: number;
  /** The face of the sheet it is wet on. */
  side: Side;
  age: number;
  dur: number;
  stampedBy: Set<number>;
  isRorschach: boolean;
  ink: InkKey;
  tower: SimTower | null;
  /** Spread by a gust or by soaked paper: 1.5 times as wide. */
  wide: boolean;
  /** It ran on soaked paper and stays 1.5 times as long. */
  ran: boolean;
}

export interface KirigamiTile {
  col: number;
  row: number;
  x: number;
  z: number;
}

export interface WingCfg {
  w: number;
  d: number;
  cx: number;
  cz: number;
  axis: 'x' | 'z';
  hinge: number;
  label: string;
}

/** A paper flap unfolded at a board edge, adding tiles outside the 8x8 grid. */
export interface PaperTab {
  id: number;
  edge: string;
  len: number;
  tiles: { col: number; row: number }[];
  cfg: WingCfg;
  biome: TileBiome;
}

export interface SimState {
  level: Level;
  bonuses: Bonuses;
  rng: () => number;
  /** One per road, in the order of level.roads. */
  routes: Route[];
  /** Filled by commands and step(); the caller drains it. */
  events: SimEvent[];
  gold: number;
  /** Paper spent so far; what a refund gives back still counts as spent. */
  spent: number;
  lives: number;
  waveIndex: number;
  waveActive: boolean;
  paused: boolean;
  speedMult: 1 | 2;
  /** Per stream of the current wave (streamsOf): walkers still to come, seconds to the next, whether its boss has come. Kept after the wave. */
  spawns: { left: number; timer: number; bossSpawned: boolean }[];
  glidersRemaining: number;
  gliderTimer: number;
  globalStampCd: number;
  gameOver: boolean;
  /** Game seconds since the level started. */
  time: number;
  folds: SimFold[];
  /** Wear of creases unfolded during this wave, by fold line: buying one again does not rest the paper. */
  wear: Map<string, number>;
  /** Limp creases by fold line: seconds until the paper has dried and folds again. */
  limp: Map<string, number>;
  /** Fold lines Kami-Oru has broken open: they stay flat for as long as he lives. */
  cracked: Set<string>;
  towers: SimTower[];
  enemies: SimEnemy[];
  projectiles: SimProjectile[];
  inkBlotches: InkBlotch[];
  kirigami: Map<string, KirigamiTile>;
  goldSeals: Set<string>;
  tabs: PaperTab[];
  tileBiomes: Map<string, TileBiome>;
  masteryKills: Partial<Record<TowerKey, number>>;
  runKills: Partial<Record<TowerKey, number>>;
  nextId: number;
}

export type SimEvent =
  | { type: 'towerPlaced'; tower: SimTower; free: boolean }
  | { type: 'towerUnfolded'; tower: SimTower; refund: number | null }
  | { type: 'towerUpgraded'; tower: SimTower }
  | { type: 'towerRotated'; tower: SimTower }
  | { type: 'towerDormant'; tower: SimTower; covered: boolean }
  | { type: 'towerSnapped'; tower: SimTower; radius: number }
  /** A pinwheel's gust: who it moved, knocked out of the air or blew off a wall, how far along its road each walker went (back is negative), and how many puddles it spread. */
  | { type: 'towerGusted'; tower: SimTower; blown: SimEnemy[]; shoved: { enemy: SimEnemy; by: number }[]; spread: number }
  | { type: 'towerFired'; tower: SimTower; target: SimEnemy; projectile: SimProjectile; boosted: boolean }
  | { type: 'prismFired'; tower: SimTower; target: SimEnemy; beams: { a: THREE.Vector3; b: THREE.Vector3; bounce: number }[]; hits: { pos: THREE.Vector3; bounce: number }[] }
  | { type: 'pierceHit'; pos: THREE.Vector3 }
  | { type: 'splashHit'; pos: THREE.Vector3; color: number; radius: number }
  | { type: 'inkChained'; from: THREE.Vector3; to: THREE.Vector3 }
  | { type: 'enemySpawned'; enemy: SimEnemy }
  | { type: 'enemyDied'; enemy: SimEnemy; killer: SimTower | null; reward: number }
  | { type: 'enemyLeaked'; enemy: SimEnemy; livesLost: number }
  | { type: 'enemyChewing'; enemy: SimEnemy; x: number; z: number }
  | { type: 'enemyDived'; enemy: SimEnemy }
  /** A walker hidden by paper came into a lantern's light. */
  | { type: 'enemyLit'; enemy: SimEnemy }
  /** The frog's tell before a crease, and his take-off right after. */
  | { type: 'enemyCrouched'; enemy: SimEnemy }
  | { type: 'enemyLeapt'; enemy: SimEnemy }
  /** A snail crossed this crease; creaseLimp follows when it opens by itself. */
  | { type: 'creaseSoaked'; fold: SimFold; enemy: SimEnemy }
  | { type: 'creaseLimp'; fold: SimFold }
  /** The limp crease has dried: from now on it can be raised again. */
  | { type: 'creaseDry'; fold: SimFold }
  | { type: 'gliderCrashed'; enemy: SimEnemy }
  | { type: 'wallCrushed'; fold: SimFold; enemy: SimEnemy }
  | { type: 'wallHeld'; fold: SimFold; enemy: SimEnemy }
  /** Kami-Oru stands at a bend and a crack runs along this crease; enemy.tell holds it and the phase until it breaks or holds. */
  | { type: 'creaseCracking'; enemy: SimEnemy; fold: SimFold }
  /** He has broken the crease open (`stood`: it was standing and fell). It stays flat while he lives. A braced wall answers with wallHeld instead. */
  | { type: 'creaseCracked'; enemy: SimEnemy; fold: SimFold; stood: boolean }
  /** His death mends every crease he broke. */
  | { type: 'creasesMended' }
  /** A skin came off him and these gliders took off on the level's lanes. */
  | { type: 'bossShed'; enemy: SimEnemy; gliders: SimEnemy[] }
  /** Hasami draws his line; enemy.tell holds the target and the phase until the cut. */
  | { type: 'bossTell'; enemy: SimEnemy; target: CutTarget }
  /** A cut crease is gone right after (foldRemoved, torn), a cut tile puts its tower to sleep. */
  | { type: 'bossCut'; enemy: SimEnemy; target: CutTarget }
  /** Enough damage during the tell: no cut, and he is stunned. */
  | { type: 'bossBroken'; enemy: SimEnemy; target: CutTarget }
  /** The player took the target away during the tell: he cuts thin air where it was, and is stunned for a moment. */
  | { type: 'bossMissed'; enemy: SimEnemy; target: CutTarget }
  | { type: 'foldAdded'; fold: SimFold; index: number }
  | { type: 'foldToggled'; fold: SimFold; worn: boolean; salvo: boolean }
  | { type: 'foldRemoved'; fold: SimFold; refund: number | null; torn: boolean }
  /** A flip opened with walkers on its back: they drop to the top side below. */
  | { type: 'shakenOff'; fold: SimFold; enemies: SimEnemy[] }
  /** It hung on this wall, `height` over the sheet at `from`, when the wall gave way or a gust took it; by now it lies at the crease. */
  | { type: 'enemyFell'; enemy: SimEnemy; fold: SimFold; from: THREE.Vector3; height: number }
  /** A flip with a detour fell shut (`open` false) or opened; the way leads from `from` to `to` either way. */
  | { type: 'routeChanged'; detour: number; open: boolean }
  | { type: 'foldReady'; fold: SimFold }
  /** squashed counts the enemies it hit; null while the stamp damage is on cooldown. */
  | { type: 'foldStamped'; fold: SimFold; center: THREE.Vector3; radius: number; mirrored: number; squashed: number | null }
  | { type: 'kirigamiCut'; tile: KirigamiTile }
  | { type: 'tabUnfolded'; tab: PaperTab }
  | { type: 'goldSealsPlaced'; tiles: string[] }
  | { type: 'cardTaken'; id: string }
  | { type: 'waveStarted'; index: number }
  | { type: 'waveCleared'; index: number; last: boolean }
  | { type: 'gameLost' };

export type Result<R extends string, T extends object = object> = ({ ok: true } & T) | { ok: false; reason: R };

export type PlaceTowerReason = 'towersLocked' | 'notOffered' | 'towerLimit' | 'outOfBounds' | 'road' | 'occupied' | 'flipLandsOnRoad' | 'badGround' | 'covered' | 'wet' | 'noPaper';
export type TowerReason = 'towersLocked' | 'unknownTower';
export type UpgradeReason = TowerReason | 'maxLevel' | 'noPaper';
export type AddFoldReason = 'blockedByTower' | 'duplicate' | 'wouldTear' | 'flipLandsOnRoad' | 'coversRoadEnd' | 'flapInTheWay' | 'goldTooStiff' | 'maxFolds' | 'tired' | 'limp' | 'cracked' | 'noPaper';
export type ToggleFoldReason = 'noFold' | 'gameOver' | 'tired' | 'limp' | 'cracked' | 'cooldown' | 'flapInTheWay';
export type RemoveFoldReason = 'noFold' | 'gameOver' | 'given';
export type KirigamiReason = 'outOfBounds' | 'road' | 'notOffered' | 'alreadyCut' | 'maxCuts' | 'noPaper';
export type StartWaveReason = 'waveActive' | 'gameOver' | 'noWaves';
