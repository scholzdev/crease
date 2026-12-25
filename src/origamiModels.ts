import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createInkBrushVariant } from './inkBrushVariants.ts';
import type { InkColor } from './inkBrushVariants.ts';

// The shared paper materials of createPaperMaterials (paperMaterials.ts), as the model builders use them.
export type PaperMats = Record<
  'whitePaper' | 'creamPaper' | 'terracotta' | 'slateBlue' | 'ochre' | 'ochreDark' | 'beetleCharcoal' | 'beetleHighlight' | 'inkDark' | 'goldFoil' | 'vellum',
  THREE.MeshStandardMaterial
> & { creaseLine: THREE.LineBasicMaterial; contactShadow: THREE.MeshBasicMaterial };
export type EnemyLeg = { pivot: THREE.Group; side: number; phase: number };

const SHARED_SHADOW_GEO = new THREE.CircleGeometry(1, 20);
SHARED_SHADOW_GEO.rotateX(-Math.PI / 2);
SHARED_SHADOW_GEO.userData.shared = true;

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // models are meshopt-compressed (gltf-transform)
const glbCache = new Map<string, Promise<THREE.Group | null>>();
const MODEL_ROOT = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}models/`;
const TOWER_MODEL_BASE = `${MODEL_ROOT}towers/`;
const ENEMY_MODEL_BASE = `${MODEL_ROOT}enemies/`;
const LANDMARK_MODEL_BASE = `${MODEL_ROOT}landmarks/`;

function loadGlbByUrl(cacheKey: string, url: string): Promise<THREE.Group | null> {
  const cached = glbCache.get(cacheKey);
  if (cached) return cached;
  const promise = new Promise<THREE.Group | null>((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const root = gltf.scene || new THREE.Group();
        root.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.geometry) child.geometry.userData.shared = true;
          }
        });
        resolve(root);
      },
      undefined,
      () => {
        glbCache.delete(cacheKey); // a failed download may succeed on the next request
        resolve(null);
      }
    );
  });
  glbCache.set(cacheKey, promise);
  return promise;
}

function loadTowerGlbTemplate(name: string) {
  return loadGlbByUrl(`tower:${name}`, `${TOWER_MODEL_BASE}${name}.glb`);
}

function loadEnemyGlbTemplate(name: string) {
  return loadGlbByUrl(`enemy:${name}`, `${ENEMY_MODEL_BASE}${name}.glb`);
}

function loadLandmarkGlbTemplate(name: string) {
  return loadGlbByUrl(`landmark:${name}`, `${LANDMARK_MODEL_BASE}${name}.glb`);
}

// Preload the 6 tower GLBs the game uses (the ink brush loads its parts itself, the watchtower is folded in code) + 5 enemy GLBs + 2 landmark GLBs on startup
['crane', 'mortar', 'prism', 'ridge', 'snapper', 'stapler'].forEach(
  (n) => loadTowerGlbTemplate(n)
);
['beetle_standard', 'beetle_underside', 'beetle_chewer', 'glider', 'scorpion_boss'].forEach(
  (n) => loadEnemyGlbTemplate(n)
);
['start_torii', 'goal_lotus'].forEach((n) => loadLandmarkGlbTemplate(n));

/**
 * Upgrades each GLB sub-material to a cohesive MeshPhysicalMaterial matching
 * Crease's 360° warm studio softbox lighting (tactile cotton sheen for Washi
 * paper, gleaming Kinpaku gold leaf, brushed steel, glowing prism crystal, wet ink).
 */
function enhanceOrigamiGlbMaterial(srcMat: THREE.Material | undefined, nodeName = '') {
  const src = srcMat as THREE.MeshStandardMaterial | undefined; // GLB materials are standard materials
  const matName = src?.name || '';
  const tag = `${nodeName} ${matName}`;
  const m = new THREE.MeshPhysicalMaterial({
    color: src?.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src?.map || null,
    normalMap: src?.normalMap || null,
    normalScale: src?.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
    roughness: src?.roughness ?? 0.85,
    metalness: src?.metalness ?? 0.0,
    side: src?.side ?? THREE.FrontSide,
  });

  if (/ferrule|aurum|gold|foil/i.test(tag)) {
    // Gleaming Japanese gold-leaf (Kinpaku)
    m.color.setHex(0xf2c95e);
    m.metalness = 0.76;
    m.roughness = 0.28;
    m.normalScale.set(1.15, 1.15);
    m.clearcoat = 0.35;
    m.clearcoatRoughness = 0.22;
    m.emissive.setHex(0x3b2605);
    m.emissiveIntensity = 0.16;
    m.envMapIntensity = 1.65;
  } else if (/steel/i.test(tag)) {
    // Crisp metallic silver staple steel
    m.metalness = 0.85;
    m.roughness = 0.24;
    m.clearcoat = 0.3;
    m.envMapIntensity = 1.55;
  } else if (/azure/i.test(tag)) {
    // Glowing translucent-look teal origami prism crystal
    m.roughness = 0.24;
    m.metalness = 0.18;
    m.clearcoat = 0.65;
    m.clearcoatRoughness = 0.12;
    m.emissive.setHex(0x165e73);
    m.emissiveIntensity = 0.42;
    m.envMapIntensity = 1.45;
  } else if (/liquid\s*ink|ripples/i.test(tag)) {
    // Glossy wet liquid sumi-e ink
    m.color.setHex(0x0d1329);
    m.roughness = 0.08;
    m.metalness = 0.18;
    m.clearcoat = 1.0;
    m.clearcoatRoughness = 0.04;
    m.envMapIntensity = 1.6;
  } else if (/brush|tip/i.test(tag) && /indigo|ink/i.test(tag)) {
    // Midnight-indigo folded brush tip
    m.roughness = 0.72;
    m.metalness = 0.12;
    m.normalScale.set(1.1, 1.1);
    m.sheen = 0.25;
    m.sheenRoughness = 0.75;
    m.sheenColor.setHex(0x3a4a78);
    m.envMapIntensity = 0.9;
  } else {
    // Tactile handmade Washi cotton paper with soft grazing sheen
    m.roughness = Math.max(m.roughness, 0.86);
    m.metalness = Math.min(m.metalness, 0.06);
    m.normalScale.set(1.3, 1.3);
    m.sheen = 0.1;
    m.sheenRoughness = 0.82;
    m.sheenColor.setHex(0xfff9ee);
    m.envMapIntensity = 0.65;
  }
  for (const tex of [m.map, m.normalMap]) if (tex) tex.anisotropy = 16;
  m.needsUpdate = true;
  return m;
}

/**
 * Attaches a normalized tower GLB from public/models/towers/<name>.glb onto a
 * finished procedural tower group, hiding the procedural fallback once ready.
 */
// model: a GLB name under public/models/towers/, or a promise of a ready object used as is (own materials, no clone).
type GlbFitOptions = {
  targetFootprint?: number;
  targetHeight?: number | null;
  groundFilter?: RegExp | null;
  rotating?: boolean;
  yOffset?: number;
  rotY?: number;
};

function upgradeTowerWithGlb(group: THREE.Group, model: string | Promise<THREE.Object3D | null>, opts: GlbFitOptions = {}) {
  const {
    targetFootprint = 1.38,
    targetHeight = null,
    groundFilter = null,
    rotating = true,
    yOffset = -0.005,
  } = opts;
  const asIs = typeof model !== 'string';

  const fallbackChildren = group.children.filter((c) => !c.userData?.isContactShadow);
  const glbMount = new THREE.Group();
  group.add(glbMount);

  (asIs ? model : loadTowerGlbTemplate(model)).then((template) => {
    if (!template) return;
    const clone = asIs ? template : template.clone(true);
    if (!asIs) clone.traverse((child) => {
      if (/plinth/i.test(child.name || '')) {
        child.visible = false;
      }
      if (child instanceof THREE.Mesh && child.material) {
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        child.material = enhanceOrigamiGlbMaterial(src, child.name);
      }
    });

    const box = new THREE.Box3();
    const groundBox = new THREE.Box3();
    clone.updateMatrixWorld(true); // quantized GLBs carry their scale on parent nodes; expandByObject only refreshes the child itself
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh && child.visible) {
        box.expandByObject(child);
        if (groundFilter && groundFilter.test(child.name || '')) {
          groundBox.expandByObject(child);
        }
      }
    });
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxXZ = Math.max(size.x, size.z, 0.001);
    const scale = targetHeight
      ? targetHeight / Math.max(size.y, 0.001)
      : targetFootprint / maxXZ;
    const groundY = !groundBox.isEmpty() ? groundBox.min.y : box.min.y;

    clone.scale.setScalar(scale);
    clone.position.set(
      -center.x * scale,
      -groundY * scale + yOffset,
      -center.z * scale
    );
    glbMount.add(clone);

    if (rotating) {
      group.userData.head = glbMount;
    }
    for (const fc of fallbackChildren) fc.visible = false;
  });

  return group;
}

/**
 * Attaches a normalized enemy GLB from public/models/enemies/<name>.glb onto
 * an enemy's bodyGroup (keeping HP bars, contact shadow, and walk bobbing intact).
 */
function upgradeEnemyWithGlb(group: THREE.Group, bodyContainer: THREE.Object3D, modelName: string, opts: GlbFitOptions = {}) {
  const { targetFootprint = 1.35, yOffset = 0.0, rotY = 0.0 } = opts;
  const fallbackChildren = [...bodyContainer.children];

  loadEnemyGlbTemplate(modelName).then((template) => {
    if (!template) return;
    const clone = template.clone(true);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        child.material = enhanceOrigamiGlbMaterial(src, child.name);
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxXZ = Math.max(size.x, size.z, 0.001);
    const scale = targetFootprint / maxXZ;

    const wrapper = new THREE.Group();
    clone.scale.setScalar(scale);
    clone.position.set(
      -center.x * scale,
      -box.min.y * scale + yOffset,
      -center.z * scale
    );
    wrapper.rotation.y = rotY;
    wrapper.add(clone);

    bodyContainer.add(wrapper);
    for (const fc of fallbackChildren) fc.visible = false;
  });

  return group;
}

function enableShadows(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return obj;
}

/**
 * Adds crisp origami fold-crease edge lines to all meshes in a group and
 * a soft grounded contact shadow disc underneath.
 */
function finishOrigamiTower(group: THREE.Group, mats: PaperMats, shadowRadius = 0.8) {
  enableShadows(group);
  if (mats.creaseLine) {
    const meshes: THREE.Mesh[] = [];
    group.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.noCrease) {
        meshes.push(child);
      }
    });
    for (const m of meshes) {
      const edges = new THREE.EdgesGeometry(m.geometry, 24);
      const line = new THREE.LineSegments(edges, mats.creaseLine);
      line.renderOrder = 1;
      m.add(line);
    }
  }
  if (mats.contactShadow && shadowRadius > 0) {
    const shadow = new THREE.Mesh(SHARED_SHADOW_GEO, mats.contactShadow);
    shadow.scale.set(shadowRadius, 1, shadowRadius);
    shadow.position.y = 0.014;
    shadow.castShadow = false;
    shadow.receiveShadow = false;
    shadow.userData.noCrease = true;
    shadow.userData.isContactShadow = true;
    group.add(shadow);
  }
  return group;
}

/**
 * Helper to create a flared origami pagoda eave tier with upturned corners & gold trim.
 */
function createPagodaEave(width: number, height: number, mats: PaperMats, withGoldTrim = true) {
  const tier = new THREE.Group();
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(width * 0.78, height, 4),
    mats.whitePaper
  );
  roof.rotation.y = Math.PI / 4;
  roof.position.y = height * 0.5;
  tier.add(roof);

  // 4 upturned origami corner eave tips + subtle gold-foil trim
  const tipGeo = new THREE.ConeGeometry(width * 0.14, width * 0.28, 3);
  const goldMat = mats.goldFoil || mats.ochre;
  for (let k = 0; k < 4; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI / 4 + (k * Math.PI) / 2;
    const tip = new THREE.Mesh(tipGeo, mats.whitePaper);
    tip.scale.set(1.0, 1.0, 0.32);
    tip.position.set(0, 0.08, width * 0.62);
    tip.rotation.x = 0.95;
    pivot.add(tip);

    if (withGoldTrim) {
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.72, 0.025, 0.03),
        goldMat
      );
      trim.position.set(0, 0.02, width * 0.44);
      trim.rotation.y = Math.PI / 4;
      pivot.add(trim);
    }
    tier.add(pivot);
  }
  return tier;
}

/**
 * 1. White Stepped Origami Pagoda Watchtower — matches watchtower.jpg concept art!
 */
export function createWatchtowerMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Tier 1: Base walls + recessed cream inner core + corner pillars + flared eave
  const core1 = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.34, 0.96), mats.creamPaper);
  core1.position.y = 0.17;
  group.add(core1);

  const pillar1Geo = new THREE.BoxGeometry(0.14, 0.38, 0.14);
  for (const [px, pz] of [[-0.46, -0.46], [0.46, -0.46], [-0.46, 0.46], [0.46, 0.46]]) {
    const p = new THREE.Mesh(pillar1Geo, mats.whitePaper);
    p.position.set(px, 0.19, pz);
    group.add(p);
  }
  const eave1 = createPagodaEave(1.36, 0.28, mats, true);
  eave1.position.y = 0.34;
  group.add(eave1);

  // Tier 2: Mid pagoda story + flared eave
  const core2 = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.28, 0.70), mats.creamPaper);
  core2.position.y = 0.62;
  group.add(core2);

  const pillar2Geo = new THREE.BoxGeometry(0.11, 0.30, 0.11);
  for (const [px, pz] of [[-0.34, -0.34], [0.34, -0.34], [-0.34, 0.34], [0.34, 0.34]]) {
    const p = new THREE.Mesh(pillar2Geo, mats.whitePaper);
    p.position.set(px, 0.63, pz);
    group.add(p);
  }
  const eave2 = createPagodaEave(1.06, 0.25, mats, true);
  eave2.position.y = 0.76;
  group.add(eave2);

  // Tier 3 (Head): Upper lantern + pyramidal folded roof + finial spire
  const head = new THREE.Group();
  head.position.y = 0.98;

  const core3 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.46), mats.creamPaper);
  core3.position.y = 0.11;
  head.add(core3);

  const eave3 = createPagodaEave(0.84, 0.42, mats, true);
  eave3.position.y = 0.20;
  head.add(eave3);

  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), mats.whitePaper);
  finial.scale.set(0.75, 1.5, 0.75);
  finial.position.y = 0.66;
  head.add(finial);

  // Hidden Gold-Leaf Pagoda Crown (revealed when upgraded to Lv 3 or placed on Gold-Foil!)
  const pagodaCrown = new THREE.Group();
  const crownTier = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.30, 4), mats.goldFoil || mats.ochre);
  crownTier.rotation.y = Math.PI / 4;
  crownTier.position.y = 0.62;
  pagodaCrown.add(crownTier);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 4), mats.goldFoil || mats.ochre);
  spire.rotation.y = Math.PI / 4;
  spire.position.y = 0.88;
  pagodaCrown.add(spire);
  pagodaCrown.visible = false;
  head.add(pagodaCrown);

  group.add(head);
  group.userData.head = head;
  group.userData.pagodaCrown = pagodaCrown;
  group.userData.muzzleY = 1.18;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.92), 'watchtower', {
    targetFootprint: 1.48,
    rotating: false,
  });
}

/**
 * 2. Slate-Blue Origami Crane Sniper — stepped origami pedestal + pleated wings + cream beak!
 */
export function createCraneMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Stepped origami base pedestal (matches crane.jpg!)
  const ped1 = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.68, 0.16, 4), mats.slateBlue);
  ped1.rotation.y = Math.PI / 4;
  ped1.position.y = 0.08;
  group.add(ped1);

  const ped2 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.50, 0.18, 4), mats.slateBlue);
  ped2.rotation.y = Math.PI / 4;
  ped2.position.y = 0.25;
  group.add(ped2);

  const pedPeak = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.34, 4), mats.slateBlue);
  pedPeak.rotation.y = Math.PI / 4;
  pedPeak.position.y = 0.48;
  group.add(pedPeak);

  // Rotating crane sculpture
  const head = new THREE.Group();
  head.position.y = 0.64;

  // Faceted diamond torso + subtle cream chest inner fold
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), mats.slateBlue);
  body.scale.set(0.78, 0.72, 1.28);
  head.add(body);

  const innerChest = new THREE.Mesh(new THREE.OctahedronGeometry(0.20, 0), mats.creamPaper);
  innerChest.scale.set(0.85, 0.55, 0.85);
  innerChest.position.set(0, 0.06, 0.04);
  head.add(innerChest);

  // Multi-faceted pleated origami wings (3 hinged triangular pleats per wing!)
  const makeTri = (pts: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    g.computeVertexNormals();
    return g;
  };
  const w1Geo = makeTri([0, 0.02, -0.24, 0.46, 0.28, -0.06, 0.16, 0.04, 0.30]);
  const w2Geo = makeTri([0.46, 0.28, -0.06, 0.94, 0.68, -0.18, 0.16, 0.04, 0.30]);
  const w3Geo = makeTri([0.46, 0.28, -0.06, 0.76, 0.44, -0.34, 0.0, 0.02, -0.24]);

  const wingMat = mats.slateBlue.clone();
  delete wingMat.userData.shared; // the copy belongs to this piece
  wingMat.side = THREE.DoubleSide;

  for (const side of [1, -1]) {
    for (const geo of [w1Geo, w2Geo, w3Geo]) {
      const m = new THREE.Mesh(geo, wingMat);
      m.scale.x = side;
      head.add(m);
    }
  }

  // Slender folded neck + sharp angled head & cream-lined sniper beak pointing +Z
  const neck = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.62, 3), mats.slateBlue);
  neck.position.set(0, 0.30, 0.34);
  neck.rotation.x = 0.42;
  head.add(neck);

  const beakTop = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.44, 3), mats.slateBlue);
  beakTop.position.set(0, 0.54, 0.64);
  beakTop.rotation.x = Math.PI * 0.56;
  head.add(beakTop);

  const beakUnder = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.40, 3), mats.creamPaper);
  beakUnder.position.set(0, 0.52, 0.63);
  beakUnder.rotation.x = Math.PI * 0.56;
  head.add(beakUnder);

  // Swept origami tail spike pointing -Z
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.66, 3), mats.slateBlue);
  tail.position.set(0, 0.24, -0.46);
  tail.rotation.x = -0.78;
  head.add(tail);

  group.add(head);
  group.userData.head = head;
  group.userData.muzzleY = 1.05;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.80), 'crane', {
    targetFootprint: 1.44,
    rotating: true,
  });
}

/**
 * 3. Ochre Hand-Folded Origami Lotus/Masu Mortar — matches mortar.jpg concept art!
 */
export function createMortarMesh(mats: PaperMats) {
  const group = new THREE.Group();
  const cupGroup = new THREE.Group();

  // Faceted 4-sided tapered origami cup body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.64, 0.66, 4), mats.ochre);
  body.position.y = 0.33;
  body.rotation.y = Math.PI / 4;
  cupGroup.add(body);

  // Diamond pleat reliefs on each of the 4 walls
  const pleatGeo = new THREE.ConeGeometry(0.28, 0.58, 3);
  for (let k = 0; k < 4; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (k * Math.PI) / 2;
    const pleat = new THREE.Mesh(pleatGeo, mats.ochre);
    pleat.scale.set(1.18, 1.0, 0.22);
    pleat.position.set(0, 0.32, 0.40);
    pleat.rotation.x = -0.20;
    pivot.add(pleat);
    cupGroup.add(pivot);
  }

  // Cream-white inner origami lining + dark mortar mouth
  const lining = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.14, 4), mats.creamPaper);
  lining.position.y = 0.63;
  lining.rotation.y = Math.PI / 4;
  cupGroup.add(lining);

  const cavity = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 0.08, 4), mats.ochreDark);
  cavity.position.y = 0.68;
  cavity.rotation.y = Math.PI / 4;
  cupGroup.add(cavity);

  // 4 Primary Ochre corner lotus flaps + 4 Secondary Cream side points (exact mortar.jpg silhouette!)
  const flapGeo = new THREE.ConeGeometry(0.25, 0.36, 3);
  for (let k = 0; k < 4; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI / 4 + (k * Math.PI) / 2;
    const flap = new THREE.Mesh(flapGeo, mats.ochre);
    flap.scale.set(1.05, 1.0, 0.24);
    flap.position.set(0, 0.78, 0.38);
    flap.rotation.x = 0.36;
    pivot.add(flap);
    cupGroup.add(pivot);

    // Cream secondary point peeking between the ochre flaps
    const creamPivot = new THREE.Group();
    creamPivot.rotation.y = (k * Math.PI) / 2;
    const creamTip = new THREE.Mesh(flapGeo, mats.creamPaper);
    creamTip.scale.set(0.75, 0.85, 0.18);
    creamTip.position.set(0, 0.74, 0.42);
    creamTip.rotation.x = 0.65;
    creamPivot.add(creamTip);
    cupGroup.add(creamPivot);
  }

  // Faceted Kusudama gold-ochre origami cannonball nestled inside
  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.21, 0),
    mats.goldFoil || mats.ochre
  );
  shell.position.y = 0.76;
  cupGroup.add(shell);

  group.add(cupGroup);
  group.userData.head = cupGroup;
  group.userData.muzzleY = 0.94;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.88), 'mortar', {
    targetFootprint: 1.38,
    rotating: true,
  });
}

/**
 * 4. Origami Prism Laser Tower — glowing teal crystal inside a razor-sharp white kirigami lotus cage!
 */
export function createPrismMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Faceted white origami square-pyramid base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.64, 0.36, 4), mats.whitePaper);
  base.rotation.y = Math.PI / 4;
  base.position.y = 0.18;
  group.add(base);

  // Subtle geometric diamond pleats on base
  const pleatGeo = new THREE.ConeGeometry(0.24, 0.34, 3);
  for (let k = 0; k < 4; k++) {
    const p = new THREE.Group();
    p.rotation.y = (k * Math.PI) / 2;
    const m = new THREE.Mesh(pleatGeo, mats.creamPaper);
    m.scale.set(1.1, 1.0, 0.22);
    m.position.set(0, 0.17, 0.40);
    m.rotation.x = -0.35;
    p.add(m);
    group.add(p);
  }

  const head = new THREE.Group();
  head.position.y = 0.34;

  // 8 razor-sharp kirigami lotus reflector petals framing the crystal (no blobby holes!)
  const petalOuterGeo = new THREE.ConeGeometry(0.20, 0.64, 3);
  const strutGeo = new THREE.BoxGeometry(0.035, 0.42, 0.035);
  for (let k = 0; k < 8; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (k * Math.PI) / 4;
    const petal = new THREE.Mesh(petalOuterGeo, mats.whitePaper);
    petal.scale.set(0.92, 1.0, 0.14);
    petal.position.set(0, 0.28, 0.48);
    petal.rotation.x = 0.62;
    pivot.add(petal);

    // Crisp inner diagonal kirigami strut
    const strut = new THREE.Mesh(strutGeo, mats.creamPaper);
    strut.position.set(0, 0.22, 0.32);
    strut.rotation.x = 0.42;
    pivot.add(strut);
    head.add(pivot);
  }

  // Hexagonal floating origami collar ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.042, 4, 6), mats.whitePaper);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.56;
  head.add(ring);

  // Tall glowing translucent-look teal origami crystal spire
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x3b8ea5,
    emissive: 0x1e6b7f,
    emissiveIntensity: 0.48,
    roughness: 0.32,
    metalness: 0.08,
    flatShading: true,
  });

  const spireBody = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.62, 6), crystalMat);
  spireBody.position.y = 0.58;
  head.add(spireBody);

  const spireTop = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.26, 6), crystalMat);
  spireTop.position.y = 1.02;
  head.add(spireTop);

  const spireBot = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.24, 6), crystalMat);
  spireBot.rotation.x = Math.PI;
  spireBot.position.y = 0.15;
  head.add(spireBot);

  group.add(head);
  group.userData.head = head;
  group.userData.muzzleY = 0.94;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.84), 'prism', {
    targetFootprint: 1.42,
    rotating: true,
  });
}

/**
 * 5. Origami Calligraphy Ink Brush Tower — folded hexagonal Washi basin + glossy indigo ink + gold ferrule!
 */
export function createInkTowerMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Folded hexagonal Washi inkwell basin
  const well = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.34, 6), mats.whitePaper);
  well.position.y = 0.17;
  group.add(well);

  // Folded triangular rim cuffs around the 6 basin faces
  const cuffGeo = new THREE.ConeGeometry(0.24, 0.24, 3);
  for (let k = 0; k < 6; k++) {
    const p = new THREE.Group();
    p.rotation.y = (k * Math.PI) / 3;
    const cuff = new THREE.Mesh(cuffGeo, mats.creamPaper);
    cuff.scale.set(1.15, 1.0, 0.18);
    cuff.position.set(0, 0.17, 0.52);
    cuff.rotation.x = 0.12;
    p.add(cuff);
    group.add(p);
  }

  // Glossy wet indigo sumi-e ink pool
  const glossyInkMat = new THREE.MeshStandardMaterial({
    color: 0x182040,
    roughness: 0.08,
    metalness: 0.18,
    flatShading: true,
  });
  const inkPool = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 6), glossyInkMat);
  inkPool.position.y = 0.33;
  inkPool.userData.noCrease = true;
  group.add(inkPool);

  // Tilted faceted origami brush handle + gold-foil ferrule + multi-faceted indigo bristle tip
  const head = new THREE.Group();
  head.position.y = 0.34;

  const brushGroup = new THREE.Group();
  brushGroup.rotation.x = 0.22;

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.13, 0.78, 6), mats.whitePaper);
  stem.position.y = 0.39;
  brushGroup.add(stem);

  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.115, 0.20, 6), mats.goldFoil || mats.ochre);
  ferrule.position.y = 0.86;
  brushGroup.add(ferrule);

  const tipBase = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.11, 0.20, 6), mats.inkDark);
  tipBase.position.y = 1.06;
  brushGroup.add(tipBase);

  const tipPoint = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.36, 6), mats.inkDark);
  tipPoint.position.y = 1.34;
  brushGroup.add(tipPoint);

  head.add(brushGroup);
  group.add(head);
  group.userData.head = head;
  group.userData.muzzleY = 1.45;
  // Modular brush (base + tip + inkwell); the tip and ink follow the ink chosen at the Lv 2 upgrade.
  let brush: Awaited<ReturnType<typeof createInkBrushVariant>> | null = null;
  let wantedInk: InkColor = 'indigo';
  group.userData.setInk = (key: InkColor) => {
    wantedInk = key;
    brush?.setColors(key).catch(() => {});
  };
  const brushModel = createInkBrushVariant(wantedInk)
    .then((b) => {
      brush = b;
      if (wantedInk !== 'indigo') b.setColors(wantedInk).catch(() => {});
      return b.group;
    })
    .catch(() => null);
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.84), brushModel, {
    targetFootprint: 1.24,
    rotating: true,
  });
}

/**
 * 6. Terracotta Mountain-Fold Ridge Warden — tall pleated terracotta prism + ochre dorsal crest + lance nose!
 */
export function createRidgeMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Crisp white folded square base
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.92), mats.whitePaper);
  base.position.y = 0.07;
  group.add(base);

  const head = new THREE.Group();
  head.position.y = 0.14;

  // Inner cream core peeking through vertical terracotta pleats
  const innerCore = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 0.92, 4), mats.creamPaper);
  innerCore.rotation.y = Math.PI / 4;
  innerCore.position.y = 0.46;
  head.add(innerCore);

  // 4 overlapping sharp terracotta mountain-fold pleats
  const pleatGeo = new THREE.ConeGeometry(0.24, 0.98, 3);
  for (let k = 0; k < 4; k++) {
    const p = new THREE.Group();
    p.rotation.y = (k * Math.PI) / 2;
    const pleat = new THREE.Mesh(pleatGeo, mats.terracotta);
    pleat.scale.set(1.05, 1.0, 0.45);
    pleat.position.set(0, 0.49, 0.22);
    pleat.rotation.x = -0.14;
    p.add(pleat);
    head.add(p);
  }

  // Faceted crown collar
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.24, 0.24, 4), mats.terracotta);
  crown.rotation.y = Math.PI / 4;
  crown.position.y = 1.02;
  head.add(crown);

  // Dramatic tall ochre dorsal crest fin (exact ridge.jpg silhouette!)
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.62, 4), mats.ochre);
  crest.scale.set(0.18, 1.0, 0.85);
  crest.rotation.x = -0.22;
  crest.position.set(0, 1.38, -0.05);
  head.add(crest);

  // Sharp forward-pointing terracotta piercing lance nose along +Z
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.52, 4), mats.terracotta);
  nose.rotation.x = Math.PI / 2 + 0.12;
  nose.position.set(0, 1.04, 0.42);
  head.add(nose);

  group.add(head);
  group.userData.head = head;
  group.userData.muzzleY = 1.08;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.80), 'ridge', {
    targetHeight: 1.62,
    rotating: true,
  });
}

/**
 * 7. Paper Fortune-Teller ("Klappmaul") — alternating terracotta & ochre origami jaws!
 */
export function createSnapperMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Folded cream square base frame
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.14, 1.04), mats.creamPaper);
  base.position.y = 0.07;
  group.add(base);

  const subBase = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 0.18, 4), mats.whitePaper);
  subBase.rotation.y = Math.PI / 4;
  subBase.position.y = 0.22;
  group.add(subBase);

  // 4 interlocking alternating terracotta & ochre origami fortune-teller cups
  const jawGeo = new THREE.ConeGeometry(0.36, 0.72, 4);
  for (let k = 0; k < 4; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI / 4 + (k * Math.PI) / 2;
    const jaw = new THREE.Mesh(jawGeo, k % 2 === 0 ? mats.terracotta : mats.ochre);
    jaw.rotation.y = Math.PI / 4;
    jaw.position.set(0, 0.56, 0.24);
    jaw.rotation.x = -0.34;
    pivot.add(jaw);
    group.add(pivot);
  }

  // Deep dark indigo snap maw in center
  const maw = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.22, 4), mats.inkDark);
  maw.rotation.y = Math.PI / 4;
  maw.position.y = 0.34;
  group.add(maw);

  group.userData.muzzleY = 0.88;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.86), 'snapper', {
    targetFootprint: 1.38,
    rotating: false,
  });
}

/**
 * 8. Slate-Blue Paper Stapler ("Tacker") — folded base plate + slate body + hinged ochre arm + silver staple!
 */
export function createStaplerMesh(mats: PaperMats) {
  const group = new THREE.Group();

  // Folded white square origami base plate
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.09, 1.08), mats.whitePaper);
  plate.position.y = 0.045;
  group.add(plate);

  const head = new THREE.Group();
  head.position.y = 0.09;

  // Lower anvil base
  const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.86), mats.slateBlue);
  anvil.position.set(0, 0.06, 0.02);
  head.add(anvil);

  // Metallic silver staple track + tip
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xd0d4d8,
    roughness: 0.35,
    metalness: 0.65,
    flatShading: true,
  });
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.44), silverMat);
  track.position.set(0, 0.16, 0.20);
  head.add(track);

  // Upper slate-blue angular origami stapler hood
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.22, 0.82), mats.slateBlue);
  body.position.set(0, 0.26, 0.04);
  body.rotation.x = 0.08;
  head.add(body);

  // Wedge firing nose pointing +Z
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.34, 4), mats.slateBlue);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.z = Math.PI / 4;
  nose.scale.set(1.0, 1.0, 0.55);
  nose.position.set(0, 0.23, 0.54);
  head.add(nose);

  // Hinged angled ochre origami lever arm (exact stapler.jpg silhouette!)
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.58), mats.ochre);
  arm.position.set(0, 0.52, -0.18);
  arm.rotation.x = 0.68;
  head.add(arm);

  group.add(head);
  group.userData.head = head;
  group.userData.muzzleY = 0.34;
  return upgradeTowerWithGlb(finishOrigamiTower(group, mats, 0.82), 'stapler', {
    targetFootprint: 1.38,
    rotating: true,
  });
}

/**
 * Folded Indigo Origami Torii Gate — road start landmark.
 */
export function createStartToriiMesh(mats: PaperMats) {
  const group = new THREE.Group();

  const pillarGeo = new THREE.BoxGeometry(0.13, 1.02, 0.13);
  const footGeo = new THREE.BoxGeometry(0.22, 0.14, 0.22);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, mats.inkDark);
    pillar.position.set(side * 0.44, 0.51, 0);
    group.add(pillar);

    const foot = new THREE.Mesh(footGeo, mats.inkDark);
    foot.position.set(side * 0.44, 0.07, 0);
    group.add(foot);
  }

  const nuki = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 0.10), mats.inkDark);
  nuki.position.set(0, 0.76, 0);
  group.add(nuki);

  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.09), mats.goldFoil || mats.ochre);
  plaque.position.set(0, 0.89, 0);
  group.add(plaque);

  const kasagi = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.12, 0.18), mats.inkDark);
  kasagi.position.set(0, 1.02, 0);
  group.add(kasagi);

  const tipGeo = new THREE.BoxGeometry(0.28, 0.10, 0.16);
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(tipGeo, mats.inkDark);
    tip.position.set(side * 0.68, 1.08, 0);
    tip.rotation.z = side * 0.28;
    group.add(tip);
  }

  finishOrigamiTower(group, mats, 0.0);
  const fallback = [...group.children];
  loadLandmarkGlbTemplate('start_torii').then((template) => {
    if (!template) return;
    const clone = template.clone(true);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        child.material = enhanceOrigamiGlbMaterial(src, child.name);
      }
    });
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const scale = 1.55 / Math.max(size.x, size.z, 0.001);
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale - 0.005, -center.z * scale);
    group.add(clone);
    for (const fc of fallback) fc.visible = false;
  });
  return group;
}

/**
 * Folded Terracotta Origami Lotus — road goal landmark.
 */
export function createGoalLotusMesh(mats: PaperMats) {
  const group = new THREE.Group();

  const outerPetalGeo = new THREE.ConeGeometry(0.24, 0.52, 3);
  for (let i = 0; i < 6; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i * Math.PI * 2) / 6;
    const petal = new THREE.Mesh(outerPetalGeo, mats.terracotta);
    petal.scale.set(1.05, 1.0, 0.34);
    petal.position.set(0, 0.24, 0.24);
    petal.rotation.x = 0.62;
    pivot.add(petal);
    group.add(pivot);
  }

  const innerPetalGeo = new THREE.ConeGeometry(0.18, 0.44, 3);
  for (let i = 0; i < 6; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI / 6 + (i * Math.PI * 2) / 6;
    const petal = new THREE.Mesh(innerPetalGeo, mats.terracotta);
    petal.scale.set(0.95, 1.0, 0.32);
    petal.position.set(0, 0.28, 0.13);
    petal.rotation.x = 0.24;
    pivot.add(petal);
    group.add(pivot);
  }

  const bud = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.15, 0),
    mats.goldFoil || mats.ochre
  );
  bud.position.y = 0.28;
  group.add(bud);

  finishOrigamiTower(group, mats, 0.68);
  const fallback = group.children.filter((c) => !c.userData?.isContactShadow);
  loadLandmarkGlbTemplate('goal_lotus').then((template) => {
    if (!template) return;
    const clone = template.clone(true);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        child.material = enhanceOrigamiGlbMaterial(src, child.name);
      }
    });
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const scale = 1.24 / Math.max(size.x, size.z, 0.001);
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale - 0.005, -center.z * scale);
    group.add(clone);
    for (const fc of fallback) fc.visible = false;
  });
  return group;
}

/**
 * Stealth Folded Paper-Airplane Glider Enemy — twin-tail delta wing with white keel (matches glider.jpg!).
 */
export function createGliderMesh(mats: PaperMats) {
  const group = new THREE.Group();

  const wingMat = mats.beetleCharcoal.clone();
  delete wingMat.userData.shared; // the copy belongs to this piece
  wingMat.side = THREE.DoubleSide;
  const keelMat = mats.whitePaper.clone();
  delete keelMat.userData.shared; // the copy belongs to this piece
  keelMat.side = THREE.DoubleSide;

  const makeTri = (pts: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    g.computeVertexNormals();
    return g;
  };

  for (const side of [-1, 1]) {
    // Swept main delta wing
    const wing = new THREE.Mesh(
      makeTri([0, 0.06, 0.84, side * 0.68, 0.14, -0.46, side * 0.08, 0.05, -0.42]),
      wingMat
    );
    group.add(wing);

    // Upturned outer wingtip fin
    const tip = new THREE.Mesh(
      makeTri([side * 0.56, 0.12, -0.26, side * 0.72, 0.26, -0.48, side * 0.68, 0.14, -0.46]),
      wingMat
    );
    group.add(tip);

    // Twin vertical tail stabilizer
    const tailFin = new THREE.Mesh(
      makeTri([side * 0.16, 0.07, -0.10, side * 0.20, 0.32, -0.42, side * 0.16, 0.06, -0.44]),
      wingMat
    );
    group.add(tailFin);

    // White paper inner fuselage fold peeking between wings
    const inner = new THREE.Mesh(
      makeTri([0, 0.06, 0.68, side * 0.12, 0.04, -0.34, 0, -0.18, -0.34]),
      keelMat
    );
    group.add(inner);
  }

  // Floating HP bar
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 0.1),
    new THREE.MeshBasicMaterial({ color: 0x242938, side: THREE.DoubleSide })
  );
  hpBg.position.set(0, 0.52, 0);
  hpBg.rotation.x = -Math.PI / 3;
  hpBg.visible = false;
  hpBg.userData.noCrease = true;
  group.add(hpBg);

  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.78, 0.068),
    new THREE.MeshBasicMaterial({ color: 0xb85346, side: THREE.DoubleSide })
  );
  hpFill.position.set(0, 0, 0.005);
  hpFill.userData.noCrease = true;
  hpBg.add(hpFill);

  group.userData.hpBg = hpBg;
  group.userData.hpFill = hpFill;
  group.userData.maxWidth = 0.78;
  finishOrigamiTower(group, mats, 0.0);

  const gliderBody = new THREE.Group();
  for (const c of [...group.children]) {
    if (c !== hpBg) gliderBody.add(c);
  }
  group.add(gliderBody);
  return upgradeEnemyWithGlb(group, gliderBody, 'glider', {
    targetFootprint: 1.48,
    yOffset: -0.12,
  });
}

/**
 * Helper to create a 2-segment articulated origami insect leg (femur + angled tibia).
 */
function createArticulatedLeg(side: number, scale: number, mat: THREE.Material) {
  const pivot = new THREE.Group();
  const femur = new THREE.Mesh(new THREE.BoxGeometry(0.24 * scale, 0.065 * scale, 0.075 * scale), mat);
  femur.position.set(side * 0.11 * scale, 0.03 * scale, 0);
  femur.rotation.z = side * 0.28;
  pivot.add(femur);

  const tibia = new THREE.Mesh(new THREE.ConeGeometry(0.045 * scale, 0.28 * scale, 4), mat);
  tibia.position.set(side * 0.26 * scale, -0.07 * scale, 0);
  tibia.rotation.z = side * 2.55;
  pivot.add(tibia);

  return pivot;
}

/**
 * Giant Folded Origami Scorpion Titan Boss — overlapping terracotta armor plates + arched 6-segment tail + pincers!
 */
export function createScorpionBossMesh(mats: PaperMats) {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  // Overlapping faceted terracotta armored carapace plates
  const segSpecs = [
    [-0.44, 0.78, 0.36, 0.38],
    [-0.12, 0.96, 0.38, 0.42],
    [0.20, 0.92, 0.36, 0.40],
    [0.48, 0.72, 0.30, 0.32],
  ];
  segSpecs.forEach(([zOff, w, h, d]) => {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.48, w * 0.56, h, 4), mats.terracotta);
    seg.rotation.y = Math.PI / 4;
    seg.scale.set(1.0, 0.82, d / (w * 0.65));
    seg.position.set(0, 0.32, zOff);
    bodyGroup.add(seg);
  });

  // Arched 5-segment origami stinger tail curving high overhead
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.38, -0.58);
  const tailOffsets = [
    [0, 0.18, -0.22, 0.45],
    [0, 0.46, -0.34, 0.15],
    [0, 0.78, -0.30, -0.25],
    [0, 1.06, -0.10, -0.75],
    [0, 1.22, 0.18, -1.25],
  ];
  tailOffsets.forEach(([tx, ty, tz, rx], i) => {
    const r = 0.20 - i * 0.018;
    const tSeg = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, 0.32, 4), mats.terracotta);
    tSeg.rotation.y = Math.PI / 4;
    tSeg.position.set(tx, ty, tz);
    tSeg.rotation.x = rx;
    tailGroup.add(tSeg);
  });

  // Sharp charcoal-black origami stinger bulb & needle
  const stingerBulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mats.beetleCharcoal);
  stingerBulb.position.set(0, 1.18, 0.42);
  tailGroup.add(stingerBulb);

  const stingerNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.36, 4), mats.beetleCharcoal);
  stingerNeedle.position.set(0, 1.02, 0.56);
  stingerNeedle.rotation.x = Math.PI * 0.72;
  tailGroup.add(stingerNeedle);
  bodyGroup.add(tailGroup);

  // Twin oversized Origami Pincer Claws facing +Z
  const pincers: { arm: THREE.Group; side: number }[] = [];
  [-1, 1].forEach((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.42, 0.30, 0.54);

    const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.44), mats.terracotta);
    upperArm.position.set(side * 0.16, 0, 0.18);
    upperArm.rotation.y = side * 0.45;
    arm.add(upperArm);

    const palm = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), mats.terracotta);
    palm.scale.set(0.85, 0.65, 1.3);
    palm.position.set(side * 0.24, 0.02, 0.52);
    arm.add(palm);

    // Dual pincer blades
    const outerBlade = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.40, 3), mats.terracotta);
    outerBlade.rotation.x = Math.PI / 2;
    outerBlade.rotation.z = side * 0.25;
    outerBlade.position.set(side * 0.30, 0.02, 0.80);
    arm.add(outerBlade);

    const innerBlade = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 3), mats.terracotta);
    innerBlade.rotation.x = Math.PI / 2;
    innerBlade.rotation.z = -side * 0.28;
    innerBlade.position.set(side * 0.14, 0.02, 0.76);
    arm.add(innerBlade);

    bodyGroup.add(arm);
    pincers.push({ arm, side });
  });

  // 8 Articulated Charcoal Origami Legs
  const legs: EnemyLeg[] = [];
  [-0.40, -0.14, 0.12, 0.36].forEach((lz, idx) => {
    [-1, 1].forEach((side) => {
      const pivot = createArticulatedLeg(side, 2.2, mats.beetleCharcoal);
      pivot.position.set(side * 0.38, 0.22, lz);
      bodyGroup.add(pivot);
      legs.push({ pivot, side, phase: (idx + (side > 0 ? 1 : 0)) * Math.PI });
    });
  });

  // Boss HP bar
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.14),
    new THREE.MeshBasicMaterial({ color: 0x242938, side: THREE.DoubleSide })
  );
  hpBg.position.set(0, 1.78, 0);
  hpBg.rotation.x = -Math.PI / 3;
  hpBg.visible = false;
  hpBg.userData.noCrease = true;
  group.add(hpBg);

  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.38, 0.095),
    new THREE.MeshBasicMaterial({ color: 0xb85346, side: THREE.DoubleSide })
  );
  hpFill.position.set(0, 0, 0.005);
  hpFill.userData.noCrease = true;
  hpBg.add(hpFill);

  group.userData.bodyGroup = bodyGroup;
  group.userData.legs = legs;
  group.userData.pincers = pincers;
  group.userData.tailGroup = tailGroup;
  group.userData.hpBg = hpBg;
  group.userData.hpFill = hpFill;
  group.userData.maxWidth = 1.38;
  finishOrigamiTower(group, mats, 0.95);
  return upgradeEnemyWithGlb(group, bodyGroup, 'scorpion_boss', {
    targetFootprint: 2.15,
  });
}

/**
 * Hand-Folded Origami Beetle (Standard Rhinoceros, Underside Ghost, or Stag-Mandible Chewer!)
 * Matches beetle_standard.jpg, beetle_underside.jpg, and beetle_chewer.jpg!
 */
export function createBeetleMesh(mats: PaperMats, isBoss = false, isUnderside = false, isChewer = false) {
  const group = new THREE.Group();
  const s = isBoss ? 1.85 : isChewer ? 1.46 : 1.34;

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const shellMat = isUnderside
    ? isBoss
      ? mats.ochre
      : mats.whitePaper
    : isBoss
      ? mats.terracotta
      : isChewer
        ? mats.slateBlue
        : mats.beetleCharcoal;

  const seamMat = isUnderside
    ? mats.terracotta
    : isChewer
      ? mats.ochre
      : isBoss
        ? mats.ochre
        : mats.whitePaper;

  const legMat = isUnderside
    ? mats.terracotta
    : isChewer
      ? mats.slateBlue
      : mats.beetleCharcoal;

  // Split twin folded wing-cases (elytra) with contrasting inner dorsal paper seam!
  const elytronGeo = new THREE.OctahedronGeometry(0.24 * s, 0);
  for (const side of [-1, 1]) {
    const elytron = new THREE.Mesh(elytronGeo, shellMat);
    elytron.scale.set(0.68, 0.72, 1.55);
    elytron.position.set(side * 0.135 * s, 0.25 * s, -0.10 * s);
    elytron.rotation.y = side * 0.06;
    bodyGroup.add(elytron);
  }

  // Crisp contrasting inner paper dorsal seam peeking between the two wing-cases
  const dorsalSeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.055 * s, 0.14 * s, 0.56 * s),
    seamMat
  );
  dorsalSeam.position.set(0, 0.28 * s, -0.10 * s);
  bodyGroup.add(dorsalSeam);

  // Armored faceted pronotum (thorax shield) in front of the wing-cases
  const pronotum = new THREE.Mesh(new THREE.OctahedronGeometry(0.24 * s, 0), shellMat);
  pronotum.scale.set(1.05, 0.76, 0.88);
  pronotum.position.set(0, 0.24 * s, 0.24 * s);
  bodyGroup.add(pronotum);

  // Head + Origami Horn (Standard/Underside) OR Oversized Ochre Stag Mandibles (Chewer!)
  const headMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.15 * s, 0.24 * s, 4),
    isUnderside ? mats.terracotta : shellMat
  );
  headMesh.rotation.x = Math.PI / 2;
  headMesh.rotation.z = Math.PI / 4;
  headMesh.position.set(0, 0.19 * s, 0.44 * s);
  bodyGroup.add(headMesh);

  if (isChewer) {
    // Dramatic ochre-gold serrated stag-beetle mandibles (exact beetle_chewer.jpg!)
    for (const side of [-1, 1]) {
      const mandBase = new THREE.Mesh(new THREE.BoxGeometry(0.09 * s, 0.08 * s, 0.26 * s), mats.ochre);
      mandBase.position.set(side * 0.13 * s, 0.18 * s, 0.56 * s);
      mandBase.rotation.y = side * 0.35;
      bodyGroup.add(mandBase);

      const mandTip = new THREE.Mesh(new THREE.ConeGeometry(0.065 * s, 0.28 * s, 3), mats.ochre);
      mandTip.rotation.x = Math.PI / 2;
      mandTip.rotation.z = -side * 0.52;
      mandTip.position.set(side * 0.15 * s, 0.19 * s, 0.75 * s);
      bodyGroup.add(mandTip);
    }
    // Ochre dorsal ridge fin
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.08 * s, 0.24 * s, 3), mats.ochre);
    fin.scale.x = 0.35;
    fin.position.set(0, 0.42 * s, -0.06 * s);
    bodyGroup.add(fin);
  } else {
    // Sharp upturned rhinoceros beetle origami horn
    const horn = new THREE.Mesh(
      new THREE.ConeGeometry(0.065 * s, 0.32 * s, 3),
      isUnderside ? mats.terracotta : mats.beetleHighlight
    );
    horn.position.set(0, 0.29 * s, 0.56 * s);
    horn.rotation.x = 0.68;
    bodyGroup.add(horn);
  }

  // 6 Articulated 2-segment origami legs
  const legs: EnemyLeg[] = [];
  const zOffsets = [-0.24, 0.0, 0.22];
  zOffsets.forEach((lz, idx) => {
    [-1, 1].forEach((side) => {
      const pivot = createArticulatedLeg(side, s * 1.08, legMat);
      pivot.position.set(side * 0.20 * s, 0.15 * s, lz * s);
      bodyGroup.add(pivot);
      legs.push({ pivot, side, phase: (idx + (side > 0 ? 1 : 0)) * Math.PI });
    });
  });

  // Minimal floating HP bar (hidden until damaged)
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74 * s, 0.1),
    new THREE.MeshBasicMaterial({ color: 0x242938, side: THREE.DoubleSide })
  );
  hpBg.position.set(0, 0.72 * s, 0);
  hpBg.rotation.x = -Math.PI / 3;
  hpBg.visible = false;
  hpBg.userData.noCrease = true;
  group.add(hpBg);

  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7 * s, 0.068),
    new THREE.MeshBasicMaterial({ color: 0xb85346, side: THREE.DoubleSide })
  );
  hpFill.position.set(0, 0, 0.005);
  hpFill.userData.noCrease = true;
  hpBg.add(hpFill);

  group.userData.bodyGroup = bodyGroup;
  group.userData.legs = legs;
  group.userData.hpBg = hpBg;
  group.userData.hpFill = hpFill;
  group.userData.maxWidth = 0.7 * s;

  finishOrigamiTower(group, mats, 0.42 * s);
  const enemyModel = isUnderside
    ? 'beetle_underside'
    : isChewer
      ? 'beetle_chewer'
      : 'beetle_standard';
  return upgradeEnemyWithGlb(group, bodyGroup, enemyModel, {
    targetFootprint: isBoss ? 1.75 : isChewer ? 1.48 : 1.34,
  });
}
