// Shapes of the live game objects main.ts builds and pushes into its arrays.
import type * as THREE from 'three';
import type { TowerKey, TowerDef, InkKey } from './gameDefs.ts';
import type { Fold } from './foldEngine.ts';
import type { createInkBrushVariant } from './inkBrushVariants.ts';

export type Side = 'top' | 'bottom';
export type ToolMode = 'tower' | 'fold' | 'kirigami';
export type Biome = 'cream' | 'vellum' | 'gold';
export type TileBiome = 'vellum' | 'gold';

// A crease the player placed. Fold's world frame is filled in by updateFoldFrames, right after the crease is added.
export interface CustomFold extends Fold {
  id: number;
  flapSpan: number;
  paid: number;
  uses: number;
  a: THREE.Vector2;
  b: THREE.Vector2;
  active: boolean;
  cooldown: number;
  stampCd: number;
  stampFired: boolean;
  lineMesh: THREE.Line;
}

export type NewFold = Omit<CustomFold, 'worldP' | 'worldN' | 'worldA' | 'worldUp'>;
export type CreaseLine = Pick<Fold, 'px' | 'pz' | 'nx' | 'nz'>;

// A snappable crease line offered while hovering in fold mode.
export interface FoldCandidate {
  a: THREE.Vector2;
  b: THREE.Vector2;
  px: number;
  pz: number;
  nx: number;
  nz: number;
  label?: string;
}

export interface WingCfg {
  w: number;
  d: number;
  cx: number;
  cz: number;
  axis: string;
  hinge: number;
  label: string;
}

export interface PaperTab {
  edge: string;
  len: number;
  tiles: { col: number; row: number }[];
  cfg: WingCfg;
  geo: THREE.PlaneGeometry;
  base: Float32Array;
  mesh: THREE.Mesh;
  biome: TileBiome;
  progress: number;
}

export interface KirigamiTile {
  col: number;
  row: number;
  x: number;
  z: number;
  mesh: THREE.Group;
}

export interface Tower {
  col: number;
  row: number;
  x: number;
  z: number;
  type: TowerKey;
  def: TowerDef;
  level: number;
  mesh: THREE.Group;
  cooldown: number;
  pop: number;
  facing: number;
  facingTurns: number;
  facingAngle: number;
  worldPos: THREE.Vector3;
  paid: boolean;
  ink: InkKey | null;
  inkBrush: Awaited<ReturnType<typeof createInkBrushVariant>> | null;
  kills?: number;
  wallBoost?: boolean;
  dormant?: boolean;
  currentSide?: Side;
  snapFold?: CustomFold | null;
  snapOpen?: boolean;
}

// Beetles, scorpions and gliders share this shape. A glider has no chew or slow fields and a walker no glide fields:
// the spawn functions build them without, and the code only reads each kind's own.
export interface Enemy {
  id: number;
  mesh: THREE.Group;
  ghostRing: THREE.Mesh | null;
  dist: number;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  isBoss: boolean;
  isScorpion: boolean;
  isGlider: boolean;
  isFlying: boolean;
  isUnderside: boolean;
  isChewer: boolean;
  hasChewed: boolean;
  chewAtDist: number;
  chewTimer: number;
  currentSide: Side;
  stunTimer: number;
  slowTimer: number;
  slowMult: number;
  walkCycle: number;
  worldPos: THREE.Vector3;
  dead: boolean;
  stuckTimer: number;
  glidePos: THREE.Vector3;
  glideGoal: THREE.Vector3;
  inkVuln?: number;
  inkGold?: number;
  burnTimer?: number;
  burnDps?: number;
  bleedTimer?: number;
  paperBonus?: number;
  lastSpeedMult?: number;
  repelledWalls?: Set<number>;
}

type ProjectileMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

interface ProjectileBase {
  tower: Tower;
  mesh: ProjectileMesh;
  pos: THREE.Vector3;
  speed: number;
  damage: number;
  side?: Side | null;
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
  target: Enemy;
  isInk: boolean;
  slow?: TowerDef['slow'];
}
export type Projectile = PiercingProjectile | HomingProjectile;

export interface FxRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
  dur: number;
  maxRadius: number;
}
export interface LaserBeam {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  age: number;
  dur: number;
}
export interface Confetti {
  mesh: THREE.Mesh<THREE.ConeGeometry, THREE.MeshStandardMaterial>;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  age: number;
  dur: number;
}
export interface Placed {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  x: number;
  z: number;
}
export interface InkBlotch {
  id: number;
  mesh: THREE.Group;
  mainDisc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  goldCoreDisc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  x: number;
  z: number;
  side: Side;
  age: number;
  dur: number;
  stampedBy: Set<number>;
  isRorschach: boolean;
  ink: InkKey;
  tower: Tower | null;
}
export interface RoadSegment {
  a: THREE.Vector2;
  b: THREE.Vector2;
  len: number;
  startDist: number;
}
export interface HoveredTile {
  col: number;
  row: number;
  valid: boolean;
  siteReason: string | null | undefined;
}

export interface GameState {
  gold: number;
  lives: number;
  waveIndex: number;
  waveActive: boolean;
  paused: boolean;
  speedMult: number;
  toolMode: ToolMode | null | undefined;
  toolType: string | null | undefined;
  spawnRemaining: number;
  spawnTimer: number;
  glidersRemaining: number;
  gliderTimer: number;
  globalStampCd: number;
  bossSpawned: boolean;
  gameOver: boolean;
  relics: Set<string>;
  placementFacing: number;
}

// What traverse callbacks read off any object: three's isMesh / isLineSegments flags tell the shapes apart.
export type PreviewMat = THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number };
type MeshLike = THREE.Object3D & { isMesh: true; geometry?: THREE.BufferGeometry; material?: PreviewMat | PreviewMat[] };
type LineLike = THREE.Object3D & {
  isMesh?: false;
  isLineSegments?: boolean;
  geometry?: THREE.BufferGeometry;
  material?: PreviewMat;
};
export type MaterialHolder = MeshLike | LineLike;
