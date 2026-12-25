// The folded sheet itself: both paper faces, unfolded tabs, crease lines, the roads on both faces and the ghost fold preview.
import * as THREE from 'three';
import type { Level } from '../levels.ts';
import { BOARD_SIZE, GRID_N, TILE_SIZE } from '../gameDefs.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../foldEngine.ts';
import type { FoldInput, FoldType } from '../foldEngine.ts';
import {
  createBoardBottomTexture, createBoardTopTexture, createWashiBumpTexture, loadStudioTextures, setBoardPaperImage,
} from '../paperMaterials.ts';
import { createRoadStrip, type RoadStrip } from '../roadStrip.ts';
import type { PaperMats } from '../origamiModels.ts';
import type { Route, RouteDetour } from '../sim/route.ts';
import { foldLineKey, mirrorAcross, onFlap, underFlap } from '../sim/rules.ts';
import type { CreaseLine, PaperTab, SimFold } from '../sim/types.ts';
import { createRibbon, createShimmerTexture, createShowThroughTexture } from './ribbon.ts';
import type { Ribbon } from './ribbon.ts';
import { PAPER, atRest, pull, spring } from './spring.ts';
import type { Spring } from './spring.ts';
import type { createFx } from './fx.ts';
import { createShoji } from './shoji.ts';
import { createVeils } from './veil.ts';
import { SHEET_CELL, createSheetGeometry, pointOnSheet, updateNormals } from './sheetGrid.ts';

const TOP_Y = 0.015; // flat heights of the two paper faces
const BOTTOM_Y = -0.028;
const PAPER_SEGS = BOARD_SIZE / SHEET_CELL;
const CREASE_SEGS = 32; // half units, so the line bends at the feet of a pleat too
const ROAD_WIDTH = 0.9;
const SHOW_THROUGH = 0.42; // opacity of the hidden road on the top side
const SHOW_THROUGH_HOVERED = 1;
const SHIMMER_SECONDS = 1.5;
/** The bone folder scores the line before anything moves. */
const SCORE_SECONDS = 0.12;
/** How far the sheet leans the wrong way meanwhile; the spring gets about half of it done. */
const LEAN = 0.11;
/** How fast a fold swings, in radians a second: a flip has the longer way. Both are through when the sim counts them as shut. */
const STIFF = { wall: 13.5, pleat: 13.5, flip: 9.2 };
/** Past upright a closing flap falls: it aims this far through the paper below and slaps onto it. */
const SLAP = 1.35;
const REBOUND = 0.3;
/** Seconds the free edge is behind its crease. */
const LAG = 0.055;
/** The free edge of a shut flap keeps this much air. */
const AIR = 0.07;
const TILE_CELLS = PAPER_SEGS / GRID_N;
/** The desk lies close under the sheet: a cut tile cannot hang lower than this. */
const SAG_ANGLE = 0.075;

/** A road on the back with everything that hints at it. */
interface DetourView {
  detour: RouteDetour;
  strip: RoadStrip;
  showThrough: Ribbon;
  /** The same road where the flap would put it, on the board as it lies now. */
  landing: RoadStrip;
}

/** A tile cut out on three sides; it hangs from its far side (-z). */
export interface CutTile {
  x: number;
  z: number;
  /** 0 level with the sheet, 1 hanging. */
  sag: number;
}

interface TabView {
  tab: PaperTab;
  geo: THREE.PlaneGeometry;
  base: Float32Array;
  mesh: THREE.Mesh;
  progress: number;
}

/** A hand on the paper: how far it has the flap, how much further it pulls (0..1), and whether the paper refuses. */
export interface Hand {
  to: number;
  strain: number;
  refuses: boolean;
}
/** From the crease to the farthest corner of its flap. */
export const flapReach = ({ px, pz, nx, nz }: CreaseLine) => (BOARD_SIZE / 2) * (Math.abs(nx) + Math.abs(nz)) - (px * nx + pz * nz);

type HeldLine = CreaseLine & Pick<SimFold, 'type' | 'a' | 'b'>;

/** One crease as it is drawn. The sim only says open or shut; this is the paper that swings there. */
interface Move {
  /** The level's fold, or the line of one that is only held so far or has just been taken away. */
  fold: SimFold | HeldLine;
  drawn: FoldInput & { curl: number };
  turn: Spring;
  curl: Spring;
  /** From the crease to the farthest corner that moves. */
  reach: number;
  shut: boolean;
  /** Seconds of scoring left. */
  score: number;
  hand: Hand | null;
  /** Under 1 for a flap that fell from the hand half shut: the stamp of the sim still needs its time. */
  pace: number;
}

export function createPaper(scene: THREE.Object3D, mats: PaperMats, firstRoads: THREE.Vector2[][], fx: ReturnType<typeof createFx>) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let roads = firstRoads;
  let levelFolds: SimFold[] = [];
  /** In the order they were folded; the sheet, and everything on it, stands on their `drawn` states alone. */
  let moves: Move[] = [];
  let folds: FoldInput[] = [];
  /** The whole sheet hops when a flap slaps down. */
  let hop = spring();
  let dirty = true;
  /** Counts the changes of the drawn folds, for whoever keeps something that depends on them. */
  let version = 0;
  let clock = 0;

  let damp: Parameters<typeof createBoardTopTexture>[3];
  let topTex = createBoardTopTexture(roads, BOARD_SIZE);
  let botTex = createBoardBottomTexture(roads, BOARD_SIZE);
  const topGeo = createSheetGeometry();
  const botGeo = createSheetGeometry();
  const basePositions = new Float32Array(topGeo.attributes.position.array);

  const strongWashiBump = createWashiBumpTexture(512);
  const topMat = new THREE.MeshPhysicalMaterial({
    map: topTex,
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
  const botMat = new THREE.MeshPhysicalMaterial({
    map: botTex,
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

  const { deskTex, washiBumpTex } = loadStudioTextures(() => {
    showRoad();
    // Also upgrade all shared origami paper & gold-foil materials with the washi fiber bump map
    for (const m of Object.values(mats)) {
      if (m instanceof THREE.MeshStandardMaterial && m.bumpMap) {
        m.bumpMap = washiBumpTex;
        m.needsUpdate = true;
      }
    }
  });

  const addFace = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  const topMesh = addFace(topGeo, topMat);
  const botMesh = addFace(botGeo, botMat);

  const tabs: TabView[] = [];
  const creases = new Map<SimFold, THREE.Line>();

  // The preview of the hovered crease.
  const ghostGeo = createSheetGeometry();
  const ghostBase = new Float32Array(ghostGeo.attributes.position.array);
  const shoji = createShoji(scene, [{ geo: botGeo, mat: botMat }, { geo: topGeo, mat: topMat }]);
  topMesh.onBeforeRender = (_renderer, _scene, camera) => shoji.look(camera);
  const veils = createVeils(scene, topGeo, ghostGeo);
  let lastGhostKey = '';

  const showThroughTex = createShowThroughTexture();
  let detours: DetourView[] = [];
  let hoveredDetour: DetourView | null = null;
  /** Lights that run once along a ribbon. */
  interface Glint { ribbon: Ribbon; seconds: number; y: number; age: number }
  const glints = new Set<Glint>();
  let newWay: Glint | null = null;
  const shimmerBase = createShimmerTexture();
  const shimmerMap = () => {
    const map = shimmerBase.clone();
    map.offset.x = 0.66;
    return map;
  };
  function addGlint(ribbon: Ribbon, seconds: number, y: number, age = 0) {
    ribbon.mesh.material.blending = THREE.AdditiveBlending;
    scene.add(ribbon.mesh);
    const glint = { ribbon, seconds, y, age };
    glints.add(glint);
    return glint;
  }
  function endGlint(glint: Glint | null) {
    if (!glint || !glints.delete(glint)) return;
    scene.remove(glint.ribbon.mesh);
    glint.ribbon.mesh.material.map!.dispose();
    glint.ribbon.dispose();
  }
  function runGlints(rawDt: number) {
    for (const glint of glints) {
      glint.age += rawDt;
      const k = glint.age / glint.seconds;
      if (k >= 1) {
        endGlint(glint);
        continue;
      }
      glint.ribbon.mesh.material.map!.offset.x = 0.66 - 1.3 * Math.max(0, k);
      glint.ribbon.place(evalStrip, glint.y);
    }
  }

  function showDetours(list: RouteDetour[]) {
    for (const v of detours) {
      scene.remove(v.strip.group, v.showThrough.mesh, v.landing.group);
      for (const part of [v.strip, v.showThrough, v.landing]) part.dispose();
    }
    hoveredDetour = null;
    detours = list.map((detour) => {
      const strip = createRoadStrip(detour.path.points, { gold: true, under: true, height: 0.02 });
      const landed = detour.path.points.map((p) => mirrorAcross(detour.line, p.x, p.y));
      const landing = createRoadStrip(landed, { gold: true, height: 0.16 });
      const showThrough = createRibbon(detour.path.points, ROAD_WIDTH, showThroughTex, 1.6);
      showThrough.mesh.material.opacity = SHOW_THROUGH;
      landing.group.visible = false;
      landing.group.traverse((o) => void (o.castShadow = false));
      scene.add(strip.group, showThrough.mesh, landing.group);
      return { detour, strip, showThrough, landing };
    });
    dirty = true;
  }

  function evalSheet(x: number, y: number, z: number, out: THREE.Vector3, quat: THREE.Quaternion | null = null) {
    evaluatePointThroughFolds(x, y, z, out, quat, null, folds);
    out.y += hop.x;
    return out;
  }
  let cutTiles: CutTile[] = [];
  const _sag = new THREE.Quaternion();
  const ACROSS = new THREE.Vector3(1, 0, 0);
  /** Board position (and orientation) of a point of the flat sheet, or of a tile that hangs from it. */
  function evalAt(x: number, y: number, z: number, out: THREE.Vector3, quat: THREE.Quaternion | null = null) {
    const tile = cutTiles.find((c) => Math.abs(x - c.x) < TILE_SIZE / 2 && Math.abs(z - c.z) < TILE_SIZE / 2);
    if (!tile) return evalSheet(x, y, z, out, quat);
    const hinge = tile.z - TILE_SIZE / 2;
    const [sin, cos] = [Math.sin(tile.sag * SAG_ANGLE), Math.cos(tile.sag * SAG_ANGLE)];
    evalSheet(x, y * cos - (z - hinge) * sin, hinge + (z - hinge) * cos + y * sin, out, quat);
    quat?.multiply(_sag.setFromAxisAngle(ACROSS, tile.sag * SAG_ANGLE));
    return out;
  }
  /** The same point on the paper as it is drawn, whose flat triangles cut corners that evalAt does not. */
  const evalStrip = (x: number, y: number, z: number, out: THREE.Vector3) =>
    y > 0 ? pointOnSheet(topGeo, x, z, y - TOP_Y, out) : pointOnSheet(botGeo, x, z, y - BOTTOM_Y, out);
  // The flap rises to its full height only one paper cell away from its crease; up to there it presses the road flat.
  // So does the tuck in the corner of two crossing walls, which folds the sheet onto itself.
  const evalMainRoad = (x: number, y: number, z: number, out: THREE.Vector3) => {
    const past = (f: FoldInput) => (x - f.px) * f.nx + (z - f.pz) * f.nz;
    const walls = folds.filter((f) => f.type === 'wall' && f.progress > 0.5 && past(f) > 0.01);
    const pressed = walls.some((f) => Math.abs(f.nx * walls[0].nx + f.nz * walls[0].nz) < 0.25)
      || folds.some((f) => f.type === 'flip' && f.progress > 0.97 && past(f) <= 0 && past(f) > -SHEET_CELL - 0.01);
    evalStrip(x, pressed ? Math.min(y, 0.017) : y, z, out);
  };
  /** The pale rim of a shut flip is the top face sticking out through the flap's first rise. Along a diagonal it would be jagged, so there it sinks in. */
  const topHeight = (x: number, z: number) => {
    const f = folds.find((f) => f.type === 'flip' && f.nx * f.nz !== 0 && Math.abs((x - f.px) * f.nx + (z - f.pz) * f.nz) < 0.01);
    return f ? THREE.MathUtils.lerp(TOP_Y, BOTTOM_Y + 0.002, THREE.MathUtils.smoothstep(f.progress, 0.92, 1)) : TOP_Y;
  };

  let roadStrips: RoadStrip[] = [];
  function showRoad() {
    topTex.dispose();
    botTex.dispose();
    topTex = createBoardTopTexture(roads, BOARD_SIZE, undefined, damp);
    botTex = createBoardBottomTexture(roads, BOARD_SIZE);
    for (const strip of roadStrips) {
      scene.remove(strip.group);
      strip.dispose();
    }
    roadStrips = roads.map((road) => createRoadStrip(road));
    for (const strip of roadStrips) {
      scene.add(strip.group);
      strip.update(evalMainRoad);
    }
    showDetours(detours.map((v) => v.detour));
    const [glowBot, glowTop] = shoji.materials;
    for (const m of [topMat, glowTop]) Object.assign(m, { map: topTex, bumpMap: washiBumpTex, bumpScale: 0.14, needsUpdate: true });
    for (const m of [botMat, glowBot]) Object.assign(m, { map: botTex, bumpMap: washiBumpTex, bumpScale: 0.10, needsUpdate: true });
  }

  function deform(geo: THREE.BufferGeometry, place: (i: number, out: THREE.Vector3) => void) {
    const { position } = geo.attributes;
    const p = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      place(i * 3, p);
      position.setXYZ(i, p.x, p.y, p.z);
    }
    position.needsUpdate = true;
    updateNormals(geo);
  }

  // The two faces of each cut tile, and the dark gap around them. The sheet itself loses those cells.
  const gapMat = new THREE.MeshBasicMaterial({ color: 0x1b1a22, side: THREE.DoubleSide });
  const fullIndex = Uint32Array.from(topGeo.index!.array);
  let flaps: { key: string; tile: CutTile; geos: THREE.PlaneGeometry[]; base: Float32Array; group: THREE.Group }[] = [];
  function cutOut(tile: CutTile, key: string) {
    const tileGeo = (size: number, segs: number) => new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2).translate(tile.x, 0, tile.z) as THREE.PlaneGeometry;
    const geos = [tileGeo(TILE_SIZE - 0.2, TILE_CELLS), tileGeo(TILE_SIZE - 0.2, TILE_CELLS), tileGeo(TILE_SIZE, 1)];
    const { position, uv } = geos[0].attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / BOARD_SIZE + 0.5, 0.5 - position.getZ(i) / BOARD_SIZE);
    geos[1].setAttribute('uv', uv);
    const group = new THREE.Group();
    // A tile on standing paper glows with it; its twins are drawn once the picture behind the sheet is taken.
    const [glowBot, glowTop] = shoji.materials;
    const lit = [new THREE.Mesh(geos[0], glowTop), new THREE.Mesh(geos[1], glowBot)];
    for (const m of lit) m.renderOrder = 6;
    group.add(new THREE.Mesh(geos[0], topMat), new THREE.Mesh(geos[1], botMat), new THREE.Mesh(geos[2], gapMat), ...lit);
    group.children.forEach((m, i) => {
      m.castShadow = i < 2;
      m.receiveShadow = i !== 2;
    });
    scene.add(group);
    return { key, tile, geos, base: new Float32Array(position.array), group };
  }
  function showCutTiles(tiles: CutTile[]) {
    if (!tiles.length && !cutTiles.length) return;
    const keyOf = (c: CutTile) => `${c.x},${c.z}`;
    const changed = tiles.map(keyOf).join('|') !== flaps.map((f) => f.key).join('|');
    cutTiles = tiles;
    if (changed) {
      for (const f of flaps) {
        scene.remove(f.group);
        f.geos.forEach((g) => g.dispose());
      }
      flaps = tiles.map((c) => cutOut(c, keyOf(c)));
      for (const geo of [topGeo, botGeo]) {
        const index = geo.index!;
        index.array.set(fullIndex);
        for (const c of tiles) {
          const [col, row] = [c.x, c.z].map((v) => Math.round(((v - TILE_SIZE / 2) / BOARD_SIZE + 0.5) * PAPER_SEGS));
          for (let r = row; r < row + TILE_CELLS; r++) index.array.fill(0, (r * PAPER_SEGS + col) * 6, (r * PAPER_SEGS + col + TILE_CELLS) * 6);
        }
        index.needsUpdate = true;
      }
    }
    for (const { geos, base } of flaps) {
      deform(geos[0], (i, out) => evalAt(base[i], 0.015, base[i + 2], out));
      deform(geos[1], (i, out) => evalAt(base[i], -0.028, base[i + 2], out));
    }
    for (const { tile, geos } of flaps) {
      const h = TILE_SIZE / 2;
      deform(geos[2], (i, out) => evalSheet(tile.x + (i % 6 ? h : -h), -0.165, tile.z + (i < 6 ? -h : h), out));
    }
  }

  function addMove(fold: SimFold | HeldLine, shut: boolean) {
    const { type, px, pz, nx, nz } = fold;
    const reach = type === 'pleat' ? 1.5 : flapReach(fold);
    const m: Move = {
      fold, drawn: { type, px, pz, nx, nz, progress: shut ? 1 : 0, curl: 0 }, turn: spring(shut ? 1 : 0), curl: spring(), reach, shut, score: 0, hand: null, pace: 1,
    };
    m.curl.x = m.drawn.curl = restCurl(m);
    moves.push(m);
    return m;
  }
  const restCurl = ({ drawn, reach, shut }: Move) => (shut && drawn.type === 'flip' ? (2 * AIR) / reach ** 2 : 0);
  const isShutInLevel = ({ fold }: Move) => levelFolds.includes(fold as SimFold) && (fold as SimFold).active;
  const moveOf = (line: FoldInput | HeldLine) => moves.find((m) => m.fold === line);

  /** Lets go of the crease: fibres come loose along it. */
  function puff({ fold: { a, b } }: Move) {
    if (reducedMotion.matches) return;
    fx.spawnFibres(Array.from({ length: 12 }, (_, i) => {
      const k = (i + Math.random()) / 12;
      return evalAt(a.x + (b.x - a.x) * k, 0.06, a.y + (b.y - a.y) * k, new THREE.Vector3());
    }));
  }

  /** Swings one crease on by `dt` and says whether the paper has moved. */
  function swing(m: Move, dt: number) {
    const calm = reducedMotion.matches;
    const { turn, curl, hand, reach, drawn: { type } } = m;
    const shut = isShutInLevel(m);
    if (shut !== m.shut) {
      m.shut = shut;
      if (levelFolds.includes(m.fold as SimFold) && !calm) {
        m.score = SCORE_SECONDS;
        addGlint(createRibbon([m.fold.a, m.fold.b], 0.5, shimmerMap()), SCORE_SECONDS * 1.6, 0.06);
      }
    }
    const rest = shut ? 1 : 0;
    const full = type === 'flip' ? Math.PI : Math.PI / 2;
    const bendRest = restCurl(m);
    if (hand) {
      const tremble = hand.refuses && !calm ? hand.strain * 0.012 * Math.sin(clock * 70) : 0;
      pull(turn, hand.to + tremble, 30, 1, dt);
      // The far paper is in the hand and goes ahead; a pleat bulges.
      const ahead = type === 'pleat' ? 0.5 : shut ? 0.9 : -0.9;
      pull(curl, calm ? 0 : (ahead * hand.strain) / reach, 30, 1, dt);
    } else if (m.score > 0) {
      m.score -= dt;
      pull(turn, shut ? -LEAN : 1 + LEAN, STIFF[type], PAPER, dt);
      if (m.score <= 0) puff(m);
    } else {
      const falls = type === 'flip' && shut && turn.x > 0.5;
      // Without its swing a spring arrives late; calm movement is stiffer to keep the time of the sim.
      pull(turn, falls ? SLAP : rest, STIFF[type] * m.pace * (calm ? 1.5 : 1), calm ? 1 : PAPER, dt);
      pull(curl, calm ? 0 : bendRest + ((type === 'pleat' ? Math.abs(turn.v) : turn.v) * LAG * full) / reach, 26, 0.5, dt);
    }
    if (type === 'flip' && turn.x >= 1) {
      turn.x = 1;
      if (turn.v > 1.5 && !hand && !calm) {
        hop.v += turn.v * 0.06 * reach;
        turn.v *= -REBOUND;
      } else turn.v = Math.min(0, turn.v);
    }
    const still = !hand && m.score <= 0 && atRest(turn, rest) && atRest(curl, bendRest);
    if (still) Object.assign(m, { turn: spring(rest), curl: spring(bendRest), pace: 1 });
    const { progress, curl: was } = m.drawn;
    m.drawn.progress = m.turn.x;
    m.drawn.curl = m.curl.x;
    return progress !== m.turn.x || was !== m.curl.x;
  }

  /** A copy that updateFoldFrames can work on without touching the drawn fold. */
  const withoutFrame = ({ type, px, pz, nx, nz, progress, curl }: FoldInput) => ({ type, px, pz, nx, nz, progress, curl });

  function swingAll(dt: number) {
    clock += dt;
    for (const f of levelFolds) if (!moveOf(f)) addMove(f, false);
    let moving = !atRest(hop, 0);
    if (moving) pull(hop, 0, 36, 0.4, dt);
    else hop = spring();
    for (const m of moves) moving = swing(m, dt) || moving;
    const gone = (m: Move) => !levelFolds.includes(m.fold as SimFold) && !m.hand && m.turn.x === 0 && m.turn.v === 0 && m.curl.x === 0;
    if (!moving && !dirty) return;
    moves = moves.filter((m) => !gone(m));
    showMoves();
    dirty = true;
  }
  function showMoves() {
    folds = moves.map((m) => m.drawn);
    updateFoldFrames(folds);
    shoji.raise(folds);
    veils.shade(folds);
    version++;
  }

  function deformTab({ geo, base, progress, tab: { cfg } }: TabView) {
    const unfoldAngle = (1 - progress) * Math.PI * 0.96;
    const cosU = Math.cos(unfoldAngle);
    const sinU = Math.sin(unfoldAngle);
    deform(geo, (i, out) => {
      const bx = base[i];
      const bz = base[i + 2];
      const d = (cfg.axis === 'x' ? bx : bz) - cfg.hinge;
      const along = cfg.hinge + d * cosU;
      evalAt(cfg.axis === 'x' ? along : bx, 0.015 + Math.abs(d) * sinU, cfg.axis === 'x' ? bz : along, out);
    });
  }

  return {
    deskTex,
    evalAt,
    showCutTiles,

    /** Where a walker's feet are at height `y` of the flat sheet: on the drawn road, with the paper's tilt. */
    standAt(x: number, y: number, z: number, out: THREE.Vector3, quat: THREE.Quaternion | null = null) {
      evalAt(x, y, z, out, quat);
      evalStrip(x, y, z, out);
      return out;
    },

    /** Starts a level: its road, its folds, no tabs and no creases. `levelFolds` is read live every frame. */
    reset(routes: Route[], newFolds: SimFold[], { wet, roadTiles }: Pick<Level, 'wet' | 'roadTiles'>) {
      for (const { mesh, geo } of tabs) {
        scene.remove(mesh);
        geo.dispose();
      }
      tabs.length = 0;
      for (const f of [...creases.keys()]) this.removeCrease(f);
      showCutTiles([]);
      moves = [];
      hop = spring();
      roads = routes.map((r) => r.main.points);
      damp = wet && { wet, road: roadTiles };
      levelFolds = newFolds;
      for (const f of newFolds) addMove(f, f.active);
      showMoves();
      dirty = true;
      for (const glint of glints) endGlint(glint);
      showRoad();
      showDetours(routes[0].detours);
    },

    /** Swaps the photographed paper under the road and grid of the top side; null is the default washi. */
    setBoardImage(image: HTMLImageElement | null) {
      setBoardPaperImage(image);
      topTex.dispose();
      topTex = createBoardTopTexture(roads, BOARD_SIZE, undefined, damp);
      for (const m of [topMat, shoji.materials[1]]) Object.assign(m, { map: topTex, needsUpdate: true });
    },

    addTab(tab: PaperTab) {
      const { w, d, cx, cz, axis } = tab.cfg;
      const geo = new THREE.PlaneGeometry(w, d, axis === 'x' ? 8 : tab.len * 8, axis === 'z' ? 8 : tab.len * 8);
      geo.rotateX(-Math.PI / 2);
      geo.translate(cx, 0, cz);
      const mesh = new THREE.Mesh(geo, tab.biome === 'vellum' ? mats.vellum : mats.goldFoil);
      mesh.castShadow = tab.biome === 'gold';
      mesh.receiveShadow = true;
      scene.add(mesh);
      tabs.push({ tab, geo, base: new Float32Array(geo.attributes.position.array), mesh, progress: 0 });
    },

    addCrease(fold: SimFold) {
      const geo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: CREASE_SEGS + 1 }, () => new THREE.Vector3()));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xb85346 }));
      scene.add(line);
      creases.set(fold, line);
      dirty = true;
      // The flap the player has in hand becomes this fold, as it hangs.
      const held = moves.find((m) => m.hand && foldLineKey(m.fold.type, m.fold) === foldLineKey(fold.type, fold));
      if (held) held.fold = fold;
    },

    /** The crease line goes at once, the paper springs back on its own: `swing` finds the fold gone from the level. */
    removeCrease(fold: SimFold) {
      const line = creases.get(fold);
      if (!line) return;
      scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      creases.delete(fold);
      dirty = true;
    },

    /** Puts a hand on a crease, also on one that is not folded yet. It moves from the next frame on. */
    hold(line: SimFold | HeldLine, hand: Hand) {
      (moveOf(line) ?? addMove(line, false)).hand = hand;
    },
    /** Takes the hand away. Whatever the sim has decided by now, the flap swings there from where it is, with `kick` when it takes over. */
    letGo(line: SimFold | HeldLine, kick = 0) {
      const m = moves.find((m) => m.hand && foldLineKey(m.fold.type, m.fold) === foldLineKey(line.type, line));
      if (!m) return;
      m.hand = null;
      m.shut = isShutInLevel(m);
      if (!kick) return;
      m.turn.v += kick;
      if (m.drawn.type === 'flip' && m.shut) m.pace = 0.6;
      puff(m);
    },
    /** Where a flat point of the sheet would be with this crease `share` of the way shut, everything else as it lies now. */
    trace(line: SimFold | HeldLine, x: number, z: number, share: number, out: THREE.Vector3) {
      const { type, px, pz, nx, nz } = line;
      const own = moveOf(line)?.drawn;
      const there = { type, px, pz, nx, nz, progress: share, curl: 0 };
      const list = own ? folds.map((f) => (f === own ? there : withoutFrame(f))) : [...folds.map(withoutFrame), there];
      updateFoldFrames(list);
      evaluatePointThroughFolds(x, 0, z, out, null, null, list);
      return out;
    },
    version: () => version,
    /** How fast the paper moves at a flat point, in units a second. */
    motionAt(x: number, z: number) {
      let fastest = Math.abs(hop.v);
      for (const { turn, drawn: f, reach } of moves) {
        const d = (x - f.px) * f.nx + (z - f.pz) * f.nz;
        const arm = f.type === 'pleat' ? Math.max(0, reach - Math.abs(d)) : d;
        if (arm > 0) fastest = Math.max(fastest, Math.abs(turn.v) * arm * (f.type === 'flip' ? Math.PI : Math.PI / 2));
      }
      return fastest;
    },
    /** What is hidden until a fold moves, for units.warmUp. */
    samples: () => [...shoji.meshes, ...veils.meshes].map((mesh) => {
      const sample = mesh.clone();
      sample.visible = true;
      return sample;
    }),

    /** Shows the part that would move, as it would stand or lie, marks where it is now, and for a flip what it would cover. */
    showGhost(cand: CreaseLine, type: FoldType) {
      const flip = type === 'flip';
      hoveredDetour = (flip && detours.find((v) => v.detour.fold === foldLineKey('flip', cand))) || null;
      if (hoveredDetour) {
        hoveredDetour.landing.group.visible = true;
        hoveredDetour.landing.update(evalStrip);
      }
      const key = `${type}|${cand.px}|${cand.pz}|${cand.nx}|${cand.nz}|${version}`;
      veils.mark(cand, type);
      if (key === lastGhostKey) return;
      lastGhostKey = key;
      const combined = [...folds, { type, px: cand.px, pz: cand.pz, nx: cand.nx, nz: cand.nz, progress: 1.0, curl: 0 }];
      updateFoldFrames(combined);
      deform(ghostGeo, (i, out) => {
        const x = ghostBase[i];
        const z = ghostBase[i + 2];
        evaluatePointThroughFolds(x, flip ? -0.06 : 0.06, z, out, null, combined.length, combined);
      });
    },
    hideGhost() {
      veils.clear();
      if (hoveredDetour) hoveredDetour.landing.group.visible = false;
      hoveredDetour = null;
    },

    /** Runs a light along the way walkers take from now on: the printed road, or the old stretch once the flap is open. */
    showNewWay(route: Route, index: number, open: boolean) {
      endGlint(newWay);
      const { path, from, to } = route.detours[index];
      const corners: THREE.Vector2[] = [];
      let at = 0;
      route.main.points.forEach((p, i, all) => {
        if (i) at += p.distanceTo(all[i - 1]);
        if (at > from && at < to) corners.push(p);
      });
      const ribbon = createRibbon(open ? [route.main.sample(from), ...corners, route.main.sample(to)] : path.points, ROAD_WIDTH, shimmerMap());
      newWay = addGlint(ribbon, SHIMMER_SECONDS, open ? 0.085 : -0.056, open ? -0.5 : 0); // opening takes half a second to clear the old road
    },

    /**
     * Room between the two layers where a flip closes over the top face at a flat point, and the point of the flap that
     * lies there. Null where no flip is past upright.
     */
    layersAt(x: number, z: number): { gap: number; flap: THREE.Vector2 } | null {
      for (const f of folds) {
        if (f.type !== 'flip' || f.progress <= 0.5) continue;
        const flap = onFlap(f, x, z) ? new THREE.Vector2(x, z) : underFlap(f, x, z) ? mirrorAcross(f, x, z) : null;
        if (!flap) continue;
        const p = new THREE.Vector3();
        evalAt(flap.x, 0, flap.y, p);
        return { gap: p.y, flap };
      }
      return null;
    },

    /** Flat sheet coordinates under the ray, or null when it misses the paper. */
    pick(raycaster: THREE.Raycaster): { x: number; z: number } | null {
      const hit = raycaster.intersectObjects([topMesh, botMesh, ...tabs.map((v) => v.mesh)], false)[0];
      if (!hit?.uv) return null;
      const { cx, cz, w, d } = tabs.find((v) => v.mesh === hit.object)?.tab.cfg ?? { cx: 0, cz: 0, w: BOARD_SIZE, d: BOARD_SIZE };
      return { x: cx + (hit.uv.x - 0.5) * w, z: cz + (0.5 - hit.uv.y) * d };
    },

    /** Re-deforms the paper when a fold or a tab has moved. */
    update(rawDt: number) {
      swingAll(rawDt);
      for (const v of tabs) {
        if (v.progress >= 1) continue;
        v.progress = Math.min(1, v.progress + rawDt * 2.0);
        dirty = true;
      }
      for (const v of detours) {
        const { material } = v.showThrough.mesh;
        material.opacity += ((v === hoveredDetour ? SHOW_THROUGH_HOVERED : SHOW_THROUGH) - material.opacity) * Math.min(1, rawDt * 9);
      }
      if (!dirty) return runGlints(rawDt);
      dirty = false;

      deform(topGeo, (i, out) => evalSheet(basePositions[i], topHeight(basePositions[i], basePositions[i + 2]), basePositions[i + 2], out));
      // The underside at true negative thickness, so 180° flips invert cleanly without Z-fighting
      deform(botGeo, (i, out) => evalSheet(basePositions[i], BOTTOM_Y, basePositions[i + 2], out));
      tabs.forEach(deformTab);
      const p = new THREE.Vector3();
      for (const [f, line] of creases) {
        const { position } = line.geometry.attributes;
        for (let s = 0; s <= CREASE_SEGS; s++) {
          const k = s / CREASE_SEGS;
          evalAt(f.a.x + (f.b.x - f.a.x) * k, 0.045, f.a.y + (f.b.y - f.a.y) * k, p);
          position.setXYZ(s, p.x, p.y, p.z);
        }
        position.needsUpdate = true;
      }
      for (const strip of roadStrips) strip.update(evalMainRoad);
      for (const v of detours) {
        v.strip.update(evalStrip);
        v.showThrough.place(evalStrip, 0.022);
      }
      runGlints(rawDt);
    },
  };
}

export type Paper = ReturnType<typeof createPaper>;
