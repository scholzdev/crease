import * as THREE from 'three';
import { createRoadStrip, type RoadStrip } from './roadStrip.ts';
import {
  recordTowerTypeKill,
  getTowerTypeDmgMult,
  getTowerTypeRateMult,
} from './towerProgression.ts';
import {
  createPaperGrainTexture,
  createWashiBumpTexture,
  createBoardTopTexture,
  createBoardBottomTexture,
  createPaperMaterials,
  loadStudioTextures,
  setBoardPaperImage,
} from './paperMaterials.ts';
import {
  createWatchtowerMesh,
  createCraneMesh,
  createMortarMesh,
  createPrismMesh,
  createInkTowerMesh,
  createRidgeMesh,
  createSnapperMesh,
  createStaplerMesh,
  createStartToriiMesh,
  createGoalLotusMesh,
  createBeetleMesh,
  createGliderMesh,
  createScorpionBossMesh,
} from './origamiModels.ts';
import { LEVELS } from './levels.ts';
import {
  UPGRADE_CONFIG,
  CARD_TAGS,
  drawUpgradeDraft,
  rerollUpgradeSlot,
  applyUpgradeCard,
  hasUpgrade,
  getUpgradeValue,
  getActiveInkColor,
  resetRunUpgrades,
} from './upgradeCards.ts';
import { createInkBrushVariant } from './inkBrushVariants.ts';
import { BOARD_SIZE, GRID_N, TILE_SIZE, TOWER_DEFS, INK_TYPES, INK_KEYS, pointToSegDist } from './gameDefs.ts';
import { isMuted, toggleMuted, playPaperFoldSound, playShotSound } from './audio.ts';
import { evaluatePointThroughFolds as evalFoldsEngine, updateFoldFrames as updateFramesEngine } from './foldEngine.ts';
import { createCollection } from './collection.ts';
import { createMenu } from './menu.ts';
import { createShop, owns, addSeals, resetShop, activePaper } from './shop.ts';
import { readStored, writeStored, readStoredList } from './storage.ts';
import { byId, need } from './dom.ts';
import type { TowerKey, TowerDef, InkKey } from './gameDefs.ts';
import type { FoldType, FoldInput } from './foldEngine.ts';
import type { Wave } from './levels.ts';
import type { ShopItem } from './shop.ts';
import type { FoldToolDef } from './collection.ts';
import type { PaperMats } from './origamiModels.ts';
import type {
  Side, ToolMode, TileBiome, CustomFold, FoldCandidate, PaperTab, KirigamiTile, Tower, Enemy, Projectile, HomingProjectile,
  FxRing, LaserBeam, Confetti, Placed, InkBlotch, RoadSegment, HoveredTile, GameState, MaterialHolder, CreaseLine, NewFold,
} from './types.ts';
import { t, translateDom } from './i18n.ts';
import { addMasteryKill, saveMastery, resetMastery, masteryDamageMult, masteryRangeMult, masteryText } from './mastery.ts';

translateDom();

// ============================================================
// CONFIG & CONSTANTS
// ============================================================
// `?dev` must not work in the published build; vite drops the cheat branches when DEV is false.
const DEV_MODE = import.meta.env.DEV && new URLSearchParams(window.location.search).has('dev');
if (DEV_MODE) {
  const sub = document.querySelector<HTMLElement>('.brand-sub');
  if (sub) sub.textContent = t('DEV MODE · ∞ Papier');
}

const PAPER_SEGS = 48; // 8 segments per tile -> exact vertices on every grid line & corner diagonal!

let currentLevelIndex = 0;
let currentLevel = LEVELS[0];
const solvedLevels = new Set(readStoredList('crease_solved'));

function saveProgress() {
  try {
    localStorage.setItem('crease_solved', JSON.stringify([...solvedLevels]));
  } catch (_) {}
}


const TOWER_MESH_FACTORIES: Record<TowerKey, (mats: PaperMats) => THREE.Group> = {
  watchtower: createWatchtowerMesh,
  crane: createCraneMesh,
  mortar: createMortarMesh,
  prism: createPrismMesh,
  ink: createInkTowerMesh,
  ridge: createRidgeMesh,
  snapper: createSnapperMesh,
  stapler: createStaplerMesh,
};

const SHOT_PITCH: Partial<Record<TowerKey, number>> = { crane: 840, mortar: 320, ridge: 520, stapler: 700 };

const FOLD_RULES = { maxUses: 3, priceStep: 0.25, refund: 0.5 };
// Shop upgrades from the "Falten" shelf apply in every level; read live so a purchase counts at once.
const foldMaxUses = () => FOLD_RULES.maxUses + (owns('tough-paper') ? 1 : 0);
const foldPriceStep = () => (owns('soft-fiber') ? 0.15 : FOLD_RULES.priceStep);
// "Werkstatt" shelf: free play only, so the puzzle solutions stay exact.
const workshop = (id: string) => currentLevel.advancedRules && owns(id);
const FLAT_BLOCKER_FOLDS: FoldType[] = ['wall', 'pleat', 'flip'];

const KIRIGAMI_DEF = {
  name: 'Kirigami-Podest',
  cost: 50,
  role: '1×1 Scherenschnitt-Sockel',
  note: 'Hebt ein einzelnes 1×1-Feld dauerhaft hoch (+55% Range, +38% DMG, Mörser = Piercing!) ohne Nachbarfelder umzuklappen.',
};

const RELIC_POOL = [
  {
    id: 'unfoldWings',
    tag: 'Multi-Papier',
    name: 'Blatt entfalten',
    desc: 'Faltet sofort an 2 zufälligen Kanten neue Pergament- oder Goldfolien-Streifen auf!',
  },
  {
    id: 'paperCut',
    tag: 'Falz-Synergie',
    name: 'Papierschnitt',
    desc: 'Jede aktive Falzlinie fügt Käfern beim Überqueren 18 Schaden/Sek. zu.',
  },
  {
    id: 'heavyCardstock',
    tag: '180° Flip',
    name: 'Schwerer Karton',
    desc: '180°-Stempel macht 65 Schaden (statt 30) und betäubt Käfer 1,6 Sek. lang (statt 0,85).',
  },
  {
    id: 'snapSalvo',
    tag: 'Aktives Falten',
    name: 'Snap-Salve',
    desc: 'Jedes Mal, wenn du eine Falz umklappst, feuern alle Türme sofort eine Gratis-Salve!',
  },
  {
    id: 'goldSeals',
    tag: 'Board-Bonus',
    name: 'Gold-Siegel',
    desc: 'Prägt 2 zufällige freie Felder mit Gold-Siegeln (+50% DMG für Türme darauf).',
  },
  {
    id: 'paperBonus',
    tag: 'Wirtschaft',
    name: 'Falt-Werkstatt',
    desc: 'Sofort +75 Papier und +25% Papier-Einkommen aus besiegten Käfern.',
  },
];

const FOLD_TOOL_DEFS: Record<FoldType, FoldToolDef & { short: string; note: string }> = {
  wall: {
    name: '90° Wand',
    short: 'Wand',
    cost: 45,
    role: 'Höhen-Falz',
    note: 'Türme auf der Wand: +75% Reichweite, +38% DMG · Mörser = Piercing-Linie',
  },
  pleat: {
    name: 'Pleat-Grat',
    short: 'Pleat',
    cost: 65,
    role: 'Stauch-Falz',
    note: 'Zieht beide Kartenhälften zusammen · Käfer auf dem Grat 50% langsamer',
  },
  flip: {
    name: '180° Flip',
    short: 'Flip',
    cost: 80,
    role: 'Dimensions-Falz',
    note: 'Dreht Unterseiten-Käfer nach oben + Rorschach-Abdruck + 30 Stempel-DMG (9s CD)',
  },
};

// Shared material set so disposeObject3D never disposes shared palette materials
let sharedMaterialSet = new Set<THREE.Material>();
function disposeObject3D(obj: THREE.Object3D | null) {
  if (!obj) return;
  obj.traverse((child: MaterialHolder) => {
    if (child.geometry && !child.geometry.userData?.shared) {
      child.geometry.dispose();
    }
    if (child.material) {
      const arr = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of arr) {
        if (m && !sharedMaterialSet.has(m)) m.dispose();
      }
    }
  });
}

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

// Board-local points need a trip through world space once the board is turned over.
const _aimWorld = new THREE.Vector3();
function lookAtLocal(obj: THREE.Object3D, targetLocal: THREE.Vector3) {
  _aimWorld.copy(targetLocal);
  scene.localToWorld(_aimWorld);
  obj.lookAt(_aimWorld);
}

const aspect = window.innerWidth / window.innerHeight;
const frustumSize = 15.8;
const camera = new THREE.OrthographicCamera(
  (-frustumSize * aspect) / 2,
  (frustumSize * aspect) / 2,
  frustumSize / 2,
  -frustumSize / 2,
  0.1,
  100
);
const ORBIT_RADIUS = 23.5;
const orbit = {
  azimuth: Math.PI / 4,
  polar: 0.86,
  targetAzimuth: Math.PI / 4,
  targetPolar: 0.86,
  zoom: 1.0,
  targetZoom: 1.0,
};
const cameraTarget = new THREE.Vector3(0, 0.4, 0.3);

function syncCamera() {
  const sinP = Math.sin(orbit.polar);
  camera.position.set(
    cameraTarget.x + ORBIT_RADIUS * sinP * Math.sin(orbit.azimuth),
    cameraTarget.y + ORBIT_RADIUS * Math.cos(orbit.polar),
    cameraTarget.z + ORBIT_RADIUS * sinP * Math.cos(orbit.azimuth)
  );
  camera.zoom = orbit.zoom;
  camera.updateProjectionMatrix();
  camera.lookAt(cameraTarget);
}
syncCamera();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
container.appendChild(renderer.domElement);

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
stage.environmentIntensity = 0.72;

const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xaba396, 0.72);
stage.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff6e6, 1.58);
keyLight.position.set(11, 18, 8);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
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

const rimLight = new THREE.DirectionalLight(0xdce6f2, 0.45);
rimLight.position.set(-10, 8, -10);
stage.add(rimLight);

// Soft bounce light from below so the terracotta underside is clearly lit when looking underneath!
const underLight = new THREE.DirectionalLight(0xfff1e4, 0.85);
underLight.position.set(-6, -15, -8);
stage.add(underLight);

// ============================================================
// DEFORMABLE DOUBLE-SIDED ORIGAMI PAPER MESH (48x48)
// ============================================================
const grainTex = createPaperGrainTexture();
const mats = createPaperMaterials(grainTex);
sharedMaterialSet = new Set(Object.values(mats));
let boardTopTex = createBoardTopTexture(currentLevel.roadPoints, BOARD_SIZE);
let boardBotTex = createBoardBottomTexture(currentLevel.roadPoints, BOARD_SIZE);

const topGeo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, PAPER_SEGS, PAPER_SEGS);
topGeo.rotateX(-Math.PI / 2);

const botGeo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, PAPER_SEGS, PAPER_SEGS);
botGeo.rotateX(-Math.PI / 2);

// Cache original flat vertex positions
const basePositions = new Float32Array(topGeo.attributes.position.array);

const strongWashiBump = createWashiBumpTexture(512);
const paperTopMat = new THREE.MeshPhysicalMaterial({
  map: boardTopTex,
  roughness: 0.90,
  metalness: 0,
  bumpMap: strongWashiBump,
  bumpScale: 0.16,
  sheen: 0.38,
  sheenRoughness: 0.84,
  sheenColor: new THREE.Color(0xfffaf0),
  envMapIntensity: 0.50,
  side: THREE.FrontSide,
  polygonOffset: true,
  polygonOffsetFactor: -1,
});
const paperBotMat = new THREE.MeshPhysicalMaterial({
  map: boardBotTex,
  roughness: 0.90,
  metalness: 0,
  bumpMap: strongWashiBump,
  bumpScale: 0.12,
  sheen: 0.30,
  sheenRoughness: 0.85,
  sheenColor: new THREE.Color(0xf5d4cc),
  envMapIntensity: 0.55,
  side: THREE.BackSide,
});

// Load Nano Banana 3 Washi paper + woven linen studio desk textures
const { deskTex, washiBumpTex } = loadStudioTextures(() => {
  if (boardTopTex) boardTopTex.dispose();
  if (boardBotTex) boardBotTex.dispose();
  boardTopTex = createBoardTopTexture(currentLevel.roadPoints, BOARD_SIZE);
  boardBotTex = createBoardBottomTexture(currentLevel.roadPoints, BOARD_SIZE);
  rebuildRoadStrip();
  paperTopMat.map = boardTopTex;
  paperTopMat.bumpMap = washiBumpTex;
  paperTopMat.bumpScale = 0.14;
  paperTopMat.needsUpdate = true;
  paperBotMat.map = boardBotTex;
  paperBotMat.bumpMap = washiBumpTex;
  paperBotMat.bumpScale = 0.10;
  paperBotMat.needsUpdate = true;
  // Also upgrade all shared origami paper & gold-foil materials with the Washi fiber bump map
  for (const m of Object.values(mats)) {
    if (m instanceof THREE.MeshStandardMaterial && m.bumpMap) {
      m.bumpMap = washiBumpTex;
      m.needsUpdate = true;
    }
  }
});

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
  map: deskTex,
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

const paperTopMesh = new THREE.Mesh(topGeo, paperTopMat);
paperTopMesh.castShadow = true;
paperTopMesh.receiveShadow = true;
scene.add(paperTopMesh);

const paperBotMesh = new THREE.Mesh(botGeo, paperBotMat);
paperBotMesh.castShadow = true;
paperBotMesh.receiveShadow = true;
scene.add(paperBotMesh);

// Dynamic Random Paper Tabs (1x1, 2x1, or 3x1 flaps unfolding at random spots along any of the 4 edges!)
const paperTabs: PaperTab[] = []; // { edge, startIdx, len, tiles: [{col,row}], cfg, geo, base, mesh, biome, progress }
const extraTileBiomes = new Map<string, TileBiome>(); // "col,row" -> 'vellum' | 'gold'

// Translucent 3D Ghost Fold Preview Mesh (shows exact 3D result of hovered crease before clicking!)
const GHOST_SEGS = 24;
const ghostGeo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, GHOST_SEGS, GHOST_SEGS);
ghostGeo.rotateX(-Math.PI / 2);
const ghostBasePos = new Float32Array(ghostGeo.attributes.position.array);
const ghostMat = new THREE.MeshStandardMaterial({
  color: 0xb85346,
  roughness: 0.85,
  metalness: 0,
  transparent: true,
  opacity: 0.28,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const ghostPaperMesh = new THREE.Mesh(ghostGeo, ghostMat);
ghostPaperMesh.visible = false;
scene.add(ghostPaperMesh);
let lastGhostKey = '';

// Start (Origami Torii Gate) & Goal (Origami Lotus) landmarks on the deformable sheet!
const startMarker = createStartToriiMesh(mats);
scene.add(startMarker);

const goalCore = createGoalLotusMesh(mats);
scene.add(goalCore);

// ============================================================
// ARBITRARY NESTED FOLD MATH ENGINE (delegates to src/foldEngine.js)
// ============================================================
const customFolds: CustomFold[] = [];
let nextFoldId = 1;
let meshDirty = true;

function evaluatePointThroughFolds(
  flatX: number,
  flatY: number,
  flatZ: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion | null = null,
  upToCount: number | null = null,
  foldsList: FoldInput[] = customFolds
) {
  evalFoldsEngine(flatX, flatY, flatZ, outPos, outQuat, upToCount, foldsList);
}

function updateFoldFrames(foldsList: FoldInput[] = customFolds) {
  updateFramesEngine(foldsList);
}

function updateGhostFoldPreview(cand: FoldCandidate, type: FoldType) {
  const key = `${type}|${cand.px}|${cand.pz}|${cand.nx}|${cand.nz}|${customFolds.map((f) => f.progress.toFixed(2)).join(',')}`;
  ghostPaperMesh.visible = true;
  if (key === lastGhostKey) return;
  lastGhostKey = key;

  const previewFold = {
    type,
    px: cand.px,
    pz: cand.pz,
    nx: cand.nx,
    nz: cand.nz,
    progress: 1.0,
  };
  const combined = [...customFolds, previewFold];
  updateFoldFrames(combined);

  const arr = ghostGeo.attributes.position.array;
  const p = new THREE.Vector3();
  for (let i = 0; i < ghostBasePos.length; i += 3) {
    evaluatePointThroughFolds(ghostBasePos[i], 0.06, ghostBasePos[i + 2], p, null, combined.length, combined);
    arr[i] = p.x;
    arr[i + 1] = p.y;
    arr[i + 2] = p.z;
  }
  ghostGeo.attributes.position.needsUpdate = true;
  ghostGeo.computeVertexNormals();
}

function updatePaperGeometry() {
  const topArr = topGeo.attributes.position.array;
  const botArr = botGeo.attributes.position.array;
  const p = new THREE.Vector3();

  for (let i = 0; i < basePositions.length; i += 3) {
    const bx = basePositions[i];
    const bz = basePositions[i + 2];
    evaluatePointThroughFolds(bx, 0.015, bz, p);
    topArr[i] = p.x;
    topArr[i + 1] = p.y;
    topArr[i + 2] = p.z;

    // Evaluate underside at true negative thickness so 180° flips invert cleanly with zero Z-fighting
    evaluatePointThroughFolds(bx, -0.028, bz, p);
    botArr[i] = p.x;
    botArr[i + 1] = p.y;
    botArr[i + 2] = p.z;
  }
  topGeo.attributes.position.needsUpdate = true;
  botGeo.attributes.position.needsUpdate = true;
  topGeo.computeVertexNormals();
  botGeo.computeVertexNormals();

  // Deform any unfolded 1x1 / 2x1 / 3x1 paper tabs seamlessly with active creases!
  for (const tab of paperTabs) {
    const arr = tab.geo.attributes.position.array;
    const unfoldAngle = (1 - tab.progress) * Math.PI * 0.96;
    const cosU = Math.cos(unfoldAngle);
    const sinU = Math.sin(unfoldAngle);
    for (let i = 0; i < tab.base.length; i += 3) {
      const bx = tab.base[i];
      const bz = tab.base[i + 2];
      let ux = bx;
      let uz = bz;
      let uy = 0.015;
      if (tab.cfg.axis === 'x') {
        const d = bx - tab.cfg.hinge;
        ux = tab.cfg.hinge + d * cosU;
        uy = 0.015 + Math.abs(d) * sinU;
      } else {
        const d = bz - tab.cfg.hinge;
        uz = tab.cfg.hinge + d * cosU;
        uy = 0.015 + Math.abs(d) * sinU;
      }
      evaluatePointThroughFolds(ux, uy, uz, p);
      arr[i] = p.x;
      arr[i + 1] = p.y;
      arr[i + 2] = p.z;
    }
    tab.geo.attributes.position.needsUpdate = true;
    tab.geo.computeVertexNormals();
  }

  // Also update placed crease highlight lines on the sheet
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  for (const f of customFolds) {
    if (!f.lineMesh) continue;
    const posAttr = f.lineMesh.geometry.attributes.position;
    const segs = 20;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const fx = f.a.x + (f.b.x - f.a.x) * t;
      const fz = f.a.y + (f.b.y - f.a.y) * t;
      evaluatePointThroughFolds(fx, 0.045, fz, pA);
      posAttr.setXYZ(s, pA.x, pA.y, pA.z);
    }
    posAttr.needsUpdate = true;
  }

  roadStrip?.update(evalStripPoint);
}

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

const rangeRing = new THREE.Mesh(
  new THREE.RingGeometry(0.95, 1.0, 48),
  new THREE.MeshBasicMaterial({ color: 0x242938, transparent: true, opacity: 0.25, side: THREE.DoubleSide })
);
rangeRing.rotation.x = -Math.PI / 2;
rangeRing.position.y = 0.055;
rangeRing.visible = false;
scene.add(rangeRing);

// Directional Front-Focus aim wedge (+35% DMG, +20% Range in the tower's facing 112° cone!)
const facingConeGeo = new THREE.CircleGeometry(1.0, 28, Math.PI / 2 - 0.98, 1.96);
facingConeGeo.rotateX(-Math.PI / 2);
facingConeGeo.rotateY(Math.PI);
const facingConeMesh = new THREE.Mesh(
  facingConeGeo,
  new THREE.MeshBasicMaterial({
    color: 0xd99b38,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
facingConeMesh.visible = false;
scene.add(facingConeMesh);

// Live 3D translucent placement preview for the selected tower (rotates with [R]!)
const placementPreviewCache = new Map<TowerKey, THREE.Group>();
let activePlacementPreview: THREE.Group | null = null;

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
        child.material = Array.isArray(child.material)
          ? child.material.map((m) => m.clone())
          : child.material.clone();
        child.userData._previewMatCloned = true;
      }
      const arr = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of arr) {
        if (!m) continue;
        m.transparent = true;
        m.opacity = valid ? 0.62 : 0.34;
        m.depthWrite = false;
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
  if (placementPreviewCache.has(type)) return placementPreviewCache.get(type);
  const factory = TOWER_MESH_FACTORIES[type];
  if (!factory) return null;
  const mesh = factory(mats);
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

// Tutorial step 3 guide: blinking yellow dashed line on the target crease (x = -2). The dark backing keeps it readable on the pale paper.
const tutGuideGroup = new THREE.Group();
const tutGuideMat = new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, side: THREE.DoubleSide, depthWrite: false });
const tutGuideBackMat = new THREE.MeshBasicMaterial({ color: 0x3a2c12, transparent: true, side: THREE.DoubleSide, depthWrite: false });
for (let k = 0; k < 14; k++) {
  const z = -5.2 + k * 0.8;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.52), tutGuideBackMat);
  const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.4), tutGuideMat);
  for (const [mesh, y] of [[back, 0.064], [dash, 0.07]] as const) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(-2, y, z);
    tutGuideGroup.add(mesh);
  }
}
tutGuideGroup.visible = false;
scene.add(tutGuideGroup);

// A puzzle may limit what it offers via level.allow = { folds, kirigami, towers }. An absent list allows everything.
function isOffered(kind: 'towers' | 'folds' | 'kirigami', key: string) {
  return DEV_MODE || !currentLevel.allow?.[kind] || currentLevel.allow[kind].includes(key);
}

// "wall x=-2", "pleat z=0", "flip d=3,-3"
function foldLineKey(type: FoldType, c: FoldCandidate) {
  const line = Math.abs(c.nx) === 1 ? `x=${c.px}` : Math.abs(c.nz) === 1 ? `z=${c.pz}` : `d=${c.px},${c.pz}`;
  return `${type} ${line}`;
}

// Build list of all snapable candidate fold lines on the board (horizontal, vertical & full 45° diagonals everywhere)
function getCandidateLines(foldType: FoldType) {
  const lines: FoldCandidate[] = [];
  const s = Math.SQRT1_2;
  const H = BOARD_SIZE / 2; // 8 for 8x8 board

  const pushDiagonalSum = (k: number) => {
    // x + z = k clipped to [-H, H] x [-H, H]
    const x1 = Math.max(-H, k - H);
    const x2 = Math.min(H, k + H);
    const a = new THREE.Vector2(x1, k - x1);
    const b = new THREE.Vector2(x2, k - x2);
    const px = (a.x + b.x) * 0.5;
    const pz = (a.y + b.y) * 0.5;
    const sign = k < 0 ? -1 : 1;
    lines.push({ a, b, px, pz, nx: sign * s, nz: sign * s, label: `D+(${k})` });
  };

  const pushDiagonalDiff = (k: number) => {
    // x - z = k clipped to [-H, H] x [-H, H]
    const x1 = Math.max(-H, k - H);
    const x2 = Math.min(H, k + H);
    const a = new THREE.Vector2(x1, x1 - k);
    const b = new THREE.Vector2(x2, x2 - k);
    const px = (a.x + b.x) * 0.5;
    const pz = (a.y + b.y) * 0.5;
    const sign = k < 0 ? -1 : 1;
    lines.push({ a, b, px, pz, nx: sign * s, nz: -sign * s, label: `D-(${k})` });
  };

  if (foldType === 'pleat') {
    for (let v = -(H - 4); v <= H - 4; v += 2) {
      lines.push({ a: new THREE.Vector2(v, -H), b: new THREE.Vector2(v, H), px: v, pz: 0, nx: 1, nz: 0, label: `V(${v})` });
      lines.push({ a: new THREE.Vector2(-H, v), b: new THREE.Vector2(H, v), px: 0, pz: v, nx: 0, nz: 1, label: `H(${v})` });
    }
    for (let k = -(H - 2); k <= H - 2; k += 2) {
      pushDiagonalSum(k);
      pushDiagonalDiff(k);
    }
    return lines.filter((c) => isOffered('folds', foldLineKey(foldType, c)));
  }

  // Wall & Flip: all interior vertical & horizontal lines, and ALL 45° diagonals across the entire board!
  for (let v = -(H - 2); v <= H - 2; v += 2) {
    const sign = v <= 0 ? -1 : 1;
    lines.push({ a: new THREE.Vector2(v, -H), b: new THREE.Vector2(v, H), px: v, pz: 0, nx: sign, nz: 0 });
    lines.push({ a: new THREE.Vector2(-H, v), b: new THREE.Vector2(H, v), px: 0, pz: v, nx: 0, nz: sign });
  }

  for (let k = -(2 * H - 4); k <= 2 * H - 4; k += 2) {
    pushDiagonalSum(k);
    pushDiagonalDiff(k);
  }

  return lines.filter((c) => isOffered('folds', foldLineKey(foldType, c)));
}


// ============================================================
// GAME STATE
// ============================================================
const state: GameState = {
  gold: 55,
  lives: 10,
  waveIndex: 0,
  waveActive: false,
  paused: false,
  speedMult: 1,
  toolMode: 'tower', // 'tower' | 'fold' | 'kirigami'
  toolType: 'watchtower',
  spawnRemaining: 0,
  spawnTimer: 0,
  glidersRemaining: 0,
  gliderTimer: 0,
  globalStampCd: 0,
  bossSpawned: false,
  gameOver: false,
  relics: new Set(),
  placementFacing: 0, // quarter turns of the next placed tower
};

const towers: Tower[] = [];
const enemies: Enemy[] = [];
const projectiles: Projectile[] = [];
const fxRings: FxRing[] = [];
const laserBeams: LaserBeam[] = [];
const confetti: Confetti[] = [];
const chewedHoles: Placed[] = [];
const goldSealTiles = new Set<string>();
const goldSealMeshes: Placed[] = [];
const inkBlotches: InkBlotch[] = [];
const kirigamiTiles = new Map<string, KirigamiTile>(); // key "col,row" -> { col, row, x, z, mesh, holeMesh }

// Dynamic road segments rebuilt per level
let roadSegments: RoadSegment[] = [];
let totalRoadLength = 0;

function rebuildRoadData(points: THREE.Vector2[]) {
  roadSegments = [];
  totalRoadLength = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = a.distanceTo(b);
    roadSegments.push({ a, b, len, startDist: totalRoadLength });
    totalRoadLength += len;
  }
}
rebuildRoadData(currentLevel.roadPoints);

// Real 3D folded-paper road ribbon; follows the folds via updatePaperGeometry.
let roadStrip: RoadStrip | null = null;
function evalStripPoint(x: number, y: number, z: number, out: THREE.Vector3) {
  evaluatePointThroughFolds(x, y, z, out);
}
function rebuildRoadStrip() {
  if (roadStrip) {
    scene.remove(roadStrip.group);
    roadStrip.dispose();
  }
  roadStrip = createRoadStrip(currentLevel.roadPoints);
  scene.add(roadStrip.group);
  roadStrip.update(evalStripPoint);
}
rebuildRoadStrip();

function sampleRoadFlat(dist: number) {
  const d = Math.max(0, Math.min(dist, totalRoadLength));
  for (const seg of roadSegments) {
    if (d <= seg.startDist + seg.len) {
      const t = (d - seg.startDist) / seg.len;
      return new THREE.Vector2(
        seg.a.x + (seg.b.x - seg.a.x) * t,
        seg.a.y + (seg.b.y - seg.a.y) * t
      );
    }
  }
  return currentLevel.roadPoints[currentLevel.roadPoints.length - 1].clone();
}

function tileToCenter(col: number, row: number) {
  return {
    x: -BOARD_SIZE / 2 + TILE_SIZE * (col + 0.5),
    z: -BOARD_SIZE / 2 + TILE_SIZE * (row + 0.5),
  };
}

function getTileBiome(col: number, row: number) {
  if (col >= 0 && col < GRID_N && row >= 0 && row < GRID_N) return 'cream';
  return extraTileBiomes.get(`${col},${row}`) || null;
}

function isTileInBounds(col: number, row: number) {
  return getTileBiome(col, row) !== null;
}

function isEdgeTileBlockedByRoadEndpoint(col: number, row: number) {
  const { x, z } = tileToCenter(col, row);
  const startPt = currentLevel.roadPoints[0];
  const endPt = currentLevel.roadPoints[currentLevel.roadPoints.length - 1];
  if (row === -1 && startPt.y <= -5.5 && Math.abs(x - startPt.x) < 1.1) return true;
  if (row === GRID_N && endPt.y >= 5.5 && Math.abs(x - endPt.x) < 1.1) return true;
  if (col === -1 && startPt.x <= -5.5 && Math.abs(z - startPt.y) < 1.1) return true;
  if (col === GRID_N && endPt.x >= 5.5 && Math.abs(z - endPt.y) < 1.1) return true;
  return false;
}

/**
 * Unfolds a compact 1x1, 2x1, or 3x1 origami paper tab at a random valid spot
 * along any of the 4 edges (never covering road entry/exit or existing tabs!).
 */
function unlockRandomPaperWing(preferredBiome: TileBiome | null = null, forceEdge: string | null = null) {
  const sizes = forceEdge ? [3] : [1, 2, 2, 3];
  const chosenLen = sizes[Math.floor(Math.random() * sizes.length)];
  const allEdges = [
    { edge: 'left', label: 'links', axis: 'x', hinge: -6, fixedCol: -1 },
    { edge: 'right', label: 'rechts', axis: 'x', hinge: 6, fixedCol: GRID_N },
    { edge: 'top', label: 'oben', axis: 'z', hinge: -6, fixedRow: -1 },
    { edge: 'bottom', label: 'unten', axis: 'z', hinge: 6, fixedRow: GRID_N },
  ];
  const edges = forceEdge ? allEdges.filter((e) => e.edge === forceEdge) : allEdges;

  // Collect all valid non-overlapping placements of length chosenLen (fallback to 1x1 if tight)
  for (const len of [chosenLen, 1]) {
    const candidates = [];
    for (const e of edges) {
      for (let start = 0; start <= GRID_N - len; start++) {
        const tiles = [];
        let ok = true;
        for (let k = 0; k < len; k++) {
          const col = e.fixedCol !== undefined ? e.fixedCol : start + k;
          const row = e.fixedRow !== undefined ? e.fixedRow : start + k;
          if (extraTileBiomes.has(`${col},${row}`) || isEdgeTileBlockedByRoadEndpoint(col, row)) {
            ok = false;
            break;
          }
          tiles.push({ col, row });
        }
        if (ok) candidates.push({ ...e, start, len, tiles });
      }
    }

    if (candidates.length === 0) continue;

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const biome = preferredBiome || (Math.random() < 0.5 ? 'vellum' : 'gold');
    const spanWorld = pick.len * TILE_SIZE;
    const spanCenter = -BOARD_SIZE / 2 + (pick.start + pick.len * 0.5) * TILE_SIZE;

    const w = pick.axis === 'x' ? TILE_SIZE : spanWorld;
    const d = pick.axis === 'x' ? spanWorld : TILE_SIZE;
    const cx = pick.axis === 'x' ? (pick.edge === 'left' ? -7 : 7) : spanCenter;
    const cz = pick.axis === 'z' ? (pick.edge === 'top' ? -7 : 7) : spanCenter;
    const segX = pick.axis === 'x' ? 8 : pick.len * 8;
    const segZ = pick.axis === 'z' ? 8 : pick.len * 8;

    const cfg = { w, d, cx, cz, axis: pick.axis, hinge: pick.hinge, label: pick.label };
    const geo = new THREE.PlaneGeometry(w, d, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    geo.translate(cx, 0, cz);
    const base = new Float32Array(geo.attributes.position.array);
    const mesh = new THREE.Mesh(geo, biome === 'vellum' ? mats.vellum : mats.goldFoil);
    mesh.castShadow = biome === 'gold';
    mesh.receiveShadow = true;
    mesh.userData.wingCfg = cfg;
    scene.add(mesh);

    pick.tiles.forEach((t) => extraTileBiomes.set(`${t.col},${t.row}`, biome));
    const tab = { edge: pick.edge, len: pick.len, tiles: pick.tiles, cfg, geo, base, mesh, biome, progress: 0 };
    paperTabs.push(tab);

    const bName = biome === 'vellum' ? 'Pergament' : 'Goldfolie';
    showToast(t('{len}×1 {biome} flap unfolds {side}!', { len: pick.len, biome: t(bName), side: t(pick.label) }));
    playPaperFoldSound(true);
    meshDirty = true;
    return tab;
  }
  return null;
}

function placeKirigamiCut(col: number, row: number) {
  if (!isTileInBounds(col, row)) return false;
  const key = `${col},${row}`;
  if (currentLevel.roadTiles.has(key)) {
    showToast(t('Kirigami-Schnitt nicht auf der Straße möglich!'));
    return false;
  }
  if (!isOffered('kirigami', key)) {
    showToast(t('In diesem Puzzle ist hier kein Kirigami möglich.'));
    return false;
  }
  if (kirigamiTiles.has(key)) {
    showToast(t('Dieses Feld ist bereits ein Kirigami-Podest!'));
    return false;
  }
  const maxCuts = DEV_MODE ? 8 : 2;
  if (kirigamiTiles.size >= maxCuts) {
    showToast(t('Maximum {n} Kirigami cuts per sheet!', { n: maxCuts }));
    return false;
  }
  if (!DEV_MODE && state.gold < KIRIGAMI_DEF.cost) {
    showToast(t('Kirigami platform costs {n} Paper!', { n: KIRIGAMI_DEF.cost }));
    return false;
  }
  if (!DEV_MODE) state.gold -= KIRIGAMI_DEF.cost;

  const { x, z } = tileToCenter(col, row);

  // Build crisp 3D Kirigami Pop-Up Card pedestal: vermilion cut-outline, indigo recess & gold-creased paper stage
  const group = new THREE.Group();

  // 1. Indigo-shaded cutout recess with subtle inner shadow frame
  const recess = new THREE.Mesh(
    new THREE.PlaneGeometry(1.62, 1.62),
    new THREE.MeshStandardMaterial({ color: 0x223044, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide })
  );
  recess.rotation.x = -Math.PI / 2;
  recess.position.y = 0.032;
  group.add(recess);

  // 2. Vermilion dashed scissor-cut line around the opening (Kirigami signature)
  const cutPts = [
    new THREE.Vector3(-0.84, 0.042, -0.84),
    new THREE.Vector3(0.84, 0.042, -0.84),
    new THREE.Vector3(0.84, 0.042, 0.84),
    new THREE.Vector3(-0.84, 0.042, 0.84),
    new THREE.Vector3(-0.84, 0.042, -0.84),
  ];
  const cutGeo = new THREE.BufferGeometry().setFromPoints(cutPts);
  const cutLine = new THREE.Line(
    cutGeo,
    new THREE.LineDashedMaterial({ color: 0xb85346, dashSize: 0.16, gapSize: 0.1 })
  );
  cutLine.computeLineDistances();
  group.add(cutLine);

  // 3. Pop-up paper bridge (top platform + twin angled support folds + Kinpaku gold crease trim)
  const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 1.56), mats.whitePaper);
  topPlate.position.y = 1.15;
  topPlate.castShadow = true;
  topPlate.receiveShadow = true;
  group.add(topPlate);

  const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.025, 0.04), mats.goldFoil);
  goldTrim.position.set(0, 1.18, -0.76);
  group.add(goldTrim);
  const goldTrimB = goldTrim.clone();
  goldTrimB.position.z = 0.76;
  group.add(goldTrimB);

  const legA = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.15, 0.06), mats.creamPaper);
  legA.position.set(0, 0.575, -0.75);
  legA.castShadow = true;
  legA.receiveShadow = true;
  group.add(legA);

  const legB = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.15, 0.06), mats.creamPaper);
  legB.position.set(0, 0.575, 0.75);
  legB.castShadow = true;
  legB.receiveShadow = true;
  group.add(legB);

  // Pop-up spring-in animation handled cleanly via initial scale
  group.scale.y = 0.08;
  const popStart = performance.now();
  const animPop = () => {
    const t = Math.min(1, (performance.now() - popStart) / 260);
    const ease = 1 - Math.pow(1 - t, 3);
    group.scale.y = 0.08 + 0.92 * ease;
    if (t < 1) requestAnimationFrame(animPop);
  };
  requestAnimationFrame(animPop);

  scene.add(group);
  kirigamiTiles.set(key, { col, row, x, z, mesh: group });
  spawnConfetti(new THREE.Vector3(x, 0.45, z), 0xd4ad5a, 10);
  playPaperFoldSound(false);
  showToast(t('Kirigami-Podest hochgezogen! (+55% Range & Piercing für Mörser)'));
  updateUI();
  return true;
}

// ============================================================
// TOWERS & CUSTOM FOLDS PLACEMENT
// ============================================================
function foldPrice(type: FoldType) {
  const base = FOLD_TOOL_DEFS[type].cost;
  return currentLevel.advancedRules ? Math.round(base * (1 + foldPriceStep() * customFolds.length)) : base;
}

function inFoldRegion(f: FoldInput, x: number, z: number) {
  const d = (x - f.px) * f.nx + (z - f.pz) * f.nz;
  return f.type === 'pleat' ? Math.abs(d) < 1.5 : d > 0.0001;
}

// shortcut: logische Position, gestapelte Falzen werden nicht verkettet, ausbauen wenn Stapel zählen
function carrierFold(x: number, z: number, types: FoldType[], minProgress: number) {
  return customFolds.find((f) => types.includes(f.type) && f.progress >= minProgress && inFoldRegion(f, x, z)) || null;
}

function towerSiteOk(def: TowerDef, x: number, z: number, minProgress = 0.7) {
  if (def.onFold) return !!carrierFold(x, z, def.onFold, minProgress);
  if (def.flatOnly) return !carrierFold(x, z, FLAT_BLOCKER_FOLDS, 0.15);
  return true;
}

function siteBlockReason(type: TowerKey, col: number, row: number) {
  const def = TOWER_DEFS[type];
  const { x, z } = tileToCenter(col, row);
  // Puzzles lock their towers, so only free play can add a tower after the flip exists.
  if (currentLevel.advancedRules && customFolds.some((f) => f.type === 'flip' && mirrorTileOnRoad(f, x, z))) {
    return t('Der Turm würde beim Umschlag auf der Straße landen.');
  }
  return towerSiteOk(def, x, z) ? null : def.siteHint;
}

function towerDamageMults(t: Tower, tileKey: string, onGoldWing: boolean) {
  return {
    lvlMult: (1 + (t.level - 1) * 0.4) * masteryDamageMult(t.type),
    sealMult: (goldSealTiles.has(tileKey) ? 1.5 : 1) * (onGoldWing ? 1.5 : 1),
  };
}

function snapBurst(t: Tower) {
  const { snap } = t.def; // only called for towers that have one
  const biome = getTileBiome(t.col, t.row);
  const { lvlMult, sealMult } = towerDamageMults(t, `${t.col},${t.row}`, biome === 'gold');
  const dmg = Math.round(snap!.damage * lvlMult * sealMult);
  const radius = snap!.radius * (t.wallBoost ? 1.75 : 1);
  for (const e of enemies) {
    if (e.dead) continue;
    if (biome !== 'vellum' && e.currentSide !== t.currentSide) continue;
    if (t.worldPos.distanceTo(e.worldPos) <= radius) damageEnemy(e, dmg, t);
  }
  spawnShockRing(t.worldPos, t.def.color, radius);
  playShotSound(220);
}

// UPGRADE_COST[level] = price to fold a tower from that level to the next.
const UPGRADE_COST = [0, 55, 85];

function placeTower(col: number, row: number, type: TowerKey, free = false) {
  if (!free && currentLevel.lockTowers && !DEV_MODE) {
    showToast(t('In diesem Puzzle sind Türme fix — löse es durch Falten!'));
    return false;
  }
  if (!free && !isOffered('towers', type)) {
    showToast(t('Dieser Turm steht in diesem Puzzle nicht zur Verfügung.'));
    return false;
  }
  if (!isTileInBounds(col, row)) return false;
  const key = `${col},${row}`;
  if (currentLevel.roadTiles.has(key)) return false;
  if (towers.some((t) => t.col === col && t.row === row)) return false;
  if (!free) {
    const siteReason = siteBlockReason(type, col, row);
    if (siteReason) {
      showToast(t(siteReason));
      return false;
    }
  }

  const def = TOWER_DEFS[type];
  if (!free && !DEV_MODE && state.gold < def.cost) {
    showToast(t('Nicht genug Papier!'));
    return false;
  }
  if (!free && !DEV_MODE) state.gold -= def.cost;

  const makeMesh = TOWER_MESH_FACTORIES[type];
  if (!makeMesh) throw new Error(`Unknown tower type: ${type}`);
  const mesh = makeMesh(mats);

  const { x, z } = tileToCenter(col, row);
  scene.add(mesh);
  mesh.scale.setScalar(0.01);

  const initFacing = state.placementFacing || 0;
  const activeInk = type === 'ink' ? getActiveInkColor() : null;
  const towerEntry: Tower = {
    col,
    row,
    x,
    z,
    type,
    def,
    level: 1,
    mesh,
    cooldown: 0,
    pop: 0,
    facing: initFacing,
    facingTurns: initFacing,
    facingAngle: initFacing * (Math.PI / 2),
    worldPos: new THREE.Vector3(x, 0.03, z),
    paid: !free && !DEV_MODE,
    ink: activeInk,
    inkBrush: null,
  };
  towers.push(towerEntry);

  if (type === 'ink' && activeInk) {
    createInkBrushVariant(activeInk, activeInk)
      .then((variant) => {
        if (!towers.includes(towerEntry)) return;
        mesh.children.forEach((ch) => {
          if (!ch.userData?.isContactShadow) ch.visible = false;
        });
        const grp = variant.group;
        const box = new THREE.Box3().setFromObject(grp);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const s = 1.08 / maxDim;
        grp.scale.setScalar(s);
        grp.updateMatrixWorld(true);
        const box2 = new THREE.Box3().setFromObject(grp);
        const center2 = box2.getCenter(new THREE.Vector3());
        grp.position.set(-center2.x, -box2.min.y, -center2.z);
        mesh.add(grp);
        towerEntry.inkBrush = variant;
      })
      .catch((err) => console.warn('[Crease] Ink brush variant failed:', err));
  }

  if (!free) playPaperFoldSound(false);
  updateUI();
  return true;
}

function rotateTower(tower: Tower) {
  if (!tower) return;
  tower.facing = ((tower.facing || 0) + 1) % 4;
  tower.facingTurns = (tower.facingTurns || 0) + 1;
  tower.pop = Math.min(tower.pop ?? 1, 0.78);
  playPaperFoldSound(false);
  if (tower !== panelTower) showTowerHoverInfo(tower.type, !!tower.wallBoost, tower);
}

// 75 % of what the player actually paid (90 % with the free-play shop bonus); free starter towers only refund their upgrades.
function refundFor(tower: Tower) {
  const upgradesSpent = UPGRADE_COST.slice(1, tower.level).reduce((a, b) => a + b, 0);
  const rate = workshop('clean-unfold') ? 0.9 : 0.75;
  return Math.round(((tower.paid ? tower.def.cost : 0) + upgradesSpent) * rate);
}

function unfoldTower(tower: Tower) {
  if (currentLevel.lockTowers && !DEV_MODE) {
    showToast(t('Start-Türme sind in diesem Puzzle fest verankert!'));
    return;
  }
  const idx = towers.indexOf(tower);
  if (idx === -1) return;
  scene.remove(tower.mesh);
  disposeObject3D(tower.mesh);
  towers.splice(idx, 1);
  spawnConfetti(tower.worldPos, tower.def.color, 8);
  playPaperFoldSound(false);
  if (tower === panelTower) closeTowerPanel();
  if (!DEV_MODE) {
    const refund = refundFor(tower);
    state.gold += refund;
    showToast(t('{name} unfolded (+{n} Paper)', { name: t(tower.def.name), n: refund }));
  } else {
    showToast(t('{name} unfolded', { name: t(tower.def.name) }));
  }
  updateUI();
}

function upgradeTower(tower: Tower, ink: InkKey | null = null) {
  if (currentLevel.lockTowers && !DEV_MODE) {
    showToast(t('Start-Türme sind in diesem Puzzle fest verankert!'));
    return;
  }
  if (!tower || tower.level >= 3) {
    showToast(t('Turm ist bereits auf Max-Stufe (Lv 3)!'));
    return;
  }
  const cost = UPGRADE_COST[tower.level];
  if (!DEV_MODE && state.gold < cost) {
    showToast(t('Es fehlen {n} Papier für Lv {lv}.', { n: cost - state.gold, lv: tower.level + 1 }));
    return;
  }
  if (!DEV_MODE) state.gold -= cost;
  tower.level++;
  tower.pop = 0.7;
  if (ink && tower.type === 'ink') {
    tower.ink = ink;
    tower.mesh.userData.setInk?.(ink);
  }
  // Reveal Gold Pagoda Crown on Lv 3 Watchtowers!
  if (tower.level >= 3 && tower.mesh.userData.pagodaCrown) {
    tower.mesh.userData.pagodaCrown.visible = true;
  }
  spawnShockRing(tower.worldPos, 0xc99649, 1.5);
  playPaperFoldSound(false);
  showToast(t('{name} folded up to Lv {lv}! (+40% DMG{ink})', { name: t(tower.def.name), lv: tower.level, ink: ink && tower.type === 'ink' ? ` · ${t(INK_TYPES[ink].name)}` : '' }));
  updateUI();
}

function isCreaseBlockedByTower(cand: FoldCandidate) {
  for (const t of towers) {
    if (pointToSegDist(t.x, t.z, cand.a, cand.b) < 0.78) return t;
  }
  return null;
}

// A flip mirrors its flap, towers included; refuse one that would drop a tower onto the road.
// shortcut: tests each tower's flat tile only, not where earlier folds have already carried it; fine until stacked flips matter.
function mirrorTileOnRoad(f: CreaseLine, x: number, z: number) {
  const len = Math.hypot(f.nx, f.nz);
  const nx = f.nx / len;
  const nz = f.nz / len;
  const d = (x - f.px) * nx + (z - f.pz) * nz;
  if (d <= 0.0001) return false;
  const col = Math.floor((x - 2 * d * nx + BOARD_SIZE / 2) / TILE_SIZE);
  const row = Math.floor((z - 2 * d * nz + BOARD_SIZE / 2) / TILE_SIZE);
  return currentLevel.roadTiles.has(`${col},${row}`);
}

function flipLandsTowerOnRoad(cand: CreaseLine) {
  return towers.some((t) => mirrorTileOnRoad(cand, t.x, t.z));
}

function addCustomFold(cand: FoldCandidate, type: FoldType) {
  if (isCreaseBlockedByTower(cand)) {
    showToast(t('Ein Turm blockiert diese Falzlinie!'));
    return false;
  }
  // Prevent duplicate crease on the exact same line
  const duplicate = customFolds.find(
    (f) => Math.hypot(f.px - cand.px, f.pz - cand.pz) < 0.15 && Math.abs(f.nx * cand.nx + f.nz * cand.nz) > 0.95
  );
  if (duplicate) {
    showToast(t('Auf dieser Linie liegt bereits eine Falz!'));
    return false;
  }

  if (type === 'flip' && flipLandsTowerOnRoad(cand)) {
    showToast(t('Ein Turm würde auf der Straße landen!'));
    return false;
  }

  // Check if any Gold-Foil tab sits on the folding side of this 180° flip (Gold-Foil is too stiff for 180° flips!)
  if (type === 'flip') {
    const stiffBlocked = paperTabs.some((tab) => {
      if (tab.biome !== 'gold') return false;
      const d = (tab.cfg.cx - cand.px) * cand.nx + (tab.cfg.cz - cand.pz) * cand.nz;
      return d > 1.5;
    });
    if (stiffBlocked) {
      showToast(t('Goldfolien-Lasche auf dieser Seite ist zu steif für 180°-Flips (nutze 90°-Wand)!'));
      return false;
    }
  }
  const maxFolds = DEV_MODE ? 12 : owns('big-sheet') ? 6 : 5;
  if (customFolds.length >= maxFolds) {
    showToast(t('Maximum {n} custom fold lines per sheet!', { n: maxFolds }));
    return false;
  }
  const def = FOLD_TOOL_DEFS[type];
  const price = foldPrice(type);
  if (!DEV_MODE && state.gold < price) {
    showToast(t('{name} costs {n} Paper!', { name: t(def.name), n: price }));
    return false;
  }
  if (!DEV_MODE) state.gold -= price;

  // Create visible crimson crease line glued to the sheet
  const pts = [];
  for (let i = 0; i <= 20; i++) pts.push(new THREE.Vector3());
  const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const lineMesh = new THREE.Line(
    lineGeo,
    new THREE.LineBasicMaterial({ color: 0xb85346 })
  );
  scene.add(lineMesh);

  // Compute exact physical span of this flap to the sheet edge so 180° stamp/cover matches true paper size!
  const tx = cand.nx > 0.1 ? (6 - cand.px) / cand.nx : cand.nx < -0.1 ? (-6 - cand.px) / cand.nx : 99;
  const tz = cand.nz > 0.1 ? (6 - cand.pz) / cand.nz : cand.nz < -0.1 ? (-6 - cand.pz) / cand.nz : 99;
  const flapSpan = Math.max(1.8, Math.min(tx, tz));

  const fold: NewFold = {
    id: nextFoldId++,
    type,
    px: cand.px,
    pz: cand.pz,
    nx: cand.nx,
    nz: cand.nz,
    flapSpan,
    paid: price,
    uses: 0,
    a: cand.a.clone(),
    b: cand.b.clone(),
    active: true, // immediately fold when scored!
    progress: 0,
    cooldown: 0,
    stampCd: 0,
    stampFired: false,
    lineMesh,
  };
  customFolds.push(fold as CustomFold); // its world frame arrives with the next updateFoldFrames
  meshDirty = true;
  playPaperFoldSound(type === 'flip');
  showToast(t('{name} #{n} scored & folded! (Key {n})', { name: t(def.name), n: customFolds.length }));
  // Tutorial Step 3 guard: require wall to be placed on the left side so it lifts the mortars!
  if (type === 'wall' && (!tut.active || tut.step !== 2 || (cand.px <= 0 && cand.nx < 0))) {
    advanceTutorial(2);
  } else if (tut.active && tut.step === 2) {
    showToast(t('Tipp: Setze die 90°-Wand auf die gelb blinkende Linie links vor den Mörsern!'));
  }
  renderFoldsDock();
  updateUI();
  return true;
}

function toggleCustomFold(index: number) {
  const f = customFolds[index];
  if (!f || state.gameOver) return;
  if (f.cooldown > 0) return;

  if (currentLevel.advancedRules) {
    if (f.uses >= foldMaxUses()) {
      removeCustomFold(index, true);
      showToast(t('Falz gerissen!'));
      return;
    }
    f.uses++;
    if (f.uses >= foldMaxUses()) showToast(t('Falz ausgeleiert: der nächste Knick reißt sie!'));
  }

  if (f.type === 'flip') {
    // Klapp-Stempel: always triggers a crisp stamp cycle (close -> hold -> auto-reopen)
    if (f.active) return;
    f.active = true;
    f.stampFired = false;
    f.stampCd = 0;
  } else {
    f.active = !f.active;
  }
  f.cooldown = owns('practiced-hand') ? (f.type === 'flip' ? 2.8 : 0.8) : f.type === 'flip' ? 3.8 : 1.1;
  playPaperFoldSound(f.type === 'flip');
  // Snap-Salvo Relic: only triggers when game is NOT paused (prevents paused infinite-kill exploit!)
  if (state.relics.has('snapSalvo') && !state.paused && state.waveActive) {
    towers.forEach((t) => (t.cooldown = 0));
    showToast(t('Snap-Salve ausgelöst!'));
  }
  renderFoldsDock();
}

function removeCustomFold(index: number, torn = false) {
  const f = customFolds[index];
  if (!f || state.gameOver) return;
  if (f.lineMesh) {
    scene.remove(f.lineMesh);
    disposeObject3D(f.lineMesh);
  }
  customFolds.splice(index, 1);

  const def = FOLD_TOOL_DEFS[f.type];
  if (!DEV_MODE) {
    const refund = torn ? 0 : currentLevel.advancedRules ? Math.round(f.paid * FOLD_RULES.refund) : Math.round(def.cost * 0.7);
    state.gold += refund;
    showToast(torn ? t('{name} removed', { name: t(def.short) }) : t('{name} removed (+{n} Paper)', { name: t(def.short), n: refund }));
  } else {
    showToast(t('{name} removed', { name: t(def.short) }));
  }

  meshDirty = true;
  playPaperFoldSound(false);
  advanceTutorial(5);
  renderFoldsDock();
  updateUI();
}

// ============================================================
// FX, CONFETTI, LASER BEAMS & PROJECTILES (SHARED GEOMETRIES — ZERO GPU LEAKS!)
// ============================================================
const SHARED_CONFETTI_GEO = new THREE.ConeGeometry(0.11, 0.18, 3);
SHARED_CONFETTI_GEO.userData.shared = true;
const SHARED_LASER_GEO = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 6);
  g.rotateX(Math.PI / 2);
  g.userData.shared = true;
  return g;
})();
const SHARED_RING_GEO = new THREE.RingGeometry(0.15, 0.28, 32);
SHARED_RING_GEO.userData.shared = true;
const SHARED_DART_GEO = new THREE.ConeGeometry(0.08, 0.34, 4);
SHARED_DART_GEO.userData.shared = true;
const SHARED_ORB_GEO = new THREE.OctahedronGeometry(0.18, 0);
SHARED_ORB_GEO.userData.shared = true;
const SHARED_PIERCE_ORB_GEO = new THREE.OctahedronGeometry(0.22, 0);
SHARED_PIERCE_ORB_GEO.userData.shared = true;

function spawnConfetti(pos: THREE.Vector3, color = 0x26282e, count = 7) {
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: i % 3 === 0 ? 0xfaf6ec : color,
      roughness: 0.9,
      flatShading: true,
    });
    const m = new THREE.Mesh(SHARED_CONFETTI_GEO, mat);
    m.position.copy(pos);
    m.position.y += 0.15;
    scene.add(m);
    const ang = Math.random() * Math.PI * 2;
    const spd = 1.4 + Math.random() * 2.4;
    confetti.push({
      mesh: m,
      vel: new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.random() * 2.5, Math.sin(ang) * spd),
      rot: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9),
      age: 0,
      dur: 0.75 + Math.random() * 0.35,
    });
  }
}

function spawnInkBlotch(flatX: number, flatZ: number, side: Side = 'top', isRorschach = false, ink: InkKey = 'indigo', tower: Tower | null = null) {
  const inkDef = INK_TYPES[ink];
  const group = new THREE.Group();
  const mainDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 14),
    new THREE.MeshBasicMaterial({
      color: inkDef.color,
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
    })
  );
  mainDisc.rotation.x = -Math.PI / 2;
  group.add(mainDisc);

  const goldCoreDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 10),
    new THREE.MeshBasicMaterial({
      color: inkDef.core,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    })
  );
  goldCoreDisc.rotation.x = -Math.PI / 2;
  goldCoreDisc.position.y = 0.006;
  group.add(goldCoreDisc);

  scene.add(group);
  inkBlotches.push({
    id: nextFoldId++,
    mesh: group,
    mainDisc,
    goldCoreDisc,
    x: flatX,
    z: flatZ,
    side,
    age: 0,
    dur: inkDef.dur + (tower ? getUpgradeValue('tinte-indigo', 'puddleDuration', 0) : 0),
    stampedBy: new Set(),
    isRorschach,
    ink,
    tower,
  });

  // Ember ignites nearby puddles on the same side: they turn into fresh ember.
  if (inkDef.igniteRadius) {
    for (const b of inkBlotches) {
      if (b.ink === ink || b.side !== side || Math.hypot(b.x - flatX, b.z - flatZ) > inkDef.igniteRadius) continue;
      b.ink = ink;
      b.age = 0;
      b.dur = inkDef.dur;
      b.mainDisc.material.color.setHex(inkDef.color);
      b.goldCoreDisc.material.color.setHex(inkDef.core);
    }
  }
}

function spawnChewedHole(flatX: number, flatZ: number) {
  const ring = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 10),
    new THREE.MeshBasicMaterial({ color: 0x1b1e2b, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  chewedHoles.push({ mesh: ring, x: flatX, z: flatZ });
}

function spawnLaserSegment(a: THREE.Vector3, b: THREE.Vector3, color = 0x3b8ea5, radius = 0.07) {
  const dist = a.distanceTo(b);
  if (dist < 0.05) return;
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 });
  const mesh = new THREE.Mesh(SHARED_LASER_GEO, mat);
  mesh.scale.set(radius, radius, dist);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.lookAt(b); // not parented yet, so both points are still board-local
  scene.add(mesh);
  laserBeams.push({ mesh, age: 0, dur: 0.24 });
}

function firePrismLaser(tower: Tower, target: Enemy, dmg: number) {
  const origin = new THREE.Vector3(0, tower.mesh.userData.muzzleY || 0.86, 0);
  tower.mesh.localToWorld(origin);
  scene.worldToLocal(origin);
  origin.y = Math.max(0.28, origin.y);

  const onVellum = getTileBiome(tower.col, tower.row) === 'vellum';
  const hitSet = new Set();
  const hitAlongSegment = (segA: THREE.Vector3, segB: THREE.Vector3, segDmg: number, ringColor: number) => {
    const ab = new THREE.Vector3().subVectors(segB, segA);
    const abLenSq = ab.lengthSq() || 1;
    for (const e of enemies) {
      if (e.dead || hitSet.has(e.id) || (!onVellum && e.currentSide !== tower.currentSide)) continue;
      const ap = new THREE.Vector3().subVectors(e.worldPos, segA);
      const t = Math.max(0, Math.min(1, (ap.x * ab.x + ap.z * ab.z) / abLenSq));
      const cx = segA.x + ab.x * t;
      const cz = segA.z + ab.z * t;
      if (Math.hypot(e.worldPos.x - cx, e.worldPos.z - cz) < 0.92) {
        hitSet.add(e.id);
        damageEnemy(e, segDmg, tower);
        spawnShockRing(e.worldPos, ringColor, 0.75);
      }
    }
  };

  // Supports up to 2 consecutive 90°-wall mirror bounces (bounded to each wall's real 3D segment)!
  let rayStart = origin.clone();
  let rayDir = new THREE.Vector3(target.worldPos.x - origin.x, 0, target.worldPos.z - origin.z).normalize();
  let curDmg = dmg;
  let lastWallId = -1;

  for (let bounce = 0; bounce <= 2; bounce++) {
    const maxLen = bounce === 0 ? 11.5 : 10.5;
    let bestT = maxLen;
    let bestWall: CustomFold | null = null;

    if (bounce < 2) {
      for (const f of customFolds) {
        if (f.id === lastWallId || f.type !== 'wall' || f.progress < 0.7 || !f.worldN) continue;
        const denom = rayDir.x * f.worldN.x + rayDir.z * f.worldN.z;
        if (Math.abs(denom) < 0.08) continue;
        const num = (f.worldP.x - rayStart.x) * f.worldN.x + (f.worldP.z - rayStart.z) * f.worldN.z;
        const t = num / denom;
        if (t > 0.3 && t < bestT) {
          const hitX = rayStart.x + rayDir.x * t;
          const hitZ = rayStart.z + rayDir.z * t;
          // Verify laser hits inside the actual finite wall crease segment (prevents phantom bounces off short corner walls!)
          const wA = new THREE.Vector3();
          const wB = new THREE.Vector3();
          evaluatePointThroughFolds(f.a.x, 0, f.a.y, wA);
          evaluatePointThroughFolds(f.b.x, 0, f.b.y, wB);
          if (pointToSegDist(hitX, hitZ, new THREE.Vector2(wA.x, wA.z), new THREE.Vector2(wB.x, wB.z)) < 0.7) {
            bestT = t;
            bestWall = f;
          }
        }
      }
    }

    const rayEnd = rayStart.clone().addScaledVector(rayDir, bestT);
    const beamColor = bounce === 0 ? 0x3b8ea5 : 0xb85346;
    spawnLaserSegment(rayStart, rayEnd, beamColor, bounce === 0 ? 0.065 : 0.085);
    hitAlongSegment(rayStart, rayEnd, curDmg, beamColor);

    if (!bestWall) break;

    lastWallId = bestWall.id;
    const n = bestWall.worldN.clone().setY(0).normalize();
    const dot = rayDir.x * n.x + rayDir.z * n.z;
    rayDir = new THREE.Vector3(rayDir.x - 2 * dot * n.x, 0, rayDir.z - 2 * dot * n.z).normalize();
    rayStart = rayEnd;
    curDmg = Math.round(curDmg * 1.35);
    spawnShockRing(rayEnd, 0xb85346, 0.95);
  }

  playShotSound(980);
}

function spawnShockRing(pos: THREE.Vector3, color = 0xb85346, maxRadius = 2.4) {
  const ring = new THREE.Mesh(
    SHARED_RING_GEO,
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, pos.y + 0.09, pos.z);
  scene.add(ring);
  fxRings.push({ mesh: ring, age: 0, dur: 0.42, maxRadius });
}

function fireProjectile(tower: Tower, target: Enemy, wallBoost: boolean, wallDir: THREE.Vector3) {
  const worldOrigin = new THREE.Vector3(0, tower.mesh.userData.muzzleY || 0.9, 0);
  tower.mesh.localToWorld(worldOrigin);
  scene.worldToLocal(worldOrigin);

  const isPiercingLine = (wallBoost && tower.type === 'mortar') || tower.def.pierce;
  const projGeo =
    tower.type === 'mortar' || tower.def.pierce
      ? isPiercingLine
        ? SHARED_PIERCE_ORB_GEO
        : SHARED_ORB_GEO
      : SHARED_DART_GEO;
  const projMat = new THREE.MeshStandardMaterial({
    color: wallBoost ? 0xb85346 : tower.def.color,
    roughness: 0.85,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(projGeo, projMat);
  mesh.castShadow = true;
  mesh.position.copy(worldOrigin);
  scene.add(mesh);

  const dmg = Math.round(tower.def.damage * (wallBoost ? 1.38 : 1));

  if (isPiercingLine) {
    // Dive diagonally down from the 90° wall onto the target, then bowl flat across the paper piercing the whole line!
    const aimVec = new THREE.Vector3().subVectors(target.worldPos, worldOrigin);
    const flatDir = new THREE.Vector3(aimVec.x, 0, aimVec.z);
    if (flatDir.lengthSq() < 0.01) flatDir.copy(wallDir).setY(0);
    flatDir.normalize();
    const dir = aimVec.clone().normalize();
    projectiles.push({
      tower,
      mesh,
      pos: worldOrigin.clone(),
      dir,
      flatDir,
      speed: 15.5,
      damage: dmg,
      pierce: true,
      side: tower.currentSide,
      hitIds: new Set(),
      life: 1.5,
      splash: 0,
      color: 0xc99649,
    });
  } else {
    projectiles.push({
      tower,
      mesh,
      pos: worldOrigin.clone(),
      target,
      speed: tower.def.projSpeed * (wallBoost ? 1.2 : 1),
      damage: dmg,
      pierce: false,
      isInk: tower.type === 'ink',
      side: getTileBiome(tower.col, tower.row) === 'vellum' ? null : tower.currentSide,
      splash: tower.def.splash,
      slow: tower.def.slow,
      color: tower.def.color,
      life: 2.0,
    });
  }

  playShotSound(SHOT_PITCH[tower.type] ?? 620);
}

// ============================================================
// ENEMIES & WAVES
// ============================================================
let nextEnemyId = 1;
function spawnEnemy(wave: Wave, isBoss = false) {
  const isScorpion = isBoss && !!wave.scorpionBoss;
  const isUnderside = !isScorpion && Math.random() < (wave.undersideChance || 0);
  const isChewer = !isUnderside && !isBoss && Math.random() < (wave.chewerChance || 0);
  const mesh = isScorpion
    ? createScorpionBossMesh(mats)
    : createBeetleMesh(mats, isBoss, isUnderside, isChewer);
  scene.add(mesh);

  let ghostRing: THREE.Mesh | null = null;
  if (isUnderside || isChewer) {
    ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.36, 20),
      new THREE.MeshBasicMaterial({
        color: 0xb85346,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    ghostRing.rotation.x = -Math.PI / 2;
    ghostRing.visible = isUnderside;
    scene.add(ghostRing);
  }

  const hp = isScorpion ? wave.hp * 4.8 : isBoss ? wave.hp * 3.4 : wave.hp;
  enemies.push({
    id: nextEnemyId++,
    mesh,
    ghostRing,
    dist: 0,
    hp,
    maxHp: hp,
    baseSpeed: isScorpion ? wave.speed * 0.64 : isBoss ? wave.speed * 0.72 : wave.speed,
    isBoss,
    isScorpion,
    isGlider: false,
    isFlying: false,
    isUnderside,
    isChewer,
    hasChewed: false,
    chewAtDist: totalRoadLength * (0.36 + Math.random() * 0.2),
    chewTimer: 0,
    currentSide: isUnderside ? 'bottom' : 'top',
    stunTimer: 0,
    slowTimer: 0,
    slowMult: 1,
    walkCycle: 0,
    worldPos: new THREE.Vector3(),
    dead: false,
  } as Enemy); // no glide fields: only gliders read them
}

function spawnGlider(wave: Wave, slotIdx = 0) {
  const mesh = createGliderMesh(mats);
  scene.add(mesh);
  const startX = -4.2 + (slotIdx % 4) * 2.4;
  const startPos = new THREE.Vector3(startX, 1.55, -6.1);
  const endPt = currentLevel.roadPoints[currentLevel.roadPoints.length - 1];
  const goalPos = new THREE.Vector3(endPt.x, 1.35, endPt.y - 0.3);
  const hp = Math.round(wave.hp * 0.85);
  enemies.push({
    id: nextEnemyId++,
    mesh,
    ghostRing: null,
    dist: 0,
    hp,
    maxHp: hp,
    baseSpeed: wave.speed * 1.15,
    isBoss: false,
    isScorpion: false,
    isGlider: true,
    isFlying: true,
    stuckTimer: 0,
    glidePos: startPos.clone(),
    glideGoal: goalPos,
    isUnderside: false,
    isChewer: false,
    currentSide: 'top',
    stunTimer: 0,
    walkCycle: 0,
    worldPos: startPos.clone(),
    dead: false,
  } as Enemy); // no chew or slow fields: they are read only after landing, as undefined
}

function removeEnemyVisuals(e: Enemy) {
  scene.remove(e.mesh);
  disposeObject3D(e.mesh);
  if (e.ghostRing) {
    scene.remove(e.ghostRing);
    disposeObject3D(e.ghostRing);
  }
}

// Ink cards: extra effects on every enemy an ink hit damages.
function applyInkCardEffects(e: Enemy) {
  if (e.dead) return;
  const slow = getUpgradeValue('tinte-zinnober', 'inkSlowFactor', 1);
  if (slow < 1) {
    e.slowMult = e.slowTimer > 0 ? Math.min(e.slowMult, slow) : slow;
    e.slowTimer = Math.max(e.slowTimer, 2);
  }
  if (hasUpgrade('tinte-glut')) {
    e.burnDps = getUpgradeValue('tinte-glut', 'burnDps', 0);
    e.burnTimer = getUpgradeValue('tinte-glut', 'burnDuration', 0);
  }
  if (hasUpgrade('tinte-gold')) e.paperBonus = 1 + getUpgradeValue('tinte-gold', 'goldPaperBonus', 0);
}

// Turquoise card: the hit jumps once to the nearest other enemy in range.
function chainInkHit(p: HomingProjectile) {
  const range = getUpgradeValue('tinte-tuerkis', 'chainRange', 0);
  let next: Enemy | null = null;
  let nd = range;
  for (const e of enemies) {
    if (e.dead || e === p.target || (p.side && e.currentSide !== p.side)) continue;
    const d = e.worldPos.distanceTo(p.target.worldPos);
    if (d <= nd) { nd = d; next = e; }
  }
  if (!next) return;
  spawnLaserSegment(p.target.worldPos, next.worldPos, 0x2f9c94);
  damageEnemy(next, p.damage * getUpgradeValue('tinte-tuerkis', 'chainDmgMult', 0), p.tower);
  applyInkCardEffects(next);
}

function damageEnemy(e: Enemy, amount: number, source: Tower | null = null) {
  if (e.dead) return;
  e.hp -= amount * (e.inkVuln || 1);
  const hpBg = e.mesh.userData.hpBg;
  const hpFill = e.mesh.userData.hpFill;
  hpBg.visible = true;
  const ratio = Math.max(0, e.hp / e.maxHp);
  hpFill.scale.x = Math.max(0.001, ratio);
  hpFill.position.x = -(1 - ratio) * e.mesh.userData.maxWidth * 0.5;

  if (e.hp <= 0) {
    e.dead = true;
    if (source) {
      source.kills = (source.kills || 0) + 1;
      const lv = addMasteryKill(source.type);
      if (lv) showToast(t('{name} erreicht Meisterschaft Lv {lv}!', { name: t(TOWER_DEFS[source.type].name), lv }));
      const runLv = recordTowerTypeKill(source.type);
      if (runLv) {
        const pct = Math.round((getTowerTypeDmgMult(source.type) - 1) * 100);
        showToast(t('{name} erreicht Run-Lv {lv}! (+{pct}% DMG)', { name: t(TOWER_DEFS[source.type].name), lv: runLv, pct }));
      }
    }
    removeEnemyVisuals(e);
    const baseReward = e.isScorpion ? 65 : e.isBoss ? 45 : 14;
    state.gold += Math.round(baseReward * (state.relics.has('paperBonus') ? 1.25 : 1) * (e.inkGold || 1) * (e.paperBonus || 1));
    spawnShockRing(e.worldPos, e.isUnderside ? 0xb85346 : 0x242938, e.isBoss ? 1.5 : 0.7);
    spawnConfetti(e.worldPos, e.isUnderside ? 0xf6f2e8 : e.isBoss ? 0xb85346 : 0x26282e, e.isBoss ? 14 : 6);
    updateUI();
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
let pointerDown = false;
let isDragging = false;
let dragStart = { x: 0, y: 0 };
let lastPointer = { x: 0, y: 0 };

let hoveredTowerUnit: Tower | null = null;

function updateHover(clientX: number, clientY: number) {
  mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;

  hoverCursor.visible = false;
  rangeRing.visible = false;
  facingConeMesh.visible = false;
  if (activePlacementPreview) {
    activePlacementPreview.visible = false;
    activePlacementPreview = null;
  }
  creasePreviewLine.visible = false;
  creaseArrow.visible = false;
  ghostPaperMesh.visible = false;
  hoveredTile = null;
  hoveredCrease = null;
  hoveredTowerUnit = null;

  if (isModalOpen()) {
    hideHoverInfo();
    return;
  }
  if (state.gameOver || isDragging) return;

  raycaster.setFromCamera(mouseNDC, camera);

  // 1. Always check 3D hover on any existing Tower or Beetle on the board (works even when folded or in Fold mode!)
  let inspectedUnit = false;
  if (!dockHoverActive) {
    const towerMeshes = towers.filter((t) => t.mesh.visible).map((t) => t.mesh);
    const tHits = raycaster.intersectObjects(towerMeshes, true);
    if (tHits.length > 0) {
      let root = tHits[0].object;
      while (root.parent && root.parent !== scene) root = root.parent;
      const tower = towers.find((t) => t.mesh === root);
      if (tower) {
        inspectedUnit = true;
        hoveredTowerUnit = tower;
        const boosted = !!tower.wallBoost;
        const effRange = tower.def.range * (boosted ? 1.75 : 1.0) * masteryRangeMult(tower.type);
        if (tower === panelTower) hideHoverInfo();
        else showTowerHoverInfo(tower.type, boosted, tower);
        rangeRing.position.set(tower.worldPos.x, 0.06, tower.worldPos.z);
        rangeRing.scale.setScalar(effRange);
        rangeRing.material.color.setHex(boosted ? 0xb85346 : 0x242938);
        rangeRing.material.opacity = boosted ? 0.42 : 0.3;
        rangeRing.visible = true;

        facingConeMesh.position.copy(tower.worldPos);
        facingConeMesh.position.y += 0.04;
        facingConeMesh.quaternion.copy(tower.mesh.quaternion);
        facingConeMesh.scale.setScalar(effRange * 1.2);
        facingConeMesh.visible = true;
      }
    }

    if (!inspectedUnit && enemies.length > 0) {
      const enemyMeshes = enemies.filter((e) => !e.dead).map((e) => e.mesh);
      const eHits = raycaster.intersectObjects(enemyMeshes, true);
      if (eHits.length > 0) {
        let root = eHits[0].object;
        while (root.parent && root.parent !== scene) root = root.parent;
        const enemy = enemies.find((e) => e.mesh === root);
        if (enemy) {
          inspectedUnit = true;
          showEnemyHoverInfo(enemy);
        }
      }
    }

    if (!inspectedUnit) hideHoverInfo();
  }

  // Raycast directly onto the deformed 3D paper sheet + any unfolded 1x1/2x1/3x1 paper tabs!
  const hit = new THREE.Vector3();
  const sheetTargets = [paperTopMesh, paperBotMesh, ...paperTabs.map((t) => t.mesh)];
  const sheetHits = raycaster.intersectObjects(sheetTargets, false);
  if (sheetHits.length > 0 && sheetHits[0].uv) {
    const obj = sheetHits[0].object;
    const cfg = obj.userData.wingCfg;
    if (cfg) {
      hit.x = cfg.cx + (sheetHits[0].uv.x - 0.5) * cfg.w;
      hit.z = cfg.cz + (0.5 - sheetHits[0].uv.y) * cfg.d;
    } else {
      hit.x = (sheetHits[0].uv.x - 0.5) * BOARD_SIZE;
      hit.z = (0.5 - sheetHits[0].uv.y) * BOARD_SIZE;
    }
    hit.y = 0;
  } else {
    _boardRay.copy(raycaster.ray).applyMatrix4(_boardInv.copy(scene.matrixWorld).invert());
    if (!_boardRay.intersectPlane(flatPlane, hit)) return;
    if (Math.abs(hit.x) > BOARD_SIZE / 2 + 2 || Math.abs(hit.z) > BOARD_SIZE / 2 + 2) return;
  }

  if (!state.toolMode) {
    hoverCursor.visible = false;
    rangeRing.visible = false;
    facingConeMesh.visible = false;
    if (activePlacementPreview) (activePlacementPreview as THREE.Group).visible = false; // TS knows it is null here (reset above); kept as it was
    return;
  }

  if (state.toolMode === 'fold') {
    const cands = getCandidateLines(state.toolType as FoldType);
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
      const isDup = customFolds.some(
        (f) => Math.hypot(f.px - best.px, f.pz - best.pz) < 0.15 && Math.abs(f.nx * best.nx + f.nz * best.nz) > 0.95
      );
      const blocked = !!isCreaseBlockedByTower(best) || isDup;
      const wA = new THREE.Vector3();
      const wB = new THREE.Vector3();
      evaluatePointThroughFolds(best.a.x, 0.08, best.a.y, wA);
      evaluatePointThroughFolds(best.b.x, 0.08, best.b.y, wB);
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
      evaluatePointThroughFolds(mx + best.nx * 0.7, 0.25, mz + best.nz * 0.7, wMid);
      evaluatePointThroughFolds(mx + best.nx * 2.0, 0.25, mz + best.nz * 2.0, wTip);
      creaseArrow.position.copy(wMid);
      lookAtLocal(creaseArrow, wTip);
      creaseArrow.rotateX(Math.PI / 2);
      creaseArrow.material.color.setHex(blocked ? 0x6b1414 : 0xb85346);
      creaseArrow.visible = true;
      if (!blocked) {
        updateGhostFoldPreview(best, state.toolType as FoldType);
      } else {
        ghostPaperMesh.visible = false;
      }
    }
    return;
  }

  // Tower or Kirigami 1x1 Pop-Up placement mode
  const col = Math.floor((hit.x + BOARD_SIZE / 2) / TILE_SIZE);
  const row = Math.floor((hit.z + BOARD_SIZE / 2) / TILE_SIZE);
  if (!isTileInBounds(col, row)) return;

  const existing = towers.find((t) => t.col === col && t.row === row);
  const key = `${col},${row}`;
  const baseValid =
    state.toolMode === 'kirigami'
      ? !currentLevel.roadTiles.has(key) && !kirigamiTiles.has(key) && isOffered('kirigami', key)
      : !currentLevel.roadTiles.has(key) && !existing && isOffered('towers', state.toolType as string);
  const siteReason = baseValid && state.toolMode === 'tower' ? siteBlockReason(state.toolType as TowerKey, col, row) : null;
  const valid = baseValid && !siteReason;
  hoveredTile = { col, row, valid, siteReason };

  if (!inspectedUnit) {
    const { x, z } = tileToCenter(col, row);
    const cPos = new THREE.Vector3();
    const cQuat = new THREE.Quaternion();
    evaluatePointThroughFolds(x, 0.05, z, cPos, cQuat);
    hoverCursor.position.copy(cPos);
    hoverCursor.quaternion.copy(cQuat);
    hoverCursor.rotateX(-Math.PI / 2);
    hoverCursor.material.color.setHex(valid ? (state.toolMode === 'kirigami' ? 0xc99649 : 0x242938) : 0xb85346);
    hoverCursor.material.opacity = valid ? 0.2 : 0.24;
    hoverCursor.visible = true;

    if (state.toolMode === 'tower') {
      const def = TOWER_DEFS[state.toolType as TowerKey];
      rangeRing.position.copy(cPos);
      rangeRing.quaternion.copy(cQuat);
      rangeRing.rotateX(-Math.PI / 2);
      rangeRing.scale.setScalar(def.range);
      rangeRing.material.color.setHex(0x242938);
      rangeRing.material.opacity = 0.25;
      rangeRing.visible = valid;

      facingConeMesh.position.copy(cPos);
      facingConeMesh.quaternion.copy(cQuat);
      facingConeMesh.rotateY((state.placementFacing || 0) * (Math.PI / 2));
      facingConeMesh.scale.setScalar(def.range * 1.2);
      facingConeMesh.visible = valid;

      if (!existing) {
        const preview = getPlacementPreview(state.toolType as TowerKey);
        if (preview) {
          const hasKiri = kirigamiTiles.has(key);
          const pPos = new THREE.Vector3();
          const pQuat = new THREE.Quaternion();
          evaluatePointThroughFolds(x, hasKiri ? 1.18 : 0.03, z, pPos, pQuat);
          preview.position.copy(pPos);
          preview.quaternion.copy(pQuat);
          preview.rotateY((state.placementFacing || 0) * (Math.PI / 2));
          stylePlacementPreview(preview, valid);
          preview.visible = true;
          activePlacementPreview = preview;
        }
      }
    }
  }
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  pointerDown = true;
  isDragging = false;
  dragStart.x = e.clientX;
  dragStart.y = e.clientY;
  lastPointer.x = e.clientX;
  lastPointer.y = e.clientY;
});

// Menus, shop, collection and end screens sit over the board: the board takes no pointer input while one is open.
window.addEventListener('pointermove', (e) => {
  if (isModalOpen()) {
    pointerDown = false;
    isDragging = false;
  }
  if (pointerDown) {
    const totalMove = Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y);
    if (totalMove > 6) {
      isDragging = true;
      renderer.domElement.style.cursor = 'grabbing';
    }
    if (isDragging) {
      const dx = e.clientX - lastPointer.x;
      const dy = e.clientY - lastPointer.y;
      if (e.shiftKey) {
        // Shift + Drag = Pan / Move camera smoothly along the XZ board plane
        const panSpeed = 0.024 / Math.max(0.55, orbit.zoom);
        const rightX = Math.cos(orbit.azimuth);
        const rightZ = -Math.sin(orbit.azimuth);
        const fwdX = -Math.sin(orbit.azimuth);
        const fwdZ = -Math.cos(orbit.azimuth);
        cameraTarget.x = Math.max(-10, Math.min(10, cameraTarget.x - (dx * rightX - dy * fwdX) * panSpeed));
        cameraTarget.z = Math.max(-10, Math.min(10, cameraTarget.z - (dx * rightZ - dy * fwdZ) * panSpeed));
      } else {
        orbit.targetAzimuth -= dx * 0.0085;
        orbit.targetPolar = Math.max(0.22, Math.min(2.92, orbit.targetPolar - dy * 0.0075));
      }
      lastPointer.x = e.clientX;
      lastPointer.y = e.clientY;
      hoverCursor.visible = false;
      rangeRing.visible = false;
  facingConeMesh.visible = false;
  if (activePlacementPreview) {
    activePlacementPreview.visible = false;
    activePlacementPreview = null;
  }
      creasePreviewLine.visible = false;
      creaseArrow.visible = false;
      ghostPaperMesh.visible = false;
      return;
    }
  }
  updateHover(e.clientX, e.clientY);
});

window.addEventListener('pointerup', (e) => {
  if (!pointerDown || e.button !== 0) return;
  if (isModalOpen()) {
    pointerDown = false;
    isDragging = false;
    return;
  }
  const wasDrag = isDragging;
  pointerDown = false;
  isDragging = false;
  renderer.domElement.style.cursor = 'default';

  if (wasDrag) return; // Dragged to orbit -> don't place tower/fold!

  // Clean short click -> build tower, Kirigami pop-up, or place crease!
  updateHover(e.clientX, e.clientY);
  if (hoveredTowerUnit) {
    openTowerPanel(hoveredTowerUnit);
    updateHover(e.clientX, e.clientY);
    return;
  }
  const clearToolSelection = () => {
    state.toolMode = null;
    state.toolType = null;
    document.querySelectorAll<HTMLElement>('.tool-btn').forEach((b) => b.classList.remove('active'));
    hoverCursor.visible = false;
    rangeRing.visible = false;
    facingConeMesh.visible = false;
    if (activePlacementPreview) activePlacementPreview.visible = false;
  };

  closeTowerPanel();
  if (state.toolMode === 'fold' && hoveredCrease) {
    addCustomFold(hoveredCrease, state.toolType as FoldType);
    clearToolSelection();
    return;
  }
  if (state.toolMode === 'kirigami' && hoveredTile && hoveredTile.valid) {
    placeKirigamiCut(hoveredTile.col, hoveredTile.row);
    clearToolSelection();
    updateHover(e.clientX, e.clientY);
    return;
  }
  if (state.toolMode === 'tower' && hoveredTile && hoveredTile.valid) {
    if (placeTower(hoveredTile.col, hoveredTile.row, state.toolType as TowerKey)) {
      clearToolSelection();
    }
    updateHover(e.clientX, e.clientY);
  } else if (state.toolMode === 'tower' && hoveredTile?.siteReason) {
    showToast(t(hoveredTile.siteReason));
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (isModalOpen()) return;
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
  for (const { cfg } of paperTabs) {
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

function isModalOpen() {
  return menu.isOpen() || shop.isOpen() || !rewardOverlay.classList.contains('hidden') || collection.isOpen() || !relicOverlay.classList.contains('hidden') || !overlay.classList.contains('hidden');
}

window.addEventListener('keydown', (e) => {
  if (collection.isOpen()) {
    if (e.key.toLowerCase() === 'c' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) collection.close();
    return;
  }
  if (shop.isOpen()) {
    if (e.key === 'Escape' && !e.repeat && shopFromMenu) shop.close();
    return;
  }
  if (menu.isOpen()) {
    if (e.key === 'Escape' && !e.repeat) menu.close();
    return;
  }
  // Game hotkeys must not act behind the relic draft or the end screen; Space must not re-click a focused button there.
  if (isModalOpen()) {
    if (e.key === ' ') {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    return;
  }
  if (e.key === 'Escape' && !e.repeat && panelTower) {
    closeTowerPanel();
    return;
  }
  if (e.key === 'Escape' && !e.repeat) {
    menu.open();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    if (customFolds.length > 0) {
      e.preventDefault();
      removeCustomFold(customFolds.length - 1);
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
    } else if (state.toolMode === 'tower') {
      state.placementFacing = ((state.placementFacing || 0) + 1) % 4;
      playPaperFoldSound(false);
      // Immediately rotate the visible 3D placement preview & Front-Focus cone without needing mouse movement!
      if (activePlacementPreview && activePlacementPreview.visible) {
        activePlacementPreview.rotateY(Math.PI / 2);
      }
      if (facingConeMesh.visible) {
        facingConeMesh.rotateY(Math.PI / 2);
      }
    }
    return;
  }
  if (e.key.toLowerCase() === 'u' && hoveredTowerUnit) {
    upgradeFromUI(hoveredTowerUnit);
    return;
  }
  if (e.key.toLowerCase() === 'c' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
    collection.open();
    return;
  }
  if (e.key >= '1' && e.key <= '9') {
    toggleCustomFold(parseInt(e.key, 10) - 1);
  } else if (e.key === ' ') {
    // Prevent Space from re-clicking focused buttons (like ↺ Reset) or starting waves behind Relic/End modals!
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!state.waveActive && !state.gameOver) {
      startWave();
    }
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
const relicOverlay = byId('relic-overlay');
const relicGrid = byId('relic-grid');
const myFoldsRow = byId('my-folds-row');
const levelBar = byId('level-bar');
const puzzleTitle = byId('puzzle-title');
const puzzleGoal = byId('puzzle-goal');
const waveIntelEl = byId('wave-intel');
const overlay = byId('overlay');
const overlayTitle = byId('overlay-title');
const overlayDesc = byId('overlay-desc');
const overlayBtn = byId<HTMLButtonElement>('overlay-btn');
const overlayNext = byId<HTMLButtonElement>('overlay-next');
const toastEl = byId('toast');
const hoverInfoEl = byId('hover-info');
const tutCard = byId('tutorial-card');
const tutStepEl = byId('tut-step');
const tutTitleEl = byId('tut-title');
const tutDescEl = byId('tut-desc');
const tutBarFill = byId('tut-bar-fill');
const tutSkipBtn = byId<HTMLButtonElement>('tut-skip');

// ============================================================
// INTERACTIVE 6-STEP TUTORIAL
// ============================================================
const TUTORIAL_STEPS = [
  {
    title: '1. Kamera in 3D drehen',
    desc: 'Halte Linksklick auf dem Hintergrund gedrückt und ziehe die Maus, um das Papierblatt frei zu drehen.',
    highlight: null,
  },
  {
    title: '2. Falz-Werkzeug wählen',
    desc: 'Klicke unten in der Mitte auf „90° Wand“ (45 Papier), um eine eigene Falzlinie zu ritzen.',
    highlight: '.tool-btn[data-type="wall"]',
  },
  {
    title: '3. Erste 90°-Wand falten',
    desc: 'Fahre über die gelb blinkende Linie vor deinen 2 Mörsern — du siehst die 3D-Geister-Vorschau. Klicke zum Falten!',
    highlight: null,
  },
  {
    title: '4. Welle starten & zerlegen',
    desc: 'Klicke oben rechts auf „Welle starten“ (oder Leertaste). Deine hochgeklappten Mörser schießen jetzt rote Piercing-Kugeln quer übers Blatt!',
    highlight: '#btn-wave',
  },
  {
    title: '5. Das Blatt umdrehen',
    desc: 'Drücke Taste F oder den ⇅-Button oben rechts, um das Blatt auf die rote Terracotta-Rückseite umzudrehen (dort laufen ab P3 Unterseiten-Käfer!).',
    highlight: '#btn-flipview',
  },
  {
    title: '6. Falz entfernen (Undo)',
    desc: 'Drücke Cmd/Ctrl + Z oder klicke auf das × an deiner Falzlinie unten rechts, um das Blatt wieder glattzustreichen.',
    highlight: '#my-folds-row',
  },
];

const tut = {
  active: false,
  step: 0,
  startAzimuth: 0,
  startPolar: 0,
};

function clearTutHighlights() {
  document.querySelectorAll<HTMLElement>('.tut-highlight').forEach((el) => el.classList.remove('tut-highlight'));
}

function renderTutorialStep() {
  clearTutHighlights();
  if (!tut.active) {
    tutCard.classList.add('hidden');
    return;
  }
  const s = TUTORIAL_STEPS[tut.step];
  tutCard.classList.remove('hidden');
  tutStepEl.textContent = t('TUTORIAL {n} / {total}', { n: tut.step + 1, total: TUTORIAL_STEPS.length });
  tutTitleEl.textContent = t(s.title);
  tutDescEl.textContent = t(s.desc);
  tutBarFill.style.width = `${((tut.step + 1) / TUTORIAL_STEPS.length) * 100}%`;
  if (s.highlight) {
    const el = document.querySelector(s.highlight);
    if (el) el.classList.add('tut-highlight');
  }
}

function startTutorial() {
  loadLevel(0); // Start on Puzzle 1 (Die Klippe)
  tut.active = true;
  tut.step = 0;
  tut.startAzimuth = orbit.targetAzimuth;
  tut.startPolar = orbit.targetPolar;
  renderLevelBar();
  renderTutorialStep();
  showToast(t('Tutorial gestartet — folge den 6 kurzen Schritten!'));
}

function advanceTutorial(expectedStep: number) {
  if (!tut.active || tut.step !== expectedStep) return;
  tut.step++;
  playPaperFoldSound(false);
  if (tut.step >= TUTORIAL_STEPS.length) {
    tut.active = false;
    try {
      localStorage.setItem('crease_tut_done', '1');
    } catch (_) {}
    clearTutHighlights();
    tutCard.classList.add('hidden');
    renderLevelBar();
    state.gameOver = true;
    overlayTitle.textContent = t('Tutorial gemeistert!');
    overlayDesc.textContent = t('Du beherrschst 3D-Orbit, 90°-Wände, Unterseiten-Blick und Undo.');
    overlayNext.textContent = t('Weiter zu Puzzle 1 →');
    overlayNext.style.display = 'inline-block';
    overlay.classList.remove('hidden');
    return;
  }
  renderTutorialStep();
}

tutSkipBtn.addEventListener('click', () => {
  tut.active = false;
  try {
    localStorage.setItem('crease_tut_done', '1');
  } catch (_) {}
  clearTutHighlights();
  tutCard.classList.add('hidden');
  renderLevelBar();
  if (state.waveIndex >= currentLevel.waves.length && !state.gameOver) showEndScreen(true);
});

let dockHoverActive = false;

// Displayed stats of a tower type at a level; towerObj (optional) adds its tile bonuses. Shared by hover info and tower panel.
function towerStats(type: TowerKey, lvl: number, towerObj: Tower | null = null, boosted = false) {
  const d = TOWER_DEFS[type];
  const tileKey = towerObj ? `${towerObj.col},${towerObj.row}` : '';
  const tBiome = towerObj ? getTileBiome(towerObj.col, towerObj.row) : 'cream';
  const onGoldWing = tBiome === 'gold';
  const onGold = !!towerObj && (goldSealTiles.has(tileKey) || onGoldWing);
  const onVellum = tBiome === 'vellum';
  const onKirigami = !!towerObj && kirigamiTiles.has(tileKey);
  const lvlMult = (1 + (lvl - 1) * 0.4) * masteryDamageMult(type);
  const rateMult = (1 + (lvl - 1) * 0.15) * (onGoldWing ? 1.45 : 1);
  const sealMult = (towerObj && goldSealTiles.has(tileKey) ? 1.5 : 1) * (onGoldWing ? 1.5 : 1);
  const dmg = Math.round(d.damage * lvlMult * sealMult * (boosted ? 1.38 : 1));
  const rate = d.fireRate * rateMult;
  return {
    dmg,
    rate,
    dps: Math.round(dmg * rate),
    rng: d.range * (boosted ? (onKirigami ? 1.55 : 1.75) : 1) * masteryRangeMult(type),
    snapDmg: d.snap ? Math.round(d.snap.damage * lvlMult * sealMult) : 0,
    onGold,
    onVellum,
    onKirigami,
  };
}

function showTowerHoverInfo(type: TowerKey, boosted = false, towerObj: Tower | null = null) {
  infoEnemy = null;
  const d = TOWER_DEFS[type];
  if (!d) return;
  const lvl = towerObj ? towerObj.level : 1;
  const { dmg, rate, dps, rng: range, onGold, onVellum, onKirigami, snapDmg } = towerStats(type, lvl, towerObj, boosted);
  const rng = range.toFixed(1);
  const biomeTag = (onVellum ? ` · ${t('Pergament')}` : onKirigami ? ' · Kirigami' : onGold ? ' ★' : '') + (towerObj?.dormant ? ` · ${t('RUHT')}` : '');
  const rotHint = towerObj ? ` · ${t('Klick = Details')} · ${t('[R] Drehen (+35% DMG & +20% Reichw. im Front-Kegel)')}` : ` · ${t('[R] Drehen (+35% DMG & +20% Reichw. im Front-Kegel)')}`;
  const upgHint = towerObj && !(currentLevel.lockTowers && !DEV_MODE)
    ? lvl < 3
      ? ` · ${t('[U] Lv {lv} ({cost}P)', { lv: lvl + 1, cost: UPGRADE_COST[lvl] })} · ${t('Rechtsklick = Auffalten')}`
      : ` · ${t('Max Lv')} · ${t('Rechtsklick = Auffalten')}`
    : '';
  hoverInfoEl.innerHTML = `
    <div class="hi-title">
      <strong>${t(d.name)}${towerObj ? ` Lv ${lvl}` : ''}${boosted && !onKirigami ? ` · ${t('90°-Boost')}` : ''}${biomeTag}</strong>
      <small>${t(d.role)}</small>
    </div>
    <div class="hi-sep"></div>
    <div class="hi-stats">
      ${
        d.snap
          ? `<div class="hi-stat"><span>${t('Schnapp')}</span><b class="${onGold ? 'hi-boost' : ''}">${t('{n} Schaden im Umkreis', { n: snapDmg })}</b></div>`
          : `<div class="hi-stat"><span>DMG</span><b class="${boosted || onGold ? 'hi-boost' : ''}">${dmg}</b></div>
      <div class="hi-stat"><span>${t('Tempo')}</span><b>${rate.toFixed(2)}/s</b></div>
      <div class="hi-stat"><span>DPS</span><b class="${boosted || onGold ? 'hi-boost' : ''}">${dps}</b></div>`
      }
      <div class="hi-stat"><span>${t('Reichw.')}</span><b class="${boosted ? 'hi-boost' : ''}">${rng}</b></div>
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
let panelTower: Tower | null = null;
let panelKey = '';
// Upgrade from the panel or the U key.
function upgradeFromUI(t: Tower) {
  upgradeTower(t, null);
}
const _panelPos = new THREE.Vector3();

function openTowerPanel(tower: Tower) {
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
  const locked = currentLevel.lockTowers && !DEV_MODE;
  const key = [t.level, state.gold, t.kills || 0, masteryText(t.type).head, !!t.wallBoost, !!t.dormant, t.currentSide, locked, t.ink].join('|');
  if (key !== panelKey) {
    panelKey = key;
    renderTowerPanel(t, locked);
  }
  _panelPos.copy(t.worldPos);
  _panelPos.y += 1.2;
  scene.localToWorld(_panelPos).project(camera);
  const sx = (_panelPos.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_panelPos.y * 0.5 + 0.5) * window.innerHeight;
  const w = towerPanelEl.offsetWidth;
  const h = towerPanelEl.offsetHeight;
  // Right of the tower, flipped to the left near the screen edge, always fully on screen.
  const x = sx + 40 + w > window.innerWidth - 12 ? sx - 40 - w : sx + 40;
  const y = Math.min(Math.max(sy - h / 2, 80), window.innerHeight - h - 130);
  towerPanelEl.style.transform = `translate(${Math.round(Math.max(12, x))}px, ${Math.round(Math.max(12, y))}px)`;
}

function renderTowerPanel(tw: Tower, locked: boolean) {
  const d = tw.def;
  const boosted = !!tw.wallBoost;
  const now = towerStats(tw.type, tw.level, tw, boosted);
  const next = tw.level < 3 ? towerStats(tw.type, tw.level + 1, tw, boosted) : null;
  const tags = [
    boosted && !now.onKirigami && t('90°-Wand-Boost'),
    now.onKirigami && t('Kirigami-Podest'),
    now.onGold && t('Goldsiegel ★'),
    now.onVellum && t('Pergament'),
    tw.currentSide === 'bottom' && t('Unterseite'),
    tw.dormant && t('Ruht'),
    tw.ink && tw.level > 1 && t('Tinte: {name}', { name: t(INK_TYPES[tw.ink].name) }),
  ].filter(Boolean);
  const row = (label: string, a: string | number, b?: string | null) => `<span>${label}</span><b>${a}</b><b class="tp-next">${b ?? ''}</b>`;
  const fmtRate = (r: number) => `${r.toFixed(2).replace('.', ',')}/s`;
  const stats = d.snap
    ? row(t('Schnapp'), now.snapDmg, next && `→ ${next.snapDmg}`)
    : row(t('Schaden'), now.dmg, next && `→ ${next.dmg}`) +
      row(t('Tempo'), fmtRate(now.rate), next && `→ ${fmtRate(next.rate)}`) +
      row('DPS', now.dps, next && `→ ${next.dps}`);
  const cost = UPGRADE_COST[tw.level];
  const short = !DEV_MODE && next && state.gold < cost;
  const mast = masteryText(tw.type);
  const pips = [1, 2, 3].map((n) => `<i class="tp-pip ${n <= tw.level ? 'on' : ''}"></i>`).join('');
  towerPanelEl.innerHTML = `
    <div class="tp-head">
      <div><strong>${t(d.name)}</strong><small>${t(d.role)}</small></div>
      <button type="button" class="tp-close" data-act="close" aria-label="${t('Schließen')}">✕</button>
    </div>
    <div class="tp-level">${pips}<span>${t('Lv {lv} von 3', { lv: tw.level })}</span></div>
    <div class="tp-tags"><span>${mast.head}</span><span>${mast.bonus}</span></div>
    ${tags.length ? `<div class="tp-tags">${tags.map((x) => `<span>${x}</span>`).join('')}</div>` : ''}
    <div class="tp-stats">
      ${stats}
      ${row(t('Reichweite'), now.rng.toFixed(1).replace('.', ','), '')}
      ${d.splash > 0 ? row('Splash', d.splash.toFixed(1).replace('.', ','), '') : ''}
      ${row(t('Kills'), tw.kills || 0, '')}
    </div>
    <p class="tp-note">${tw.ink && tw.level > 1 ? t(INK_TYPES[tw.ink].desc) : t(d.wallNote)}</p>
    <div class="tp-actions">
      ${locked
        ? `<span class="tp-locked">${t('Fest verankert')}</span>`
        : next
          ? `<button type="button" class="tp-upgrade ${short ? 'short' : ''}" data-act="upgrade">${t('Hochfalten')} · ${cost}</button>`
          : `<span class="tp-locked">${t('Max-Stufe')}</span>`}
      <button type="button" data-act="rotate" aria-label="${t('Drehen')}" title="${t('Drehen (R)')}">↻</button>
      ${locked ? '' : `<button type="button" data-act="unfold">${t('Auffalten')} +${DEV_MODE ? 0 : refundFor(tw)}</button>`}
    </div>
    <p class="tp-keys">${t('U hochfalten · R drehen · Rechtsklick auffalten')}</p>
  `;
}

towerPanelEl.addEventListener('click', (e) => {
  const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
  const t = panelTower;
  if (!act || !t) return;
  if (act === 'close') closeTowerPanel();
  else if (act === 'upgrade') upgradeFromUI(t);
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
      <small>${t(f.role)} · ${t('{n} Papier', { n: foldPrice(type) })}</small>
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

let infoEnemy: Enemy | null = null; // enemy whose stats the hover panel shows, refreshed live in animate()
function showEnemyHoverInfo(e: Enemy) {
  infoEnemy = e;
  const name = e.isScorpion
    ? t('Origami-Skorpion (Titan)')
    : e.isGlider
      ? t('Papierflieger')
      : e.isUnderside
        ? e.isBoss
          ? t('Unterseiten-Boss')
          : t('Unterseiten-Käfer')
        : e.isBoss
          ? t('Terracotta-Boss')
          : e.isChewer
            ? t('Papier-Beißer')
            : t('Origami-Käfer');
  const sideLabel = e.isGlider
    ? e.isFlying
      ? t('Fliegt (90°-Wand stoppt ihn!)')
      : t('Abgestürzt!')
    : e.isScorpion
      ? t('Drückt Einzelwände flach (L-Ecke bauen!)')
      : e.currentSide === 'bottom'
        ? t('Unterm Blatt (180°-Flip nötig!)')
        : t('Oben (Angreifbar)');
  const role = `${sideLabel} · ${t('−{n} Leben', { n: e.isBoss ? 3 : 1 })}`;
  const hpCur = Math.max(0, Math.ceil(e.hp));
  const hpMax = Math.ceil(e.maxHp);
  const spd = (e.baseSpeed * (e.lastSpeedMult || 1)).toFixed(2);
  const slowed = (e.lastSpeedMult || 1) < 0.9;
  const status = e.stunTimer > 0 ? t('Gestunnt!') : slowed ? t('Verlangsamt') : e.currentSide === 'bottom' ? t('Versteckt') : t('Marschiert');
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

function selectLevel(idx: number) {
  tut.active = false;
  clearTutHighlights();
  tutCard.classList.add('hidden');
  loadLevel(idx);
}

function renderLevelBar() {
  levelBar.innerHTML = '';

  // Tutorial pill first!
  const tutBtn = document.createElement('button');
  tutBtn.className = `level-pill ${tut.active ? 'active' : ''}`;
  tutBtn.textContent = t('Tut');
  tutBtn.title = t('Interaktives Tutorial (6 Schritte)');
  tutBtn.addEventListener('click', startTutorial);
  levelBar.appendChild(tutBtn);

  LEVELS.forEach((lvl, idx) => {
    const btn = document.createElement('button');
    btn.className = `level-pill ${!tut.active && idx === currentLevelIndex ? 'active' : ''} ${solvedLevels.has(lvl.id) ? 'solved' : ''}`;
    btn.textContent = t(lvl.short);
    btn.title = t(lvl.name);
    btn.addEventListener('click', () => selectLevel(idx));
    levelBar.appendChild(btn);
  });
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer!); // null is a no-op for clearTimeout
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
}

document.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
  btn.addEventListener('mouseenter', () => {
    dockHoverActive = true;
    if (btn.dataset.mode === 'tower') showTowerHoverInfo(btn.dataset.type as TowerKey, false);
    else if (btn.dataset.mode === 'kirigami') showKirigamiHoverInfo();
    else showFoldHoverInfo(btn.dataset.type as FoldType);
  });
  btn.addEventListener('mouseleave', () => {
    dockHoverActive = false;
    hoverInfoEl.classList.add('hidden');
  });
  btn.addEventListener('click', () => {
    document.querySelectorAll<HTMLElement>('.tool-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.toolMode = btn.dataset.mode as ToolMode | undefined;
    state.toolType = btn.dataset.type;
    if (!state.toolMode) {
    hoverCursor.visible = false;
    rangeRing.visible = false;
    facingConeMesh.visible = false;
    if (activePlacementPreview) activePlacementPreview.visible = false;
    return;
  }

  if (state.toolMode === 'fold') {
      if (state.toolType === 'wall') advanceTutorial(1);
      showToast(t('Klicke eine Gitterlinie auf dem Papier für {name}!', { name: t(FOLD_TOOL_DEFS[state.toolType as FoldType].name) }));
    } else if (state.toolMode === 'kirigami') {
      showToast(t('Klicke ein Feld (auch mit Turm!), um ein 1×1 Kirigami-Podest auszuschneiden!'));
    }
  });
});

function foldUsesLeftText(f: CustomFold) {
  const left = Math.max(0, foldMaxUses() - f.uses);
  return left === 0 ? t('reißt beim nächsten Knick') : `${left} ${t(left === 1 ? 'Knick' : 'Knicke')}`;
}

function renderFoldsDock() {
  myFoldsRow.innerHTML = '';
  if (customFolds.length === 0) {
    const span = document.createElement('span');
    span.className = 'empty-hint';
    span.textContent = t('Klick links auf Falz + Linie');
    myFoldsRow.appendChild(span);
    return;
  }
  customFolds.forEach((f, idx) => {
    const def = FOLD_TOOL_DEFS[f.type];
    const btn = document.createElement('button');
    btn.className = `fold-btn ${f.active ? 'active' : ''}`;
    btn.disabled = f.cooldown > 0;
    btn.innerHTML = `
      <span class="fold-key">${idx + 1}</span>
      <span>
        <strong>${t(def.short)}</strong>
        <small>${f.active ? t('Gefaltet') : t('Flach')}${currentLevel.advancedRules ? ` · ${foldUsesLeftText(f)}` : ''}</small>
      </span>
      <span class="fold-remove" title="${t('Falz entfernen (Undo)')}">×</span>
    `;
    btn.addEventListener('click', (e) => {
      if ((e.target as Element).classList.contains('fold-remove')) {
        e.stopPropagation();
        removeCustomFold(idx);
        return;
      }
      toggleCustomFold(idx);
    });
    myFoldsRow.appendChild(btn);
  });
}

function startWave() {
  if (isModalOpen() || state.waveActive || state.gameOver || state.waveIndex >= currentLevel.waves.length) return;
  btnWave.blur();
  const w = currentLevel.waves[state.waveIndex];
  state.waveActive = true;
  state.spawnRemaining = w.count;
  state.spawnTimer = 0;
  state.glidersRemaining = w.gliderCount || 0;
  state.gliderTimer = 0.8;
  state.bossSpawned = false;
  btnWave.disabled = true;
  btnWave.textContent = t('Welle {n} läuft...', { n: state.waveIndex + 1 });
  updateUI();
}

function togglePause() {
  state.paused = !state.paused;
  btnPause.textContent = state.paused ? '▶' : '⏸';
  btnPause.classList.toggle('active', state.paused);
  showToast(state.paused ? t('Taktik-Pause aktiv (du kannst weiter falten & bauen!)') : t('Weiter!'));
}

function toggleSpeed() {
  state.speedMult = state.speedMult === 1 ? 2 : 1;
  btnSpeed.textContent = `${state.speedMult}×`;
  btnSpeed.classList.toggle('active', state.speedMult === 2);
}

function spawnGoldSeals(count = 2) {
  const freeTiles = [];
  for (let c = 0; c < GRID_N; c++) {
    for (let r = 0; r < GRID_N; r++) {
      const k = `${c},${r}`;
      if (!currentLevel.roadTiles.has(k) && !goldSealTiles.has(k)) freeTiles.push({ c, r, k });
    }
  }
  for (let i = 0; i < count && freeTiles.length > 0; i++) {
    const pick = freeTiles.splice(Math.floor(Math.random() * freeTiles.length), 1)[0];
    goldSealTiles.add(pick.k);
    const { x, z } = tileToCenter(pick.c, pick.r);
    const seal = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.72, 6),
      new THREE.MeshBasicMaterial({ color: 0xc99649, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
    );
    seal.rotation.x = -Math.PI / 2;
    scene.add(seal);
    goldSealMeshes.push({ mesh: seal, x, z });
  }
}

function showRelicDraft() {
  const available = RELIC_POOL.filter((r) => !state.relics.has(r.id));
  if (available.length === 0) return;
  const picks = available.sort(() => Math.random() - 0.5).slice(0, workshop('fourth-relic') ? 4 : 3);
  relicGrid.innerHTML = '';
  picks.forEach((r) => {
    const card = document.createElement('button');
    card.className = 'relic-choice';
    card.innerHTML = `
      <span class="relic-tag">${t(r.tag)}</span>
      <strong>${t(r.name)}</strong>
      <small>${t(r.desc)}</small>
    `;
    card.addEventListener('click', () => {
      state.relics.add(r.id);
      if (r.id === 'goldSeals') spawnGoldSeals(2);
      if (r.id === 'paperBonus') state.gold += 75;
      if (r.id === 'unfoldWings') {
        unlockRandomPaperWing();
        unlockRandomPaperWing();
      }
      relicOverlay.classList.add('hidden');
      playPaperFoldSound(false);
      showToast(t('Relic chosen: {name}!', { name: t(r.name) }));
      updateUI();
    });
    relicGrid.appendChild(card);
  });
  relicOverlay.classList.remove('hidden');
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
btnReset.addEventListener('click', () => { btnReset.blur(); loadLevel(currentLevelIndex); });
byId<HTMLButtonElement>('btn-menu').addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); menu.open(); });
overlayBtn.addEventListener('click', () => { overlayBtn.blur(); loadLevel(currentLevelIndex); });
overlayNext.addEventListener('click', () => {
  overlayNext.blur();
  if (overlayTitle.textContent.includes('Tutorial')) {
    loadLevel(0);
    return;
  }
  const nextIdx = (currentLevelIndex + 1) % LEVELS.length;
  loadLevel(nextIdx);
});

function renderWaveIntel() {
  const idx = Math.min(state.waveIndex, currentLevel.waves.length - 1);
  const w = currentLevel.waves[idx];
  if (!w) {
    waveIntelEl.innerHTML = '';
    return;
  }
  const chips = [];
  const totalNonBoss = w.boss ? Math.max(0, w.count - 1) : w.count;
  const uChance = w.undersideChance || 0;
  const cChance = w.chewerChance || 0;

  if (uChance >= 0.99) {
    chips.push({ cls: 'dot-underside', text: t('{n}× Unterseite', { n: totalNonBoss }), title: t('Laufen unter dem Papier (180°-Flip nötig!)') });
  } else {
    const estUnder = Math.round(totalNonBoss * uChance);
    const estChew = Math.round((totalNonBoss - estUnder) * cChance);
    const estNorm = Math.max(0, totalNonBoss - estUnder - estChew);
    if (estNorm > 0) {
      const label = t(w.speed >= 2.2 ? 'Sprinter' : 'Käfer');
      chips.push({ cls: 'dot-normal', text: `${estNorm}× ${label} (${w.hp} HP)`, title: t('Normale Oberseiten-Käfer') });
    }
    if (estChew > 0) {
      chips.push({ cls: 'dot-chewer', text: `~${estChew}× ${t('Beißer')}`, title: t('Gräbt unterwegs ein Loch und wechselt auf die Unterseite!') });
    }
    if (estUnder > 0) {
      chips.push({ cls: 'dot-underside', text: `~${t('{n}× Unterseite', { n: estUnder })}`, title: t('Laufen unter dem Papier (180°-Flip nötig!)') });
    }
  }
  if (w.gliderCount! > 0) { // undefined on most waves; the comparison is false then
    chips.push({ cls: 'dot-glider', text: `${w.gliderCount}× ${t('Flieger')}`, title: t('Papierflieger! Klappe eine 90°-Wand in ihre Flugbahn!') });
  }
  if (w.boss) {
    if (w.scorpionBoss) {
      chips.push({ cls: 'dot-scorpion', text: `1× ${t('Skorpion')} (${Math.round(w.hp * 4.8)} HP)`, title: t('Origami-Skorpion! Drückt einzelne 90°-Wände flach — baue eine L-Ecke!') });
    } else {
      chips.push({ cls: 'dot-boss', text: `1× Boss (${Math.round(w.hp * 3.4)} HP)`, title: t('Gepanzerter Boss · −3 Leben') });
    }
  }

  waveIntelEl.innerHTML = chips
    .map((c) => `<span class="enemy-chip" title="${c.title}"><span class="enemy-dot ${c.cls}"></span>${c.text}</span>`)
    .join('');
}

function updateUI() {
  uiWave.textContent = `${Math.min(state.waveIndex + 1, currentLevel.waves.length)} / ${currentLevel.waves.length}`;
  uiGold.textContent = DEV_MODE ? '∞' : String(state.gold);
  uiLives.textContent = String(state.lives);
  renderFoldPrices();
  renderWaveIntel();
}

function renderFoldPrices() {
  document.querySelectorAll<HTMLElement>('.tool-btn[data-mode="fold"]').forEach((btn) => {
    const small = need(btn.querySelector<HTMLElement>('small'), 'tool button without <small>');
    btn.dataset.baseText ??= small.textContent!;
    const text = currentLevel.advancedRules
      ? `${foldPrice(btn.dataset.type as FoldType)} · ${btn.dataset.baseText.split(' · ')[1]}`
      : btn.dataset.baseText;
    if (small.textContent !== text) small.textContent = text;
  });
}

// Seals for the level just finished, as [label, amount] rows. Replays pay 30 % so farming one puzzle does not pay off.
function sealsForLevel(victory: boolean, firstSolve: boolean): [string, number][] {
  if (currentLevel.advancedRules) {
    const waves = Math.min(state.waveIndex, currentLevel.waves.length);
    return waves > 0 ? [[t('{n} {waves} überstanden', { n: waves, waves: t(waves === 1 ? 'Welle' : 'Wellen') }), waves * 3]] : [];
  }
  if (!victory) return [];
  const rows: [string, number][] = [[t('Gelöst'), 10], [t('{n} Leben übrig', { n: state.lives }), state.lives * 2]];
  if (firstSolve) return [...rows, [t('Erstes Mal'), 6]];
  const total = rows.reduce((a, [, n]) => a + n, 0);
  return [[t('Wiederholung (30 %)'), Math.max(1, Math.round(total * 0.3))]];
}

const rewardOverlay = byId('reward-overlay');
const rewardGrid = byId('reward-grid');
const rewardSkip = byId<HTMLButtonElement>('reward-skip');
let nextLevelPaperBonus = 0; // "Überspringen" pays out in the next level's starting paper

function openRewardDraft(firstSolve: boolean) {
  const earned = sealsForLevel(true, firstSolve).reduce((a, [, n]) => a + n, 0);
  addSeals(earned);
  byId('reward-seals').textContent = t('+{n} Siegel für den Laden', { n: earned });
  const cards = drawUpgradeDraft();
  const rerolled = [false, false, false];
  const nextIdx = LEVELS[currentLevelIndex + 1] ? currentLevelIndex + 1 : currentLevelIndex;
  const finish = () => {
    rewardOverlay.classList.add('hidden');
    loadLevel(nextIdx);
  };

  const renderCards = () => {
    rewardGrid.innerHTML = cards
      .map((c, i) => `
        <div class="rcard-slot">
          <button type="button" class="rcard rcard-${c.category}" data-card="${i}">
            <span class="rcard-tag">${t(CARD_TAGS[c.category])}</span>
            <span class="rcard-art">
              <img class="rcard-icon" src="${c.icon}" alt="" style="filter:${c.iconFilter || 'none'}" />
            </span>
            <span class="rcard-body">
              <strong>${t(c.name)}</strong>
              <small>${t(c.desc)}</small>
            </span>
          </button>
          ${rerolled[i] ? '' : `<button type="button" class="rcard-reroll" data-reroll="${i}">${t('↻ Neu würfeln (gratis)')}</button>`}
        </div>`)
      .join('');
  };

  renderCards();

  rewardGrid.onclick = (e) => {
    const rerollIdx = (e.target as Element).closest<HTMLElement>('[data-reroll]')?.dataset.reroll;
    if (rerollIdx != null) {
      const idx = Number(rerollIdx);
      if (!rerolled[idx]) {
        cards[idx] = rerollUpgradeSlot(cards, idx);
        rerolled[idx] = true;
        renderCards();
      }
      return;
    }
    const cardIdx = (e.target as Element).closest<HTMLElement>('[data-card]')?.dataset.card;
    if (cardIdx == null) return;
    const card = cards[Number(cardIdx)];
    applyUpgradeCard(card);
    finish();
    showToast(t('{name} activated!', { name: t(card.name) }));
  };

  rewardSkip.textContent = t('Überspringen (+{n} Papier)', { n: UPGRADE_CONFIG.skipPaperBonus });
  rewardSkip.onclick = () => {
    nextLevelPaperBonus = UPGRADE_CONFIG.skipPaperBonus;
    finish();
    showToast(t('+{n} Paper in this level.', { n: UPGRADE_CONFIG.skipPaperBonus }));
  };
  rewardOverlay.classList.remove('hidden');
  need(rewardOverlay.querySelector<HTMLElement>('.reward-card'), '.reward-card missing').focus({ preventScroll: true });
}

function showEndScreen(victory: boolean) {
  saveMastery();
  if (victory && tut.active && tut.step === 3) {
    solvedLevels.add(currentLevel.id);
    saveProgress();
    btnWave.textContent = t('Welle geschafft ✓');
    renderLevelBar();
    advanceTutorial(3);
    return; // Keep playing smoothly into Step 5 & 6 without locking input!
  }
  if (state.gameOver) return; // two leaks in one frame, or a wave end right after a loss, must not pay seals twice
  state.gameOver = true;
  const firstSolve = victory && !solvedLevels.has(currentLevel.id);
  if (victory) {
    solvedLevels.add(currentLevel.id);
    saveProgress();
    renderLevelBar();
  }
  // A won level ends in the 1-of-3 card draft; a lost free-play run still pays its seals.
  if (victory) return openRewardDraft(firstSolve);
  if (currentLevel.advancedRules) addSeals(sealsForLevel(false, false).reduce((a, [, n]) => a + n, 0));
  const hasNext = victory && currentLevelIndex < LEVELS.length - 1;
  overlayTitle.textContent = victory ? t('{name} gelöst!', { name: t(currentLevel.name) }) : t('Durchbrochen!');
  overlayDesc.textContent = victory
    ? t('Sauber gefaltet — alle Käfer wurden abgewehrt.')
    : t('Die Käfer sind durchgekommen. Tipp: Falte das Blatt um!');
  overlayNext.textContent = t('Nächstes Level →');
  overlayNext.style.display = hasNext ? 'inline-block' : 'none';
  overlay.classList.remove('hidden');
}

function loadLevel(idx: number) {
  closeTowerPanel();
  resetBoardFlip();
  currentLevelIndex = idx;
  currentLevel = LEVELS[idx];
  document.body.classList.toggle('towers-locked', !!currentLevel.lockTowers && !DEV_MODE);

  towers.forEach((t) => { scene.remove(t.mesh); disposeObject3D(t.mesh); });
  towers.length = 0;
  enemies.forEach((e) => removeEnemyVisuals(e));
  enemies.length = 0;
  projectiles.forEach((p) => { scene.remove(p.mesh); disposeObject3D(p.mesh); });
  projectiles.length = 0;
  fxRings.forEach((r) => { scene.remove(r.mesh); disposeObject3D(r.mesh); });
  fxRings.length = 0;
  laserBeams.forEach((b) => { scene.remove(b.mesh); disposeObject3D(b.mesh); });
  laserBeams.length = 0;
  confetti.forEach((c) => { scene.remove(c.mesh); disposeObject3D(c.mesh); });
  confetti.length = 0;
  chewedHoles.forEach((h) => { scene.remove(h.mesh); disposeObject3D(h.mesh); });
  chewedHoles.length = 0;
  inkBlotches.forEach((b) => { scene.remove(b.mesh); disposeObject3D(b.mesh); });
  inkBlotches.length = 0;
  kirigamiTiles.forEach((k) => { scene.remove(k.mesh); disposeObject3D(k.mesh); });
  kirigamiTiles.clear();
  goldSealMeshes.forEach((s) => { scene.remove(s.mesh); disposeObject3D(s.mesh); });
  goldSealMeshes.length = 0;
  goldSealTiles.clear();
  customFolds.forEach((f) => {
    if (f.lineMesh) {
      scene.remove(f.lineMesh);
      disposeObject3D(f.lineMesh);
    }
  });
  customFolds.length = 0;
  nextFoldId = 1;
  state.relics.clear();
  state.globalStampCd = 0;
  paperTabs.forEach((tab) => {
    scene.remove(tab.mesh);
    tab.geo.dispose();
  });
  paperTabs.length = 0;
  extraTileBiomes.clear();
  if (currentLevel.autoUnfoldWings) {
    unlockRandomPaperWing('vellum', currentLevel.vellumNearRoad ? 'left' : null);
    unlockRandomPaperWing('gold');
  } else if (DEV_MODE && currentLevel.hasUnfoldingWings) {
    unlockRandomPaperWing('vellum');
    unlockRandomPaperWing('gold');
    unlockRandomPaperWing();
  }
  state.paused = false;
  btnPause.textContent = '⏸';
  btnPause.classList.remove('active');
  relicOverlay.classList.add('hidden');

  // Rebuild road geometry & both paper textures (cream top + terracotta bottom) for this level
  rebuildRoadData(currentLevel.roadPoints);
  if (boardTopTex) boardTopTex.dispose();
  if (boardBotTex) boardBotTex.dispose();
  boardTopTex = createBoardTopTexture(currentLevel.roadPoints, BOARD_SIZE);
  boardBotTex = createBoardBottomTexture(currentLevel.roadPoints, BOARD_SIZE);
  rebuildRoadStrip();
  paperTopMat.map = boardTopTex;
  paperTopMat.bumpMap = washiBumpTex;
  paperTopMat.bumpScale = 0.14;
  paperTopMat.needsUpdate = true;
  paperBotMat.map = boardBotTex;
  paperBotMat.bumpMap = washiBumpTex;
  paperBotMat.bumpScale = 0.10;
  paperBotMat.needsUpdate = true;

  state.gold = currentLevel.startGold + (workshop('thick-paper') ? 15 : 0) + nextLevelPaperBonus;
  nextLevelPaperBonus = 0;
  state.lives = currentLevel.lives;
  state.waveIndex = 0;
  state.waveActive = false;
  state.gameOver = false;

  puzzleTitle.textContent = t(currentLevel.name);
  puzzleGoal.textContent = t(currentLevel.goal);

  btnWave.disabled = false;
  btnWave.textContent = t('Welle starten');
  overlay.classList.add('hidden');

  currentLevel.starterTowers.forEach((st) => placeTower(st.col, st.row, st.type as TowerKey, true));

  // Grey out dock tools this puzzle does not offer (see level.allow).
  document.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
    const { mode, type } = btn.dataset;
    const list = currentLevel.allow?.[mode === 'tower' ? 'towers' : mode === 'fold' ? 'folds' : 'kirigami'];
    const matches = (entry: string) => (mode === 'tower' ? entry === type : mode === 'kirigami' || entry.startsWith(`${type} `));
    btn.disabled = !DEV_MODE && !!list && !list.some(matches);
  });
  const selectTool = (btn: HTMLElement) => {
    document.querySelectorAll<HTMLElement>('.tool-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.toolMode = btn.dataset.mode as ToolMode | undefined;
    state.toolType = btn.dataset.type;
  };

  // Auto-select a useful Fold tool on locked-tower puzzles so players immediately see fold previews!
  if (currentLevel.lockTowers && !DEV_MODE && !tut.active) {
    const defaultFold =
      currentLevel.id === 'puzzle-2'
        ? 'pleat'
        : currentLevel.id === 'puzzle-3'
          ? 'flip'
          : currentLevel.id === 'puzzle-6'
            ? 'kirigami'
            : 'wall';
    const targetBtn = document.querySelector<HTMLElement>(
      defaultFold === 'kirigami' ? '.tool-btn[data-mode="kirigami"]' : `.tool-btn[data-type="${defaultFold}"]`
    );
    if (targetBtn) selectTool(targetBtn);
  }
  const activeBtn = document.querySelector<HTMLButtonElement>('.tool-btn.active');
  if (activeBtn?.disabled || activeBtn?.hidden) {
    const firstEnabled = document.querySelector<HTMLElement>('.tool-btn:not(:disabled):not([hidden])');
    if (firstEnabled) selectTool(firstEnabled);
  }

  if (hasUpgrade('gold-kintsugi')) spawnGoldSeals(getUpgradeValue('gold-kintsugi', 'goldTilesCount', 0));
  meshDirty = true;
  renderLevelBar();
  renderFoldsDock();
  updateUI();
}

// ============================================================
// MAIN LOOP
// ============================================================
const clock = new THREE.Clock();
const _evalPos = new THREE.Vector3();
const _evalQuat = new THREE.Quaternion();
const _aheadPos = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const dt = state.paused || state.gameOver ? 0 : rawDt * state.speedMult;
  const fxDt = state.paused ? 0 : rawDt; // FX freeze in Tactical Pause but finish behind the end screen

  updateBoardFlip(rawDt);

  // Smooth damped 360° orbit camera (always responsive even during Tactical Pause!)
  const damp = Math.min(1, rawDt * 11);
  orbit.azimuth += (orbit.targetAzimuth - orbit.azimuth) * damp;
  orbit.polar += (orbit.targetPolar - orbit.polar) * damp;
  orbit.zoom += (orbit.targetZoom - orbit.zoom) * damp;
  syncCamera();

  const deskFade = Math.max(
    0,
    Math.min(1, (DESK_FADE_TO_POLAR - orbit.polar) / (DESK_FADE_TO_POLAR - DESK_FADE_FROM_POLAR))
  );
  deskMat.opacity = deskFade;
  deskMesh.position.y = DESK_Y_FLOAT + (DESK_Y_REST - DESK_Y_FLOAT) * deskFade;
  deskMesh.visible = deskFade > 0.001;

  // Blink the tutorial step 3 guide so the player sees the exact spot to click.
  const showStep3Guide = tut.active && tut.step === 2;
  tutGuideGroup.visible = showStep3Guide;
  if (showStep3Guide) {
    const on = Math.floor(performance.now() / 400) % 2 === 0;
    tutGuideMat.opacity = on ? 1 : 0.12;
    tutGuideBackMat.opacity = on ? 0.7 : 0.08;
  }

  // Check Tutorial step 0 (camera rotated) and step 4 (underside view)
  if (tut.active) {
    if (
      tut.step === 0 &&
      (Math.abs(orbit.targetAzimuth - tut.startAzimuth) > 0.25 ||
        Math.abs(orbit.targetPolar - tut.startPolar) > 0.18)
    ) {
      advanceTutorial(0);
    }
    if (tut.step === 4 && boardFlip.target === 1 && boardFlip.t > 0.5) {
      advanceTutorial(4);
    }
  }

  // 1. Animate all custom folds (folds stay interactive even in Tactical Pause!)
  let foldsMoved = false;
  let cdChanged = false;
  if (state.globalStampCd > 0) state.globalStampCd = Math.max(0, state.globalStampCd - dt);
  for (const f of customFolds) {
    if (f.cooldown > 0) {
      f.cooldown = Math.max(0, f.cooldown - rawDt);
      if (f.cooldown === 0) cdChanged = true;
    }

    const target = f.active ? 1 : 0;
    if (Math.abs(target - f.progress) > 0.001) {
      if (f.type === 'flip') {
        // Linear time progression — foldEngine applies the tactile S-curve page-turn ease + arch
        const step = rawDt * 2.4;
        f.progress = target > f.progress ? Math.min(target, f.progress + step) : Math.max(target, f.progress - step);
      } else {
        f.progress += (target - f.progress) * Math.min(1, rawDt * 8.5);
        if (Math.abs(target - f.progress) < 0.002) f.progress = target;
      }
      foldsMoved = true;
    }

    // 180° Klapp-Stempel: crisp close -> stamp impact (Rorschach + squash + flip underside bugs up) -> brief hold -> auto-reopen!
    if (f.type === 'flip' && f.active && f.progress >= 0.92 && !f.stampFired) {
      f.stampFired = true;
      f.stampCd = 0.72; // hold pressed briefly for tactile stamp feel, then auto-reopen

      if (!state.paused) {
        // Rorschach Ink Mirror Transfer across the 180° crease!
        let mirroredInk = 0;
        const newBlotches = [];
        for (const b of inkBlotches) {
          if (b.isRorschach || b.stampedBy.has(f.id) || b.age > b.dur * 0.85) continue;
          const d = (b.x - f.px) * f.nx + (b.z - f.pz) * f.nz;
          if (Math.abs(d) <= (f.flapSpan || 4.0) + 0.5) {
            const mx = b.x - 2 * d * f.nx;
            const mz = b.z - 2 * d * f.nz;
            if (Math.abs(mx) <= 5.8 && Math.abs(mz) <= 5.8) {
              b.stampedBy.add(f.id);
              newBlotches.push({ mx, mz, side: b.side, ink: b.ink, tower: b.tower });
              mirroredInk++;
            }
          }
        }
        newBlotches.forEach((nb) => spawnInkBlotch(nb.mx, nb.mz, nb.side, true, nb.ink, nb.tower));
        if (mirroredInk > 0) {
          showToast(t('Rorschach-Abdruck! {n}× nasse Tinte an die Spiegelstelle gestempelt!', { n: mirroredInk }));
        }

        const span = f.flapSpan || 4.0;
        const hitCenter = new THREE.Vector3();
        evaluatePointThroughFolds(f.px - f.nx * Math.min(2.0, span * 0.5), 0.08, f.pz - f.nz * Math.min(2.0, span * 0.5), hitCenter);
        spawnShockRing(hitCenter, 0xd4ad5a, Math.min(3.6, span * 0.9));

        // Pull any underside bugs in the stamp zone onto the top side permanently!
        let flippedUp = 0;
        enemies.forEach((e) => {
          if (e.dead || e.side !== 'bottom') return;
          const flat = sampleRoadFlat(e.dist);
          const d = (flat.x - f.px) * f.nx + (flat.y - f.pz) * f.nz;
          if (Math.abs(d) <= span + 0.35) {
            e.side = 'top';
            flippedUp++;
          }
        });

        if (state.globalStampCd <= 0) {
          state.globalStampCd = 6.0;
          const stampDmg = state.relics.has('heavyCardstock') ? 65 : 30;
          const stampStun = state.relics.has('heavyCardstock') ? 1.6 : 0.85;
          let hits = 0;
          enemies.forEach((e) => {
            if (e.dead || e.isFlying) return;
            const flat = sampleRoadFlat(e.dist);
            const d = (flat.x - f.px) * f.nx + (flat.y - f.pz) * f.nz;
            if (d <= 0.25 && d >= -(span + 0.25)) {
              damageEnemy(e, stampDmg);
              e.stunTimer = Math.max(e.stunTimer, stampStun);
              hits++;
            }
          });
          if (hits > 0 || flippedUp > 0) {
            showToast(t('Stamp hit! {n} Beetles squashed', { n: hits + flippedUp }));
          }
        }
      }
    }

    // Auto-reopen after brief stamp press
    if (f.type === 'flip' && f.active && f.stampFired) {
      f.stampCd -= rawDt;
      if (f.stampCd <= 0) {
        f.active = false;
        playPaperFoldSound(false);
        cdChanged = true;
      }
    }
  }
  if (cdChanged) renderFoldsDock();

  // Animate any unfolding 1x1 / 2x1 / 3x1 paper tabs
  for (const tab of paperTabs) {
    if (tab.progress < 1) {
      tab.progress = Math.min(1, tab.progress + rawDt * 2.0);
      foldsMoved = true;
    }
  }

  if (foldsMoved || meshDirty) {
    updateFoldFrames();
    updatePaperGeometry();
    meshDirty = false;
  }

  // Update Start (Torii Gate) & Goal (Origami Lotus) landmarks to current level's road endpoints
  const startPt = currentLevel.roadPoints[0];
  const nextStartPt = currentLevel.roadPoints[1] || startPt;
  const endPt = currentLevel.roadPoints[currentLevel.roadPoints.length - 1];
  const startDirAngle = Math.atan2(nextStartPt.x - startPt.x, nextStartPt.y - startPt.y);

  evaluatePointThroughFolds(startPt.x, 0.02, startPt.y, _evalPos, _evalQuat);
  startMarker.position.copy(_evalPos);
  startMarker.quaternion.copy(_evalQuat);
  startMarker.rotateY(startDirAngle);

  evaluatePointThroughFolds(endPt.x, 0.02, endPt.y, _evalPos, _evalQuat);
  goalCore.position.copy(_evalPos);
  goalCore.quaternion.copy(_evalQuat);
  goalCore.rotateY(performance.now() * 0.00035);

  // Keep chewed holes & gold seals glued to the deformed paper
  for (const h of chewedHoles) {
    evaluatePointThroughFolds(h.x, 0.048, h.z, _evalPos, _evalQuat);
    h.mesh.position.copy(_evalPos);
    h.mesh.quaternion.copy(_evalQuat);
    h.mesh.rotateX(-Math.PI / 2);
  }
  for (const s of goldSealMeshes) {
    evaluatePointThroughFolds(s.x, 0.046, s.z, _evalPos, _evalQuat);
    s.mesh.position.copy(_evalPos);
    s.mesh.quaternion.copy(_evalQuat);
    s.mesh.rotateX(-Math.PI / 2);
  }
  for (const [, k] of kirigamiTiles) {
    evaluatePointThroughFolds(k.x, 0.02, k.z, _evalPos, _evalQuat);
    k.mesh.position.copy(_evalPos);
    k.mesh.quaternion.copy(_evalQuat);
  }
  for (let i = inkBlotches.length - 1; i >= 0; i--) {
    const b = inkBlotches[i];
    b.age += dt;
    if (b.age >= b.dur) {
      scene.remove(b.mesh);
      disposeObject3D(b.mesh);
      inkBlotches.splice(i, 1);
      continue;
    }
    const fade = b.age > b.dur * 0.7 ? 1 - (b.age - b.dur * 0.7) / (b.dur * 0.3) : 1;
    b.mainDisc.material.opacity = 0.76 * fade;
    b.goldCoreDisc.material.opacity = 0.82 * fade;
    const flatY = b.side === 'bottom' ? -0.03 : 0.068; // above the 0.065 road ribbon
    evaluatePointThroughFolds(b.x, flatY, b.z, _evalPos, _evalQuat);
    b.mesh.position.copy(_evalPos);
    b.mesh.quaternion.copy(_evalQuat);
  }

  // 2. Spawn enemies & Paper-Airplane Gliders
  if (state.waveActive && !state.gameOver) {
    const wave = currentLevel.waves[state.waveIndex];
    if (state.glidersRemaining > 0) {
      state.gliderTimer -= dt;
      if (state.gliderTimer <= 0) {
        spawnGlider(wave, (wave.gliderCount || 0) - state.glidersRemaining);
        state.glidersRemaining--;
        state.gliderTimer = 1.65;
      }
    }
    if (state.spawnRemaining > 0) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        const makeBoss =
          wave.boss &&
          !state.bossSpawned &&
          (wave.bossFirst ? state.spawnRemaining === wave.count : state.spawnRemaining === 1);
        if (makeBoss) state.bossSpawned = true;
        spawnEnemy(wave, makeBoss);
        state.spawnRemaining--;
        state.spawnTimer = wave.interval;
      }
    } else if (state.glidersRemaining <= 0 && enemies.length === 0) {
      state.waveActive = false;
      saveMastery();
      state.waveIndex++;
      state.gold += 55;
      // Auto-unfold Random Multi-Paper Wings on random sides in Free Play!
      if (currentLevel.hasUnfoldingWings) {
        if (state.waveIndex === 2 || state.waveIndex === 4 || state.waveIndex === 6) {
          unlockRandomPaperWing();
        }
      }
      if (state.waveIndex >= currentLevel.waves.length) {
        showEndScreen(true);
      } else {
        btnWave.disabled = false;
        btnWave.textContent = t('Welle {n} starten', { n: state.waveIndex + 1 });
        showToast(t('Welle geschafft! +55 Papier'));
        if (currentLevel.isRoguelike) showRelicDraft();
      }
      updateUI();
    }
  }

  // 3. Move enemies along folded road
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) {
      enemies.splice(i, 1);
      continue;
    }

    // PAPER-AIRPLANE GLIDER FLIGHT & 90°-WALL NOSE-CRASH INTERCEPTION!
    if (e.isGlider && e.isFlying) {
      if (e.stuckTimer > 0) {
        e.stuckTimer -= dt;
        if (e.stuckTimer <= 0) {
          // Drop from wall onto nearest road point!
          e.isFlying = false;
          let bestDist = 0;
          let bestD = Infinity;
          for (let s = 0; s <= totalRoadLength; s += 0.5) {
            const pt = sampleRoadFlat(s);
            const dd = Math.hypot(pt.x - e.worldPos.x, pt.y - e.worldPos.z);
            if (dd < bestD) {
              bestD = dd;
              bestDist = s;
            }
          }
          e.dist = bestDist;
          e.stunTimer = 0.9;
        }
        continue;
      }

      const toGoal = new THREE.Vector3().subVectors(e.glideGoal, e.glidePos);
      const rem = toGoal.length();
      if (rem < 0.45) {
        removeEnemyVisuals(e);
        enemies.splice(i, 1);
        state.lives = Math.max(0, state.lives - 1);
        updateUI();
        if (state.lives <= 0) showEndScreen(false);
        continue;
      }
      toGoal.normalize();
      e.glidePos.addScaledVector(toGoal, e.baseSpeed * dt);
      e.glidePos.y = 1.48 + Math.sin(performance.now() * 0.005 + e.id) * 0.1;
      e.worldPos.copy(e.glidePos);
      e.mesh.position.copy(e.glidePos);
      lookAtLocal(e.mesh, e.glidePos.clone().add(toGoal));
      e.mesh.rotation.z = Math.sin(performance.now() * 0.006 + e.id) * 0.14;

      // Check collision with any raised 90° Wall!
      for (const f of customFolds) {
        if (state.paused || f.type !== 'wall' || f.progress < 0.65) continue;
        const wA = new THREE.Vector3();
        const wB = new THREE.Vector3();
        evaluatePointThroughFolds(f.a.x, 0, f.a.y, wA);
        evaluatePointThroughFolds(f.b.x, 0, f.b.y, wB);
        const wallDist = pointToSegDist(e.glidePos.x, e.glidePos.z, new THREE.Vector2(wA.x, wA.z), new THREE.Vector2(wB.x, wB.z));
        if (wallDist < 0.72) {
          e.stuckTimer = 1.25;
          e.mesh.rotateX(0.38); // nose skewed into the paper wall!
          spawnConfetti(e.worldPos, 0xfaf6ec, 9);
          spawnShockRing(e.worldPos, 0xb85346, 1.3);
          playPaperFoldSound(true);
          damageEnemy(e, Math.round(e.maxHp * 0.72));
          showToast(t('Papierflieger steckt in der 90°-Wand!'));
          break;
        }
      }
      continue;
    }

    if (e.stunTimer > 0) {
      e.stunTimer -= dt;
      e.mesh.scale.y = 0.45;
      continue;
    } else {
      e.mesh.scale.y = 1.0;
    }

    // Chewer bug stops mid-road, bites a visible hole into the paper, and dives onto the underside!
    if (e.isChewer && !e.hasChewed && e.dist >= e.chewAtDist) {
      if (e.chewTimer <= 0) {
        e.chewTimer = 0.65;
        const holePt = sampleRoadFlat(e.dist);
        spawnChewedHole(holePt.x, holePt.y);
        spawnConfetti(e.worldPos, 0xf6f2e8, 7);
        playPaperFoldSound(false);
        showToast(t('Ein Papier-Beißer gräbt sich auf die Unterseite!'));
      } else {
        e.chewTimer -= dt;
        e.mesh.rotation.y += dt * 14;
        if (e.chewTimer <= 0) {
          e.hasChewed = true;
          e.isUnderside = true;
          // Swap mesh to crisp ivory-white underside beetle so it reads clearly on the terracotta bottom!
          scene.remove(e.mesh);
          disposeObject3D(e.mesh);
          const newMesh = createBeetleMesh(mats, e.isBoss, true, false);
          newMesh.position.copy(e.worldPos);
          scene.add(newMesh);
          e.mesh = newMesh;
          if (e.hp < e.maxHp) damageEnemy(e, 0);
        }
        continue;
      }
    }

    const flatNow = sampleRoadFlat(e.dist);
    let speedMult = 1.0;

    // Check Pleat slow, Flip slow & PaperCut Relic across ALL custom folds!
    for (const f of customFolds) {
      if (f.progress < 0.5) continue;
      const d = (flatNow.x - f.px) * f.nx + (flatNow.y - f.pz) * f.nz;
      if (f.type === 'pleat' && Math.abs(d) < 1.6) speedMult *= 0.5 * getUpgradeValue('falz-feder-knick', 'pleatSlowFactor', 1);
      if (f.type === 'flip' && d <= 0.2 && d >= -((f.flapSpan || 4.0) + 0.2)) speedMult *= 0.65;
      if (state.relics.has('paperCut') && Math.abs(d) < 0.55) {
        damageEnemy(e, 18 * dt);
      }
      if (hasUpgrade('falz-papierschnitt') && !e.isFlying && Math.abs(d) < 0.55) {
        e.bleedTimer = getUpgradeValue('falz-papierschnitt', 'creaseBleedDuration', 0);
      }
    }
    if (e.bleedTimer && e.bleedTimer > 0) {
      damageEnemy(e, getUpgradeValue('falz-papierschnitt', 'creaseBleedDps', 0) * dt);
      e.bleedTimer -= dt;
    }
    if (e.burnTimer && e.burnTimer > 0) {
      damageEnemy(e, (e.burnDps || 0) * dt);
      e.burnTimer -= dt;
    }

    if (e.slowTimer > 0) {
      speedMult *= e.slowMult;
      e.slowTimer -= dt;
    }

    // Wet ink puddles: each ink counts once per enemy, its strongest slow / vuln / gold bonus wins and damage adds up.
    let inkMask = 0;
    let inkSlow = 1;
    let inkDps = 0;
    let inkSource = null;
    e.inkVuln = 1;
    e.inkGold = 1;
    for (const b of inkBlotches) {
      const ink = INK_TYPES[b.ink];
      const bit = 1 << INK_KEYS.indexOf(b.ink);
      if (inkMask & bit) continue;
      if (!ink.bothSides && b.side !== e.currentSide) continue;
      if (Math.hypot(flatNow.x - b.x, flatNow.y - b.z) >= 1.35) continue;
      inkMask |= bit;
      inkSlow = Math.min(inkSlow, ink.slow, b.tower ? getUpgradeValue('tinte-indigo', 'puddleSlowFactor', 1) : 1);
      inkDps += ink.dps;
      inkSource ??= b.tower;
      e.inkVuln = Math.max(e.inkVuln, ink.vuln || 1);
      e.inkGold = Math.max(e.inkGold, ink.goldMult || 1);
    }
    speedMult *= inkSlow;
    if (inkDps > 0) damageEnemy(e, inkDps * dt, inkSource);

    // ORIGAMI SCORPION TITAN: Crushes unbraced single 90° Walls unless braced in an L-Corner!
    if (e.isScorpion && !e.dead && !state.paused) {
      for (const f of customFolds) {
        if (f.type !== 'wall' || !f.active || f.progress < 0.7) continue;
        const distToWall = pointToSegDist(flatNow.x, flatNow.y, f.a, f.b);
        if (distToWall < 2.15) {
          const isBraced = customFolds.some(
            (other) =>
              other !== f &&
              other.type === 'wall' &&
              other.active &&
              other.progress > 0.7 &&
              Math.abs(f.nx * other.nx + f.nz * other.nz) < 0.35
          );
          if (!isBraced) {
            f.active = false;
            f.cooldown = 4.5;
            playPaperFoldSound(true);
            spawnShockRing(e.worldPos, 0xb85346, 2.8);
            renderFoldsDock();
            showToast(t('Skorpion drückt Einzelwand flach! Baue 2 senkrechte Wände als L-Ecke!'));
          } else if (!e.repelledWalls?.has(f.id)) {
            if (!e.repelledWalls) e.repelledWalls = new Set();
            e.repelledWalls.add(f.id);
            e.stunTimer = 1.6;
            damageEnemy(e, 42);
            spawnShockRing(e.worldPos, 0xd9ad55, 2.4);
            showToast(t('Verriegelte L-Ecke hält dem Skorpion stand!'));
          }
        }
      }
    }

    // Uphill / downhill paper slope physics: climbing folded paper slows bugs (min 0.55×), sliding down speeds them up (max 1.35×)
    if (!e.isFlying && customFolds.length > 0) {
      const flatAhead = sampleRoadFlat(e.dist + 0.2);
      evaluatePointThroughFolds(flatNow.x, 0.02, flatNow.y, _evalPos);
      const yNow = _evalPos.y;
      evaluatePointThroughFolds(flatAhead.x, 0.02, flatAhead.y, _evalPos);
      const slope = (_evalPos.y - yNow) / 0.2;
      if (slope > 0.08) {
        speedMult *= Math.max(0.55, 1 - slope * 0.45);
      } else if (slope < -0.08) {
        speedMult *= Math.min(1.35, 1 + Math.abs(slope) * 0.35);
      }
    }

    e.lastSpeedMult = speedMult;
    e.dist += e.baseSpeed * speedMult * dt;
    if (e.dist >= totalRoadLength) {
      e.dead = true; // shots still in flight must not kill it again and pay out
      removeEnemyVisuals(e);
      enemies.splice(i, 1);
      state.lives = Math.max(0, state.lives - (e.isScorpion ? 4 : e.isBoss ? 3 : 1));
      updateUI();
      if (state.lives <= 0) showEndScreen(false);
      continue;
    }

    const posFlat = sampleRoadFlat(e.dist);
    const aheadFlat = sampleRoadFlat(e.dist + 0.15);
    const flatY = e.isUnderside ? -0.045 : 0.075; // stands on top of the 0.065 ribbon
    evaluatePointThroughFolds(posFlat.x, flatY, posFlat.y, e.worldPos, _evalQuat);
    evaluatePointThroughFolds(aheadFlat.x, flatY, aheadFlat.y, _aheadPos);

    // Determine live side (top vs bottom) via transformed paper normal!
    const sideNormal = new THREE.Vector3(0, e.isUnderside ? -1 : 1, 0).applyQuaternion(_evalQuat);
    // A vertical face (raised wall) is neither side, so the beetle keeps the face it walks on.
    e.currentSide = Math.abs(sideNormal.y) > 0.15 ? (sideNormal.y > 0 ? 'top' : 'bottom') : e.isUnderside ? 'bottom' : 'top';

    e.mesh.position.copy(e.worldPos);
    e.mesh.up.copy(sideNormal).transformDirection(scene.matrixWorld);
    lookAtLocal(e.mesh, _aheadPos);

    // Update top-side faint shadow ring for underside bugs while they are still hidden underneath
    if (e.ghostRing) {
      const stillHidden = e.currentSide === 'bottom';
      e.ghostRing.visible = stillHidden;
      if (stillHidden) {
        const gPos = new THREE.Vector3();
        evaluatePointThroughFolds(posFlat.x, 0.055, posFlat.y, gPos);
        e.ghostRing.position.copy(gPos);
      }
    }

    // Tactile stop-motion origami walk animation (hop + side-roll + yaw shimmy + micro-squash!)
    e.walkCycle += dt * e.baseSpeed * speedMult * 12;
    const bodyGroup = e.mesh.userData.bodyGroup;
    if (bodyGroup) {
      const step = Math.abs(Math.sin(e.walkCycle));
      const sway = Math.sin(e.walkCycle);
      bodyGroup.position.y = step * (e.isScorpion ? 0.065 : 0.095);
      bodyGroup.rotation.z = sway * (e.isScorpion ? 0.09 : 0.15);
      bodyGroup.rotation.y = sway * (e.isScorpion ? 0.05 : 0.09);
      bodyGroup.rotation.x = Math.cos(e.walkCycle * 2) * 0.06;
      const squash = (1 - step) * 0.035;
      bodyGroup.scale.set(1 + squash, 1 - squash, 1 + squash);
    }
    const legs = e.mesh.userData.legs;
    if (legs) {
      for (const l of legs) {
        l.pivot.rotation.y = Math.sin(e.walkCycle + l.phase) * 0.42;
        l.pivot.rotation.z = Math.max(0, Math.cos(e.walkCycle + l.phase)) * l.side * 0.25;
      }
    }
    const pincers = e.mesh.userData.pincers;
    if (pincers) {
      for (const pc of pincers) {
        pc.arm.rotation.y = Math.sin(e.walkCycle * 0.7) * pc.side * 0.24;
      }
    }
    if (e.mesh.userData.tailGroup) {
      e.mesh.userData.tailGroup.rotation.x = Math.sin(e.walkCycle * 0.6) * 0.12;
    }
  }

  // 4. Update towers on the folded sheet & fire
  towers.forEach((tw) => {
    const targetScale = 1 + (tw.level - 1) * 0.17;
    if (tw.pop < 1) {
      tw.pop = Math.min(1, tw.pop + rawDt * 6);
      const ease = 1 - Math.pow(1 - tw.pop, 3);
      tw.mesh.scale.setScalar(ease * targetScale);
    } else {
      tw.mesh.scale.setScalar(targetScale);
    }

    const tileKey = `${tw.col},${tw.row}`;
    const hasKirigami = kirigamiTiles.has(tileKey);
    const tBiome = getTileBiome(tw.col, tw.row);
    const onVellum = tBiome === 'vellum';
    const onGoldWing = tBiome === 'gold';

    if (onGoldWing && tw.mesh.userData.pagodaCrown) {
      tw.mesh.userData.pagodaCrown.visible = true;
    }

    // Smooth 90° tower rotation animation
    const targetFacingAngle = (tw.facingTurns ?? tw.facing ?? 0) * (Math.PI / 2);
    if (tw.facingAngle === undefined) tw.facingAngle = targetFacingAngle;
    tw.facingAngle += (targetFacingAngle - tw.facingAngle) * Math.min(1, rawDt * 14);

    evaluatePointThroughFolds(tw.x, hasKirigami ? 1.18 : 0.03, tw.z, tw.worldPos, _evalQuat);
    tw.mesh.position.copy(tw.worldPos);
    tw.mesh.quaternion.copy(_evalQuat);
    tw.mesh.rotateY(tw.facingAngle);

    // Determine tower's live side ('top' vs 'bottom') — a 180°-flipped tower can shoot underside bugs!
    const towerUp = new THREE.Vector3(0, 1, 0).applyQuaternion(_evalQuat);
    tw.currentSide = towerUp.y >= -0.15 ? 'top' : 'bottom';

    // Check if lifted by ANY active 90° Wall fold OR standing on a Kirigami 1x1 Pop-Up Pedestal!
    let wallBoost = hasKirigami;
    let wallDir = new THREE.Vector3(1, 0, 0);
    for (const f of customFolds) {
      if (f.progress < 0.7) continue;
      const d = (tw.x - f.px) * f.nx + (tw.z - f.pz) * f.nz;
      if (f.type === 'wall' && d > 0) {
        wallBoost = true;
        wallDir.set(-f.nx, 0, -f.nz);
      }
    }

    tw.wallBoost = wallBoost;
    tw.mesh.visible = true;

    // The snapper hangs on its hinge, so it stays awake while its fold is merely closing.
    const siteOk = towerSiteOk(tw.def, tw.x, tw.z, tw.def.snap ? 0 : 0.7);
    if (!siteOk && tw.dormant === false) showToast(t('{name} dormant: wrong ground', { name: t(tw.def.name) }));
    tw.dormant = !siteOk;

    if (tw.def.snap) {
      const carrier = carrierFold(tw.x, tw.z, tw.def.onFold!, 0);
      const open = !!carrier && carrier.progress >= 0.5;
      if (tw.snapFold !== carrier) {
        tw.snapFold = carrier;
        tw.snapOpen = carrier ? open : undefined;
      } else if (carrier && open !== tw.snapOpen && !state.paused) {
        tw.snapOpen = open;
        snapBurst(tw);
      }
    }

    // Never fire towers while game is in Tactical Pause or after the game ended!
    if (state.paused || state.gameOver) return;
    if (tw.def.snap || tw.dormant) return;

    tw.cooldown -= dt;
    if (tw.cooldown > 0 || enemies.length === 0) return;

    const wallRangeUpgrade = wallBoost ? getUpgradeValue('falz-scharfe-kante', 'wallRangeMult', 1) : 1;
    const effRange = tw.def.range * (wallBoost ? (hasKirigami ? 1.55 : 1.75) : 1.0) * wallRangeUpgrade * masteryRangeMult(tw.type);
    const towerFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(tw.mesh.quaternion).normalize();
    const coneHalfDeg = 56 + getUpgradeValue('gold-fokus-meister', 'frontFocusAngleBonusDeg', 0);
    const coneDotMin = Math.cos((coneHalfDeg * Math.PI) / 180);
    const toEnemy = new THREE.Vector3();
    let best = null;
    let bestInCone = false;
    for (const e of enemies) {
      if (e.dead) continue;
      // Unboosted ground towers (Mortars, Ink Brushes, Ridge Wardens) cannot hit airborne Gliders!
      if (e.isFlying && !wallBoost && tw.def.groundOnly) continue;
      // Same-side combat rule (Tracing-Vellum towers shoot right through the translucent sheet!)
      if (!onVellum && e.currentSide !== tw.currentSide) continue;
      const distToE = tw.worldPos.distanceTo(e.worldPos);
      if (distToE > effRange * 1.2) continue;
      toEnemy.subVectors(e.worldPos, tw.worldPos).normalize();
      const inCone = toEnemy.dot(towerFwd) >= coneDotMin; // Front-Focus cone!
      if (!inCone && distToE > effRange) continue;
      // Prioritize enemies in the Front-Focus cone, then furthest along the road
      if (
        !best ||
        (inCone && !bestInCone) ||
        (inCone === bestInCone && e.dist > best.dist)
      ) {
        best = e;
        bestInCone = inCone;
      }
    }

    if (best) {
      if ((!wallBoost || hasKirigami) && tw.mesh.userData.head) {
        const dx = best.worldPos.x - tw.worldPos.x;
        const dz = best.worldPos.z - tw.worldPos.z;
        tw.mesh.userData.head.rotation.y = Math.atan2(dx, dz) - (tw.facingAngle || 0);
      }
      const { lvlMult, sealMult } = towerDamageMults(tw, tileKey, onGoldWing);
      const frontMult = bestInCone ? getUpgradeValue('gold-fokus-meister', 'frontFocusDmgMult', 1.35) : 1.0;
      const hasNeighbor =
        hasUpgrade('gold-meister-falter') &&
        towers.some((o) => o !== tw && Math.abs(o.col - tw.col) <= 1 && Math.abs(o.row - tw.row) <= 1);
      const neighborMult = hasNeighbor ? getUpgradeValue('gold-meister-falter', 'adjacentFireRateMult', 1.2) : 1;
      const onFlip = customFolds.some((f) => f.type === 'flip' && f.progress >= 0.5 && inFoldRegion(f, tw.x, tw.z));
      const flipMult = onFlip ? getUpgradeValue('falz-origami-spiegel', 'flipDmgMult', 1) : 1;
      const typeDmgMult = getTowerTypeDmgMult(tw.type);
      const typeRateMult = getTowerTypeRateMult(tw.type);
      const rateMult = (1 + (tw.level - 1) * 0.15) * (onGoldWing ? 1.45 : 1) * neighborMult * typeRateMult;
      if (tw.type === 'prism') {
        const dmg = Math.round(tw.def.damage * lvlMult * typeDmgMult * sealMult * frontMult * flipMult * (wallBoost ? 1.38 : 1));
        firePrismLaser(tw, best, dmg);
      } else {
        const origDmg = tw.def.damage;
        const origSplash = tw.def.splash;
        const inkSplashUpgrade = tw.type === 'ink' ? getUpgradeValue('tinte-zinnober', 'inkSplashMult', 1) : 1;
        tw.def = {
          ...tw.def,
          damage: Math.round(origDmg * lvlMult * typeDmgMult * sealMult * frontMult * flipMult),
          splash: (bestInCone && tw.type === 'ink' ? origSplash * 1.25 : origSplash) * inkSplashUpgrade,
        };
        fireProjectile(tw, best, wallBoost, wallDir);
        tw.def = TOWER_DEFS[tw.type];
      }
      tw.cooldown = 1 / (tw.def.fireRate * rateMult);
    }
  });

  // 5. Update projectiles
  for (let i = projectiles.length - 1; i >= 0; i--) {
    if (state.paused || state.gameOver) break;
    const p = projectiles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      p.mesh.material.dispose();
      projectiles.splice(i, 1);
      continue;
    }

    if (p.pierce) {
      p.pos.addScaledVector(p.dir, p.speed * dt);
      // Once the diving mortar orb reaches paper height, skim straight along the paper!
      if (p.pos.y <= 0.24 && p.dir.y < 0) {
        p.pos.y = 0.24;
        p.dir.copy(p.flatDir);
      }
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.z -= dt * 10;
      for (const e of enemies) {
        if (e.dead || p.hitIds.has(e.id)) continue;
        if (p.side && e.currentSide !== p.side) continue;
        const xzDist = Math.hypot(p.pos.x - e.worldPos.x, p.pos.z - e.worldPos.z);
        const yDist = Math.abs(p.pos.y - e.worldPos.y);
        if (xzDist < 1.05 && yDist < 1.3) {
          p.hitIds.add(e.id);
          damageEnemy(e, p.damage, p.tower);
          spawnShockRing(e.worldPos, 0xc99649, 0.85);        }
      }
    } else {
      if (!p.target || p.target.dead) {
        scene.remove(p.mesh);
        p.mesh.material.dispose();
        projectiles.splice(i, 1);
        continue;
      }
      const toTarget = new THREE.Vector3().subVectors(p.target.worldPos, p.pos);
      if (toTarget.length() < 0.38) {
        if (p.isInk && !p.target.isFlying) {
          const flatPt = sampleRoadFlat(p.target.dist);
          spawnInkBlotch(flatPt.x, flatPt.y, p.target.currentSide, false, p.tower?.ink || 'indigo', p.tower);
        }
        if (p.splash > 0) {
          spawnShockRing(p.target.worldPos, p.color, p.splash);
          for (const e of enemies) {
            if (!e.dead && (!p.side || e.currentSide === p.side) && e.worldPos.distanceTo(p.target.worldPos) <= p.splash) {
              damageEnemy(e, p.damage, p.tower);
              if (p.isInk) applyInkCardEffects(e);
            }
          }
        } else {
          damageEnemy(p.target, p.damage, p.tower);
          if (p.slow && !p.target.dead) {
            p.target.slowMult = p.slow.mult;
            p.target.slowTimer = p.slow.time;
          }
          if (p.isInk) applyInkCardEffects(p.target);
        }
        if (p.isInk && hasUpgrade('tinte-tuerkis')) chainInkHit(p);
        scene.remove(p.mesh);
        p.mesh.material.dispose();
        projectiles.splice(i, 1);
      } else {
        toTarget.normalize();
        p.pos.addScaledVector(toTarget, p.speed * dt);
        p.mesh.position.copy(p.pos);
        lookAtLocal(p.mesh, p.target.worldPos);
        p.mesh.rotateX(Math.PI / 2);
      }
    }
  }

  // 6. Shockwave FX rings, Laser Beams & Origami Confetti (dispose per-instance materials cleanly)
  for (let i = fxRings.length - 1; i >= 0; i--) {
    const r = fxRings[i];
    r.age += fxDt;
    const t = r.age / r.dur;
    if (t >= 1) {
      scene.remove(r.mesh);
      r.mesh.material.dispose();
      fxRings.splice(i, 1);
    } else {
      r.mesh.scale.setScalar(1 + t * r.maxRadius * 3.5);
      r.mesh.material.opacity = 0.72 * (1 - t);
    }
  }

  for (let i = laserBeams.length - 1; i >= 0; i--) {
    const b = laserBeams[i];
    b.age += fxDt;
    const t = b.age / b.dur;
    if (t >= 1) {
      scene.remove(b.mesh);
      b.mesh.material.dispose();
      laserBeams.splice(i, 1);
    } else {
      b.mesh.material.opacity = 0.92 * (1 - t);
    }
  }

  for (let i = confetti.length - 1; i >= 0; i--) {
    const c = confetti[i];
    c.age += fxDt;
    if (c.age >= c.dur) {
      scene.remove(c.mesh);
      c.mesh.material.dispose();
      confetti.splice(i, 1);
    } else {
      c.vel.y -= 9.5 * fxDt;
      c.mesh.position.addScaledVector(c.vel, fxDt);
      c.mesh.rotation.x += c.rot.x * fxDt;
      c.mesh.rotation.y += c.rot.y * fxDt;
      c.mesh.rotation.z += c.rot.z * fxDt;
      const s = 1 - c.age / c.dur;
      c.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  if (panelTower) updateTowerPanel();
  if (infoEnemy && !infoEnemy.dead && (hoverRefreshTimer -= rawDt) <= 0) {
    hoverRefreshTimer = 0.2;
    showEnemyHoverInfo(infoEnemy);
  }

  renderer.render(stage, camera);
}
let hoverRefreshTimer = 0;

window.addEventListener('resize', () => {
  const asp = window.innerWidth / window.innerHeight;
  camera.left = (-frustumSize * asp) / 2;
  camera.right = (frustumSize * asp) / 2;
  camera.top = frustumSize / 2;
  camera.bottom = -frustumSize / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Die Sammlung hält das Spiel über state.paused an (nicht über dt = 0), damit Falten, Stempel und Projektile mit stoppen.
let collectionWasPaused = false;
const collection = createCollection({
  towerDefs: TOWER_DEFS, foldDefs: FOLD_TOOL_DEFS, kirigamiDef: KIRIGAMI_DEF,
  meshFactories: TOWER_MESH_FACTORIES, mats,
  onOpen: () => { collectionWasPaused = state.paused; state.paused = true; },
  onClose: () => {
    state.paused = collectionWasPaused;
    if (menu.isOpen()) menu.open(); // re-applies the menu's inert state that collection.close() cleared
  },
});

// Board skin from the shop's paper shelf: swaps the photographed paper under the road and grid of the top side.
let paperToken = 0;
function applyBoardPaper(item: ShopItem) {
  const token = ++paperToken;
  const rebuild = (image: HTMLImageElement | null) => {
    if (token !== paperToken) return; // a later pick won the race
    setBoardPaperImage(image);
    if (boardTopTex) boardTopTex.dispose();
    boardTopTex = createBoardTopTexture(currentLevel.roadPoints, BOARD_SIZE);
    paperTopMat.map = boardTopTex;
    paperTopMat.needsUpdate = true;
  };
  if (item.id === 'paper-washi') return rebuild(null);
  const img = new Image();
  img.onload = () => rebuild(img);
  img.src = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}textures/${item.texture}`;
}

let shopFromMenu = false;
const shop = createShop({
  isSolved: (id) => solvedLevels.has(id),
  levelLabel: (id) => t(LEVELS.find((l) => l.id === id)?.short ?? id),
  onBuy: (item) => {
    showToast(t('{name} bought!', { name: t(item.name) }));
    panelKey = '';
  },
  onEquip: (item) => {
    applyBoardPaper(item);
    showToast(t('{name} equipped!', { name: t(item.name) }));
  },
  onClose: () => {
    if (menu.isOpen()) menu.open(); // re-applies the menu's inert state that shop.close() cleared
  },
});
applyBoardPaper(activePaper());

let menuWasPaused = false;
const menu = createMenu({
  levels: LEVELS,
  isSolved: (id) => solvedLevels.has(id),
  hasProgress: () => solvedLevels.size > 0,
  onPlay: () => {
    if (!readStored('crease_tut_done')) return startTutorial();
    const next = LEVELS.findIndex((l) => !solvedLevels.has(l.id));
    selectLevel(next === -1 ? currentLevelIndex : next);
  },
  onNewGame: () => {
    solvedLevels.clear();
    saveProgress();
    resetShop();
    resetRunUpgrades();
    resetMastery();
    applyBoardPaper(activePaper());
    renderLevelBar();
    selectLevel(0);
  },
  onLevel: selectLevel,
  onTutorial: startTutorial,
  onCollection: () => collection.open(),
  onShop: () => {
    shopFromMenu = true;
    shop.open({ subtitle: t('Hauptmenü'), buttons: [{ label: t('Zurück'), primary: true, onClick: () => {} }] });
  },
  isMuted,
  onToggleMute: handleToggleMute,
  onSpeedChange: (mult) => { if (state.speedMult !== mult) toggleSpeed(); },
  onResetProgress: () => {
    solvedLevels.clear();
    saveProgress();
    resetShop();
    resetRunUpgrades();
    resetMastery();
    applyBoardPaper(activePaper());
    writeStored('crease_tut_done', ''); // readStored('') is falsy, so the tutorial counts as not done
    renderLevelBar();
  },
  onOpen: () => { menuWasPaused = state.paused; state.paused = true; closeTowerPanel(); hideHoverInfo(); },
  onClose: () => { state.paused = menuWasPaused; },
});

if (readStored('crease_speed') === '2') toggleSpeed();
loadLevel(0);
// DEV_MODE and the puzzle search (scripts/search_puzzles.ts) skip the menu; its pause would freeze the search.
if (!DEV_MODE && !window.__skipMenu) menu.open();
animate();
