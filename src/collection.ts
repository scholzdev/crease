import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TOWER_INFO, FOLD_INFO, FREE_PLAY_RULES } from './collectionData.ts';
import type { EntryInfo } from './collectionData.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from './foldEngine.ts';
import type { FoldInput, FoldType } from './foldEngine.ts';
import { createBeetleMesh } from './origamiModels.ts';
import type { EnemyLeg, PaperMats } from './origamiModels.ts';
import type { TowerDef } from './gameDefs.ts';
import { byId, need } from './dom.ts';
import { t, LANG } from './i18n.ts';
import { masteryText } from './mastery.ts';
import type { TowerKey } from './gameDefs.ts';

export type FoldToolDef = { name: string; role: string; cost: number };
export type CollectionOptions = {
  towerDefs: Record<string, TowerDef>;
  foldDefs: Record<string, FoldToolDef>;
  kirigamiDef: FoldToolDef;
  meshFactories: Record<string, (mats: PaperMats) => THREE.Group>;
  mats: PaperMats;
  onOpen: () => void;
  onClose: () => void;
};

type Tab = 'tower' | 'fold';
type Stat = { label: string; value: string };
type Entry = {
  kind: Tab;
  id: string;
  name: string;
  role: string;
  cost: number;
  stats: Stat[];
  info: EntryInfo;
  stage: string;
};
// update(time, dt, progress) of the running demo stage.
type StageUpdate = (time: number, dt: number, progress: number) => void;
type Disposable = THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };


// Gleiche Swatch-Klassen wie die Dock-Buttons in index.html.
const SWATCH: Record<string, string> = {
  watchtower: 'white', crane: 'blue', mortar: 'ochre', prism: 'prism', ink: 'ink',
  ridge: 'ridge', snapper: 'snapper', stapler: 'stapler',
  wall: 'terra', pleat: 'pleat', flip: 'flip', kirigami: 'kirigami',
};

// Falt-Schleife in Sekunden: halten, hoch, halten, runter.
const HOLD_LOW = 0.7;
const RISE = 1.3;
const HOLD_HIGH = 1.6;
const FALL = 1.0;
const CYCLE = HOLD_LOW + RISE + HOLD_HIGH + FALL;

// Sichtfeld, in dem ein 8x8-Blatt samt hochgeklappter Hälfte in jedem Seitenverhältnis passt.
const VIEW_W = 12.6;
const VIEW_H = 9.2;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const fmt = (n: number | string) => (LANG === 'en' ? String(n) : String(n).replace('.', ','));

function loopProgress(time: number) {
  const c = time % CYCLE;
  if (c < HOLD_LOW) return 0;
  if (c < HOLD_LOW + RISE) return easeInOutCubic((c - HOLD_LOW) / RISE);
  if (c < HOLD_LOW + RISE + HOLD_HIGH) return 1;
  return 1 - easeInOutCubic((c - HOLD_LOW - RISE - HOLD_HIGH) / FALL);
}

// ---------------------------------------------------------------- Datenmodell

function towerStats(d: TowerDef): Stat[] {
  const damage = d.damage || d.snap?.damage || 0;
  const rows: [string, number, string][] = [
    [t('Kosten'), d.cost, t('{n} Papier', { n: d.cost })],
    [t('Reichweite'), d.range, fmt(d.range)],
    [t('Tempo'), d.fireRate, `${fmt(d.fireRate.toFixed(1))}/s`],
    [t('Schaden'), damage, fmt(damage)],
    [t('Fläche'), d.splash, fmt(d.splash)],
  ];
  const stats = rows.filter(([, n]) => n > 0).map(([label, , value]) => ({ label, value }));
  if (d.onFold) stats.push({ label: t('Standort'), value: d.onFold.includes('wall') ? t('90°-Wand') : t('Flip- oder Pleat-Falz') });
  if (d.flatOnly) stats.push({ label: t('Standort'), value: t('Flaches Papier') });
  return stats;
}

// A tower or fold without a text must not stop the game from loading.
const NO_INFO: EntryInfo = { blurb: t('Für diesen Eintrag gibt es noch keine Beschreibung.'), pros: [], cons: [], tip: '' };

function buildEntries(towerDefs: Record<string, TowerDef>, foldDefs: Record<string, FoldToolDef>, kirigamiDef: FoldToolDef): Entry[] {
  const ids = Object.keys(towerDefs);
  const towers = ids.map((id): Entry => {
    const d = towerDefs[id];
    return { kind: 'tower', id, name: t(d.name), role: t(d.role), cost: d.cost, stats: towerStats(d), info: TOWER_INFO[id] ?? NO_INFO, stage: 'turntable' };
  });
  const folds = [...Object.entries(foldDefs), ['kirigami', kirigamiDef] as [string, FoldToolDef]].map(([id, d]): Entry => {
    const info = FOLD_INFO[id] ?? NO_INFO;
    const stats: Stat[] = [{ label: t('Kosten'), value: t('{n} Papier', { n: d.cost }) }, { label: t('Rolle'), value: t(d.role) }];
    if (info?.bonus) stats.push({ label: t('Bonus'), value: t(info.bonus) });
    return { kind: 'fold', id, name: t(d.name), role: t(d.role), cost: d.cost, stats, info, stage: id };
  });
  const all = [...towers, ...folds];
  for (const e of all) if (e.info === NO_INFO) console.warn(`Sammlung: kein Text für "${e.id}" in collectionData.js`);
  return all;
}

function detailHtml(e: Entry) {
  const li = (items: string[]) => items.map((x) => `<li>${t(x)}</li>`).join('');
  const chips = e.stats.map((s) => `<span class="collection-chip"><small>${s.label}</small><b>${s.value}</b></span>`).join('');
  const rules = e.kind === 'fold'
    ? `<div class="collection-rules"><h4>${t('Regeln im Freien Spiel')}</h4><ul>${li(FREE_PLAY_RULES)}</ul></div>`
    : '';
  return `
    <h3>${e.name}</h3>
    <div class="collection-tags">
      <span class="relic-tag">${e.role}</span>
    </div>
    <div class="collection-chips">${chips}</div>
    ${e.kind === 'tower' ? `<div class="collection-tags"><span class="relic-tag">${masteryText(e.id as TowerKey).head}</span><span class="relic-tag">${masteryText(e.id as TowerKey).bonus}</span></div>` : ''}
    <p class="collection-blurb">${t(e.info.blurb)}</p>
    ${e.info.pros.length || e.info.cons.length ? `<div class="collection-proscons">
      <div class="collection-pros"><h4>${t('Stärken')}</h4><ul>${li(e.info.pros)}</ul></div>
      <div class="collection-cons"><h4>${t('Schwächen')}</h4><ul>${li(e.info.cons)}</ul></div>
    </div>` : ''}
    ${e.info.tip ? `<div class="collection-tip"><h4>${t('Tipp')}</h4><p>${t(e.info.tip)}</p></div>` : ''}
    ${rules}`;
}

// ---------------------------------------------------------------- Vorschau-Bausteine

function createSheetTexture(withFoldLine: boolean) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = need(c.getContext('2d'), '2d canvas context unavailable');
  g.fillStyle = '#f3eee1';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(36, 41, 56, 0.08)';
  g.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const p = (i * size) / 8;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, size);
    g.moveTo(0, p);
    g.lineTo(size, p);
    g.stroke();
  }
  if (withFoldLine) {
    g.strokeStyle = '#b85346';
    g.lineWidth = 5;
    g.setLineDash([22, 14]);
    g.beginPath();
    g.moveTo(size / 2, 0);
    g.lineTo(size / 2, size);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDashTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 8;
  const g = need(c.getContext('2d'), '2d canvas context unavailable');
  g.fillStyle = '#b85346';
  for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 20, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 8x8-Blatt (Oberseite + Rückseite), verformt von der Falt-Engine. foldType null = flaches Blatt ohne Falzlinie.
function createSheet(content: THREE.Object3D, foldType: FoldType | null, nx = 1) {
  const geo = new THREE.PlaneGeometry(8, 8, 40, 40);
  geo.rotateX(-Math.PI / 2);
  const base = Float32Array.from(geo.attributes.position.array);
  content.add(
    new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: createSheetTexture(!!foldType), roughness: 0.94 })),
    new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe2b9a6, roughness: 0.94, side: THREE.BackSide }))
  );
  const folds: FoldInput[] = foldType ? [{ type: foldType, progress: 0, px: 0, pz: 0, nx, nz: 0 }] : [];
  const p = new THREE.Vector3();
  let shown = -1;
  return {
    folds,
    setProgress(progress: number) {
      if (!folds.length || progress === shown) return;
      shown = progress;
      folds[0].progress = progress;
      updateFoldFrames(folds);
      const pos = geo.attributes.position;
      for (let i = 0; i < base.length; i += 3) {
        evaluatePointThroughFolds(base[i], 0.015, base[i + 2], p, null, null, folds);
        pos.array[i] = p.x;
        pos.array[i + 1] = p.y;
        pos.array[i + 2] = p.z;
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    },
  };
}

function createRing(color: number, inner: number, outer: number) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  return ring;
}

function walkLegs(beetle: THREE.Group, cycle: number) {
  const { bodyGroup, legs } = beetle.userData as { bodyGroup: THREE.Group; legs: EnemyLeg[] };
  bodyGroup.rotation.z = Math.sin(cycle) * 0.14;
  for (const l of legs) {
    l.pivot.rotation.y = Math.sin(cycle + l.phase) * 0.42;
    l.pivot.rotation.z = Math.max(0, Math.cos(cycle + l.phase)) * l.side * 0.25;
  }
}

// ---------------------------------------------------------------- Modul

export function createCollection({ towerDefs, foldDefs, kirigamiDef, meshFactories, mats, onOpen, onClose }: CollectionOptions) {
  const entries = buildEntries(towerDefs, foldDefs, kirigamiDef);
  const byTab: Record<Tab, Entry[]> = { tower: entries.filter((e) => e.kind === 'tower'), fold: entries.filter((e) => e.kind === 'fold') };
  const sharedMats = new Set<THREE.Material>(Object.values(mats));

  const overlay = byId('collection-overlay');
  const card = need(overlay.querySelector<HTMLElement>('.collection-card'), '.collection-card missing from index.html');
  const listEl = byId('collection-list');
  const textEl = byId('collection-text');
  const canvas = byId<HTMLCanvasElement>('collection-canvas');
  const stageEl = need(canvas.parentElement, '#collection-canvas has no parent');
  const tabEls = [...overlay.querySelectorAll<HTMLElement>('[role="tab"]')];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const view: { tab: Tab; sel: Record<Tab, string> } = { tab: 'tower', sel: { tower: byTab.tower[0].id, fold: byTab.fold[0].id } };
  let opened = false;
  const pauseBtn = byId('collection-pause');
  const hintEl = byId('collection-hint');
  // Created once by ensureRenderer() on the first open(); every user runs after it.
  let renderer!: THREE.WebGLRenderer;
  let scene!: THREE.Scene;
  let camera!: THREE.OrthographicCamera;
  let content!: THREE.Group;
  let controls!: OrbitControls;
  let stage: StageUpdate | null = null;
  let rotates = false; // nur der Drehteller lässt die Kamera von selbst kreisen
  let demoTime = 0;
  let lastNow = 0;
  let raf = 0;
  let userPaused = false;
  let dragging = false;
  let resumeAt = 0; // Schleife steht bis zu diesem Zeitpunkt (3 s nach dem Loslassen)
  const activePointers = new Set<number>();

  // ---- Renderer, Szene, Kamera (einmal beim ersten open())

  function ensureRenderer() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfffaf0, 0xbab4a8, 0.92));
    for (const [color, intensity, x, y, z] of [
      [0xfff5e4, 1.35, 11, 19, 8],
      [0xdce6f2, 0.45, -10, 8, -10],
      [0xfff1e4, 0.85, -6, -15, -8],
    ]) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }
    content = new THREE.Group();
    scene.add(content);
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(9, 9, 9);
    controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minPolarAngle = 0.15;
    controls.maxPolarAngle = Math.PI - 0.15; // auch die Rückseite des Blatts soll ansehbar sein
    controls.minZoom = 0.6;
    controls.maxZoom = 2.5;
    controls.addEventListener('start', () => { dragging = true; });
    controls.addEventListener('end', () => {
      dragging = false;
      resumeAt = performance.now() + 3000;
    });
    canvas.addEventListener('pointerdown', (e) => activePointers.add(e.pointerId));
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => activePointers.delete((e as PointerEvent).pointerId));
    // Doppelklick und Doppeltipp: Startansicht. Eigene Erkennung, weil Safari auf Touch kein dblclick feuert.
    let lastTap = 0;
    let downX = 0;
    let downY = 0;
    canvas.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) return;
      if (e.timeStamp - lastTap < 300) {
        controls.reset();
        lastTap = 0;
      } else lastTap = e.timeStamp;
    });
    new ResizeObserver(resize).observe(stageEl);
    resize();
  }

  function resize() {
    const w = stageEl.clientWidth;
    const h = stageEl.clientHeight;
    if (!renderer || !w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    const halfH = Math.max(VIEW_H / 2, VIEW_W / 2 / aspect);
    camera.left = -halfH * aspect;
    camera.right = halfH * aspect;
    camera.top = halfH;
    camera.bottom = -halfH;
    camera.updateProjectionMatrix();
    // setSize leert den Canvas; sofort neu zeichnen, sonst blitzt ein leeres Bild auf.
    if (opened && stage) renderer.render(scene, camera);
  }

  // Startansicht eines Eintrags; Reset per Doppelklick kehrt hierher zurück.
  function frameCamera(targetY: number, zoom: number) {
    camera.zoom = zoom;
    camera.position.set(9, 8.2 + targetY, 9);
    camera.updateProjectionMatrix();
    controls.target.set(0, targetY, 0);
    controls.autoRotate = false; // sonst dreht update() die Startansicht schon vor dem Sichern leicht weiter
    controls.update();
    controls.saveState();
  }

  // Gleiche Regel wie disposeObject3D in main.ts: geteilte Geometrien und mats-Materialien bleiben.
  function clearContent() {
    content.traverse((obj) => {
      const o: Disposable = obj; // meshes, lines and points all carry geometry and material
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      for (const m of ([] as THREE.Material[]).concat(o.material ?? [])) {
        if (sharedMats.has(m)) continue;
        (m as THREE.Material & { map?: THREE.Texture | null }).map?.dispose();
        m.dispose();
      }
    });
    content.clear();
  }

  function makeTower(id: string) {
    const factory = meshFactories[id];
    if (!factory) throw new Error(`Sammlung: keine Mesh-Fabrik für "${id}"`);
    return factory(mats);
  }

  // ---- Bühnen: jede liefert update(time, dt, progress)

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  const stages: Record<string, (entry: Entry) => StageUpdate> = {
    turntable(entry) {
      const tile = new THREE.Mesh(new THREE.BoxGeometry(3, 0.06, 3), new THREE.MeshStandardMaterial({ color: 0xf3eee1, roughness: 0.94 }));
      const tower = makeTower(entry.id);
      tower.scale.setScalar(1.4);
      tower.position.y = 0.03;
      content.add(tile, tower);
      const box = new THREE.Box3().setFromObject(tower);
      frameCamera((box.min.y + box.max.y) / 2, 2.2);
      return (time) => {
        tower.position.y = 0.03 + Math.sin(time * 1.6) * 0.03;
        // Read per frame: the GLB head replaces the fallback head once the model has loaded.
        const head = tower.userData.head;
        if (head) head.rotation.y = Math.sin(time * 1.2) * 0.5;
      };
    },

    // Wand und Flip falten die linke Hälfte (nx = -1): Bei +x läge die Turmseite von der Kamera abgewandt hinter der Wand.
    wall() {
      const sheet = createSheet(content, 'wall', -1);
      const tower = makeTower('watchtower');
      const ring = createRing(0x52738c, 0.94, 1);
      const ringHolder = new THREE.Group();
      ringHolder.add(ring);
      content.add(tower, ringHolder);
      frameCamera(0.8, 1);
      return (time, dt, progress) => {
        sheet.setProgress(progress);
        evaluatePointThroughFolds(-2.4, 0.03, 0, pos, quat, null, sheet.folds);
        tower.position.copy(pos);
        tower.quaternion.copy(quat);
        ringHolder.position.copy(pos);
        ringHolder.quaternion.copy(quat);
        ring.scale.setScalar(1.6 + (2.8 - 1.6) * progress);
      };
    },

    pleat() {
      const sheet = createSheet(content, 'pleat');
      const beetle = createBeetleMesh(mats);
      beetle.scale.setScalar(0.9);
      const inner = new THREE.Group();
      inner.rotation.y = Math.PI / 2; // Kopf zeigt +Z, der Käfer läuft aber in +x
      inner.add(beetle);
      const holder = new THREE.Group();
      holder.add(inner);
      content.add(holder);
      frameCamera(0.8, 1);
      let x = -3.4;
      let cycle = 0;
      return (time, dt, progress) => {
        sheet.setProgress(progress);
        // Wie im Spiel: halbes Tempo im Band, sobald die Falz zu mehr als der Hälfte steht.
        const speed = Math.abs(x) < 1.6 && progress >= 0.5 ? 0.8 : 1.6;
        x += speed * dt;
        if (x > 3.4) x = -3.4; // neue Runde: wieder links starten
        cycle += dt * speed * 7.5;
        walkLegs(beetle, cycle);
        evaluatePointThroughFolds(x, 0.15, 0, pos, quat, null, sheet.folds);
        holder.position.copy(pos);
        holder.quaternion.copy(quat);
      };
    },

    flip() {
      const sheet = createSheet(content, 'flip', -1);
      const beetle = createBeetleMesh(mats, false, true);
      const inner = new THREE.Group();
      inner.rotation.x = Math.PI; // Füße zeigen zum Blatt hoch
      inner.add(beetle);
      const holder = new THREE.Group();
      holder.add(inner);
      const stamp = createRing(0xb85346, 0.15, 0.28);
      stamp.position.set(1.5, 0.09, 0);
      stamp.visible = false;
      content.add(holder, stamp);
      frameCamera(0.8, 1);
      let stampAge = -1;
      let stampRound = -1;
      return (time, dt, progress) => {
        sheet.setProgress(progress);
        walkLegs(beetle, time * 6);
        evaluatePointThroughFolds(-2.2, -0.12, 0, pos, quat, null, sheet.folds);
        holder.position.copy(pos);
        holder.quaternion.copy(quat);
        const r = Math.floor(time / CYCLE);
        if (progress > 0.88 && stampRound !== r) {
          stampRound = r;
          stampAge = 0;
        }
        if (stampAge >= 0) {
          stampAge += dt;
          const t = stampAge / 0.42;
          stamp.visible = t < 1;
          if (t >= 1) stampAge = -1;
          else {
            stamp.scale.setScalar(1 + t * 3 * 3.5);
            stamp.material.opacity = 0.72 * (1 - t);
          }
        }
      };
    },

    kirigami() {
      createSheet(content, null);
      const group = new THREE.Group();
      const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.07, 1.58), mats.whitePaper);
      topPlate.position.y = 1.15;
      const legA = new THREE.Mesh(new THREE.BoxGeometry(1.58, 1.15, 0.07), mats.creamPaper);
      legA.position.set(0, 0.575, -0.76);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(1.58, 1.15, 0.07), mats.creamPaper);
      legB.position.set(0, 0.575, 0.76);
      group.add(topPlate, legA, legB);
      // Die Aussparung liegt außerhalb der skalierten Gruppe, sonst läge sie anfangs unter dem Blatt und würde mitten im Hub aufpoppen.
      const recess = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 1.52), new THREE.MeshBasicMaterial({ color: 0x252834, side: THREE.DoubleSide }));
      recess.rotation.x = -Math.PI / 2;
      recess.position.y = 0.03;

      const dash = new THREE.MeshBasicMaterial({ map: createDashTexture(), transparent: true, alphaTest: 0.5 });
      const cutGeo = new THREE.BoxGeometry(1.8, 0.02, 0.06);
      const cut = new THREE.Group();
      for (const [x, z, rot] of [[0, -0.9, 0], [0, 0.9, 0], [-0.9, 0, Math.PI / 2], [0.9, 0, Math.PI / 2]]) {
        const side = new THREE.Mesh(cutGeo, dash);
        side.position.set(x, 0.03, z);
        side.rotation.y = rot;
        cut.add(side);
      }

      const tower = makeTower('watchtower');
      const ring = createRing(0x52738c, 0.94, 1);
      content.add(recess, group, cut, tower, ring);
      frameCamera(0.8, 1);
      return (time, dt, progress) => {
        const s = 0.02 + 0.98 * progress;
        group.scale.y = s;
        tower.position.y = 1.18 * s;
        ring.position.y = 1.18 * s;
        ring.scale.setScalar(1.6 + (2.5 - 1.6) * progress);
        cut.visible = progress < 0.3;
        recess.visible = progress > 0.01;
      };
    },
  };

  function setUserPaused(v: boolean) {
    userPaused = v;
    pauseBtn.textContent = v ? '▶' : '⏸';
    pauseBtn.setAttribute('aria-label', v ? t('Animation fortsetzen') : t('Animation anhalten'));
  }

  function buildStage(entry: Entry) {
    stage = null;
    clearContent();
    demoTime = 0;
    resumeAt = 0;
    setUserPaused(false);
    rotates = entry.stage === 'turntable';
    stage = stages[entry.stage](entry);
  }

  // ---- Reiter, Liste, Detail

  const current = (): Entry => {
    const entry = byTab[view.tab].find((e) => e.id === view.sel[view.tab]);
    if (!entry) throw new Error(`Sammlung: Eintrag "${view.sel[view.tab]}" fehlt`);
    return entry;
  };

  function renderTabs() {
    for (const b of tabEls) {
      const on = b.dataset.tab === view.tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
      need(b.querySelector<HTMLElement>('.collection-count'), '.collection-count missing from index.html').textContent = String(byTab[b.dataset.tab as Tab].length);
    }
  }

  function renderList() {
    const item = (e: Entry) => `
      <button type="button" class="collection-item" data-id="${e.id}">
        <span class="swatch swatch-${SWATCH[e.id]}"></span>
        <span class="collection-item-text"><strong>${e.name}</strong><small>${e.role}</small></span>
        <span class="collection-item-cost">${t('{n} Papier', { n: e.cost })}</span>
      </button>`;
    listEl.innerHTML = byTab[view.tab].map(item).join('');
  }

  function showEntry() {
    const entry = current();
    for (const el of listEl.querySelectorAll<HTMLElement>('.collection-item')) {
      const on = el.dataset.id === entry.id;
      el.classList.toggle('active', on);
      el.setAttribute('aria-current', String(on));
      if (on) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    textEl.innerHTML = detailHtml(entry);
    buildStage(entry);
  }

  function select(id: string) {
    if (id === view.sel[view.tab]) return;
    view.sel[view.tab] = id;
    showEntry();
  }

  function setTab(tab: Tab) {
    if (tab === view.tab) return;
    view.tab = tab;
    renderTabs();
    renderList();
    showEntry();
  }

  function step(d: number) {
    const rows = byTab[view.tab];
    const i = rows.findIndex((e) => e.id === view.sel[view.tab]);
    select(rows[(i + d + rows.length) % rows.length].id);
  }

  // ---- Schleife und Tastatur (nur solange offen)

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;
    if (!stage) return;
    // Beim Ziehen und 3 s danach steht die Animation im aktuellen Zustand.
    const run = !userPaused && !dragging && now >= resumeAt;
    if (run) demoTime += dt;
    stage(demoTime, run ? dt : 0, loopProgress(demoTime));
    controls.autoRotate = rotates && run;
    controls.autoRotateSpeed = reducedMotion.matches ? 1.25 : 2.5;
    controls.update(dt);
    renderer.render(scene, camera);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    }
  }

  // Alles hinter dem Overlay aus der Tab-Reihenfolge nehmen, damit Leertaste/Enter dort nichts auslöst.
  const behind = () => ([...document.body.children] as HTMLElement[]).filter((el) => el !== overlay);

  function open() {
    if (opened) return;
    opened = true;
    overlay.classList.remove('hidden');
    overlay.inert = false; // the main menu marks every other overlay inert, the collection included
    for (const el of behind()) el.inert = true;
    onOpen();
    window.addEventListener('keydown', onKeyDown);
    ensureRenderer();
    hintEl.textContent = window.matchMedia('(pointer: fine)').matches
      ? t('Ziehen zum Drehen · Scrollen oder Pinch zum Zoomen · Doppelklick setzt zurück')
      : t('Wischen zum Drehen · Pinch zum Zoomen · Doppeltipp setzt zurück');
    renderTabs();
    renderList();
    showEntry();
    card.focus({ preventScroll: true });
    lastNow = performance.now();
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function close() {
    if (!opened) return;
    opened = false;
    cancelAnimationFrame(raf);
    raf = 0;
    // Läuft noch ein Zug, beendet ihn ein pointercancel, sonst bliebe der Zeiger in den Controls hängen.
    for (const pointerId of activePointers) canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId }));
    activePointers.clear();
    window.removeEventListener('keydown', onKeyDown);
    overlay.classList.add('hidden');
    for (const el of behind()) el.inert = false;
    onClose();
  }

  // ---- Klicks

  for (const b of tabEls) b.addEventListener('click', () => setTab(b.dataset.tab as Tab));
  byId('collection-close').addEventListener('click', close);
  pauseBtn.addEventListener('click', () => setUserPaused(!userPaused));
  listEl.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.collection-item');
    const id = b?.dataset.id;
    if (id) select(id);
  });
  // Ein Zug, der im Dialog beginnt und auf dem Hintergrund endet, soll nicht schließen.
  let pressedInside = false;
  overlay.addEventListener('pointerdown', (e) => {
    pressedInside = e.target !== overlay;
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && !pressedInside) close();
    pressedInside = false;
  });

  return { open, close, toggle: () => (opened ? close() : open()), isOpen: () => opened };
}
