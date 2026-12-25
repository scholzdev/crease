// Dev-only model lab (model-lab.html). Vite bundles only index.html, so this never ships.
// ?piece=all|hasami,beetleGlb & view=game|fit & zoom=1 & az= & polar= & yaw=<degrees>
// & any state value (t, moving, phase, crouch, air, tell, strike, charge, fire, lit, hurt, glow) or effect (flash, crumple, unfold), ink=0..4 (index into INK_COLORS).
// A comma list on one of them repeats every piece once per value. copies=20 repeats one piece on a grid. cell=3 sets the spacing. walk=1 moves the pieces with their phase, live=1 runs time.
// rig=tuned previews the recommended light rig and GLB texture settings; rig=game (default) is what main.ts does.
import * as THREE from 'three';
import { createBoardBottomTexture, createBoardTopTexture, createPaperGrainTexture, createPaperMaterials, createWashiBumpTexture, loadStudioTextures } from '../paperMaterials.ts';
import * as glb from '../origamiModels.ts';
import { INK_COLORS } from '../inkBrushVariants.ts';
import type { PaperMats } from '../origamiModels.ts';
import { countTriangles, ENEMY_REST, paperAmbient, TOWER_REST } from './models/kit.ts';
import { attachPaperFx } from './models/paperFx.ts';
import { createPinwheelMesh } from './models/pinwheel.ts';
import { createLanternMesh } from './models/lantern.ts';
import { createFrogMesh } from './models/frog.ts';
import { createSnailMesh } from './models/snail.ts';
import { BEETLE_BOSS, CHEWER, createBeetleMesh, UNDERSIDE } from './models/beetle.ts';
import { createMortarMesh } from './models/mortar.ts';
import { createWatchtowerMesh } from './models/watchtower.ts';
import { createCraneMesh } from './models/crane.ts';
import { createGliderMesh } from './models/glider.ts';
import { createPrismMesh } from './models/prism.ts';
import { createInkMesh } from './models/ink.ts';
import { createRidgeMesh } from './models/ridge.ts';
import { createSnapperMesh } from './models/snapper.ts';
import { createStaplerMesh } from './models/stapler.ts';
import { createToriiMesh } from './models/torii.ts';
import { createLotusMesh, LOTUS_REST } from './models/lotus.ts';
import { createHasamiMesh } from './models/hasami.ts';
import { createScorpionMesh } from './models/scorpion.ts';
import { createKamioruMesh } from './models/kamioru.ts';

type Entry = { kind: 'tower' | 'enemy' | 'landmark'; make: (m: PaperMats) => THREE.Group; cell: number; glb?: boolean; air?: number };
const PIECES: Record<string, Entry> = {
  pinwheel: { kind: 'tower', make: createPinwheelMesh, cell: 2 },
  lantern: { kind: 'tower', make: createLanternMesh, cell: 2 },
  mortar: { kind: 'tower', make: createMortarMesh, cell: 2 },
  watchtower: { kind: 'tower', make: createWatchtowerMesh, cell: 2 },
  crane: { kind: 'tower', make: createCraneMesh, cell: 2 },
  prism: { kind: 'tower', make: createPrismMesh, cell: 2 },
  ink: { kind: 'tower', make: () => createInkMesh(), cell: 2 },
  ridge: { kind: 'tower', make: createRidgeMesh, cell: 2 },
  snapper: { kind: 'tower', make: createSnapperMesh, cell: 2 },
  stapler: { kind: 'tower', make: createStaplerMesh, cell: 2 },
  torii: { kind: 'landmark', make: createToriiMesh, cell: 2 },
  lotus: { kind: 'landmark', make: createLotusMesh, cell: 2 },
  frog: { kind: 'enemy', make: createFrogMesh, cell: 2 },
  snail: { kind: 'enemy', make: createSnailMesh, cell: 2 },
  beetle: { kind: 'enemy', make: () => createBeetleMesh(), cell: 2 },
  underside: { kind: 'enemy', make: () => createBeetleMesh(UNDERSIDE), cell: 2 },
  chewer: { kind: 'enemy', make: () => createBeetleMesh(CHEWER), cell: 2 },
  boss: { kind: 'enemy', make: () => createBeetleMesh(BEETLE_BOSS), cell: 2.4 },
  hasami: { kind: 'enemy', make: createHasamiMesh, cell: 3 },
  glider: { kind: 'enemy', make: createGliderMesh, cell: 2, air: 1 },
  scorpion: { kind: 'enemy', make: createScorpionMesh, cell: 3 },
  kamioru: { kind: 'enemy', make: createKamioruMesh, cell: 3.8 },
  craneGlb: { kind: 'tower', make: glb.createCraneMesh, cell: 2, glb: true },
  prismGlb: { kind: 'tower', make: glb.createPrismMesh, cell: 2, glb: true },
  inkGlb: { kind: 'tower', make: glb.createInkTowerMesh, cell: 2, glb: true },
  ridgeGlb: { kind: 'tower', make: glb.createRidgeMesh, cell: 2, glb: true },
  snapperGlb: { kind: 'tower', make: glb.createSnapperMesh, cell: 2, glb: true },
  staplerGlb: { kind: 'tower', make: glb.createStaplerMesh, cell: 2, glb: true },
  watchtowerGlb: { kind: 'tower', make: glb.createWatchtowerMesh, cell: 2, glb: true },
  mortarGlb: { kind: 'tower', make: glb.createMortarMesh, cell: 2, glb: true },
  beetleGlb: { kind: 'enemy', make: (m) => glb.createBeetleMesh(m), cell: 2, glb: true },
  undersideGlb: { kind: 'enemy', make: (m) => glb.createBeetleMesh(m, false, true), cell: 2, glb: true },
  chewerGlb: { kind: 'enemy', make: (m) => glb.createBeetleMesh(m, false, false, true), cell: 2, glb: true },
  bossGlb: { kind: 'enemy', make: (m) => glb.createBeetleMesh(m, true), cell: 2.4, glb: true },
  gliderGlb: { kind: 'enemy', make: glb.createGliderMesh, cell: 2, glb: true, air: 1 },
  scorpionGlb: { kind: 'enemy', make: glb.createScorpionBossMesh, cell: 3, glb: true },
  toriiGlb: { kind: 'landmark', make: glb.createStartToriiMesh, cell: 2, glb: true },
  lotusGlb: { kind: 'landmark', make: glb.createGoalLotusMesh, cell: 2, glb: true },
};

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)!.split(',')[0]) : d);
const pieceArg = q.get('piece') ?? 'all';
const NEW = Object.keys(PIECES).filter((n) => !PIECES[n].glb);
const names = pieceArg === 'all' ? NEW : pieceArg.split(',').flatMap((n) => Array<string>(Number(q.get('copies') ?? 1)).fill(n));
for (const n of names) if (!PIECES[n]) throw new Error(`unknown piece ${n}; known: ${Object.keys(PIECES).join(', ')}`);
const AXES = ['t', 'moving', 'phase', 'crouch', 'air', 'tell', 'strike', 'hurt', 'charge', 'fire', 'lit', 'flash', 'crumple', 'unfold', 'yaw', 'aim', 'level', 'ink', 'glow'];
const axis = AXES.find((k) => q.get(k)?.includes(','));
const values = axis ? q.get(axis)!.split(',').map(Number) : [NaN];
const tuned = q.get('rig') === 'tuned';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.info.autoReset = false; // otherwise the count leaves out the shadow pass
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
document.body.appendChild(renderer.domElement);

const stage = new THREE.Scene();
stage.background = new THREE.Color(0xc8c2b6);

// Copy of createWarmStudioEnvironment and the lights in main.ts, so pieces read as they do in game.
function studioEnvironment() {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0xe6dfd2);
  const plane = (w: number, h: number, color: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    env.add(m);
    return m;
  };
  env.add(new THREE.Mesh(new THREE.SphereGeometry(28, 32, 16), new THREE.MeshBasicMaterial({ color: 0xf4eee2, side: THREE.BackSide })));
  plane(50, 50, 0xc9beaa, 0, -8, 0).rotation.x = -Math.PI / 2;
  plane(18, 18, 0xfffaf0, 0, 14, 0).rotation.x = Math.PI / 2;
  [0xfff6e3, 0xe8edf5, 0xfff2d6, 0xeef1f7, 0xfff7e6, 0xebe6dc].forEach((c, i) => {
    const a = (i * Math.PI * 2) / 6;
    plane(11, 8, c, Math.cos(a) * 14, 5.5 + (i % 2) * 2.5, Math.sin(a) * 14).lookAt(0, 0, 0);
  });
  plane(6, 6, 0xffffff, 10, 12, 8).lookAt(0, 0, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  return tex;
}
stage.environment = studioEnvironment();
stage.environmentIntensity = num('env', tuned ? 0.4 : 0.72);
stage.add(new THREE.HemisphereLight(0xfffaf0, 0xaba396, num('hemi', tuned ? 0.55 : 0.72)));
const key = new THREE.DirectionalLight(0xfff6e6, num('key', tuned ? 2.4 : 1.58));
key.position.set(11, 18, 8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 2, far: 42 });
key.shadow.bias = -0.00035;
key.shadow.normalBias = 0.016;
key.shadow.radius = 4;
stage.add(key);
const sun = (color: number, i: number, x: number, y: number, z: number) => {
  const l = new THREE.DirectionalLight(color, i);
  l.position.set(x, y, z);
  stage.add(l);
};
sun(0xdce6f2, 0.45, -10, 8, -10);
sun(0xfff1e4, num('under', tuned ? 0.35 : 0.85), -6, -15, -8);
if (tuned) paperAmbient.value = 0.55;
paperAmbient.value = num('amb', paperAmbient.value);

// The board and desk as in main.ts, with the road drawn far outside the sheet.
const BOARD = 16;
const OFF = [[{ x: 90, y: 90 }, { x: 91, y: 90 }]] as Parameters<typeof createBoardTopTexture>[0];
const mats = createPaperMaterials(createPaperGrainTexture());
const bump = createWashiBumpTexture(512);
const top = new THREE.MeshPhysicalMaterial({ map: createBoardTopTexture(OFF, BOARD), roughness: 0.9, bumpMap: bump, bumpScale: 0.16, sheen: 0.38, sheenRoughness: 0.84, sheenColor: new THREE.Color(0xfffaf0), polygonOffset: true, polygonOffsetFactor: -1 });
const bottom = new THREE.MeshPhysicalMaterial({ map: createBoardBottomTexture(OFF, BOARD), roughness: 0.9, side: THREE.BackSide });
let washiReady = false;
const { deskTex, washiBumpTex } = loadStudioTextures(() => {
  top.map = createBoardTopTexture(OFF, BOARD, num('boardres', tuned ? 2048 : 1024));
  top.map.anisotropy = tuned ? 16 : 8;
  top.bumpMap = washiBumpTex;
  top.bumpScale = 0.14;
  top.needsUpdate = true;
  for (const m of Object.values(mats)) if (m instanceof THREE.MeshStandardMaterial && m.bumpMap) m.bumpMap = washiBumpTex;
  washiReady = true;
});
for (const m of [top, bottom]) {
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(BOARD, BOARD).rotateX(-Math.PI / 2), m);
  sheet.castShadow = sheet.receiveShadow = true;
  stage.add(sheet);
}
const desk = new THREE.Mesh(new THREE.PlaneGeometry(76, 76).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: deskTex, color: 0xf4f0e8, roughness: 0.96 }));
desk.position.y = -0.18;
desk.receiveShadow = true;
stage.add(desk);

const cell = num('cell', Math.max(...names.map((n) => PIECES[n].cell)));
const cols = axis ? values.length : Math.ceil(Math.sqrt(names.length));
const rows = axis ? names.length : Math.ceil(names.length / cols);
const wantsFx = ['flash', 'crumple', 'unfold'].some((k) => q.has(k));
const items = values.flatMap((value, vi) =>
  names.map((name, ni) => {
    const entry = PIECES[name];
    const group = entry.make(mats);
    const [c, r] = axis ? [vi, ni] : [ni % cols, Math.floor(ni / cols)];
    // Columns run along screen-x of the 45 degree camera when a row is all there is.
    const home = rows === 1
      ? new THREE.Vector3((c - (cols - 1) / 2) * cell * 0.75, 0, -(c - (cols - 1) / 2) * cell * 0.75)
      : new THREE.Vector3((c - (cols - 1) / 2) * cell, 0, (r - (rows - 1) / 2) * cell);
    if (axis === 'ink' || q.has('ink')) group.userData.setInk?.(INK_COLORS[axis === 'ink' ? value : num('ink', 0)]);
    stage.add(group);
    const tag = document.createElement('div');
    tag.className = 'tag';
    if (q.get('labels') !== '0') document.body.appendChild(tag);
    return { name, entry, group, value, home, tag, fx: wantsFx ? attachPaperFx(group) : null };
  })
);

const TARGET = new THREE.Vector3(0, 0.4, 0.3);
const az = num('az', Math.PI / 4);
const polar = num('polar', 0.86);
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
if (q.get('view') === 'fit') TARGET.set(0, cell * 0.22, 0);
camera.position.set(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)).multiplyScalar(23.5).add(TARGET);
camera.lookAt(TARGET);
function fitCamera() {
  const aspect = innerWidth / innerHeight;
  let size = 15.8;
  if (q.get('view') === 'fit') size = rows === 1 ? Math.max(cell * 1.15, (cols * cell * 1.06) / aspect) : Math.max(cols, rows) * cell * 1.05;
  size /= num('zoom', 1);
  Object.assign(camera, { left: (-size * aspect) / 2, right: (size * aspect) / 2, top: size / 2, bottom: -size / 2 });
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
fitCamera();
addEventListener('resize', fitCamera);

const isGlbReady = (g: THREE.Object3D) => {
  let found = false;
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && o.geometry.userData.shared && !o.userData.isContactShadow) found = true;
  });
  return found;
};

/** Recommended changes to enhanceOrigamiGlbMaterial, applied here only for the rig=tuned preview. */
function tuneGlb(g: THREE.Object3D) {
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshPhysicalMaterial)) return;
    const m = o.material;
    if (m.userData.tuned) return;
    m.userData.tuned = true;
    m.sheen = 0.1;
    for (const t of [m.map, m.normalMap]) if (t && t.anisotropy !== 16) Object.assign(t, { anisotropy: 16, needsUpdate: true });
    m.needsUpdate = true;
  });
}

/** Footprint and height of the paper itself, without blots and the HP bar. */
function sizeOf(group: THREE.Object3D) {
  const box = new THREE.Box3();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible || o.userData.isContactShadow || o === group.userData.hpBg) return;
    if (o instanceof THREE.Mesh) {
      const at = new THREE.Vector3();
      for (let i = 0; i < o.geometry.getAttribute('position').count; i++) box.expandByPoint(o.localToWorld(o.getVertexPosition(i, at)));
    }
    o.children.forEach(visit);
  };
  visit(group);
  return [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z].map((x) => x.toFixed(2)).join('x');
}

/** Draw calls of one piece without its shadow pass. */
function callsOf(group: THREE.Object3D) {
  let n = 0;
  group.traverseVisible((o) => {
    if (o instanceof THREE.Mesh) n += Array.isArray(o.material) ? o.geometry.groups.length : 1;
  });
  return n;
}

function valueOf(item: (typeof items)[number], k: string, d: number) {
  return axis === k ? item.value : num(k, d);
}

const tmp = new THREE.Vector3();
const started = performance.now();
function frame() {
  const ready = washiReady && items.every((it) => !it.entry.glb || isGlbReady(it.group));
  const clock = q.get('live') === '1' ? (performance.now() - started) / 1000 : 0;
  for (const it of items) {
    const t = valueOf(it, 't', 0) + clock;
    const rest = { tower: TOWER_REST, enemy: ENEMY_REST, landmark: LOTUS_REST }[it.entry.kind];
    const state: Record<string, number | boolean> = { ...rest };
    state.hurt = valueOf(it, 'hurt', 0);
    for (const k of Object.keys(rest)) state[k] = valueOf(it, k, k === 'air' ? (it.entry.air ?? 0) : Number(rest[k as keyof typeof rest]));
    state.lit = Number(state.lit) > 0;
    state.t = t;
    state.dt = 1 / 60;
    if (clock && state.moving) state.phase = Number(state.phase) + clock * 5;
    it.group.position.copy(it.home);
    it.group.rotation.y = (valueOf(it, 'yaw', 0) * Math.PI) / 180;
    if (it.entry.kind === 'tower') {
      // Same as units.ts: level 3 towers are bigger and wear the crown.
      const level = valueOf(it, 'level', 1);
      it.group.scale.setScalar(1 + (level - 1) * 0.17);
      if (it.group.userData.pagodaCrown) it.group.userData.pagodaCrown.visible = level >= 3;
      if (it.group.userData.head) it.group.userData.head.rotation.y = (valueOf(it, 'aim', 0) * Math.PI) / 180;
    }
    if (q.get('walk') === '1') it.group.position.z += (Number(state.phase) / (Math.PI * 2)) * (it.group.userData.stride ?? 0);
    it.group.userData.animate?.(state);
    if (tuned) tuneGlb(it.group);
    if (it.fx && (!it.entry.glb || isGlbReady(it.group))) for (const k of ['flash', 'crumple', 'unfold'] as const) it.fx[k](valueOf(it, k, 0));
    tmp.copy(it.group.position).project(camera);
    it.tag.style.left = `${((tmp.x + 1) / 2) * innerWidth}px`;
    it.tag.style.top = `${((1 - tmp.y) / 2) * innerHeight + (24 * 15.8 * num('zoom', 1)) / (camera.top - camera.bottom) / num('zoom', 1) + 14}px`;
    it.tag.textContent = `${it.name}${axis ? ` ${axis}=${it.value}` : ''} ${countTriangles(it.group)}`;
  }
  renderer.info.reset();
  renderer.render(stage, camera);
  if (ready && !document.body.dataset.ready) {
    document.body.dataset.ready = '1';
    console.info(`LAB ${items.map((it) => `${it.tag.textContent} tris, ${callsOf(it.group)} calls, ${sizeOf(it.group)}`).join('; ')}`);
  }
  requestAnimationFrame(frame);
}
frame();
Object.assign(window, { lab: { renderer, stage, camera, items, rest: ENEMY_REST } }); // for measuring from the console
