import * as THREE from 'three';
import { createPaperGrainTexture, createPaperMaterials } from './paperMaterials.ts';
import { createLotusMesh } from './view/models/lotus.ts';
import { createToriiMesh } from './view/models/torii.ts';
import { canvasTexture } from './view/ribbon.ts';
import { CAMPAIGN, FREE_PLAY, LEVELS } from './levels.ts';
import type { Level } from './levels.ts';
import { UPGRADE_CARDS, applyUpgradeCard, cardPool, hasUpgrade, getActiveInkColor, resetRunUpgrades } from './upgradeCards.ts';
import { levelAfter, nextLevel, readProgress, recordWin, sealsOf } from './progress.ts';
import { createCampaignMap, levelLabel } from './ui/campaignMap.ts';
import { createEndScreens } from './ui/endScreens.ts';
import { createCustomLevels, recordCustomWin } from './ui/customLevels.ts';
import { createEditor } from './ui/editor.ts';
import { waveChips } from './ui/waveChips.ts';
import type { Tile } from './levelDraft.ts';
import { createEditMarks } from './view/editMarks.ts';
import { LEAK_NAMES } from './ui/endScreens.ts';
import type { Leak } from './ui/endScreens.ts';
import { createEnding } from './ui/ending.ts';
import { createGuide } from './ui/guide.ts';
import { closeAllLayers, goBack, isCovered, isOnTop, onCover } from './ui/layers.ts';
import { BOARD_SIZE, TILE_SIZE, TOWER_DEFS, INK_TYPES, pointToSegDist } from './gameDefs.ts';
import { isMuted, toggleMuted, creakPaper, playSimEvent, playUi } from './audio.ts';
import { createCollection } from './collection.ts';
import { createMenu } from './menu.ts';
import { createShop, owns, addGold, getGold, boughtCount, resetShop, activePaper, SHOP_ITEMS } from './shop.ts';
import { readStored, writeStored, readStoredList } from './storage.ts';
import { byId, need } from './dom.ts';
import { createHud } from './hud.ts';
import { createFinish } from './view/post.ts';
import type { Tool } from './hud.ts';
import type { InkKey, TowerKey } from './gameDefs.ts';
import type { FoldType } from './foldEngine.ts';
import type { ShopItem } from './shop.ts';
import type { FoldToolDef } from './collection.ts';
import type { ToolMode, HoveredTile, MaterialHolder } from './types.ts';
import { t, translateDom } from './i18n.ts';
import { addMasteryKill, saveMastery, resetMastery, masteryKills, masteryText } from './mastery.ts';
import { masteryDamageMult, masteryRangeMult } from './sim/progression.ts';
import { createSim, stampTargets, STEP, ZERO_BONUSES, type Sim } from './sim/sim.ts';
import { ENEMIES, SNAIL } from './sim/enemies.ts';
import { runDamageMult, runLevelFor } from './sim/progression.ts';
import {
  FOLD_COST, KIRIGAMI_COST, UPGRADE_COST, candidateLines, creaseBlocker, foldLineKey, foldMaxUses, foldPrice, isDuplicateFold, isOffered,
  isTileInBounds, maxCuts, maxFolds, refundFor, siteBlock, tileBiome, tileKey, tileToCenter, towerLimitHit,
 INK_RADIUS, mirrorAcross, onFlap } from './sim/rules.ts';
import type {
  AddFoldReason, Bonuses, CreaseLine, FoldCandidate, KirigamiReason, PlaceTowerReason, SimEnemy, SimEvent, SimFold, SimTower,
} from './sim/types.ts';
import { createCutShow } from './view/cutShow.ts';
import { createFoldDrag, gripOn } from './view/foldDrag.ts';
import { createGpuGuard, createRendererOrSay } from './view/gpuGuard.ts';
import { createSight } from './view/sight.ts';
import type { Reach } from './view/sight.ts';
import { createFx } from './view/fx.ts';
import { createLanes } from './view/lanes.ts';
import { createOffered } from './view/offered.ts';
import { bendTag, createSeals, creaseName } from './view/seals.ts';
import { createGlow } from './view/glow.ts';
import { FLASH_Y, LIGHT_COLORS, createLight, lowered } from './view/light.ts';
import { CAMERA_TARGET, REST, frameSheet, sheetOutline } from './view/framing.ts';
import { paperAmbient } from './view/models/kit.ts';
import { createPaper } from './view/paper.ts';
import { takeTowerPictures } from './view/towerPictures.ts';
import { TOWER_MESH_FACTORIES, createUnits, lookAtLocal } from './view/units.ts';

translateDom();

// ============================================================
// CONFIG & CONSTANTS
// ============================================================
// `?dev` must not work in the published build; vite drops the cheat branches when DEV is false.
const DEV_MODE = import.meta.env.DEV && new URLSearchParams(window.location.search).has('dev');

let currentLevel = LEVELS[0];
const progress = readProgress(readStored('crease_progress'), readStoredList('crease_solved'));
const saveProgress = () => writeStored('crease_progress', JSON.stringify(progress));
// At once, so that a save from before the campaign is translated a single time.
saveProgress();

const KIRIGAMI_DEF = {
  name: 'Kirigami-Podest',
  cost: KIRIGAMI_COST,
  role: '1×1 Scherenschnitt-Sockel',
  note: 'Hebt ein einzelnes 1×1-Feld dauerhaft hoch (+55% Range, +38% DMG, Mörser = Piercing!) ohne Nachbarfelder umzuklappen.',
};

const FOLD_TOOL_DEFS: Record<FoldType, FoldToolDef & { short: string; note: string }> = {
  wall: {
    name: '90° Wand',
    short: 'Wand',
    cost: FOLD_COST.wall,
    role: 'Höhen-Falz',
    note: 'Türme auf der Wand: +75% Reichweite, +38% DMG · Mörser = Piercing-Linie',
  },
  pleat: {
    name: 'Pleat-Grat',
    short: 'Pleat',
    cost: FOLD_COST.pleat,
    role: 'Stauch-Falz',
    note: 'Zieht beide Kartenhälften zusammen · Käfer auf dem Grat 50% langsamer',
  },
  flip: {
    name: '180° Flip',
    short: 'Flip',
    cost: FOLD_COST.flip,
    role: 'Dimensions-Falz',
    note: 'Legt die Rückseite nach oben und bleibt zu, bis du sie öffnest. Das Zuklappen stempelt: 30 Schaden, alle 6 s',
  },
};

// ============================================================
// THREE.JS SCENE & STUDIO LIGHTING
// ============================================================
const container = byId('canvas-root');
const stage = new THREE.Scene();
stage.background = new THREE.Color(0xc8c2b6);
// Everything that belongs to the board lives under `scene`, a group that can be turned over.
// Lights and the desk stay on `stage`.
const scene = new THREE.Group();
stage.add(scene);

// A near plane behind the camera: on a tall phone the desk at the lower edge lies behind it.
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -60, 100);
/** Where the camera target lies on the screen, and pixels per board unit; fitCamera sets it. */
let frame = { x: window.innerWidth / 2, y: window.innerHeight / 2, scale: 40 };
const ORBIT_RADIUS = 23.5;
const orbit = {
  ...REST,
  targetAzimuth: REST.azimuth,
  targetPolar: REST.polar,
  zoom: 1.0,
  targetZoom: 1.0,
};
const cameraTarget = CAMERA_TARGET.clone();

function syncCamera() {
  const sinP = Math.sin(orbit.polar);
  camera.position.set(
    cameraTarget.x + ORBIT_RADIUS * sinP * Math.sin(orbit.azimuth),
    cameraTarget.y + ORBIT_RADIUS * Math.cos(orbit.polar),
    cameraTarget.z + ORBIT_RADIUS * sinP * Math.cos(orbit.azimuth)
  );
  const scale = frame.scale * orbit.zoom;
  camera.left = -frame.x / scale;
  camera.right = (window.innerWidth - frame.x) / scale;
  camera.top = frame.y / scale;
  camera.bottom = (frame.y - window.innerHeight) / scale;
  camera.updateProjectionMatrix();
  camera.lookAt(cameraTarget);
}
syncCamera();

const renderer = createRendererOrSay({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
container.appendChild(renderer.domElement);
// The picture's finish (view/post.ts), laid over each frame unless it is switched off in the settings.
const finish = createFinish(renderer);
let finishOn = true;

// Custom 360° warm Japanese studio softbox environment (no dark voids!) so metallic
// gold-leaf, silver staples, and liquid sumi-e ink gleam evenly from EVERY camera angle.
function createWarmStudioEnvironment(renderer: THREE.WebGLRenderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xe6dfd2);

  // Warm overhead studio skylight + warm linen bounce floor
  const domeGeo = new THREE.SphereGeometry(28, 32, 16);
  const domeMat = new THREE.MeshBasicMaterial({ color: 0xf4eee2, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(50, 50),
    new THREE.MeshBasicMaterial({ color: 0xc9beaa })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -8;
  envScene.add(floor);

  // Overhead softbox
  const overhead = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshBasicMaterial({ color: 0xfffaf0 })
  );
  overhead.rotation.x = Math.PI / 2;
  overhead.position.y = 14;
  envScene.add(overhead);

  // 6 large overlapping studio softboxes around the 360° horizon (alternating warm-key & cool-fill)
  const panelGeo = new THREE.PlaneGeometry(11, 8);
  const panelColors = [0xfff6e3, 0xe8edf5, 0xfff2d6, 0xeef1f7, 0xfff7e6, 0xebe6dc];
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI * 2) / 6;
    const panel = new THREE.Mesh(
      panelGeo,
      new THREE.MeshBasicMaterial({ color: panelColors[i] })
    );
    const radius = 14;
    panel.position.set(Math.cos(ang) * radius, 5.5 + (i % 2) * 2.5, Math.sin(ang) * radius);
    panel.lookAt(0, 0, 0);
    envScene.add(panel);
  }

  // Bright warm key-highlight accent for crisp specular sparkle on gold foil & wet ink
  const keyAccent = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  keyAccent.position.set(10, 12, 8);
  keyAccent.lookAt(0, 0, 0);
  envScene.add(keyAccent);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(envScene, 0.035).texture;
  pmrem.dispose();
  return tex;
}

// On `stage`, not the `scene` group: three only reads the environment of the scene passed to render().
stage.environment = createWarmStudioEnvironment(renderer);
const gpu = createGpuGuard(renderer, () => {
  stage.environment = createWarmStudioEnvironment(renderer);
});
stage.environmentIntensity = 0.4;

const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xaba396, 0.55);
stage.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff6e6, 2.4);
keyLight.position.set(11, 18, 8);
keyLight.shadow.camera.left = -13;
keyLight.shadow.camera.right = 13;
keyLight.shadow.camera.top = 13;
keyLight.shadow.camera.bottom = -13;
keyLight.shadow.camera.near = 2;
keyLight.shadow.camera.far = 42;
keyLight.shadow.bias = -0.00035;
keyLight.shadow.normalBias = 0.016;
keyLight.shadow.radius = 4.0;
stage.add(keyLight);

/** The two video settings. Medium draws a dense screen at half its pixels each way and the shadows at a quarter of theirs. */
function applyGraphics() {
  const high = readStored('crease_quality') !== 'med';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 2 : 1));
  keyLight.castShadow = readStored('crease_shadows') !== '0';
  keyLight.shadow.mapSize.setScalar(high ? 2048 : 1024);
  keyLight.shadow.map?.dispose();
  keyLight.shadow.map = null;
  finishOn = readStored('crease_post') !== '0';
  if (!finishOn) finish.dispose();
}
applyGraphics();

const rimLight = new THREE.DirectionalLight(0xdce6f2, 0.45);
rimLight.position.set(-10, 8, -10);
stage.add(rimLight);

// Soft bounce light from below so the terracotta underside is clearly lit when looking underneath!
const underLight = new THREE.DirectionalLight(0xfff1e4, 0.35);
underLight.position.set(-6, -15, -8);
stage.add(underLight);

paperAmbient.value = 0.55;

// ============================================================
// THE FOLDED SHEET & WHAT STANDS ON IT (src/view)
// ============================================================
const mats = createPaperMaterials(createPaperGrainTexture());
for (const m of Object.values(mats)) m.userData.shared = true; // nobody disposes the palette
const fx = createFx(scene);
const light = createLight(scene);
const lanes = createLanes(scene);
const seals = createSeals(scene);
const offered = createOffered(scene);
const paper = createPaper(scene, mats, currentLevel.roads, fx);
const units = createUnits(scene, mats, paper);
const cutShow = createCutShow(scene, paper, fx, camera);

// Woven-linen tabletop. In the top view it sits just under the sheet. Once the camera leaves the top
// view it sinks away and fades out, so the paper floats and the desk's far edge never shows as a
// flickering band at grazing angles.
// transparent stays true for good: toggling it would need a shader rebuild.
const DESK_Y_REST = -0.18;
const DESK_Y_FLOAT = -2.2;
const DESK_FADE_FROM_POLAR = 0.95;
const DESK_FADE_TO_POLAR = 1.25;
const deskGeo = new THREE.PlaneGeometry(76, 76);
deskGeo.rotateX(-Math.PI / 2);
const deskMat = new THREE.MeshStandardMaterial({
  map: paper.deskTex,
  color: 0xf4f0e8,
  roughness: 0.96,
  metalness: 0.0,
  side: THREE.FrontSide,
  transparent: true,
});
const deskMesh = new THREE.Mesh(deskGeo, deskMat);
deskMesh.position.y = DESK_Y_REST;
deskMesh.receiveShadow = true;
stage.add(deskMesh);

// A torii on every road's gate and one lotus they all lead to, standing on the deformable sheet.
// With several roads each gate carries the number the wave slip calls it by.
const gates: { torii: THREE.Group; tag: THREE.Sprite }[] = [];
function gateAt(i: number) {
  if (!gates[i]) {
    const map = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#fbf3e2';
      ctx.strokeStyle = '#36406a';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#36406a';
      ctx.font = '800 76px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), 64, 69);
    });
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    tag.scale.setScalar(0.6);
    tag.renderOrder = 18;
    tag.raycast = () => {};
    const torii = createToriiMesh();
    scene.add(torii, tag);
    gates[i] = { torii, tag };
  }
  return gates[i];
}

const goalCore = createLotusMesh();
scene.add(goalCore);
let lotusHurt = 0; // 1 right after a leak, back to 0 on its own
let lotusWaveGlow = 0; // pulses up on a survived wave, eases back down on its own

// ============================================================
// HOVER PREVIEWS (TOWER TILE + CUSTOM CREASE LINE)
// ============================================================
const hoverCursor = new THREE.Mesh(
  new THREE.PlaneGeometry(TILE_SIZE * 0.92, TILE_SIZE * 0.92),
  new THREE.MeshBasicMaterial({ color: 0x242938, transparent: true, opacity: 0.14 })
);
hoverCursor.rotation.x = -Math.PI / 2;
hoverCursor.position.y = 0.05;
hoverCursor.visible = false;
scene.add(hoverCursor);

const sight = createSight(scene, paper);
/** Before the first wave every tower on the sheet shows its reach faintly, so a tower out of reach is seen, not only read about. */
const firstLook: ReturnType<typeof createSight>[] = [];
const glow = createGlow(scene, paper);
/** The tower under the pointer, placed or about to be. */
let hoveredReach: Reach | null = null;

// Live 3D translucent placement preview for the selected tower (rotates with [R]!)
const placementPreviewCache = new Map<TowerKey, THREE.Group>();
let activePlacementPreview: THREE.Group | null = null;

/** Material.clone() leaves the shader patch of the folded pieces behind. */
const clonePatched = (m: THREE.Material) =>
  Object.assign(m.clone(), { onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });

function stylePlacementPreview(root: THREE.Object3D, valid: boolean) {
  root.traverse((child: MaterialHolder) => {
    if (child.isMesh) {
      child.castShadow = false;
      child.receiveShadow = false;
      if (child.userData?.isContactShadow) {
        child.visible = false;
        return;
      }
      if (!child.userData._previewMatCloned && child.material) {
        child.material = Array.isArray(child.material) ? child.material.map(clonePatched) : clonePatched(child.material);
        child.userData._previewMatCloned = true;
      }
      const arr = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of arr) {
        if (!m) continue;
        m.transparent = true;
        m.opacity = valid ? 0.62 : 0.34;
        m.depthWrite = !!root.userData.animate; // folded pieces are closed inside, see-through they show their lining
        if (m.emissive) {
          m.emissive.setHex(valid ? 0x1a150e : 0x7a1c14);
          m.emissiveIntensity = valid ? 0.08 : 0.45;
        }
      }
    } else if (child.isLineSegments && child.material) {
      if (!child.userData._previewMatCloned) {
        child.material = child.material.clone();
        child.userData._previewMatCloned = true;
      }
      child.material.transparent = true;
      child.material.opacity = valid ? 0.32 : 0.18;
    }
  });
}

function getPlacementPreview(type: TowerKey) {
  const cached = placementPreviewCache.get(type);
  if (cached) return cached;
  const mesh = TOWER_MESH_FACTORIES[type](mats);
  mesh.visible = false;
  scene.add(mesh);
  placementPreviewCache.set(type, mesh);
  return mesh;
}

// Crease line hover preview (bold terracotta line + folding-side directional arrow)
const creasePreviewGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0.07, 0),
  new THREE.Vector3(0, 0.07, 1),
]);
const creasePreviewLine = new THREE.Line(
  creasePreviewGeo,
  new THREE.LineBasicMaterial({ color: 0xb85346, linewidth: 3 })
);
creasePreviewLine.visible = false;
scene.add(creasePreviewLine);

const creaseArrow = new THREE.Mesh(
  new THREE.ConeGeometry(0.32, 0.62, 3),
  new THREE.MeshBasicMaterial({ color: 0xb85346, transparent: true, opacity: 0.85 })
);
creaseArrow.visible = false;
scene.add(creaseArrow);

// ============================================================
// GAME STATE
// ============================================================
// What the player has picked in the dock; the game itself lives in `sim`.
const ui: { toolMode: ToolMode | null | undefined; toolType: string | null | undefined; placementFacing: number; speedMult: 1 | 2 } = {
  toolMode: 'tower',
  toolType: 'watchtower',
  placementFacing: 0, // quarter turns of the next placed tower
  speedMult: 1, // kept across levels
};

let sim!: Sim; // created by loadLevel, which runs before the first frame
let runKills: Partial<Record<TowerKey, number>> = {}; // per tower type, until a new run or a reload

/** Cards dealt between the waves of free play; they last for the run. */
const runCards = new Set<string>();
let runInk: InkKey | null = null;

function currentBonuses(): Bonuses {
  // A level from a file is played bare: nothing held or bought helps there, so nothing earned elsewhere can decide it.
  if (currentLevel.custom) return { ...ZERO_BONUSES, dev: DEV_MODE };
  const free = !!currentLevel.isRoguelike;
  return {
    // Free-play cards count only there, so none of them can decide a puzzle.
    cards: Object.fromEntries(UPGRADE_CARDS.filter((c) => (free || !c.freePlay) && (hasUpgrade(c.id) || runCards.has(c.id))).map((c) => [c.id, c.values])),
    // Nor does the brush colour of a free-play ink card, which an old save may still hold.
    ink: runInk ?? (free || !UPGRADE_CARDS.some((c) => c.freePlay && c.inkColor === getActiveInkColor()) ? getActiveInkColor() : 'indigo'),
    masteryKills: masteryKills(),
    runKills,
    owned: SHOP_ITEMS.map((i) => i.id).filter(owns),
    startPaper: 0,
    dev: DEV_MODE,
  };
}

// ============================================================
// PLAYER MOVES: sim commands, refusals as toasts
// ============================================================
const LOCKED_TEXT = 'Start-Türme sind in diesem Puzzle fest verankert!';

/** German source text for a refused tower, or null where the hover colour already says it. */
function placeTowerText(reason: PlaceTowerReason, type: TowerKey): string | null | undefined {
  switch (reason) {
    case 'towersLocked': return 'In diesem Puzzle sind Türme fix — löse es durch Falten!';
    case 'notOffered': return 'Dieser Turm steht in diesem Puzzle nicht zur Verfügung.';
    case 'towerLimit': return 'Mehr Türme trägt dieses Blatt nicht. Den Rest muss eine Falte tun.';
    case 'flipLandsOnRoad': return 'Der Turm würde beim Umschlag auf der Straße landen.';
    case 'covered': return 'Dieses Feld liegt gerade unter einer Klappe.';
    case 'badGround': return TOWER_DEFS[type].siteHint;
    case 'wet': return 'Nasses Papier trägt keinen Turm.';
    case 'noPaper': return 'Nicht genug Papier!';
    case 'outOfBounds':
    case 'road':
    case 'occupied': return null;
  }
}

function placeTower(col: number, row: number, type: TowerKey) {
  const r = sim.placeTower(col, row, type, ui.placementFacing);
  const text = r.ok ? null : placeTowerText(r.reason, type);
  if (text) showToast(t(text));
  if (!r.ok) playUi('denied');
  flushEvents();
  return r.ok;
}

function rotateTower(tower: SimTower) {
  const r = sim.rotateTower(tower);
  if (!r.ok && r.reason === 'towersLocked') showToast(t(LOCKED_TEXT));
  if (!r.ok) playUi('denied');
  flushEvents();
}

function unfoldTower(tower: SimTower) {
  const r = sim.unfoldTower(tower);
  if (!r.ok && r.reason === 'towersLocked') showToast(t(LOCKED_TEXT));
  if (!r.ok) playUi('denied');
  flushEvents();
}

function upgradeTower(tower: SimTower) {
  const r = sim.upgradeTower(tower);
  if (!r.ok) {
    playUi('denied');
    if (r.reason === 'towersLocked') showToast(t(LOCKED_TEXT));
    else if (r.reason === 'maxLevel') showToast(TOWER_DEFS[tower.type].glow ? t('Eine Laterne hat nur eine Größe.') : t('Turm ist bereits auf Max-Stufe (Lv 3)!'));
    else if (r.reason === 'noPaper') showToast(t('Es fehlen {n} Papier für Lv {lv}.', { n: UPGRADE_COST[tower.level] - sim.state.gold, lv: tower.level + 1 }));
  }
  flushEvents();
}

function cutKirigami(col: number, row: number) {
  const texts: Record<KirigamiReason, string | null> = {
    outOfBounds: null,
    road: t('Kirigami-Schnitt nicht auf der Straße möglich!'),
    notOffered: t('In diesem Puzzle ist hier kein Kirigami möglich.'),
    alreadyCut: t('Dieses Feld ist bereits ein Kirigami-Podest!'),
    maxCuts: t('Mehr als {n} Kirigami-Schnitte hält das Blatt nicht aus!', { n: maxCuts(sim.state) }),
    noPaper: t('Ein Kirigami-Podest kostet {n} Papier!', { n: KIRIGAMI_COST }),
  };
  const r = sim.cutKirigami(col, row);
  const text = r.ok ? null : texts[r.reason];
  if (text) showToast(text);
  if (!r.ok) playUi('denied');
  flushEvents();
}

function addFold(cand: FoldCandidate, type: FoldType): boolean {
  const texts: Record<AddFoldReason, string> = {
    blockedByTower: t('Ein Turm blockiert diese Falzlinie!'),
    duplicate: t('Auf dieser Linie liegt bereits eine Falz!'),
    flipLandsOnRoad: t('Ein Turm würde auf der Straße landen!'),
    coversRoadEnd: t('Tor und Lotus müssen frei bleiben: Diese Klappe würde eines davon verdecken!'),
    flapInTheWay: t('Hier liegt schon eine Klappe: Öffne sie zuerst!'),
    wouldTear: t('So lässt sich Papier nicht falten: Diese Falz würde das Blatt an einer anderen zerreißen.'),
    goldTooStiff: t('Goldfolien-Lasche auf dieser Seite ist zu steif für 180°-Flips (nutze 90°-Wand)!'),
    tired: t('Müdes Papier: Diese Falz ruht bis zum Ende der Welle.'),
    limp: t('Durchgeweicht: Diese Falz muss erst trocknen.'),
    cracked: t('Aufgebrochen: Diese Falz bleibt offen, solange Kami-Oru lebt.'),
    maxFolds: t('Mehr als {n} Falze hält das Blatt nicht aus!', { n: maxFolds(sim.state) }),
    noPaper: t('{name} kostet {n} Papier!', { name: t(FOLD_TOOL_DEFS[type].name), n: foldPrice(sim.state, type) }),
  };
  const r = sim.addFold(cand, type);
  if (!r.ok) showToast(texts[r.reason]);
  if (!r.ok) playUi('denied');
  flushEvents();
  return r.ok;
}

function removeFold(index: number) {
  const r = sim.removeFold(index);
  if (!r.ok && r.reason === 'given') showToast(t('Diese Falz gehört zum Blatt: Du kannst sie öffnen, aber nicht entfernen.'));
  flushEvents();
}

function toggleFold(index: number): boolean {
  const r = sim.toggleFold(index);
  if (!r.ok && r.reason === 'flapInTheWay') showToast(t('Hier liegt schon eine Klappe: Öffne sie zuerst!'));
  if (!r.ok && r.reason === 'tired') showToast(t('Müdes Papier: Diese Falz ruht bis zum Ende der Welle.'));
  if (!r.ok && r.reason === 'limp') showToast(t('Durchgeweicht: Diese Falz muss erst trocknen.'));
  if (!r.ok && r.reason === 'cracked') showToast(t('Aufgebrochen: Diese Falz bleibt offen, solange Kami-Oru lebt.'));
  if (!r.ok) {
    playUi('denied');
    hud.refuseFold(index);
  }
  flushEvents();
  return r.ok;
}

// ============================================================
// WHAT HAPPENED IN THE SIM -> meshes, effects, sound, toasts, HUD, stored progress
// ============================================================
function flushEvents() {
  for (const e of sim.drain()) onSimEvent(e);
}

/** A level file, or a level outside the campaign such as the road probe: nothing there pays seals, gold, cards or mastery to farm. */
const offTheBooks = () => !!currentLevel.custom || (!currentLevel.isRoguelike && !CAMPAIGN.includes(currentLevel));

function countKill(type: TowerKey) {
  if (offTheBooks()) return;
  const name = t(TOWER_DEFS[type].name);
  const lv = addMasteryKill(type);
  if (lv) showToast(t('{name} erreicht Meisterschaft Lv {lv}!', { name, lv }));
  const before = runLevelFor(runKills[type] ?? 0);
  runKills[type] = (runKills[type] ?? 0) + 1;
  const runLv = runLevelFor(runKills[type]);
  if (runLv > before) {
    showToast(t('{name} erreicht Run-Lv {lv}! (+{pct}% DMG)', { name, lv: runLv, pct: Math.round((runDamageMult(runKills, type) - 1) * 100) }));
  }
}

const foldCentre = (f: SimFold) => paper.evalAt(f.px, 0, f.pz, new THREE.Vector3());
let cutAt = -1; // sim time of Hasami's last cut; what follows from it in the same step keeps quiet, his own toast says it
function onSimEvent(e: SimEvent) {
  playSimEvent(e);
  guide.saw(e.type);
  switch (e.type) {
    case 'towerPlaced':
      units.addTower(e.tower);
      return updateUI();
    case 'towerUnfolded': {
      const def = TOWER_DEFS[e.tower.type];
      units.removeTower(e.tower);
      fx.spawnConfetti(e.tower.worldPos, def.color, 8);
      if (e.tower === panelTower) closeTowerPanel();
      showToast(e.refund === null ? t('{name} aufgefaltet', { name: t(def.name) }) : t('{name} aufgefaltet (+{n} Papier)', { name: t(def.name), n: e.refund }));
      return updateUI();
    }
    case 'towerUpgraded':
      units.upgradeTower(e.tower);
      fx.spawnShockRing(e.tower.worldPos, 0xc99649, 1.5);
      showToast(t('{name} auf Lv {lv} hochgefaltet! (+40% DMG{ink})', { name: t(TOWER_DEFS[e.tower.type].name), lv: e.tower.level, ink: '' }));
      return updateUI();
    case 'towerRotated':
      units.rotateTower(e.tower);
      if (e.tower !== panelTower) showTowerHoverInfo(e.tower.type, e.tower.wallBoost, e.tower);
      return;
    case 'towerDormant':
      return showToast(t(e.covered ? '{name} liegt unter der Klappe und ruht.' : '{name} ruht: falscher Untergrund.', { name: t(TOWER_DEFS[e.tower.type].name) }));
    case 'towerSnapped':
      units.snapTower(e.tower);
      return fx.spawnShockRing(e.tower.worldPos, TOWER_DEFS[e.tower.type].color, e.radius);
    case 'towerGusted':
      units.snapTower(e.tower);
      units.blowAlong(e.shoved);
      return fx.spawnGust(e.tower.worldPos, units.facingOf(e.tower), new THREE.Vector3(0, 1, 0).applyQuaternion(e.tower.quat), TOWER_DEFS.pinwheel.range);
    case 'towerFired':
      units.fireTower(e.tower, e.target);
      return units.addShot(e.projectile, e.boosted);
    case 'prismFired':
      units.fireTower(e.tower, e.target);
      // Gold, not vermilion: light a mirror has turned hits harder, and red is kept for what the enemy does.
      // It leaves the crystal and runs on at the height of the walkers it goes through.
      e.beams.forEach(({ a, b, bounce }, i) => {
        if (bounce > 0) fx.spawnShockRing(lowered(a, FLASH_Y), LIGHT_COLORS[bounce], 0.95);
        fx.spawnLaserSegment(i ? lowered(a, FLASH_Y) : a, lowered(b, FLASH_Y), LIGHT_COLORS[bounce], 0.065 + 0.02 * bounce);
      });
      for (const { pos, bounce } of e.hits) fx.spawnShockRing(pos, LIGHT_COLORS[bounce], 0.75);
      return;
    case 'pierceHit':
      return fx.spawnShockRing(e.pos, 0xc99649, 0.85);
    case 'splashHit':
      return fx.spawnShockRing(e.pos, e.color, e.radius);
    case 'inkChained':
      return fx.spawnLaserSegment(e.from, e.to, 0x2f9c94);

    case 'enemySpawned':
      units.addEnemy(e.enemy);
      if (e.enemy.kind === 'kamioru') {
        fx.spawnShockRing(e.enemy.worldPos, 0xc99649, 2.2);
        return showToast(t('Kami-Oru, der Faltdrache, betritt dein Blatt.'));
      }
      if (e.enemy.kind !== 'hasami') return;
      cutShow.enter(e.enemy, currentLevel.roads[e.enemy.road]);
      return showToast(t('Hasami, die Schere, betritt das Papier.'));
    case 'enemyDied': {
      const { worldPos, isUnderside, kind } = e.enemy;
      const { boss } = ENEMIES[kind];
      if (e.killer) countKill(e.killer.type);
      units.crumpleEnemy(e.enemy);
      fx.spawnShockRing(worldPos, isUnderside ? 0xb85346 : 0x242938, boss ? 1.5 : 0.7);
      fx.spawnConfetti(worldPos, isUnderside ? 0xf6f2e8 : boss ? 0xb85346 : 0x26282e, boss ? 14 : 6);
      if (kind === 'kamioru') {
        fx.spawnShockRing(worldPos, 0xd9ad55, 4.5, 0.15);
        fx.spawnConfetti(worldPos, 0xd9ad55, 18);
        showToast(t('Kami-Oru ist gefaltet! Das Blatt gehört wieder dir.'));
      }
      if (kind === 'hasami') {
        cutShow.die(e.enemy);
        showToast(t('Hasami ist gefaltet! Seine Klingen schneiden nichts mehr.'));
      }
      return updateUI();
    }
    case 'enemyLeaked':
      units.removeEnemy(e.enemy);
      leaks.push({ kind: e.enemy.kind, way: e.enemy.isFlying ? 'air' : e.enemy.currentSide === 'bottom' ? 'bottom' : 'top' });
      lotusHurt = 1;
      return updateUI();
    case 'enemyChewing':
      fx.spawnConfetti(e.enemy.worldPos, 0xf6f2e8, 7);
      // Where a whole wave bites through at one place, the first one says it.
      if (units.addHole(e.x, e.z)) showToast(t('Ein Papier-Beißer gräbt sich auf die Unterseite!'));
      return;
    case 'enemyDived':
      return units.diveEnemy(e.enemy);
    case 'enemyLit':
      fx.spawnShockRing(_litAt.copy(e.enemy.worldPos).setY(e.enemy.worldPos.y + 0.2), 0xd4ad5a, 0.6);
      if (litSaid === sim.state.waveIndex) return;
      litSaid = sim.state.waveIndex;
      return showToast(t('Im Schein der Laterne zeigt das Papier, wer darunter läuft.'));
    case 'enemyCrouched':
      return;
    case 'enemyLeapt':
      return fx.spawnDust(e.enemy.worldPos, 0);
    case 'creaseSoaked':
      return showToast(t('Die Schnecke weicht die Falz auf: Gleich gibt sie nach.'));
    case 'creaseLimp':
      showToast(t('Durchgeweicht! Die Falz klappt auf und trocknet 6 Sekunden.'));
      return renderFoldsDock();
    case 'creaseDry': {
      // The blue band is gone by now; a gold pulse runs along the crease so that the moment cannot be missed.
      const at = new THREE.Vector3();
      for (let i = 0; i <= 6; i++) {
        paper.evalAt(e.fold.a.x + ((e.fold.b.x - e.fold.a.x) * i) / 6, 0.1, e.fold.a.y + ((e.fold.b.y - e.fold.a.y) * i) / 6, at);
        fx.spawnShockRing(at, 0xd4ad5a, 1.1, i * 0.05);
      }
      showToast(t('Trocken! Die Falz lässt sich wieder aufstellen.'));
      return renderFoldsDock();
    }
    case 'gliderCrashed':
      fx.spawnConfetti(e.enemy.worldPos, 0xfaf6ec, 9);
      fx.spawnShockRing(e.enemy.worldPos, 0xb85346, 1.3);
      return showToast(t('Der Flieger steckt in der Wand!'));
    case 'wallCrushed':
      units.strikeEnemy(e.enemy);
      fx.spawnShockRing(e.enemy.worldPos, 0xb85346, 2.8);
      renderFoldsDock();
      return showToast(t('Der Skorpion drückt die Wand flach. Sie stand allein.'));
    case 'wallHeld':
      units.strikeEnemy(e.enemy);
      fx.spawnShockRing(e.enemy.worldPos, 0xd9ad55, 2.4);
      if (e.enemy.kind !== 'kamioru') return showToast(t('Die Wände halten einander. Der Skorpion prallt ab!'));
      fx.spawnShockRing(foldCentre(e.fold), 0xd9ad55, 3.2, 0.1);
      seals.hold(e.fold, sim.state.time);
      return showToast(t('Die Wände halten einander. Kami-Oru bekommt die Falz nicht auf!'));
    case 'creaseCracking':
      fx.spawnShockRing(foldCentre(e.fold), 0xd93a1e, 1.6);
      // Named now: by the end of the crack the crease may have been taken away.
      cracking = t('{what} (Biegung {tag})', { what: creaseName(sim.state, e.fold), tag: bendTag(e.enemy.seals - 1) });
      return showToast(t('Kami-Oru bricht die nächste Falz auf!'));
    case 'creaseCracked':
      opened.push(cracking);
      units.strikeEnemy(e.enemy);
      fx.spawnShockRing(foldCentre(e.fold), 0xd93a1e, 3.2);
      renderFoldsDock();
      return showToast(t('Aufgebrochen: Diese Falz bleibt offen, solange Kami-Oru lebt.'));
    case 'creasesMended':
      return renderFoldsDock();
    case 'bossShed':
      fx.spawnShockRing(e.enemy.worldPos, 0xb85346, 2.6);
      fx.spawnConfetti(e.enemy.worldPos, 0xfaf6ec, 16);
      return showToast(t('Kami-Oru wirft eine Haut ab: drei Flieger!'));

    case 'bossTell':
      return showToast(t(e.target.fold ? 'Hasami will diese Falz abschneiden! Triff ihn, bevor die Schere am Ende ist.' : 'Hasami will diesen Turm ausschneiden! Triff ihn, bevor die Schere am Ende ist.'));
    case 'bossCut':
      units.actHasami(e.enemy, 'cut');
      cutShow.cut(e.enemy);
      cutAt = sim.state.time;
      return showToast(t(e.target.fold ? 'Schnipp! Hasami hat deine Falz abgeschnitten.' : 'Schnipp! Das Feld hängt durch, der Turm schläft 6 Sekunden.'));
    case 'bossBroken':
      units.actHasami(e.enemy, 'broken');
      cutShow.breakCut(e.enemy);
      return showToast(t('Schnitt gebrochen! Hasami taumelt.'));
    case 'bossMissed':
      units.actHasami(e.enemy, 'missed');
      cutShow.miss(e.enemy);
      return showToast(t('Daneben! Hasami schneidet ins Leere und stolpert.'));

    case 'foldAdded': {
      const { fold } = e;
      paper.addCrease(fold);
      if (fold.given) return renderFoldsDock();
      showToast(t('{name} #{n} geritzt und gefaltet! (Taste {n})', { name: t(FOLD_TOOL_DEFS[fold.type].name), n: e.index + 1 }));
      renderFoldsDock();
      return updateUI();
    }
    case 'foldToggled':
      if (e.worn) showToast(t('Falz ausgeleiert: der nächste Knick reißt sie!'));
      if (e.salvo) showToast(t('Snap-Salve ausgelöst!'));
      return renderFoldsDock();
    case 'foldRemoved': {
      const name = t(FOLD_TOOL_DEFS[e.fold.type].short);
      paper.removeCrease(e.fold);
      if (e.torn) {
        if (cutAt !== sim.state.time) showToast(t('Falz gerissen!'));
      } else showToast(e.refund === null ? t('{name} glattgestrichen', { name }) : t('{name} glattgestrichen (+{n} Papier)', { name, n: e.refund }));
      renderFoldsDock();
      return updateUI();
    }
    case 'enemyFell': {
      const landing = units.fallOff(sim.state, e.enemy, e.from);
      fx.spawnDust(landing.at, landing.delay);
      return showToast(t('Der Käfer stürzt von der Wand!'));
    }
    case 'shakenOff':
      return units.throwOff(sim.state, e.enemies);
    case 'routeChanged':
      paper.showNewWay(sim.state.routes[0], e.detour, e.open);
      if (cutAt !== sim.state.time) showToast(t(e.open ? 'Der alte Weg liegt wieder frei.' : 'Neuer Weg: Die Käfer nehmen jetzt die goldene Straße!'));
      return;
    case 'foldReady':
      return renderFoldsDock();
    case 'foldStamped':
      fx.spawnShockRing(e.center, 0xd4ad5a, e.radius);
      // One message: the print is the rarer and the cleverer of the two, so it is named first and never overwritten.
      if (e.mirrored > 0) showToast(t('Rorschach-Abdruck! {n}× nasse Tinte liegt jetzt auch gespiegelt jenseits der Falz.', { n: e.mirrored }) + (e.squashed ? ' ' + t('{n}× Käfer gestempelt.', { n: e.squashed }) : ''));
      else if (e.squashed) showToast(t('Stempel sitzt! {n}× Käfer platt gedrückt', { n: e.squashed }));
      return;
    case 'kirigamiCut':
      units.addKirigami(e.tile);
      fx.spawnConfetti(new THREE.Vector3(e.tile.x, 0.45, e.tile.z), 0xd4ad5a, 10);
      showToast(t('Kirigami-Podest hochgezogen! (+55% Range & Piercing für Mörser)'));
      return updateUI();
    case 'tabUnfolded': {
      const { len, biome, cfg } = e.tab;
      paper.addTab(e.tab);
      showToast(t('{len}×1 {biome} entfaltet sich {side}!', { len, biome: t(biome === 'vellum' ? 'Pergament' : 'Goldfolie'), side: t(cfg.label) }));
      return;
    }
    case 'goldSealsPlaced':
      return e.tiles.forEach(units.addGoldSeal);
    case 'cardTaken':
      renderFoldsDock();
      return updateUI();

    case 'waveStarted':
      btnWave.disabled = true;
      btnWave.textContent = t('Welle {n} läuft...', { n: e.index + 1 });
      return updateUI();
    case 'waveCleared':
      lotusWaveGlow = 1;
      if (!offTheBooks()) saveMastery();
      if (e.last) {
        winLevel();
      } else {
        btnWave.disabled = false;
        btnWave.textContent = t('Welle {n} starten', { n: e.index + 2 });
        showToast(t(currentLevel.noPay ? 'Welle geschafft!' : 'Welle geschafft! +55 Papier'));
        renderFoldsDock();
        if (currentLevel.isRoguelike) dealRunCard(e.index + 1);
      }
      return updateUI();
    case 'gameLost':
      if (!offTheBooks()) saveMastery();
      return loseLevel();
  }
}

// ============================================================
// INPUT & RAYCASTING (FREE TOWER + FREE CREASE PLACEMENT!)
// ============================================================
const raycaster = new THREE.Raycaster();
const mouseNDC = new THREE.Vector2();
const flatPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _boardRay = new THREE.Ray();
const _boardInv = new THREE.Matrix4();
let hoveredTile: HoveredTile | null = null;
let hoveredCrease: FoldCandidate | null = null;
let dockFlip: SimFold | null = null; // the open flip whose tag the mouse is on
let pointerDown = false;
let isDragging = false;
let dragStart = { x: 0, y: 0 };
let lastPointer = { x: 0, y: 0 };

let hoveredTowerUnit: SimTower | null = null;
/** The tile under the pointer, or under the tower the pointer is on, whatever is in hand. */
let boardTile: Tile | null = null;
/** The point of the flat sheet under the pointer, for the editor's crease lines. */
let boardPoint: { x: number; z: number } | null = null;
const tileAt = (x: number, z: number): Tile => ({ col: Math.floor((x + BOARD_SIZE / 2) / TILE_SIZE), row: Math.floor((z + BOARD_SIZE / 2) / TILE_SIZE) });

const towersLocked = () => currentLevel.lockTowers && !DEV_MODE;

/** What the sim does with this tower, not one picture for all: a snapper bites all around without aiming, a pinwheel only blows ahead and gains no reach from height. */
function reachOf(gun: Reach['gun'] & { wallBoost: boolean }): Reach {
  const def = TOWER_DEFS[gun.type];
  if (def.snap) return { gun, shape: 'burst', range: def.snap.radius * (gun.wallBoost ? 1.75 : 1), boosted: gun.wallBoost };
  if (def.gust) return { gun, shape: 'cone', range: def.range * masteryRangeMult(sim.state.masteryKills, gun.type), boosted: false };
  if (def.glow) return { gun, shape: 'glow', range: def.glow.radius, boosted: false };
  const boost = gun.wallBoost ? (sim.state.kirigami.has(tileKey(gun.col, gun.row)) ? 1.55 : 1.75) : 1;
  return { gun, shape: 'gun', range: def.range * boost * masteryRangeMult(sim.state.masteryKills, gun.type), boosted: gun.wallBoost };
}

const reachKeyEl = document.getElementById('reach-key')!;
let reachKeyShown = '';
/** The wave in which the sheet last said what the light does. */
let litSaid = -1;
const _litAt = new THREE.Vector3();
/** One line that says what the drawn reach means, for as long as it is drawn. */
function showReachKey(reach: Reach | null) {
  const turn = reach && !towersLocked() ? ' ' + t('R dreht.') : '';
  const text = !reach ? ''
    : reach.shape === 'cone' ? t('Es bläst nur in diesen Fächer.') + turn
    : reach.shape === 'burst' ? t('Es schnappt nach allem im Kreis, auch hinter einem Grat.')
    : reach.shape === 'glow' ? t('Ihr Schein: Hier treffen deine Türme auch, wer unter dem Papier läuft oder unter einer Klappe steckt.')
    : reach.gun.type === 'prism' ? t('Kreis: so weit zielt das Prisma, rundum. Steht dort niemand, trifft es jeden in seinem Lichtstrahl, auch weiter weg.') + turn
    : t('Kreis: so weit trifft der Turm, rundum. Goldener Fächer: seine starke Seite, dort 35 % mehr Schaden und etwas weiter.') + turn;
  if (text === reachKeyShown) return;
  reachKeyShown = text;
  reachKeyEl.textContent = text;
  reachKeyEl.hidden = !text;
}

/** The crease under the flip tool, if a flip may be folded there. */
let flipInHand: CreaseLine | null = null;
const STAMP_MARKS = {
  print: new THREE.RingGeometry(INK_RADIUS * 0.88, INK_RADIUS, 48).rotateX(-Math.PI / 2),
  walker: new THREE.RingGeometry(0.4, 0.52, 24).rotateX(-Math.PI / 2),
};
const stampMarks: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];

/**
 * Before a flip is shut, the sheet shows what its stamp will do: a faint outline where each print of wet ink will land,
 * and a gold ring over every walker the flap will squash. Both come from the sim's own stampTargets, so the picture cannot say anything else.
 */
function showStampPreview(line: (CreaseLine & { id?: number }) | null) {
  const { prints, squashed } = line && !sim.state.gameOver ? stampTargets(sim.state, line, line.id) : { prints: [], squashed: [] };
  const marks = [
    ...prints.map(({ at, b }) => ({ kind: 'print' as const, x: at.x, y: b.side === 'bottom' ? -0.07 : 0.1, z: at.y, color: INK_TYPES[b.ink].color, opacity: 0.6 })),
    ...squashed.map((e) => ({ kind: 'walker' as const, ...sim.state.routes[e.road].sample('main', e.dist), color: 0xd4ad5a, opacity: 0.95 })).map(({ x, y, ...m }) => ({ ...m, x, y: 0.62, z: y })),
  ];
  marks.forEach((m, i) => {
    let mesh = stampMarks[i];
    if (!mesh) {
      mesh = stampMarks[i] = new THREE.Mesh(STAMP_MARKS.print, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      scene.add(mesh);
    }
    mesh.geometry = STAMP_MARKS[m.kind];
    mesh.material.color.setHex(m.color);
    mesh.material.opacity = m.opacity;
    paper.evalAt(m.x, m.y, m.z, mesh.position, mesh.quaternion);
    mesh.visible = true;
  });
  for (let i = marks.length; i < stampMarks.length; i++) stampMarks[i].visible = false;
}

const glowMarks: THREE.Mesh[] = [];
/** Before a flip is shut, a gold ring shows where the light of each lantern on its flap will fall: the flap carries the lantern, and paper over it does not put it out. */
function showGlowPreview(line: CreaseLine | null) {
  const carried = line && !sim.state.gameOver ? sim.state.towers.filter((tw) => TOWER_DEFS[tw.type].glow && !tw.dormant && onFlap(line, tw.x, tw.z)) : [];
  carried.forEach((tw, i) => {
    const radius = TOWER_DEFS[tw.type].glow!.radius;
    let mesh = glowMarks[i];
    if (!mesh) {
      mesh = glowMarks[i] = new THREE.Mesh(new THREE.RingGeometry(radius - 0.09, radius, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd4ad5a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
      scene.add(mesh);
    }
    const at = mirrorAcross(line!, tw.x, tw.z);
    paper.evalAt(at.x, 0.12, at.y, mesh.position, mesh.quaternion);
    mesh.visible = true;
  });
  for (let i = carried.length; i < glowMarks.length; i++) glowMarks[i].visible = false;
}

function hidePreviews() {
  flipInHand = null;
  hoverCursor.visible = false;
  hoveredReach = null;
  if (activePlacementPreview) {
    activePlacementPreview.visible = false;
    activePlacementPreview = null;
  }
  creasePreviewLine.visible = false;
  creaseArrow.visible = false;
  paper.hideGhost();
}

const foldDrag = createFoldDrag(paper, {
  sim: () => sim,
  toScreen: (p) => boardToScreen(p),
  fold(line, isNew) {
    if (!isNew) return toggleFold(sim.state.folds.indexOf(line as SimFold));
    const folded = addFold(line, line.type);
    if (folded) clearToolSelection();
    return folded;
  },
  creak: creakPaper,
});
/** The flat point of the sheet under the pointer, unless a tower is in front of it. */
let hoveredPaper: { x: number; z: number } | null = null;
const creaseInHand = () => (ui.toolMode === 'fold' && hoveredCrease ? { ...hoveredCrease, type: ui.toolType as FoldType } : null);

function updateHover(clientX: number, clientY: number) {
  mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;

  hidePreviews();
  if (dockFlip) paper.showGhost(dockFlip, 'flip');
  hoveredTile = null;
  hoveredCrease = null;
  hoveredTowerUnit = null;
  hoveredPaper = null;
  boardTile = null;
  boardPoint = null;

  if (isModalOpen()) {
    hideHoverInfo();
    return;
  }
  if (sim.state.gameOver || isDragging) return;

  raycaster.setFromCamera(mouseNDC, camera);

  // 1. Always check 3D hover on any existing Tower or Beetle on the board (works even when folded or in Fold mode!)
  let inspectedUnit = false;
  if (!dockHoverActive) {
    const tower = units.towerAt(raycaster);
    if (tower) {
      inspectedUnit = true;
      hoveredTowerUnit = tower;
      const boosted = tower.wallBoost;
      if (tower === panelTower || editor.active) hideHoverInfo(); // in the editor a click takes the tower away: its reach shows, not the tooltip of play
      else showTowerHoverInfo(tower.type, boosted, tower);
      hoveredReach = reachOf(tower);
    }

    const enemy = inspectedUnit ? null : units.enemyAt(raycaster);
    if (enemy) {
      inspectedUnit = true;
      showEnemyHoverInfo(enemy);
    }

    if (!inspectedUnit) hideHoverInfo();
  }

  // Raycast directly onto the deformed 3D paper sheet + any unfolded 1x1/2x1/3x1 paper tabs!
  const hit = new THREE.Vector3();
  const onSheet = paper.pick(raycaster);
  if (!hoveredTowerUnit) hoveredPaper = onSheet;
  if (onSheet) {
    hit.set(onSheet.x, 0, onSheet.z);
  } else {
    _boardRay.copy(raycaster.ray).applyMatrix4(_boardInv.copy(scene.matrixWorld).invert());
    if (!_boardRay.intersectPlane(flatPlane, hit)) return;
    if (Math.abs(hit.x) > BOARD_SIZE / 2 + 2 || Math.abs(hit.z) > BOARD_SIZE / 2 + 2) return;
  }
  // A click on a tower's body often hits the paper behind it: the tower's own tile is meant.
  boardTile = hoveredTowerUnit ? { col: hoveredTowerUnit.col, row: hoveredTowerUnit.row } : tileAt(hit.x, hit.z);
  boardPoint = { x: hit.x, z: hit.z };
  if (editor.active) return;

  if (!ui.toolMode || (ui.toolMode === 'tower' && towersLocked())) {
    hoverCursor.visible = false;
    if (activePlacementPreview) (activePlacementPreview as THREE.Group).visible = false; // TS knows it is null here (reset above); kept as it was
    return;
  }

  if (ui.toolMode === 'fold') {
    const cands = candidateLines(sim.state, ui.toolType as FoldType);
    let best = null;
    let bestDist = 1.15;
    for (const c of cands) {
      const d = pointToSegDist(hit.x, hit.z, c.a, c.b);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) {
      hoveredCrease = best;
      const blocked = !!creaseBlocker(sim.state, best) || isDuplicateFold(sim.state, best);
      const wA = new THREE.Vector3();
      const wB = new THREE.Vector3();
      paper.evalAt(best.a.x, 0.08, best.a.y, wA);
      paper.evalAt(best.b.x, 0.08, best.b.y, wB);
      const posAttr = creasePreviewLine.geometry.attributes.position;
      posAttr.setXYZ(0, wA.x, wA.y, wA.z);
      posAttr.setXYZ(1, wB.x, wB.y, wB.z);
      posAttr.needsUpdate = true;
      creasePreviewLine.material.color.setHex(blocked ? 0x6b1414 : 0xb85346);
      creasePreviewLine.visible = true;

      // Show directional arrow + live 3D Ghost Fold Preview (hidden if blocked by a tower or duplicate!)
      const mx = (best.a.x + best.b.x) * 0.5;
      const mz = (best.a.y + best.b.y) * 0.5;
      const wMid = new THREE.Vector3();
      const wTip = new THREE.Vector3();
      // It points the way the paper goes, which is the way to pull.
      const line = { ...best, type: ui.toolType as FoldType };
      const grip = gripOn(line, mx, mz, true);
      paper.trace(line, grip.x, grip.y, 0.25, wMid);
      paper.trace(line, grip.x, grip.y, 0.45, wTip);
      creaseArrow.position.copy(wMid);
      lookAtLocal(creaseArrow, wTip);
      creaseArrow.rotateX(Math.PI / 2);
      creaseArrow.material.color.setHex(blocked ? 0x6b1414 : 0xb85346);
      creaseArrow.visible = true;
      if (!blocked) {
        paper.showGhost(best, ui.toolType as FoldType);
        if (ui.toolType === 'flip') flipInHand = best;
      } else {
        paper.hideGhost();
      }
    }
    return;
  }

  // Tower or Kirigami 1x1 Pop-Up placement mode
  const { col, row } = tileAt(hit.x, hit.z);
  if (!isTileInBounds(sim.state, col, row)) return;

  const existing = sim.state.towers.find((t) => t.col === col && t.row === row);
  const key = tileKey(col, row);
  const baseValid =
    ui.toolMode === 'kirigami'
      ? !currentLevel.roadTiles.has(key) && !sim.state.kirigami.has(key) && isOffered(sim.state, 'kirigami', key)
      : !currentLevel.roadTiles.has(key) && !existing && isOffered(sim.state, 'towers', ui.toolType as string);
  const site = baseValid && ui.toolMode === 'tower' ? (!DEV_MODE && towerLimitHit(sim.state) ? 'towerLimit' : siteBlock(sim.state, ui.toolType as TowerKey, col, row)) : null;
  const siteReason = site && placeTowerText(site, ui.toolType as TowerKey);
  const valid = baseValid && !siteReason;
  hoveredTile = { col, row, valid, siteReason };

  if (!inspectedUnit) {
    const { x, z } = tileToCenter(col, row);
    const cPos = new THREE.Vector3();
    const cQuat = new THREE.Quaternion();
    paper.evalAt(x, 0.05, z, cPos, cQuat);
    hoverCursor.position.copy(cPos);
    hoverCursor.quaternion.copy(cQuat);
    hoverCursor.rotateX(-Math.PI / 2);
    hoverCursor.material.color.setHex(valid ? (ui.toolMode === 'kirigami' ? 0xc99649 : 0x242938) : 0xb85346);
    hoverCursor.material.opacity = valid ? 0.2 : 0.24;
    hoverCursor.visible = true;

    if (ui.toolMode === 'tower') {
      const gun = { type: ui.toolType as TowerKey, level: 1, facing: ui.placementFacing, col, row, worldPos: new THREE.Vector3(), quat: new THREE.Quaternion() };
      const raised = sim.state.kirigami.has(key);
      paper.evalAt(x, raised ? 1.18 : 0.03, z, gun.worldPos, gun.quat);
      const onWall = sim.state.folds.some((f) => f.type === 'wall' && f.progress >= 0.7 && (x - f.px) * f.nx + (z - f.pz) * f.nz > 0);
      if (valid) hoveredReach = reachOf({ ...gun, wallBoost: raised || onWall });

      if (!existing) {
        const preview = getPlacementPreview(ui.toolType as TowerKey);
        if (preview) {
          const hasKiri = sim.state.kirigami.has(key);
          const pPos = new THREE.Vector3();
          const pQuat = new THREE.Quaternion();
          paper.evalAt(x, hasKiri ? 1.18 : 0.03, z, pPos, pQuat);
          preview.position.copy(pPos);
          preview.quaternion.copy(pQuat);
          preview.rotateY(ui.placementFacing * (Math.PI / 2));
          stylePlacementPreview(preview, valid);
          preview.visible = true;
          activePlacementPreview = preview;
        }
      }
    }
  }
}

let isMiddlePan = false;
renderer.domElement.style.touchAction = 'none'; // or the browser takes a finger's pull for scrolling and cancels it
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || (e.button !== 0 && e.button !== 1)) return;
  if (e.button === 1) e.preventDefault();
  pointerDown = true;
  isMiddlePan = e.button === 1;
  isDragging = false;
  dragStart.x = e.clientX;
  dragStart.y = e.clientY;
  lastPointer.x = e.clientX;
  lastPointer.y = e.clientY;
  if (e.button !== 0 || e.shiftKey || isModalOpen() || editor.active) return;
  updateHover(e.clientX, e.clientY); // a finger has not hovered before it presses
  foldDrag.press(hoveredPaper, creaseInHand(), e.clientX, e.clientY, e.pointerType === 'touch' ? 'touch' : 'mouse');
});

// Prevent browser middle-click autoscroll icon on canvas
renderer.domElement.addEventListener('auxclick', (e) => {
  if (e.button === 1) e.preventDefault();
});

// Menus, shop, collection and end screens sit over the board: the board takes no pointer input while one is open.
window.addEventListener('pointermove', (e) => {
  if (!e.isPrimary) return;
  if (isModalOpen()) {
    foldDrag.release();
    pointerDown = false;
    isMiddlePan = false;
    isDragging = false;
  }
  if (pointerDown && !isDragging && foldDrag.move(e.clientX, e.clientY)) {
    hidePreviews();
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }
  if (pointerDown) {
    const totalMove = Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y);
    if (totalMove > 6 || isMiddlePan) {
      isDragging = true;
      renderer.domElement.style.cursor = 'grabbing';
    }
    if (isDragging) {
      const dx = e.clientX - lastPointer.x;
      const dy = e.clientY - lastPointer.y;
      if (e.shiftKey || isMiddlePan) {
        // Shift + Left-Drag OR Middle-Mouse Drag = Pan / Move camera smoothly along the XZ board plane
        const panSpeed = 0.024 / Math.max(0.55, orbit.zoom);
        const rightX = Math.cos(orbit.azimuth);
        const rightZ = -Math.sin(orbit.azimuth);
        const fwdX = -Math.sin(orbit.azimuth);
        const fwdZ = -Math.cos(orbit.azimuth);
        cameraTarget.x = Math.max(-12, Math.min(12, cameraTarget.x - (dx * rightX - dy * fwdX) * panSpeed));
        cameraTarget.z = Math.max(-12, Math.min(12, cameraTarget.z - (dx * rightZ - dy * fwdZ) * panSpeed));
      } else {
        orbit.targetAzimuth -= dx * 0.0085;
        orbit.targetPolar = Math.max(0.22, Math.min(2.92, orbit.targetPolar - dy * 0.0075));
      }
      lastPointer.x = e.clientX;
      lastPointer.y = e.clientY;
      hidePreviews();
      return;
    }
  }
  updateHover(e.clientX, e.clientY);
  if (editor.active) return editor.hover(boardTile, boardPoint);
  renderer.domElement.style.cursor = hoveredPaper && foldDrag.grab(hoveredPaper, creaseInHand(), 0.45) ? 'grab' : 'default';
});

window.addEventListener('pointercancel', () => {
  foldDrag.release();
  pointerDown = isMiddlePan = isDragging = false;
});

function clearToolSelection() {
  ui.toolMode = null;
  ui.toolType = null;
  hud.markTool({ mode: null, type: null });
  hidePreviews();
}

window.addEventListener('pointerup', (e) => {
  if (!pointerDown || !e.isPrimary || (e.button !== 0 && e.button !== 1)) return;
  const wasMiddle = isMiddlePan || e.button === 1;
  const wasFold = foldDrag.release();
  if (isModalOpen()) {
    pointerDown = false;
    isMiddlePan = false;
    isDragging = false;
    return;
  }
  const wasDrag = isDragging;
  pointerDown = false;
  isMiddlePan = false;
  isDragging = false;
  renderer.domElement.style.cursor = 'default';

  if (wasDrag || wasMiddle || wasFold) return; // Dragged to orbit/pan -> don't place tower/fold!

  // Clean short click -> build tower, Kirigami pop-up, or place crease!
  updateHover(e.clientX, e.clientY);
  if (editor.active) return editor.click(boardTile, boardPoint);
  // With the scissors in hand a click on a tower cuts the tile it stands on: that is what a pedestal is for.
  if (hoveredTowerUnit && !(ui.toolMode === 'kirigami' && hoveredTile?.valid)) {
    openTowerPanel(hoveredTowerUnit);
    updateHover(e.clientX, e.clientY);
    return;
  }
  closeTowerPanel();
  if (ui.toolMode === 'fold' && hoveredCrease) {
    addFold(hoveredCrease, ui.toolType as FoldType);
    clearToolSelection();
    return;
  }
  if (ui.toolMode === 'kirigami' && hoveredTile && hoveredTile.valid) {
    cutKirigami(hoveredTile.col, hoveredTile.row);
    clearToolSelection();
    updateHover(e.clientX, e.clientY);
    return;
  }
  if (ui.toolMode === 'tower' && hoveredTile && hoveredTile.valid) {
    if (placeTower(hoveredTile.col, hoveredTile.row, ui.toolType as TowerKey)) {
      clearToolSelection();
    }
    updateHover(e.clientX, e.clientY);
  } else if (ui.toolMode === 'tower' && hoveredTile?.siteReason) {
    showToast(t(hoveredTile.siteReason));
    playUi('denied');
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (isModalOpen() || editor.active) return;
  updateHover(e.clientX, e.clientY);
  if (hoveredTowerUnit) {
    unfoldTower(hoveredTowerUnit);
    hoveredTowerUnit = null;
    hideHoverInfo();
  }
});

renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (isModalOpen()) return;
    orbit.targetZoom = Math.max(0.55, Math.min(2.2, orbit.targetZoom * (e.deltaY > 0 ? 0.92 : 1.08)));
  },
  { passive: false }
);

// Turning the board over: it swings half a turn about an axis through its centre, parallel to
// one edge, and lands with its back up. Treating the board as a box of paper footprint `reach`
// and content height `height`, the lowest corner stays exactly on the desk the whole way, so
// neither the paper edge nor a wall or tower hanging below it cuts into the desk. It ends up
// resting on its tallest content. The camera rises with the board to keep it in frame.
const BOARD_FLIP_SECONDS = 1.1;
const CAMERA_TARGET_REST_Y = cameraTarget.y;
const boardFlip = { target: 0, t: 0, axis: new THREE.Vector3(1, 0, 0), reach: BOARD_SIZE / 2, height: 0 };
const _partBox = new THREE.Box3();

// Distance from the axis to the farthest paper edge, unfolded tabs included.
function boardReach(axisAlongX: boolean) {
  let reach = BOARD_SIZE / 2;
  for (const { cfg } of sim.state.tabs) {
    reach = Math.max(reach, axisAlongX ? Math.abs(cfg.cz) + cfg.d / 2 : Math.abs(cfg.cx) + cfg.w / 2);
  }
  return reach;
}

// Highest visible point above the paper plane. Only valid while the board lies at rest.
function boardHeight() {
  scene.updateMatrixWorld(true);
  let top = 0;
  scene.traverseVisible((o) => {
    const pos = (o as THREE.Mesh).geometry?.attributes.position;
    if (!pos || o instanceof THREE.Sprite) return;
    top = Math.max(top, _partBox.setFromBufferAttribute(pos as THREE.BufferAttribute).applyMatrix4(o.matrixWorld).max.y);
  });
  return top;
}

function resetBoardFlip() {
  boardFlip.target = 0;
  boardFlip.t = 0;
  scene.quaternion.identity();
  scene.position.set(0, 0, 0);
  cameraTarget.y = CAMERA_TARGET_REST_Y;
  scene.updateMatrixWorld(true);
}

function toggleUndersideView() {
  // Axis and size stay fixed while the board is away from rest, so the way back retraces the way out.
  if (boardFlip.t === 0 && boardFlip.target === 0) {
    const rightX = Math.cos(orbit.azimuth);
    const rightZ = -Math.sin(orbit.azimuth);
    const alongX = Math.abs(rightX) >= Math.abs(rightZ);
    boardFlip.axis.set(alongX ? Math.sign(rightX) || 1 : 0, 0, alongX ? 0 : Math.sign(rightZ) || 1);
    boardFlip.reach = boardReach(alongX);
    boardFlip.height = boardHeight();  }
  boardFlip.target = boardFlip.target ? 0 : 1;
  playUi('page');
  guide.saw('turned');
}

function updateBoardFlip(rawDt: number) {
  const dir = Math.sign(boardFlip.target - boardFlip.t);
  if (dir === 0) return;
  boardFlip.t = THREE.MathUtils.clamp(boardFlip.t + (dir * rawDt) / BOARD_FLIP_SECONDS, 0, 1);
  const k = boardFlip.t;
  const angle = Math.PI * k * k * (3 - 2 * k);
  const lift = boardFlip.reach * Math.sin(angle) + boardFlip.height * Math.max(0, -Math.cos(angle));
  scene.quaternion.setFromAxisAngle(boardFlip.axis, angle);
  scene.position.y = lift;
  cameraTarget.y = CAMERA_TARGET_REST_Y + lift;
  // Aiming code reads scene.matrixWorld in this same frame, so it must not lag behind.
  scene.updateMatrixWorld(true);
}

const isModalOpen = () => gpu.holds() || isCovered();

window.addEventListener('keydown', (e) => {
  if (gpu.holds()) return;
  // Something lies on the board: only its own keys count, and Escape goes one sheet back.
  if (isCovered()) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') goBack();
    else if (e.key.toLowerCase() === 'c' && isOnTop(byId('collection-overlay'))) collection.close();
    return;
  }
  // Letters typed into a field are text, not shortcuts.
  const target = e.target as HTMLElement;
  if (target.isContentEditable || (target.matches?.('input, textarea, select') && !(target as HTMLInputElement).matches('[type=range], [type=checkbox]'))) return;
  // While a sheet is made only the editor's keys, turning the board, sound, the collection and the menu count.
  if (editor.active && (editor.key(e) || !['escape', 'f', 'm', 'c'].includes(e.key.toLowerCase()))) return;
  if (e.key === 'Escape' && !e.repeat && panelTower) {
    closeTowerPanel();
    return;
  }
  if (e.key === 'Escape' && !e.repeat) {
    menu.open();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    if (sim.state.folds.length > 0) {
      e.preventDefault();
      removeFold(sim.state.folds.length - 1);
    }
    return;
  }
  if (e.key.toLowerCase() === 'f') {
    toggleUndersideView();
    return;
  }
  if (e.key.toLowerCase() === 'p') {
    togglePause();
    return;
  }
  if (e.key.toLowerCase() === 'm') {
    handleToggleMute();
    return;
  }
  if (e.key.toLowerCase() === 'r') {
    if (hoveredTowerUnit) {
      rotateTower(hoveredTowerUnit);
    } else if (ui.toolMode === 'tower') {
      ui.placementFacing = (ui.placementFacing + 1) % 4;
      playUi('tap');
      // Immediately rotate the visible 3D placement preview & Front-Focus cone without needing mouse movement!
      if (activePlacementPreview && activePlacementPreview.visible) {
        activePlacementPreview.rotateY(Math.PI / 2);
      }
      if (hoveredReach) hoveredReach.gun.facing = ui.placementFacing;
    }
    return;
  }
  if (e.key.toLowerCase() === 'u' && hoveredTowerUnit) {
    upgradeTower(hoveredTowerUnit);
    return;
  }
  if (e.key.toLowerCase() === 'c' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
    collection.open();
    return;
  }
  if (e.key >= '1' && e.key <= '9') {
    toggleFold(parseInt(e.key, 10) - 1);
  } else if (e.key === ' ') {
    // Space must not click whatever button was used last.
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    startWave();
  }
});

// ============================================================
// UI WIRING
// ============================================================
const uiWave = byId('ui-wave');
const uiGold = byId('ui-gold');
const uiLives = byId('ui-lives');
const btnWave = byId<HTMLButtonElement>('btn-wave');
const btnPause = byId<HTMLButtonElement>('btn-pause');
const btnSpeed = byId<HTMLButtonElement>('btn-speed');
const btnFlipView = byId<HTMLButtonElement>('btn-flipview');
const btnMute = byId<HTMLButtonElement>('btn-mute');
const btnCollection = byId<HTMLButtonElement>('btn-collection');
const btnReset = byId<HTMLButtonElement>('btn-reset');
const waveIntelEl = byId('wave-intel');
const toastEl = byId('toast');
const hoverInfoEl = byId('hover-info');
const guide = createGuide();

let dockHoverActive = false;

// Displayed stats of a tower type at a level; towerObj (optional) adds its tile bonuses. Shared by hover info and tower panel.
function towerStats(type: TowerKey, lvl: number, towerObj: SimTower | null = null, boosted = false) {
  const d = TOWER_DEFS[type];
  const tile = towerObj ? tileKey(towerObj.col, towerObj.row) : '';
  const tBiome = towerObj ? tileBiome(sim.state, towerObj.col, towerObj.row) : 'cream';
  const onGoldWing = tBiome === 'gold';
  const onGold = !!towerObj && (sim.state.goldSeals.has(tile) || onGoldWing);
  const onVellum = tBiome === 'vellum';
  const onKirigami = !!towerObj && sim.state.kirigami.has(tile);
  const lvlMult = (1 + (lvl - 1) * 0.4) * masteryDamageMult(sim.state.masteryKills, type);
  const rateMult = (1 + (lvl - 1) * 0.15) * (onGoldWing ? 1.45 : 1);
  const sealMult = (towerObj && sim.state.goldSeals.has(tile) ? 1.5 : 1) * (onGoldWing ? 1.5 : 1);
  const dmg = Math.round(d.damage * lvlMult * sealMult * (boosted ? 1.38 : 1));
  const rate = d.fireRate * rateMult;
  return {
    dmg,
    rate,
    dps: Math.round(dmg * rate),
    rng: d.range * (boosted ? (onKirigami ? 1.55 : 1.75) : 1) * masteryRangeMult(sim.state.masteryKills, type),
    snapDmg: d.snap ? Math.round(d.snap.damage * lvlMult * sealMult) : 0,
    onGold,
    onVellum,
    onKirigami,
  };
}

function showTowerHoverInfo(type: TowerKey, boosted = false, towerObj: SimTower | null = null) {
  infoEnemy = null;
  const d = TOWER_DEFS[type];
  if (!d) return;
  const lvl = towerObj ? towerObj.level : 1;
  const { dmg, rate, dps, rng: range, onGold, onVellum, onKirigami, snapDmg } = towerStats(type, lvl, towerObj, boosted);
  const rng = range.toFixed(1);
  const biomeTag = (onVellum ? ` · ${t('Pergament')}` : onKirigami ? ' · Kirigami' : onGold ? ' ★' : '') + (towerObj?.dormant ? ` · ${t('RUHT')}` : '');
  const locked = towersLocked();
  const rotHint = (towerObj ? ` · ${t('Klick = Details')}` : '') + (locked || d.snap || d.glow ? '' : ` · ${d.gust ? t('[R] Drehen') : t('[R] Drehen (+35% DMG & +20% Reichw. im Front-Kegel)')}`); // a snapper and a lantern have no front, a pinwheel no damage
  const upgHint = towerObj && !locked
    ? lvl < 3 && !d.glow
      ? ` · ${t('[U] Lv {lv} ({cost}P)', { lv: lvl + 1, cost: UPGRADE_COST[lvl] })} · ${t('Rechtsklick = Auffalten')}`
      : ` · ${t('Max Lv')} · ${t('Rechtsklick = Auffalten')}`
    : '';
  hoverInfoEl.innerHTML = `
    <div class="hi-title">
      <strong>${t(d.name)}${towerObj && !d.glow ? ` Lv ${lvl}` : ''}${boosted && !onKirigami && !d.glow ? ` · ${t('90°-Boost')}` : ''}${biomeTag}</strong>
      <small>${t(d.role)}</small>
    </div>
    <div class="hi-sep"></div>
    <div class="hi-stats">
      ${
        d.glow
          ? `<div class="hi-stat"><span>${t('Schaden')}</span><b>${t('keiner')}</b></div>`
          : d.snap
          ? `<div class="hi-stat"><span>${t('Schnapp')}</span><b class="${onGold ? 'hi-boost' : ''}">${t('{n} Schaden im Umkreis', { n: snapDmg })}</b></div>`
          : `<div class="hi-stat"><span>DMG</span><b class="${boosted || onGold ? 'hi-boost' : ''}">${dmg}</b></div>
      <div class="hi-stat"><span>${t('Tempo')}</span><b>${rate.toFixed(2)}/s</b></div>
      <div class="hi-stat"><span>DPS</span><b class="${boosted || onGold ? 'hi-boost' : ''}">${dps}</b></div>`
      }
      <div class="hi-stat"><span>${d.glow ? t('Schein') : t('Reichw.')}</span><b class="${boosted && !d.glow ? 'hi-boost' : ''}">${d.glow ? d.glow.radius.toFixed(1) : rng}</b></div>
      ${d.splash > 0 ? `<div class="hi-stat"><span>Splash</span><b>${d.splash.toFixed(1)}</b></div>` : ''}
    </div>
    <div class="hi-sep"></div>
    <span class="hi-note">${t(d.wallNote)}${rotHint}${upgHint}</span>
  `;
  hoverInfoEl.classList.remove('hidden');
}

// ============================================================
// TOWER PANEL: click a tower -> stats, next-level preview, upgrade / rotate / unfold
// ============================================================
const towerPanelEl = byId('tower-panel');
let panelTower: SimTower | null = null;
let panelKey = '';
const _panelPos = new THREE.Vector3();

/** Screen pixels of a point on the board; overwrites the point. */
function boardToScreen(p: THREE.Vector3): [number, number] {
  scene.localToWorld(p).project(camera);
  return [(p.x * 0.5 + 0.5) * window.innerWidth, (-p.y * 0.5 + 0.5) * window.innerHeight];
}
// For scripts that click on the board: the screen point of a board point at the current camera.
if (import.meta.env.DEV) window.__board = (x, z, y = 0) => boardToScreen(new THREE.Vector3(x, y, z));
if (import.meta.env.DEV) window.__sim = () => sim;

function openTowerPanel(tower: SimTower) {
  panelTower = tower;
  panelKey = '';
  hideHoverInfo();
  towerPanelEl.classList.remove('hidden');
  updateTowerPanel();
}

function closeTowerPanel() {
  panelTower = null;
  towerPanelEl.classList.add('hidden');
}

// Runs every frame while open: follows the tower on screen, redraws only when something shown changed.
function updateTowerPanel() {
  const t = panelTower!; // only called while a panel is open
  const locked = towersLocked();
  const key = [t.level, sim.state.gold, t.kills, masteryText(t.type).head, t.wallBoost, !!t.dormant, t.currentSide, locked, t.ink].join('|');
  if (key !== panelKey) {
    panelKey = key;
    renderTowerPanel(t, locked);
  }
  _panelPos.copy(t.worldPos);
  _panelPos.y += 1.2;
  const [sx, sy] = boardToScreen(_panelPos);
  const w = towerPanelEl.offsetWidth;
  const h = towerPanelEl.offsetHeight;
  // Right of the tower, flipped to the left near the screen edge, always fully on screen.
  const x = sx + 40 + w > window.innerWidth - 12 ? sx - 40 - w : sx + 40;
  const y = Math.min(Math.max(sy - h / 2, 12), window.innerHeight - h - 12);
  towerPanelEl.style.transform = `translate(${Math.round(Math.max(12, x))}px, ${Math.round(Math.max(12, y))}px)`;
}

function renderTowerPanel(tw: SimTower, locked: boolean) {
  const d = TOWER_DEFS[tw.type];
  const boosted = tw.wallBoost;
  const now = towerStats(tw.type, tw.level, tw, boosted);
  const next = tw.level < 3 && !d.glow ? towerStats(tw.type, tw.level + 1, tw, boosted) : null; // a lantern has one size
  const tags = [
    boosted && !now.onKirigami && !d.glow && t('90°-Wand-Boost'),
    now.onKirigami && t('Kirigami-Podest'),
    now.onGold && t('Goldsiegel ★'),
    now.onVellum && t('Pergament'),
    tw.currentSide === 'bottom' && t('Unterseite'),
    tw.dormant && t('Ruht'),
    tw.ink && tw.level > 1 && t('Tinte: {name}', { name: t(INK_TYPES[tw.ink].name) }),
  ].filter(Boolean);
  const row = (label: string, a: string | number, b?: string | null) => `<span>${label}</span><b>${a}</b><b class="tp-next">${b ?? ''}</b>`;
  const fmtRate = (r: number) => `${r.toFixed(2).replace('.', ',')}/s`;
  const stats = d.glow
    ? row(t('Schaden'), t('keiner'))
    : d.snap
    ? row(t('Schnapp'), now.snapDmg, next && `→ ${next.snapDmg}`)
    : row(t('Schaden'), now.dmg, next && `→ ${next.dmg}`) +
      row(t('Tempo'), fmtRate(now.rate), next && `→ ${fmtRate(next.rate)}`) +
      row('DPS', now.dps, next && `→ ${next.dps}`);
  const cost = UPGRADE_COST[tw.level];
  const short = !DEV_MODE && next && sim.state.gold < cost;
  const mast = currentLevel.custom ? null : masteryText(tw.type);
  const pips = [1, 2, 3].map((n) => `<i class="tp-pip ${n <= tw.level ? 'on' : ''}"></i>`).join('');
  towerPanelEl.innerHTML = `
    <div class="tp-head">
      <div><strong>${t(d.name)}</strong><small>${t(d.role)}</small></div>
      <button type="button" class="tp-close" data-act="close" aria-label="${t('Schließen')}">✕</button>
    </div>
    ${d.glow ? '' : `<div class="tp-level">${pips}<span>${t('Lv {lv} von 3', { lv: tw.level })}</span></div>
    ${mast ? `<div class="tp-tags"><span>${mast.head}</span><span>${mast.bonus}</span></div>` : ''}`}
    ${tags.length ? `<div class="tp-tags">${tags.map((x) => `<span>${x}</span>`).join('')}</div>` : ''}
    <div class="tp-stats">
      ${stats}
      ${d.glow ? row(t('Schein'), d.glow.radius.toFixed(1).replace('.', ','), '') : row(t('Reichweite'), now.rng.toFixed(1).replace('.', ','), '')}
      ${d.splash > 0 ? row('Splash', d.splash.toFixed(1).replace('.', ','), '') : ''}
      ${d.glow ? '' : row(t('Kills'), tw.kills, '')}
    </div>
    <p class="tp-note">${tw.ink && tw.level > 1 ? t(INK_TYPES[tw.ink].desc) : t(d.wallNote)}</p>
    <div class="tp-actions">
      ${locked
        ? `<span class="tp-locked">${t('Fest verankert')}</span>`
        : next
          ? `<button type="button" class="tp-upgrade ${short ? 'short' : ''}" data-act="upgrade">${t('Hochfalten')} · ${cost}</button>`
          : d.glow ? '' : `<span class="tp-locked">${t('Max-Stufe')}</span>`}
      ${locked ? '' : `${d.glow ? '' : `<button type="button" data-act="rotate" aria-label="${t('Drehen')}" title="${t('Drehen (R)')}">↻</button>`}
      <button type="button" data-act="unfold">${t('Auffalten')} +${DEV_MODE ? 0 : refundFor(sim.state, tw)}</button>`}
    </div>
    ${locked ? '' : `<p class="tp-keys">${d.glow ? t('Rechtsklick auffalten') : t('U hochfalten · R drehen · Rechtsklick auffalten')}</p>`}
  `;
}

towerPanelEl.addEventListener('click', (e) => {
  const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
  const t = panelTower;
  if (!act || !t) return;
  if (act === 'close') closeTowerPanel();
  else if (act === 'upgrade') upgradeTower(t);
  else if (act === 'rotate') rotateTower(t);
  else if (act === 'unfold') unfoldTower(t);
  (e.currentTarget as HTMLElement).blur?.();
});

function showFoldHoverInfo(type: FoldType) {
  infoEnemy = null;
  const f = FOLD_TOOL_DEFS[type];
  if (!f) return;
  hoverInfoEl.innerHTML = `
    <div class="hi-title">
      <strong>${t(f.name)}</strong>
      <small>${t(f.role)} · ${t('{n} Papier', { n: foldPrice(sim.state, type) })}</small>
    </div>
    <div class="hi-sep"></div>
    <span class="hi-note">${t(f.note)}</span>
  `;
  hoverInfoEl.classList.remove('hidden');
}

function showKirigamiHoverInfo() {
  infoEnemy = null;
  hoverInfoEl.innerHTML = `
    <div class="hi-title">
      <strong>${t(KIRIGAMI_DEF.name)}</strong>
      <small>${t(KIRIGAMI_DEF.role)} · ${t('{n} Papier', { n: KIRIGAMI_DEF.cost })}</small>
    </div>
    <div class="hi-sep"></div>
    <span class="hi-note">${t(KIRIGAMI_DEF.note)}</span>
  `;
  hoverInfoEl.classList.remove('hidden');
}

let infoEnemy: SimEnemy | null = null; // enemy whose stats the hover panel shows, refreshed live in animate()
function showEnemyHoverInfo(e: SimEnemy) {
  infoEnemy = e;
  const isBoss = ENEMIES[e.kind].boss;
  const name = e.kind === 'hasami' || e.kind === 'kamioru'
    ? LEAK_NAMES[e.kind]
    : e.kind === 'frog' || e.kind === 'snail'
    ? t(LEAK_NAMES[e.kind])
    : e.kind === 'scorpion'
    ? t('Origami-Skorpion (Titan)')
    : e.kind === 'glider'
      ? t('Papierflieger')
      : e.isUnderside
        ? isBoss
          ? t('Unterseiten-Boss')
          : t('Unterseiten-Käfer')
        : isBoss
          ? t('Terracotta-Boss')
          : e.isChewer
            ? t('Papier-Beißer')
            : t('Origami-Käfer');
  const sideLabel = e.kind === 'glider'
    ? e.isFlying
      ? t('Fliegt über Straße und Grat')
      : t('Abgestürzt!')
    : e.kind === 'scorpion'
      ? t('Drückt jede Wand flach, die allein steht')
    : e.kind === 'kamioru'
      ? t('Bricht an jeder Biegung die nächste Falz auf')
      : e.kind === 'frog' && e.currentSide === 'top' && !e.covered
      ? t('Springt über jede Falz')
      : e.kind === 'snail' && e.currentSide === 'top' && !e.covered
      ? t('Weicht jede Falz auf, die sie kreuzt')
      : e.lit
        ? t('Im Schein der Laterne (angreifbar)')
      : e.currentSide === 'bottom'
        ? t('Unterm Blatt (Flip oder Laternenschein nötig)')
        : e.covered
          ? t('Unter der Klappe (nicht angreifbar)')
          : t('Oben (Angreifbar)');
  const role = `${sideLabel} · ${t('−{n} Leben', { n: ENEMIES[e.kind].lives })}`;
  const hpCur = Math.max(0, Math.ceil(e.hp));
  const hpMax = Math.ceil(e.maxHp);
  const spd = (e.baseSpeed * e.speedMult).toFixed(2);
  const slowed = e.speedMult < 0.9;
  const status = e.stunTimer > 0 ? t('Gestunnt!') : slowed ? t('Verlangsamt') : e.lit ? t('Beleuchtet') : e.currentSide === 'bottom' ? t('Versteckt') : t('Marschiert');
  hoverInfoEl.innerHTML = `
    <div class="hi-title">
      <strong>${name}</strong>
      <small>${role}</small>
    </div>
    <div class="hi-sep"></div>
    <div class="hi-stats">
      <div class="hi-stat"><span>HP</span><b>${hpCur} / ${hpMax}</b></div>
      <div class="hi-stat"><span>${t('Tempo')}</span><b class="${slowed ? 'hi-boost' : ''}">${spd}</b></div>
      <div class="hi-stat"><span>${t('Status')}</span><b class="${e.stunTimer > 0 || slowed || e.currentSide === 'bottom' ? 'hi-boost' : ''}">${status}</b></div>
    </div>
  `;
  hoverInfoEl.classList.remove('hidden');
}

function hideHoverInfo() {
  infoEnemy = null;
  if (!dockHoverActive) hoverInfoEl.classList.add('hidden');
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer!); // null is a no-op for clearTimeout
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
}

function pickTool({ mode, type }: Tool) {
  closeTowerPanel(); // or it stays open over the very line the tool is for
  ui.toolMode = mode;
  ui.toolType = type;
  hud.markTool({ mode, type });
}

const towerPictures = takeTowerPictures(renderer, stage, mats, [scene, deskMesh]);
const hud = createHud({
  foldNames: { wall: FOLD_TOOL_DEFS.wall.short, pleat: FOLD_TOOL_DEFS.pleat.short, flip: FOLD_TOOL_DEFS.flip.short },
  towerPictures,
  onTool: (tool) => {
    pickTool(tool);
    if (tool.mode === 'fold') {
      showToast(t('Klicke eine Gitterlinie auf dem Papier für {name}!', { name: t(FOLD_TOOL_DEFS[tool.type].name) }));
    } else if (tool.mode === 'kirigami') {
      showToast(t('Klicke ein Feld (auch mit Turm!), um ein 1×1 Kirigami-Podest auszuschneiden!'));
    }
  },
  onToolInfo: (tool) => {
    dockHoverActive = !!tool;
    if (!tool) hoverInfoEl.classList.add('hidden');
    else if (tool.mode === 'tower') showTowerHoverInfo(tool.type, false);
    else if (tool.mode === 'kirigami') showKirigamiHoverInfo();
    else showFoldHoverInfo(tool.type);
  },
  onToggleFold: toggleFold,
  onRemoveFold: removeFold,
  onFoldHover: (fold) => {
    dockFlip = fold?.type === 'flip' && !fold.active ? fold : null;
    if (!dockFlip) paper.hideGhost();
  },
});

const _creaseEnd = new THREE.Vector3();
const editor = createEditor({
  towerPictures,
  foldNames: { wall: FOLD_TOOL_DEFS.wall.short, pleat: FOLD_TOOL_DEFS.pleat.short, flip: FOLD_TOOL_DEFS.flip.short },
  marks: createEditMarks(scene, paper.evalAt),
  showCrease: (line, offered) => {
    creasePreviewLine.visible = !!line;
    if (!line) return;
    const pos = creasePreviewLine.geometry.attributes.position;
    [line.a, line.b].forEach((p, i) => {
      paper.evalAt(p.x, 0.08, p.y, _creaseEnd);
      pos.setXYZ(i, _creaseEnd.x, _creaseEnd.y, _creaseEnd.z);
    });
    pos.needsUpdate = true;
    creasePreviewLine.material.color.setHex(offered ? 0x242938 : 0xb85346);
  },
  show: (level, fresh) => {
    if (!fresh) return loadLevel(level, true);
    started = true;
    closeAllLayers();
    loadLevel(level);
    clearToolSelection();
  },
  play: go,
  // The closed draft must not stay on the board as the level to resume.
  onClose: () => {
    started = false;
    loadLevel(nextLevel(progress) ?? CAMPAIGN[CAMPAIGN.length - 1]);
    menu.open('custom');
  },
});
byId('btn-hint').addEventListener('click', () => hud.nextHint(currentLevel));

const dripAt = new THREE.Vector3();
let wetCreases = 0;
/** The tell of the snail: a crease it crossed drips all along, fast until it gives way, then slowly while it dries. */
type WetBand = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
const wetBands = new Map<SimFold, [WetBand, WetBand]>();
const WET_BAND_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** The soaked paper on both sides of a wet crease, as wide as the sim counts it: it darkens while the crease soaks and pales as it dries. */
function wetBand(f: SimFold, wetness: number) {
  let halves = wetBands.get(f);
  if (wetness <= 0 || !sim.state.folds.includes(f)) {
    halves?.forEach((half) => scene.remove(half));
    wetBands.delete(f);
    return;
  }
  const length = f.a.distanceTo(f.b);
  if (!halves) {
    const half = (): WetBand => {
      const mesh = new THREE.Mesh(WET_BAND_GEO, new THREE.MeshBasicMaterial({ color: 0x4f7fae, transparent: true, depthWrite: false }));
      mesh.scale.set(length, 1, INK_RADIUS);
      scene.add(mesh);
      return mesh;
    };
    halves = [half(), half()];
    wetBands.set(f, halves);
  }
  // Each half lies on its own side of the crease, so on a wall one half stands up with the wall.
  const [nx, nz] = [(f.a.y - f.b.y) / length, (f.b.x - f.a.x) / length];
  halves.forEach((half, i) => {
    const off = (i ? 0.5 : -0.5) * INK_RADIUS;
    paper.evalAt((f.a.x + f.b.x) / 2 + nx * off, 0.05, (f.a.y + f.b.y) / 2 + nz * off, half.position, half.quaternion);
    half.rotateY(Math.atan2(f.a.y - f.b.y, f.b.x - f.a.x));
    half.material.opacity = wetness;
  });
}

function dripSoaked(dt: number) {
  const wet = sim.state.limp.size + sim.state.folds.filter((f) => f.soak > 0).length;
  if (wet !== wetCreases) renderFoldsDock(); // the dock says "wet" until the crease has dried
  wetCreases = wet;
  for (const f of wetBands.keys()) if (!sim.state.folds.includes(f)) wetBand(f, 0);
  for (const f of sim.state.folds) {
    const limpLeft = sim.state.limp.get(foldLineKey(f.type, f)) ?? 0;
    wetBand(f, f.soak > 0 ? 0.3 + 0.35 * (1 - f.soak / SNAIL.soak) : 0.65 * (limpLeft / SNAIL.limp));
    const perSecond = f.soak > 0 ? 26 : limpLeft > 0 ? 7 : 0;
    if (Math.random() >= perSecond * dt) continue;
    const k = Math.random();
    paper.evalAt(f.a.x + (f.b.x - f.a.x) * k, 0.12, f.a.y + (f.b.y - f.a.y) * k, dripAt);
    fx.spawnDrip(dripAt);
  }
}

function renderFoldsDock() {
  if (dockFlip?.active || !sim.state.folds.includes(dockFlip!)) {
    dockFlip = null;
    paper.hideGhost();
  }
  hud.renderFolds(sim.state);
}

function startWave() {
  if (isModalOpen() || editor.active || !sim.startWave().ok) return;
  btnWave.blur();
  flushEvents();
}

function togglePause() {
  const paused = !sim.state.paused;
  sim.setPaused(paused);
  btnPause.textContent = paused ? '▶' : '⏸';
  btnPause.classList.toggle('active', paused);
  showToast(paused ? t('Taktik-Pause aktiv (du kannst weiter falten & bauen!)') : t('Weiter!'));
}

function toggleSpeed() {
  ui.speedMult = ui.speedMult === 1 ? 2 : 1;
  sim.setSpeed(ui.speedMult);
  btnSpeed.textContent = `${ui.speedMult}×`;
  btnSpeed.classList.toggle('active', ui.speedMult === 2);
}

function handleToggleMute() {
  const m = toggleMuted();
  btnMute.textContent = m ? '🔇' : '🔊';
  btnMute.classList.toggle('active', m);
  btnMute.blur();
}
btnMute.textContent = isMuted() ? '🔇' : '🔊';
btnMute.classList.toggle('active', isMuted());

btnWave.addEventListener('click', startWave);
btnPause.addEventListener('click', () => { btnPause.blur(); togglePause(); });
btnSpeed.addEventListener('click', () => { btnSpeed.blur(); toggleSpeed(); });
btnFlipView.addEventListener('click', () => { btnFlipView.blur(); toggleUndersideView(); });
btnMute.addEventListener('click', handleToggleMute);
btnCollection.addEventListener('click', () => { btnCollection.blur(); collection.toggle(); });
btnReset.addEventListener('click', () => { btnReset.blur(); loadLevel(currentLevel); });
byId<HTMLButtonElement>('btn-menu').addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); menu.open(); });
function renderWaveIntel() {
  const idx = Math.min(sim.state.waveIndex, currentLevel.waves.length - 1);
  const w = currentLevel.waves[idx];
  if (!w) {
    waveIntelEl.innerHTML = '';
    return;
  }
  const chips = waveChips(w, currentLevel.roads.length);
  waveIntelEl.innerHTML = chips
    .map((c) => `<span class="enemy-chip" title="${c.title}"><span class="enemy-dot ${c.cls}"></span>${c.text}</span>`)
    .join('');
}

function updateUI() {
  uiWave.textContent = `${Math.min(sim.state.waveIndex + 1, currentLevel.waves.length)} / ${currentLevel.waves.length}`;
  uiGold.textContent = DEV_MODE ? '∞' : String(sim.state.gold);
  uiLives.textContent = String(sim.state.lives);
  hud.renderPrices(sim.state);
  renderWaveIntel();
}

// ============================================================
// FROM LEVEL TO LEVEL
// ============================================================
/** What reached the lotus in this try. */
let leaks: Leak[] = [];
/** The creases Kami-Oru broke open in this try, each with its bend, and the one he is at. */
let opened: string[] = [];
let cracking = '';
/** False while the title lies on a level nobody has started. */
let started = false;
/** A card lies on the win screen, neither taken nor left. */
let cardDue = false;
const GOLD_FOR_NO_CARD = 5;
const GOLD_PER_WAVE = 3;

function go(level: Level) {
  if (cardDue) addGold(GOLD_FOR_NO_CARD); // walked away from the table
  cardDue = false;
  started = true;
  editor.leave();
  closeAllLayers();
  loadLevel(level);
}

/** The end screen waits until the last beetle has fallen and nothing else lies on the board; a new level in between cancels it. */
function afterBeat(show: () => void) {
  const run = sim;
  const look = () => {
    if (sim !== run) return;
    if (isCovered()) return void setTimeout(look, 300);
    show();
  };
  setTimeout(look, 900);
}

const hasBrush = (l: Level) => l.starterTowers.some((tw) => tw.type === 'ink') || (!l.lockTowers && (l.allow?.towers ?? ['ink']).includes('ink'));

const screens = createEndScreens({
  onAgain: () => (editor.testing ? editor.testPlay() : go(currentLevel)),
  onMap: () => (editor.testing ? editor.resume() : currentLevel.custom ? menu.open('custom') : campaignMap.open()),
  onEsc: () => menu.open(),
  onShop: () => shop.open(),
  onHint: () => hud.nextHint(currentLevel),
});
const ending = createEnding({ onFreePlay: () => go(FREE_PLAY), onMap: () => campaignMap.open(), onEsc: () => menu.open() });
let cranePicture = '';

function winLevel() {
  sim.endGame();
  if (offTheBooks()) return winCustom();
  guide.finish();
  if (currentLevel.isRoguelike) return endRun(true);
  const level = currentLevel;
  const run = { lives: sim.state.lives, spent: sim.state.spent };
  const { fresh, gold } = recordWin(progress, level, sealsOf(level, run));
  saveProgress();
  addGold(gold);
  const next = levelAfter(progress, level);
  // Only cards for what this level or the next one has on the sheet.
  const near = [level, next ?? FREE_PLAY];
  const pool = fresh.includes('solved') ? cardPool(hasUpgrade, { freePlay: false, ink: near.some(hasBrush), goldRoad: near.some((l) => !!l.detours?.length) }) : [];
  afterBeat(() => {
    cardDue = pool.length > 0;
    screens.win({
      level, run, best: progress[level.id], fresh, gold, pool,
      skip: t('Keine Karte, lieber {n} Gold', { n: GOLD_FOR_NO_CARD }),
      onCard: (card) => {
        cardDue = false;
        if (card) applyUpgradeCard(card);
        else addGold(GOLD_FOR_NO_CARD);
      },
      // After the last level of a finished campaign comes the ending, every time.
      nextLabel: next ? t('Weiter: {level}', { level: levelLabel(next) }) : t('Weiter'),
      onNext: () => {
        if (next) return go(next);
        cranePicture ||= takeTowerPictures(renderer, stage, mats, [scene, deskMesh], 640, ['crane']).crane;
        ending.open(progress, cranePicture);
      },
    });
  });
}

/** A level from a file: its result stays with it, and nothing of the campaign moves. */
function winCustom() {
  const level = currentLevel;
  const run = { lives: sim.state.lives, spent: sim.state.spent };
  recordCustomWin(level, run);
  const mapLabel = editor.testing ? t('Zurück zum Editor') : t('Eigene Blätter');
  afterBeat(() => screens.customWin({ level, run, mapLabel }));
}

function loseLevel() {
  if (currentLevel.isRoguelike) return endRun(false);
  hud.offerHint();
  const mapLabel = editor.testing ? t('Zurück zum Editor') : t(currentLevel.custom ? 'Eigene Blätter' : 'Faltbuch');
  afterBeat(() => screens.lose({ leaks, opened, hasHint: !!currentLevel.hints, mapLabel }));
}

/** Free play pays for every wave survived, won or lost. */
function endRun(won: boolean) {
  const waves = Math.min(sim.state.waveIndex, currentLevel.waves.length);
  const gold = waves * GOLD_PER_WAVE;
  addGold(gold);
  afterBeat(() => screens.runOver({ won, waves, gold, leaks }));
}

function dealRunCard(wave: number) {
  const pool = cardPool((id) => hasUpgrade(id) || runCards.has(id), { freePlay: true, ink: true, goldRoad: !!currentLevel.detours?.length });
  if (!pool.length) return;
  screens.deal(wave, pool, (card) => {
    if (!card) return;
    runCards.add(card.id);
    runInk = card.inkColor ?? runInk;
    sim.takeCard(card.id, currentBonuses());
    flushEvents();
    showToast(t(card.name));
  });
}

/** `keepView`: the editor's redraw after an edit. Camera, board turn and tool in hand stay as they are. */
function loadLevel(level: Level, keepView = false) {
  closeTowerPanel();
  if (!keepView) resetBoardFlip();
  currentLevel = level;
  runCards.clear();
  runInk = null;
  leaks = [];
  opened = [];
  litSaid = -1;

  sim = createSim(currentLevel, currentBonuses(), Math.floor(Math.random() * 2 ** 32), currentLevel.lockTowers ? 0 : ui.placementFacing);
  sim.setSpeed(ui.speedMult);
  units.clear();
  fx.clear();
  for (const half of [...wetBands.values()].flat()) scene.remove(half);
  wetBands.clear();
  cutShow.clear();
  paper.reset(sim.state.routes, sim.state.folds, currentLevel);
  btnPause.textContent = '⏸';
  btnPause.classList.remove('active');

  btnWave.disabled = false;
  btnWave.textContent = t('Welle starten');

  hud.showLevel(sim.state, towersLocked());
  if (!keepView) {
    // Where towers are fixed, the first offered fold is in hand from the start; elsewhere the last tool stays if it is offered.
    const offered = [...document.querySelectorAll<HTMLElement>('.tool-btn:not([hidden])')];
    const first = currentLevel.allow?.folds?.[0]?.split(' ')[0] ?? 'wall';
    const inHand = offered.find((b) => b.dataset.type === (towersLocked() ? first : ui.toolType)) ?? offered[0];
    if (inHand) pickTool({ mode: inHand.dataset.mode, type: inHand.dataset.type } as Tool);
  }

  flushEvents();
  renderFoldsDock();
  updateUI();
  if (keepView) return;
  guide.show(level.id); // before the camera frames the sheet: the line makes the level slip taller
  fitCamera();
}

// ============================================================
// MAIN LOOP
// ============================================================
const clock = new THREE.Clock();
let simLag = 0; // real seconds the sim is behind the screen, always less than one step
let hoverRefreshTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05) * (gpu.holds() ? 0 : 1);

  updateBoardFlip(rawDt);

  // Smooth damped 360° orbit camera (always responsive even during Tactical Pause!)
  const damp = Math.min(1, rawDt * 11);
  orbit.azimuth += (orbit.targetAzimuth - orbit.azimuth) * damp;
  orbit.polar += (orbit.targetPolar - orbit.polar) * damp;
  orbit.zoom += (orbit.targetZoom - orbit.zoom) * damp;
  syncCamera();
  camera.position.addScaledVector(camera.up, cutShow.nudge());

  const deskFade = Math.max(
    0,
    Math.min(1, (DESK_FADE_TO_POLAR - orbit.polar) / (DESK_FADE_TO_POLAR - DESK_FADE_FROM_POLAR))
  );
  deskMat.opacity = deskFade;
  deskMesh.position.y = DESK_Y_FLOAT + (DESK_Y_REST - DESK_Y_FLOAT) * deskFade;
  deskMesh.visible = deskFade > 0.001;

  for (simLag += rawDt; simLag >= STEP; simLag -= STEP) {
    units.beforeStep();
    sim.step(STEP);
    flushEvents();
  }

  paper.update(rawDt);
  cutShow.sync(sim.state, rawDt);
  const reach = hoveredReach ?? (panelTower ? reachOf(panelTower) : null);
  sight.show(sim.state, reach);
  showReachKey(reach);
  const looking = !editor.active && !sim.state.waveActive && sim.state.waveIndex === 0 && !sim.state.gameOver ? sim.state.towers : [];
  for (let i = 0; i < Math.max(looking.length, firstLook.length); i++) {
    const tower = looking[i];
    (firstLook[i] ??= createSight(scene, paper)).show(sim.state, tower && reach?.gun !== tower ? reachOf(tower) : null, true);
  }
  light.show(sim.state);
  lanes.show(sim.state, creaseInHand());
  const plan = seals.show(sim.state, creaseInHand());
  if (plan) hud.showPlan(plan);
  offered.show(sim.state, editor.creases ?? (ui.toolMode === 'fold' && currentLevel.allow?.folds ? (ui.toolType as FoldType) : null));
  glow.show(sim.state);
  placeLandmarks(rawDt);
  units.sync(sim.state, simLag / STEP, rawDt, camera.position);
  if (!sim.state.paused) dripSoaked(rawDt);
  showStampPreview(dockFlip ?? flipInHand);
  showGlowPreview(dockFlip ?? flipInHand);
  fx.update(sim.state.paused ? 0 : rawDt); // freezes in Tactical Pause but finishes behind the end screen

  if (panelTower) updateTowerPanel();
  hud.follow(sim.state, paper.evalAt, boardToScreen);
  if (infoEnemy && !infoEnemy.dead && (hoverRefreshTimer -= rawDt) <= 0) {
    hoverRefreshTimer = 0.2;
    showEnemyHoverInfo(infoEnemy);
  }

  renderer.render(stage, camera);
  if (finishOn) finish.draw();
}

// The torii gates and the lotus stand on the ends of the level's roads; the lotus blushes shut on a lost life and glows on a survived wave.
function placeLandmarks(rawDt: number) {
  const { roads } = currentLevel;
  roads.forEach(([gate, next = gate], i) => {
    const { torii, tag } = gateAt(i);
    paper.evalAt(gate.x, 0.02, gate.y, torii.position, torii.quaternion);
    torii.rotateY(Math.atan2(next.x - gate.x, next.y - gate.y));
    torii.visible = true;
    tag.visible = roads.length > 1;
    tag.position.set(0, 1.7, 0).applyQuaternion(torii.quaternion).add(torii.position);
  });
  for (const { torii, tag } of gates.slice(roads.length)) torii.visible = tag.visible = false;
  const endPt = roads[0][roads[0].length - 1];
  paper.evalAt(endPt.x, 0.02, endPt.y, goalCore.position, goalCore.quaternion);
  goalCore.rotateY(performance.now() * 0.00035);
  lotusHurt = Math.max(0, lotusHurt - rawDt);
  lotusWaveGlow = Math.max(0, lotusWaveGlow - rawDt * 0.3);
  const lowLives = sim.state.lives <= Math.max(1, Math.ceil(currentLevel.lives * 0.34));
  goalCore.userData.animate({ t: performance.now() / 1000, hurt: lotusHurt, glow: Math.max(lowLives ? 0.85 : 0.08, lotusWaveGlow) });
}

// Once per level and window size, never in a fight: the sheet, with the tallest fold this level offers, between the panels.
function fitCamera() {
  const offered = (['wall', 'pleat', 'flip'] as const).flatMap((type) => candidateLines(sim.state, type).map((c) => ({ ...c, type })));
  // Creases the sheet came with are not among the offered ones.
  const creases = [...offered, ...sim.state.folds.filter((f) => !isOffered(sim.state, 'folds', foldLineKey(f.type, f)))];
  const towers = towersLocked() ? sim.state.towers : null;
  const outline = sheetOutline(creases, towers, !!currentLevel.hasUnfoldingWings);
  frame = frameSheet(outline, hud.panels(), window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
});

// Whatever covers the board holds the game through sim.setPaused (not dt = 0), so that folds, stamps and shots stop with it.
// A finished game is left alone: the last beetle still crumples behind the end screen.
let pausedBefore = false;
onCover((covered) => {
  if (covered) {
    pausedBefore = sim.state.paused;
    closeTowerPanel();
    hideHoverInfo();
  }
  sim.setPaused(covered ? pausedBefore || !sim.state.gameOver : pausedBefore);
});

const collection = createCollection({
  towerDefs: TOWER_DEFS, foldDefs: FOLD_TOOL_DEFS, kirigamiDef: KIRIGAMI_DEF,
  meshFactories: TOWER_MESH_FACTORIES, mats,
  onNoGraphics: () => showToast(t('Die Sammlung bekommt gerade keine 3D-Grafik. Versuch es gleich noch einmal.')),
});

// Board skin from the shop's paper shelf: swaps the photographed paper under the road and grid of the top side.
let paperToken = 0;
function applyBoardPaper(item: ShopItem) {
  const token = ++paperToken;
  const rebuild = (image: HTMLImageElement | null) => {
    if (token !== paperToken) return; // a later pick won the race
    paper.setBoardImage(image);
  };
  if (item.id === 'paper-washi') return rebuild(null);
  const img = new Image();
  img.onload = () => rebuild(img);
  img.src = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}textures/${item.texture}`;
}

const shop = createShop({
  onBuy: () => {
    sim.setBonuses(currentBonuses());
    panelKey = '';
  },
  onEquip: applyBoardPaper,
  onClose: () => campaignMap.refreshGold(),
});
applyBoardPaper(activePaper());

const campaignMap = createCampaignMap({
  progress: () => progress,
  gold: getGold,
  onLevel: go,
  onShop: () => shop.open(),
  onCollection: () => collection.open(),
});

const customLevels = createCustomLevels({ onPlay: go, onEdit: (text) => editor.open(text) });

const ownedCards = () => UPGRADE_CARDS.filter((c) => hasUpgrade(c.id)).length;
const solvedCount = () => Object.keys(progress).length;

const menu = createMenu({
  canResume: () => started,
  playLabel: () => {
    const next = nextLevel(progress);
    return started ? t('Zurück zum Blatt') : next && solvedCount() ? t('Weiter: {level}', { level: levelLabel(next) }) : next ? t('Spielen') : t('Freies Spiel');
  },
  onPlay: () => go(nextLevel(progress) ?? FREE_PLAY),
  hasProgress: () => solvedCount() + getGold() + ownedCards() + boughtCount() > 0,
  lossText: () => t('Gelöste Level: {levels} · Siegel: {seals} · Gold: {gold} · Karten: {cards} · Einkäufe: {bought}', {
    levels: solvedCount(),
    seals: Object.values(progress).reduce((n, s) => n + 1 + Number(s.whole) + Number(s.elegant), 0),
    gold: getGold(),
    cards: ownedCards(),
    bought: boughtCount(),
  }),
  onNewGame: () => {
    for (const id of Object.keys(progress)) delete progress[id];
    saveProgress();
    resetShop();
    resetRunUpgrades();
    resetMastery();
    runKills = {};
    guide.reset();
    applyBoardPaper(activePaper());
    go(CAMPAIGN[0]);
  },
  onMap: () => campaignMap.open(),
  onCollection: () => collection.open(),
  onCustom: () => customLevels.show(),
  isMuted,
  onToggleMute: handleToggleMute,
  onSpeedChange: (mult) => { if (ui.speedMult !== mult) toggleSpeed(); },
  onGraphics: applyGraphics,
});

// Dev builds open any level: ?level=<id> skips the title, and scripts call __level(id).
// A review build (vite build --mode review) keeps the two shortcuts for looking at any level: ?level=<id> and Alt+click on a shut leaf.
const asked = (import.meta.env.DEV || import.meta.env.MODE === 'review') && LEVELS.find((l) => l.id === new URLSearchParams(window.location.search).get('level'));
if (import.meta.env.DEV) window.__level = (id) => go(need(LEVELS.find((l) => l.id === id) ?? null, `no level ${id}`));

loadLevel(asked || (nextLevel(progress) ?? CAMPAIGN[CAMPAIGN.length - 1]));
if (readStored('crease_speed') === '2') toggleSpeed();
// DEV_MODE and the puzzle generator (scripts/generate_puzzles.ts) skip the title; its pause would freeze the search.
started = !!asked || DEV_MODE || !!window.__skipMenu;
try {
  if (!started && editor.restore()) started = true;
} catch (e) {
  // A draft the door took but the board cannot show must not stop the game from starting.
  console.error(e);
  writeStored('crease_editor_draft', '');
}
if (!started) menu.open();
// The see-through towers too, or the first hover with a tower in hand waits for their shaders.
const previews = (Object.keys(TOWER_MESH_FACTORIES) as TowerKey[]).map((type) => {
  const preview = getPlacementPreview(type);
  stylePlacementPreview(preview, true);
  preview.visible = true;
  return preview;
});
units.warmUp(renderer, stage, camera, [...cutShow.samples(), sight.sample(), glow.sample(), ...paper.samples(), ...previews]);
for (const preview of previews) preview.visible = false;
scene.add(...previews);
animate();
