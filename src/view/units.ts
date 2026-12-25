// Meshes of everything that stands on the sheet: towers, enemies, shots, ink, holes, seals and kirigami platforms.
// They follow the sim's objects; nothing here feeds back into the game.
import * as THREE from 'three';
import { INK_TYPES, TOWER_DEFS, pointToSegDist } from '../gameDefs.ts';
import type { InkKey, TowerKey } from '../gameDefs.ts';
import type { PaperMats } from '../origamiModels.ts';
import { ENEMIES, FROG, HASAMI, SNAIL, TOP_Y, faceOf, footY, leapHeight, wallInTheAir } from '../sim/enemies.ts';
import type { Leg } from '../sim/route.ts';
import { tileBiome, tileKey, tileToCenter } from '../sim/rules.ts';
import type { EnemyKind, InkBlotch, KirigamiTile, SimEnemy, SimProjectile, SimState, SimTower } from '../sim/types.ts';
import type { MaterialHolder } from '../types.ts';
import { DART_GEO, ORB_GEO, PIERCE_ORB_GEO } from './fx.ts';
import { BEETLE_BOSS, CHEWER, UNDERSIDE, createBeetleMesh } from './models/beetle.ts';
import type { BeetleLook } from './models/beetle.ts';
import { createCraneMesh } from './models/crane.ts';
import { createFrogMesh } from './models/frog.ts';
import { createGliderMesh } from './models/glider.ts';
import { createHasamiMesh } from './models/hasami.ts';
import { createKamioruMesh } from './models/kamioru.ts';
import { createInkMesh } from './models/ink.ts';
import { createLanternMesh } from './models/lantern.ts';
import { createMortarMesh } from './models/mortar.ts';
import { attachPaperFx } from './models/paperFx.ts';
import type { PaperFx } from './models/paperFx.ts';
import { createPinwheelMesh } from './models/pinwheel.ts';
import { createPrismMesh } from './models/prism.ts';
import { createRidgeMesh } from './models/ridge.ts';
import { createScorpionMesh } from './models/scorpion.ts';
import { createSnailMesh } from './models/snail.ts';
import { createSnapperMesh } from './models/snapper.ts';
import { createStaplerMesh } from './models/stapler.ts';
import type { EnemyState, TowerState } from './models/kit.ts';
import { createWatchtowerMesh } from './models/watchtower.ts';
import type { Paper } from './paper.ts';
import { pull, spring } from './spring.ts';
import type { Spring } from './spring.ts';

/** A beetle boss seen from the underside keeps its size and horn, in ghost paper. */
const BOSS_UNDERSIDE: BeetleLook = { ...UNDERSIDE, key: 'boss-underside', size: BEETLE_BOSS.size, front: BEETLE_BOSS.front, gape: BEETLE_BOSS.gape };
/** The look of a beetle, or undefined for the standard one. */
function beetleLookFor(e: SimEnemy): BeetleLook | undefined {
  if (e.isUnderside) return e.kind === 'boss' ? BOSS_UNDERSIDE : UNDERSIDE;
  if (e.isChewer) return CHEWER;
  return ENEMIES[e.kind].boss ? BEETLE_BOSS : undefined;
}
/** Nearing a single raised wall is the scorpion's tell; it strikes when it crushes or is held by one. */
function wallTell(s: SimState, e: SimEnemy): number {
  const at = s.routes[e.road].sample(e.leg, e.dist);
  let near = 0;
  for (const f of s.folds) {
    if (f.type !== 'wall' || !f.active || f.progress < 0.7) continue;
    near = Math.max(near, THREE.MathUtils.clamp(1 - (pointToSegDist(at.x, at.y, f.a, f.b) - 2.15) / 1.6, 0, 1));
  }
  return near;
}
/** Nearing where it starts to chew is a chewer's tell; it bites on loop for as long as it is chewing. */
function chewState(e: SimEnemy): { tell: number; strike: number } {
  if (!e.isChewer || e.hasChewed) return { tell: 0, strike: 0 };
  if (e.chewTimer > 0) return { tell: 1, strike: 1 - e.chewTimer / 0.65 };
  return { tell: THREE.MathUtils.clamp(1 - (e.chewAtDist - e.dist) / 2.4, 0, 1), strike: 0 };
}

/** What Hasami acts out on top of walking, and how long it takes. */
const ACT_SECONDS = { enter: 0.9, cut: 0.55, broken: HASAMI.stun, missed: HASAMI.missStun };
export type HasamiAct = keyof typeof ACT_SECONDS;
type Pose = Required<Pick<EnemyState, 'tell' | 'strike' | 'stagger' | 'look' | 'crouch'>>;

export const TOWER_MESH_FACTORIES: Record<TowerKey, (mats: PaperMats) => THREE.Group> = {
  watchtower: createWatchtowerMesh,
  crane: createCraneMesh,
  mortar: createMortarMesh,
  prism: createPrismMesh,
  ink: () => createInkMesh(),
  ridge: createRidgeMesh,
  snapper: createSnapperMesh,
  stapler: createStaplerMesh,
  pinwheel: createPinwheelMesh,
  lantern: createLanternMesh,
};
/** Every kind that is not a beetle in one of its looks. */
const ENEMY_MESH_FACTORIES: Partial<Record<EnemyKind, () => THREE.Group>> = {
  scorpion: createScorpionMesh,
  glider: createGliderMesh,
  hasami: createHasamiMesh,
  kamioru: createKamioruMesh,
  frog: createFrogMesh,
  snail: createSnailMesh,
};

/** A tower or an enemy: something folded, with the paper effects once it needs them. */
interface Piece {
  mesh: THREE.Group;
  fx: PaperFx | null;
}
interface TowerView extends Piece {
  /** 1 a flat sheet, 0 the standing tower. */
  flat: number;
  /** 1 at a shot, then back to 0. */
  fire: number;
  charge: number;
  /** Direction to the last target on the board; null until the first shot. */
  aim: number | null;
  /** 0..1, eased into the model's scale. */
  pop: number;
  /** Counts on past 4, so the model always turns the short way. */
  quarterTurns: number;
  angle: number;
  /** Its top is a weight on a spring: it stays behind when the paper moves, so the tower sways and gives. Null until it stands. */
  top: [Spring, Spring, Spring] | null;
  /** 1 while it sleeps on a tile Hasami has cut, 0 upright. */
  slump: number;
}
interface EnemyView extends Piece {
  /** The way walked, and 0..1 for walking and for being in the air. */
  walked: number;
  moving: number;
  air: number;
  shownLeg: Leg;
  shownDist: number;
  /** Where it stands on the flat sheet. */
  foot: THREE.Vector3;
  shownHp: number;
  /** 1 at a hit, then back to 0. */
  hurt: number;
  /** 1 at a scorpion's crush, then back to 0. */
  strike: number;
  /** Hasami: his act, and how far his arms are up and turned to the target. */
  act: { kind: HasamiAct; age: number } | null;
  tell: number;
  look: number;
  flying: boolean;
  /** Share of its height the paper above leaves it, 0..1. */
  room: number;
  /** 1 a flat sheet at the gate, 0 unfolded; only Hasami and Kami-Oru make an entrance. */
  birth: number;
  prevLeg: Leg;
  prevDist: number;
  /** Road a gust has moved it that the picture has not caught up with yet: it slides there instead of jumping. */
  blown: number;
  /** Its ink shadow through the paper, made when the paper first hides it. */
  shade: THREE.SkinnedMesh | null;
  /** 1 while it clings to moving paper, and its height, which bobs after that. */
  grip: number;
  bob: Spring;
  /** Thrown off an opening flap: rides it from (x, y, z) on the flat sheet until it stands up, then falls from `from`. */
  /** lift: how high the arc rises at least, for a glider that has a wall to clear. */
  fall: { x: number; y: number; z: number; age: number; from: THREE.Vector3 | null; lift?: number } | null;
  prevPos: THREE.Vector3;
}
/** A body after the sim has removed the enemy. It stays on its spot of the sheet, also while that moves. */
interface DyingView extends Piece {
  age: number;
  foot: THREE.Vector3;
  /** From that spot to the body: a plane drops, a walker is already down. */
  lift: THREE.Vector3;
  turn: THREE.Quaternion;
  height: number;
  /** A big body takes longer. */
  slow: number;
}
interface ShotView {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  prevPos: THREE.Vector3;
  from: THREE.Vector3;
}
type Disc = THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
interface BlotchView {
  mesh: THREE.Group;
  main: Disc;
  core: Disc;
  ink: InkKey;
}
/** Something lying still on the sheet. */
interface Decal {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  y: number;
}

const _quat = new THREE.Quaternion();
const _ahead = new THREE.Vector3();
const _back = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _eye = new THREE.Vector3();

/** lookAt for a child of the board, whose points need a trip through world space once the board is turned over. */
export function lookAtLocal(obj: THREE.Object3D, target: THREE.Vector3) {
  obj.lookAt(obj.parent!.localToWorld(_aim.copy(target)));
}

/** How much of a model of this height fits between the closing layers, 0..1. */
const roomFor = (gap: number | undefined, height: number) => (gap === undefined ? 1 : THREE.MathUtils.clamp((gap - 0.08) / height, 0, 1));
/** Just above the road ribbon of either face. */
/** A hole is bitten into the road: it lies on the road ribbon, not under it. */
const HOLE_Y = 0.072;
const SHADE_TOP = 0.085;
const SHADE_BOTTOM = -0.068;
const LEVEL = new THREE.Vector3(0, 1, 0);
const SHADE_COPIES = 6;
// Many thin, slightly shifted copies in one draw: full ink where they all meet, a soft edge where only some do.
const shadeMaterial = (color: number, opacity: number) => {
  const m = new THREE.MeshBasicMaterial({ color, opacity, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
      float shift = 0.065 * sqrt(float(gl_InstanceID) / ${SHADE_COPIES}.0);
      transformed.xz += shift * vec2(cos(2.4 * float(gl_InstanceID)), sin(2.4 * float(gl_InstanceID)));`);
  };
  m.customProgramCacheKey = () => 'paper-shade';
  m.userData.shared = true;
  return m;
};
/** Blue ink on the pale face, near black on the indigo one, weaker through two layers. */
const SHADE_ON_TOP = shadeMaterial(0x465170, 0.13);
const SHADE_ON_BACK = shadeMaterial(0x0e0e16, 0.15);
const SHADE_ON_FLAP = shadeMaterial(0x1d1c26, 0.12);
/** In the light of a lantern the paper is a shadow screen: who walks behind it stands on it in full ink. */
const SHADE_LIT = shadeMaterial(0x24160a, 0.36);
const shadeGeos = new WeakMap<THREE.BufferGeometry, THREE.InstancedBufferGeometry>();
function shadeGeoOf(body: THREE.BufferGeometry) {
  let geo = shadeGeos.get(body);
  if (!geo) {
    geo = new THREE.InstancedBufferGeometry();
    geo.instanceCount = SHADE_COPIES;
    for (const name of ['position', 'skinIndex', 'skinWeight']) geo.setAttribute(name, body.getAttribute(name));
    geo.userData.shared = true;
    shadeGeos.set(body, geo);
  }
  return geo;
}
const UNFOLD_SECONDS = 0.35;
const SHOT_SECONDS = 0.35;
/** How high a lobbed shell's arc tops out above its straight way: enough to clear a full ridge (1.2 high) that stands right in front of the target. */
const LOB = { least: 0.7, perUnit: 0.35, most: 2.4 };
const CHARGE_SECONDS = 0.3;
const HURT_SECONDS = 0.35;
/** Puddles and creases take less than this in one frame, the weakest shot takes more. */
const HIT_HP = 5;
const CRUMPLE_SECONDS = 0.3;
const STRIKE_SECONDS = 0.4;
const BODY_SECONDS = 0.45;
const RIDE_SECONDS = 0.2;
const FALL_SECONDS = 0.42;

/** Height of the weight that sways, and the most a tower leans. */
const TOP_HEIGHT = 1.2;
const MOST_SWAY = 0.38;

const popEase = (k: number) => 1 - Math.pow(1 - k, 3);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export function createUnits(scene: THREE.Object3D, mats: PaperMats, paper: Paper) {
  const towers = new Map<SimTower, TowerView>();
  const enemies = new Map<SimEnemy, EnemyView>();
  const dying = new Set<DyingView>();
  const shots = new Map<SimProjectile, ShotView>();
  const blotches = new Map<InkBlotch, BlotchView>();
  const decals: Decal[] = [];
  const kirigami = new Map<string, Decal & { age: number }>();

  let clock = 0; // game seconds, for idle motion
  /** Removes a mesh and frees what it owns; what is marked as shared stays. */
  function drop(obj: THREE.Object3D | null) {
    if (!obj) return;
    scene.remove(obj);
    obj.traverse((child: MaterialHolder) => {
      if (child.geometry && !child.geometry.userData?.shared) child.geometry.dispose();
      for (const m of [child.material ?? []].flat()) if (!m.userData.shared) m.dispose();
    });
  }

  const fxOf = (v: Piece) => (v.fx ??= attachPaperFx(v.mesh));
  function discard(v: Piece) {
    v.fx?.dispose();
    drop(v.mesh);
  }

  function rootOf<T>(raycaster: THREE.Raycaster, views: Map<T, { mesh: THREE.Object3D }>): T | null {
    const hit = raycaster.intersectObjects([...views.values()].map((v) => v.mesh), true)[0];
    if (!hit) return null;
    let root = hit.object;
    while (root.parent && root.parent !== scene) root = root.parent;
    for (const [unit, v] of views) if (v.mesh === root) return unit;
    return null;
  }

  function flatDisc(radius: number, segs: number, color: number, opacity: number, y: number): Disc {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, segs),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = y;
    return disc;
  }

  function addDecal(mesh: THREE.Mesh, x: number, z: number, y: number) {
    mesh.geometry.rotateX(-Math.PI / 2);
    scene.add(mesh);
    decals.push({ mesh, x, z, y });
  }

  function createKirigamiMesh() {
    const group = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow: boolean) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      group.add(mesh);
      return mesh;
    };
    const recessMat = new THREE.MeshStandardMaterial({ color: 0x223044, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
    add(new THREE.PlaneGeometry(1.62, 1.62), recessMat, 0, 0.032, 0, false).rotation.x = -Math.PI / 2;

    // Vermilion dashed scissor-cut line around the opening
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, z]) => new THREE.Vector3(x * 0.84, 0.042, z * 0.84));
    const cutLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(corners),
      new THREE.LineDashedMaterial({ color: 0xb85346, dashSize: 0.16, gapSize: 0.1 })
    );
    cutLine.computeLineDistances();
    group.add(cutLine);

    // Pop-up paper bridge: platform, two supports, gold crease trim
    add(new THREE.BoxGeometry(1.56, 0.06, 1.56), mats.whitePaper, 0, 1.15, 0, true);
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(1.6, 0.025, 0.04), mats.goldFoil, 0, 1.18, side * 0.76, false);
      add(new THREE.BoxGeometry(1.56, 1.15, 0.06), mats.creamPaper, 0, 0.575, side * 0.75, true);
    }
    return group;
  }

  function sway({ mesh, top: was }: TowerView, dt: number) {
    const upright = _ahead.set(0, TOP_HEIGHT, 0).applyQuaternion(mesh.quaternion);
    const goal = _aim.copy(mesh.position).add(upright).toArray();
    const top = was ?? (goal.map(spring) as [Spring, Spring, Spring]);
    if (dt > 0) top.forEach((s, i) => pull(s, goal[i], 24, 0.28, dt));
    const leans = _back.set(top[0].x, top[1].x, top[2].x).sub(mesh.position);
    mesh.scale.y *= THREE.MathUtils.clamp(leans.length() / TOP_HEIGHT, 0.8, 1.12);
    const angle = upright.angleTo(leans);
    if (angle > 1e-4) mesh.quaternion.premultiply(_quat.setFromAxisAngle(upright.cross(leans).normalize(), Math.min(angle, MOST_SWAY)));
    return top;
  }

  function syncTower(s: SimState, tw: SimTower, v: TowerView, gameDt: number, rawDt: number) {
    if (v.pop < 1) v.pop = Math.min(1, v.pop + rawDt * 6);
    v.mesh.scale.setScalar(popEase(v.pop) * (1 + (tw.level - 1) * 0.17));
    const room = roomFor(paper.layersAt(tw.x, tw.z)?.gap, 1.4);
    v.mesh.visible = room > 0.06;
    if (v.flat > 0) {
      v.flat = Math.max(0, v.flat - rawDt / UNFOLD_SECONDS);
      fxOf(v)[reducedMotion.matches ? 'fade' : 'unfold'](v.flat);
    }
    v.mesh.scale.y *= room;
    const crown = v.mesh.userData.pagodaCrown;
    if (crown) crown.visible = tw.level >= 3 || tileBiome(s, tw.col, tw.row) === 'gold';
    v.angle += (v.quarterTurns * (Math.PI / 2) - v.angle) * Math.min(1, rawDt * 14);
    paper.evalAt(tw.x, kirigami.has(tileKey(tw.col, tw.row)) ? 1.18 : 0.03, tw.z, v.mesh.position, v.mesh.quaternion);
    if (!reducedMotion.matches) v.top = sway(v, rawDt);
    const sleeps = tw.cutTimer > 0;
    if (!sleeps && v.slump > 0.9) v.pop = Math.min(v.pop, 0.78); // wakes with a jump
    v.slump += ((sleeps ? 1 : 0) - v.slump) * Math.min(1, gameDt * 9);
    v.mesh.scale.y *= 1 - 0.28 * v.slump;
    v.mesh.rotateX(0.34 * v.slump); // towards the side that hangs loose
    v.mesh.rotateY(v.angle);

    const { animate, head } = v.mesh.userData;
    v.fire = Math.max(0, v.fire - gameDt / SHOT_SECONDS);
    const draws = tw.cooldown > 0 && tw.cooldown < CHARGE_SECONDS ? 1 - tw.cooldown / CHARGE_SECONDS : 0;
    v.charge += (draws - v.charge) * Math.min(1, gameDt * 18);
    if (head && v.aim !== null) {
      const turn = v.aim - v.angle - head.rotation.y;
      head.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, gameDt * 16);
    }
    animate({ t: clock, dt: gameDt, charge: v.charge, fire: v.fire, lit: !tw.dormant } satisfies TowerState);
  }

  const enemyState = (v: EnemyView, dt: number, pose: Partial<Pose> = {}): EnemyState => ({
    t: clock, dt, moving: v.moving, phase: (v.walked / v.mesh.userData.stride) * Math.PI * 2, crouch: 0, air: v.air, tell: 0, strike: 0, hurt: v.hurt, ...pose,
  });

  /** Angle from the way he walks to what he is about to cut. */
  function lookAtTarget(e: SimEnemy, v: EnemyView) {
    if (!e.tell) return 0;
    const { fold, tower } = e.tell;
    if (tower) _ahead.copy(tower.worldPos);
    else {
      const along = fold.b.clone().sub(fold.a);
      const k = THREE.MathUtils.clamp((v.foot.x - fold.a.x) * along.x + (v.foot.z - fold.a.y) * along.y, 0, along.lengthSq()) / along.lengthSq();
      paper.evalAt(fold.a.x + along.x * k, 0, fold.a.y + along.y * k, _ahead);
    }
    _ahead.sub(v.mesh.position).applyQuaternion(_quat.copy(v.mesh.quaternion).invert());
    return THREE.MathUtils.clamp(Math.atan2(_ahead.x, _ahead.z), -1.1, 1.1);
  }

  function hasamiPose(e: SimEnemy, v: EnemyView, dt: number): Pose {
    v.tell += ((e.tell ? 1 : 0) - v.tell) * Math.min(1, dt * 7);
    v.look += (lookAtTarget(e, v) - v.look) * Math.min(1, dt * 5);
    const pose: Pose = { tell: v.tell, strike: 0, stagger: 0, look: v.look, crouch: 0 };
    if (e.stunTimer > 0) Object.assign(pose, { stagger: 0.3, crouch: 1 });
    if (!v.act) return pose;
    v.act.age += dt;
    const k = v.act.age / ACT_SECONDS[v.act.kind];
    switch (v.act.kind) {
      case 'enter': // arms up, one loud snip, arms down
        Object.assign(pose, { tell: Math.min(1, k * 4), strike: k < 0.45 ? 0 : 1 - (k - 0.45) / 0.55 });
        break;
      case 'cut':
        pose.strike = Math.min(1, 2 - 2 * k);
        break;
      case 'broken':
        Object.assign(pose, { stagger: 1 - k * k * k, crouch: 0 });
        break;
      case 'missed':
        Object.assign(pose, { strike: Math.min(1, 2 - 2 * k), stagger: k - 1, crouch: 0 });
    }
    if (k >= 1) v.act = null;
    return pose;
  }


  function syncHit(e: SimEnemy, v: EnemyView, gameDt: number) {
    const hit = v.shownHp - e.hp > HIT_HP && v.mesh.visible;
    v.shownHp = e.hp;
    if (!hit && v.hurt === 0) return;
    v.hurt = hit ? 1 : Math.max(0, v.hurt - gameDt / HURT_SECONDS);
    fxOf(v).flash(2 * v.hurt - 1); // over in half the time
  }

  function syncEnemy(s: SimState, e: SimEnemy, v: EnemyView, alpha: number, gameDt: number, rawDt: number) {
    const { mesh } = v;
    const { hpBg, hpFill, maxWidth } = mesh.userData;
    if (e.hp < e.maxHp) {
      const ratio = Math.max(0.0001, e.hp / e.maxHp);
      hpBg.visible = true;
      hpFill.scale.x = ratio * maxWidth;
      hpFill.center.x = 0.5 / ratio; // anchors the left edge to the frame's, whichever way the body faces
    }
    syncHit(e, v, gameDt);

    if (e.isFlying) {
      mesh.position.lerpVectors(v.prevPos, e.worldPos, alpha);
      v.foot.set(mesh.position.x, TOP_Y, mesh.position.z);
      lookAtLocal(mesh, _ahead.subVectors(e.glideGoal, e.worldPos).normalize().add(mesh.position));
      if (e.stuckTimer > 0) mesh.rotateX(0.38); // nose in the paper wall
      v.air += (1 - v.air) * Math.min(1, gameDt * 14);
      v.mesh.userData.animate(enemyState(v, gameDt));
      return;
    }

    if (v.flying) {
      v.flying = false;
      v.prevDist = e.dist; // it dropped onto the road here, it did not walk
      // From where it stuck it tumbles onto the road; off a wall it goes over the top edge, not through the paper.
      const wall = wallInTheAir(s, mesh.position.x, mesh.position.z);
      v.fall = { x: 0, y: 0, z: 0, age: RIDE_SECONDS, from: mesh.position.clone(), lift: wall ? 1.7 : 0 };
    }
    const sameLeg = v.prevLeg === e.leg;
    v.blown = sameLeg ? v.blown * Math.exp(-gameDt * 9) : 0;
    const dist = (sameLeg ? v.prevDist + (e.dist - v.prevDist) * alpha : e.dist) - v.blown;
    const route = s.routes[e.road];
    const at = route.sample(e.leg, dist);
    const flatY = footY(e);
    const down = faceOf(e) === 'bottom';
    v.foot.set(at.x, flatY, at.y);
    paper.standAt(at.x, flatY, at.y, mesh.position, _quat);
    if (!sameLeg) mesh.position.lerpVectors(v.prevPos, e.worldPos, alpha);

    const layers = down ? null : paper.layersAt(at.x, at.y);
    const room = Math.min(roomFor(layers?.gap, mesh.userData.height ?? 0.6), v.room + rawDt * 6); // coming out from under the edge takes a moment
    v.room = room;
    mesh.visible = room > 0.08;
    v.grip = Math.max(v.grip - rawDt * 4, reducedMotion.matches ? 0 : Math.min(1, paper.motionAt(at.x, at.y) / 5));
    pull(v.bob, 1 - 0.3 * v.grip, 24, 0.25, rawDt);
    if (e.kind === 'kamioru') mesh.userData.bodyGroup.scale.setScalar(1 - 0.13 * e.skins); // he is smaller by every skin he has shed
    mesh.scale.y = (e.stunTimer > 0 && !v.fall && e.kind !== 'hasami' && e.kind !== 'snail' ? 0.45 : 1) * room * v.bob.x; // he staggers, she pulls her head in
    if (mesh.visible) hpBg.scale.y = 1 / mesh.scale.y; // the body is squashed, its bar is not
    if (e.chewTimer <= 0) {
      // Measured between two points of the leg, so the last step before its end still has a direction.
      const legEnd = (e.leg === 'main' ? route.main : route.detours[e.leg].path).length;
      const back = route.sample(e.leg, Math.min(dist, legEnd - 0.15));
      const front = route.sample(e.leg, Math.min(dist, legEnd - 0.15) + 0.15);
      paper.standAt(back.x, flatY, back.y, _back);
      paper.standAt(front.x, flatY, front.y, _ahead).sub(_back).add(mesh.position);
      mesh.up.set(0, down ? -1 : 1, 0).applyQuaternion(_quat).transformDirection(scene.matrixWorld);
      lookAtLocal(mesh, _ahead);
    }
    if (v.shownLeg === e.leg) v.walked += Math.max(0, dist - v.shownDist);
    const settle = Math.min(1, gameDt * 14);
    v.moving += ((e.stunTimer > 0 || e.chewTimer > 0 || e.crouch > 0 ? 0 : 1) - v.moving) * settle;
    v.air += ((v.fall || e.leap > 0 ? 1 : 0) - v.air) * settle;
    mesh.position.y += leapHeight(e);
    if (e.kind === 'kamioru') v.tell += ((e.tell ? 1 : 0) - v.tell) * Math.min(1, gameDt * 5); // he rears up for as long as the crack runs
    const pose = e.kind === 'hasami' ? hasamiPose(e, v, gameDt) : e.kind === 'kamioru' ? { tell: v.tell, strike: v.strike } : e.kind === 'scorpion' ? { tell: wallTell(s, e), strike: v.strike } : e.kind === 'frog' ? { crouch: e.crouch > 0 ? Math.min(1, (FROG.crouch - e.crouch) / 0.12) : 0 } : e.kind === 'snail' ? { crouch: Math.max(v.hurt, e.stunTimer > 0 ? 1 : 0) } : chewState(e);
    mesh.userData.animate(enemyState(v, gameDt, v.grip > 0 && !v.fall ? { ...pose, crouch: Math.max((pose as Partial<Pose>).crouch ?? 0, v.grip) } : pose));
    mesh.userData.showBreak?.(e.tell && 1 - (e.tell.hp - e.hp) / (e.maxHp * HASAMI.breakAt));
    if (v.birth > 0) {
      v.birth = Math.max(0, v.birth - gameDt / 0.45);
      fxOf(v)[reducedMotion.matches ? 'fade' : 'unfold'](v.birth);
    }
    v.strike = Math.max(0, v.strike - gameDt / STRIKE_SECONDS);
    v.shownLeg = e.leg;
    v.shownDist = dist;

    if (v.fall) syncFall(v, v.fall, rawDt);
  }

  /** The second draw of a body, pressed flat onto the paper. It shares the bones, so its legs walk along. */
  function createShade(body: THREE.SkinnedMesh) {
    const shade = new THREE.SkinnedMesh(shadeGeoOf(body.geometry), SHADE_ON_TOP);
    shade.bind(body.skeleton, new THREE.Matrix4());
    shade.matrixAutoUpdate = false;
    shade.frustumCulled = false;
    shade.raycast = () => {};
    shade.onBeforeRender = () => void shade.bindMatrixInverse.copy(scene.matrixWorld).invert(); // bones end in world space, shade.matrix starts from the board
    scene.add(shade);
    return shade;
  }

  /** Washi is thin: whoever the paper hides from the camera shows through its outermost layer. `eye` is in board space. */
  function syncShade(e: SimEnemy, v: EnemyView, eye: THREE.Vector3) {
    const { x, z } = v.foot;
    const down = !e.isFlying && faceOf(e) === 'bottom';
    const layers = paper.layersAt(x, z);
    const onFlapBack = down && !!layers && layers.flap.x === x && layers.flap.y === z;
    let hidden: boolean;
    let ink = SHADE_ON_FLAP;
    if (layers && eye.y < 0) {
      hidden = !down || onFlapBack;
      _spot.set(x, SHADE_BOTTOM, z);
      _normal.copy(LEVEL);
    } else if (layers) {
      hidden = (!down && !v.mesh.visible) || e.lit; // whoever walks under the sheet below a shut flap is two sheets down: nothing shows through that but the light of a lantern
      paper.evalAt(layers.flap.x, SHADE_BOTTOM, layers.flap.y, _spot, _quat);
      _normal.copy(LEVEL).applyQuaternion(_quat);
    } else {
      paper.evalAt(x, 0, z, _spot, _quat);
      _normal.copy(LEVEL).applyQuaternion(_quat);
      const above = _aim.subVectors(eye, _spot).dot(_normal) > 0;
      hidden = above === down;
      _spot.addScaledVector(_normal, above ? SHADE_TOP : SHADE_BOTTOM);
      ink = above ? SHADE_ON_TOP : SHADE_ON_BACK;
    }
    // Frog and snail are folded without bones: they have no body to press flat, so nothing of them shows through.
    const body = hidden && !v.shade ? v.mesh.getObjectByProperty('isSkinnedMesh', true) : null;
    if (body) v.shade = createShade(body as THREE.SkinnedMesh);
    if (!v.shade) return;
    v.shade.visible = hidden;
    v.shade.material = e.lit ? SHADE_LIT : ink;
    const { x: a, y: b, z: c } = _normal;
    const d = _spot.dot(_normal);
    v.shade.matrix.set(1 - a * a, -a * b, -a * c, a * d, -a * b, 1 - b * b, -b * c, b * d, -a * c, -b * c, 1 - c * c, c * d, 0, 0, 0, 1);
  }

  // Over the place where it belongs: first on the rising flap, then through the air.
  function syncFall(v: EnemyView, fall: NonNullable<EnemyView['fall']>, rawDt: number) {
    fall.age += rawDt;
    if (fall.age >= RIDE_SECONDS + FALL_SECONDS) {
      v.fall = null;
      return;
    }
    if (!fall.from && fall.age < RIDE_SECONDS) {
      paper.evalAt(fall.x, fall.y, fall.z, v.mesh.position);
      return;
    }
    fall.from ??= new THREE.Vector3().copy(paper.evalAt(fall.x, fall.y, fall.z, _back));
    const drop = fall.from.y - v.mesh.position.y;
    const k = (fall.age - RIDE_SECONDS) / FALL_SECONDS;
    v.mesh.position.lerpVectors(fall.from, v.mesh.position, k);
    v.mesh.position.y += 4 * k * (1 - k) * Math.max(0.7, fall.lift ?? 0, (drop + 0.6) / 4); // from high up it speeds up as it falls
    v.mesh.rotateX(k * Math.PI * 2);
  }

  function syncShot(p: SimProjectile, v: ShotView, alpha: number, gameDt: number) {
    v.mesh.position.lerpVectors(v.prevPos, p.pos, alpha);
    if (p.pierce) {
      v.mesh.rotation.z -= gameDt * 10;
    } else if (TOWER_DEFS[p.tower.type].lobs) {
      // The sim flies a lobbed shell straight and lets it pass a ridge; drawn, it has to go over: a high arc on that straight way.
      const [flown, left] = [v.from.distanceTo(v.mesh.position), v.mesh.position.distanceTo(p.target.worldPos)];
      const late = (flown / (flown + left || 1)) ** 1.5; // the top comes late and the shell drops steeply, as a mortar's does
      const top = Math.min(LOB.most, LOB.least + LOB.perUnit * (flown + left));
      v.mesh.position.y += (p.side === 'bottom' ? -1 : 1) * top * 4 * late * (1 - late);
      v.mesh.rotation.x += gameDt * 7;
    } else {
      lookAtLocal(v.mesh, p.target.worldPos);
      v.mesh.rotateX(Math.PI / 2);
    }
  }

  function createBlotch(b: InkBlotch): BlotchView {
    const mesh = new THREE.Group();
    const main = flatDisc(1.15, 14, INK_TYPES[b.ink].color, 0.76, 0);
    const core = flatDisc(0.48, 10, INK_TYPES[b.ink].core, 0.82, 0.006);
    mesh.add(main, core);
    scene.add(mesh);
    return { mesh, main, core, ink: b.ink };
  }

  function syncBlotches(s: SimState) {
    const live = new Set(s.inkBlotches);
    for (const [b, v] of blotches) {
      if (live.has(b)) continue;
      drop(v.mesh);
      blotches.delete(b);
    }
    for (const b of s.inkBlotches) {
      let v = blotches.get(b);
      if (!v) blotches.set(b, (v = createBlotch(b)));
      if (v.ink !== b.ink) {
        v.ink = b.ink;
        v.main.material.color.setHex(INK_TYPES[b.ink].color);
        v.core.material.color.setHex(INK_TYPES[b.ink].core);
      }
      const fade = b.age > b.dur * 0.7 ? 1 - (b.age - b.dur * 0.7) / (b.dur * 0.3) : 1;
      v.mesh.scale.setScalar(THREE.MathUtils.lerp(v.mesh.scale.x, b.wide ? SNAIL.inkRun : 1, 0.12)); // a puddle that ran spreads out
      v.main.material.opacity = 0.76 * fade;
      v.core.material.opacity = 0.82 * fade;
      paper.evalAt(b.x, b.side === 'bottom' ? -0.056 : 0.068, b.z, v.mesh.position, v.mesh.quaternion); // above the road ribbon of either face
    }
  }

  /** The wet trail a snail leaves on the paper: a row of pale discs as long as the stretch that counts as soaked, each drying away. */
  const SLIME_LIFE = 6;
  const slime: { mesh: Disc; of: SimEnemy; x: number; z: number; age: number }[] = [];
  function syncSlime(s: SimState, gameDt: number) {
    for (const e of s.enemies) {
      const foot = e.kind === 'snail' && !e.dead ? enemies.get(e)?.foot : null;
      if (!foot) continue;
      const last = slime.findLast((d) => d.of === e);
      if (last && Math.hypot(last.x - foot.x, last.z - foot.z) < SNAIL.trail / 7) continue;
      const mesh = flatDisc(0.36, 12, 0x9fc4d8, 0, 0);
      scene.add(mesh);
      slime.push({ mesh, of: e, x: foot.x, z: foot.z, age: 0 });
    }
    for (const d of slime) {
      d.age += gameDt;
      d.mesh.material.opacity = 0.5 * Math.max(0, 1 - d.age / SLIME_LIFE);
      paper.evalAt(d.x, 0.064, d.z, d.mesh.position, d.mesh.quaternion);
      d.mesh.rotateX(-Math.PI / 2);
    }
    while (slime.length && slime[0].age >= SLIME_LIFE) drop(slime.shift()!.mesh);
  }

  function removeEnemy(e: SimEnemy) {
    const v = enemies.get(e);
    if (!v) return;
    discard(v);
    drop(v.shade);
    enemies.delete(e);
  }

  /** Crushes the body to a paper ball and takes it away shortly after. */
  function crumpleEnemy(e: SimEnemy) {
    const v = enemies.get(e);
    if (!v?.mesh.visible) return removeEnemy(e);
    const { mesh, foot } = v;
    paper.evalAt(foot.x, foot.y, foot.z, _back, _quat);
    dying.add({ mesh, fx: fxOf(v), age: 0, foot, lift: mesh.position.clone().sub(_back), turn: _quat.clone().invert().multiply(mesh.quaternion), height: mesh.scale.y / v.room, slow: mesh.userData.height ? 1.7 : 1 });
    fxOf(v).flash(0);
    mesh.userData.hpBg.visible = false;
    if (mesh.userData.gauge) mesh.userData.gauge.visible = false;
    v.hurt = 1;
    mesh.userData.animate(enemyState(v, 0));
    drop(v.shade);
    enemies.delete(e);
  }

  /** Crushes into a ball, then shrinks and sinks away clean, so it never leaves a dithered patch behind. */
  function syncDying(v: DyingView, dt: number) {
    v.age += dt / v.slow;
    if (v.age >= BODY_SECONDS) {
      discard(v);
      dying.delete(v);
      return;
    }
    const crush = Math.min(1, v.age / CRUMPLE_SECONDS);
    if (!reducedMotion.matches) fxOf(v).crumple(crush);
    const gone = reducedMotion.matches ? crush : Math.max(0, (v.age - CRUMPLE_SECONDS) / (BODY_SECONDS - CRUMPLE_SECONDS));
    const shrink = 1 - gone;
    const { x, y, z } = v.foot;
    paper.evalAt(x, y, z, v.mesh.position, _quat).addScaledVector(v.lift, 1 - crush * crush);
    v.mesh.position.y -= gone * 0.12;
    v.mesh.quaternion.copy(_quat).multiply(v.turn);
    const room = y > 0 ? roomFor(paper.layersAt(x, z)?.gap, 0.6) : 1;
    v.mesh.visible = room > 0.08 && shrink > 0.02;
    v.mesh.scale.set(shrink, v.height * room * shrink, shrink);
  }

  return {
    addTower(tower: SimTower) {
      const mesh = tower.type === 'ink' ? createInkMesh(tower.ink ?? 'indigo') : TOWER_MESH_FACTORIES[tower.type](mats);
      scene.add(mesh);
      towers.set(tower, { mesh, fx: null, flat: 1, fire: 0, charge: 0, aim: null, pop: 1, quarterTurns: tower.facing, angle: tower.facing * (Math.PI / 2), top: null, slump: 0 });
    },
    removeTower(tower: SimTower) {
      const v = towers.get(tower);
      if (v) discard(v);
      towers.delete(tower);
    },
    upgradeTower(tower: SimTower) {
      towers.get(tower)!.pop = 0.7;
    },
    rotateTower(tower: SimTower) {
      const v = towers.get(tower)!;
      v.quarterTurns++;
      v.pop = Math.min(v.pop, 0.78);
    },
    /** A shot: the tower recoils and turns its head to the target; on a raised wall the head stays put. */
    fireTower(tower: SimTower, target: SimEnemy) {
      const v = towers.get(tower);
      if (!v) return;
      v.fire = 1;
      if (!v.mesh.userData.head || (tower.wallBoost && !kirigami.has(tileKey(tower.col, tower.row)))) return;
      v.aim = Math.atan2(target.worldPos.x - tower.worldPos.x, target.worldPos.z - tower.worldPos.z);
    },
    /** The snapper's and the pinwheel's own trigger; they never fire a projectile. */
    snapTower(tower: SimTower) {
      const v = towers.get(tower);
      if (v) v.fire = 1;
    },

    /** The scorpion's crush or being held, seen as the same blow. */
    strikeEnemy(e: SimEnemy) {
      const v = enemies.get(e);
      if (v) v.strike = 1;
    },

    actHasami(e: SimEnemy, kind: HasamiAct) {
      const v = enemies.get(e);
      if (!v) return;
      v.act = { kind, age: 0 };
      v.tell = 0;
    },

    addEnemy(e: SimEnemy) {
      const mesh = ENEMY_MESH_FACTORIES[e.kind]?.() ?? createBeetleMesh(beetleLookFor(e));
      const boss = e.kind === 'hasami';
      mesh.position.copy(e.worldPos); // it can die before it is first drawn
      scene.add(mesh);
      enemies.set(e, {
        mesh, fx: null, walked: 0, moving: 1, air: e.isFlying ? 1 : 0, shownLeg: e.leg, shownDist: e.dist, foot: new THREE.Vector3(e.worldPos.x, TOP_Y, e.worldPos.z), shownHp: e.hp, hurt: 0, strike: 0, act: boss ? { kind: 'enter', age: 0 } : null, tell: 0, look: 0, birth: boss || e.kind === 'kamioru' ? 1 : 0, flying: e.isFlying, room: 1, prevLeg: e.leg, prevDist: e.dist, blown: 0, shade: null, grip: 0, bob: spring(1), fall: null, prevPos: e.worldPos.clone(),
      });
    },
    removeEnemy,
    crumpleEnemy,
    /** Walkers a gust moved along their road slide there the way the wind blows. */
    blowAlong(shoved: { enemy: SimEnemy; by: number }[]) {
      for (const { enemy, by } of shoved) {
        const v = enemies.get(enemy);
        if (!v || enemy.leg !== v.prevLeg) continue;
        v.blown += by;
        v.prevDist = enemy.dist; // the step that moved it is the slide, not a walk
      }
    },
    /** Walkers thrown off an opening flap; they ride it for a moment, also when its fold is gone and it springs back. */
    throwOff(s: SimState, fallen: SimEnemy[]) {
      for (const e of fallen) {
        const v = enemies.get(e);
        if (!v) continue;
        const at = s.routes[e.road].sample(v.prevLeg, v.prevDist);
        v.fall = { x: at.x, y: -0.06, z: at.y, age: 0, from: null };
        v.prevLeg = e.leg;
        v.prevDist = e.dist;
      }
    },
    /** A climber whose wall goes away tumbles from `from` back to the crease, where the sim already has it. Returns where and when it lands. */
    fallOff(s: SimState, e: SimEnemy, from: THREE.Vector3) {
      const v = enemies.get(e);
      if (v) {
        v.fall = { x: 0, y: 0, z: 0, age: RIDE_SECONDS, from: from.clone() };
        v.prevLeg = e.leg;
        v.prevDist = v.shownDist = e.dist;
      }
      const at = s.routes[e.road].sample(e.leg, e.dist);
      return { at: paper.evalAt(at.x, footY(e), at.y, new THREE.Vector3()), delay: FALL_SECONDS };
    },
    /** A chewer that dug through gets the ivory underside body, which reads clearly on the terracotta bottom. */
    diveEnemy(e: SimEnemy) {
      const v = enemies.get(e);
      if (!v) return;
      discard(v);
      drop(v.shade);
      v.fx = v.shade = null;
      v.strike = 0;
      v.mesh = createBeetleMesh(beetleLookFor(e));
      scene.add(v.mesh);
    },

    addShot(p: SimProjectile, boosted: boolean) {
      const geo = p.pierce ? PIERCE_ORB_GEO : p.tower.type === 'mortar' ? ORB_GEO : DART_GEO;
      const color = boosted ? 0xb85346 : TOWER_DEFS[p.tower.type].color;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }));
      mesh.castShadow = true;
      mesh.position.copy(p.pos);
      scene.add(mesh);
      shots.set(p, { mesh, prevPos: p.pos.clone(), from: p.pos.clone() });
    },

    /** False where a hole already is: a whole wave may bite through at one place. */
    addHole(x: number, z: number) {
      if (decals.some((d) => d.y === HOLE_Y && Math.hypot(d.x - x, d.z - z) < 0.1)) return false;
      addDecal(new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), new THREE.MeshBasicMaterial({ color: 0x1b1e2b, side: THREE.DoubleSide })), x, z, HOLE_Y);
      return true;
    },
    addGoldSeal(key: string) {
      const [col, row] = key.split(',').map(Number);
      const { x, z } = tileToCenter(col, row);
      const mat = new THREE.MeshBasicMaterial({ color: 0xc99649, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
      addDecal(new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 6), mat), x, z, 0.046);
    },
    addKirigami({ col, row, x, z }: KirigamiTile) {
      const mesh = createKirigamiMesh();
      scene.add(mesh);
      kirigami.set(tileKey(col, row), { mesh, x, z, y: 0.02, age: 0 });
    },

    /** Where a tower looks, on the board. */
    facingOf(tower: SimTower) {
      return new THREE.Vector3(0, 0, 1).applyAxisAngle(LEVEL, tower.facing * (Math.PI / 2)).applyQuaternion(tower.quat);
    },

    towerAt: (raycaster: THREE.Raycaster) => rootOf(raycaster, towers),
    enemyAt: (raycaster: THREE.Raycaster) => {
      const e = rootOf(raycaster, enemies);
      return e?.covered ? null : e;
    },

    /** Remembers where moving things are; call right before each sim step. */
    beforeStep() {
      for (const [e, v] of enemies) {
        v.prevLeg = e.leg;
        v.prevDist = e.dist;
        v.prevPos.copy(e.worldPos);
      }
      for (const [p, v] of shots) v.prevPos.copy(p.pos);
    },

    /** Places every mesh. `alpha` (0..1) is how far the frame lies between the last two sim steps; `camera` is where the player looks from. */
    sync(s: SimState, alpha: number, rawDt: number, camera: THREE.Vector3) {
      const gameDt = s.paused || s.gameOver ? 0 : rawDt * s.speedMult;
      clock += gameDt;
      const liveShots = new Set(s.projectiles);
      for (const [p, v] of shots) {
        if (liveShots.has(p)) {
          syncShot(p, v, alpha, gameDt);
        } else {
          drop(v.mesh);
          shots.delete(p);
        }
      }
      syncBlotches(s);
      syncSlime(s, gameDt);
      for (const d of decals) paper.evalAt(d.x, d.y, d.z, d.mesh.position, d.mesh.quaternion);
      for (const k of kirigami.values()) {
        paper.evalAt(k.x, k.y, k.z, k.mesh.position, k.mesh.quaternion);
        k.age += rawDt;
        const room = roomFor(paper.layersAt(k.x, k.z)?.gap, 1.2);
        k.mesh.scale.y = (0.08 + 0.92 * popEase(Math.min(1, k.age / 0.26))) * Math.max(0.01, room);
      }
      for (const [tower, v] of towers) syncTower(s, tower, v, gameDt, rawDt);
      const eye = scene.worldToLocal(_eye.copy(camera));
      for (const [e, v] of enemies) {
        syncEnemy(s, e, v, alpha, gameDt, rawDt);
        syncShade(e, v, eye);
      }
      for (const v of dying) syncDying(v, s.paused ? 0 : rawDt); // ends behind the end screen too
    },

    /** Compiles all shaders early. Nothing made here is disposed, because three frees a program with its last material. */
    warmUp(renderer: THREE.WebGLRenderer, stage: THREE.Scene, camera: THREE.Camera, extras: THREE.Object3D[]) {
      const pieces = [
        ...Object.values(TOWER_MESH_FACTORIES).map((make) => make(mats)),
        createBeetleMesh(), createBeetleMesh(BEETLE_BOSS), createBeetleMesh(CHEWER), createBeetleMesh(UNDERSIDE),
        ...Object.values(ENEMY_MESH_FACTORIES).map((make) => make()),
      ];
      const shade = createShade(pieces.map((p) => p.getObjectByProperty('isSkinnedMesh', true)).findLast(Boolean) as THREE.SkinnedMesh);
      scene.add(...pieces, ...extras);
      renderer.render(stage, camera); // a real frame, because compile() leaves the shadow pass out
      for (const p of pieces) attachPaperFx(p);
      renderer.render(stage, camera);
      scene.remove(...pieces, ...extras, shade);
    },

    clear() {
      for (const e of enemies.keys()) removeEnemy(e);
      for (const v of [...towers.values(), ...dying]) discard(v);
      towers.clear();
      dying.clear();
      for (const views of [shots, blotches, kirigami] as Map<unknown, { mesh: THREE.Object3D }>[]) {
        for (const v of views.values()) drop(v.mesh);
        views.clear();
      }
      decals.forEach((d) => drop(d.mesh));
      decals.length = 0;
      slime.forEach((d) => drop(d.mesh));
      slime.length = 0;
    },
  };
}
