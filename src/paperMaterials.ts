import * as THREE from 'three';
import type { Point2 } from './gameDefs.ts';

let cachedWashiImage: CanvasImageSource | null = null;
let boardPaperImage: CanvasImageSource | null = null; // shop skin for the board's top side; null = the default washi

export function getWashiImage(): CanvasImageSource | null {
  return cachedWashiImage;
}

export function setBoardPaperImage(image: CanvasImageSource | null): void {
  boardPaperImage = image;
}

function get2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  return ctx;
}

/**
 * Loads the Nano Banana 3 generated Washi paper & woven linen desk textures.
 * Calls onWashiReady(img) once the Washi cardstock image is ready so board
 * canvas textures can redraw with real organic Japanese paper fibers.
 */
export function loadStudioTextures(onWashiReady?: (img: CanvasImageSource) => void) {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  const loader = new THREE.TextureLoader();

  const deskTex = loader.load(`${base}textures/desk_linen.jpg`);
  deskTex.colorSpace = THREE.SRGBColorSpace;
  deskTex.wrapS = THREE.RepeatWrapping;
  deskTex.wrapT = THREE.RepeatWrapping;
  deskTex.repeat.set(5, 5);
  deskTex.anisotropy = 8;

  const washiBumpTex = loader.load(`${base}textures/washi_cream.jpg`, (tex) => {
    const img = tex.image as CanvasImageSource;
    cachedWashiImage = img;
    if (onWashiReady) onWashiReady(img);
  });
  washiBumpTex.wrapS = THREE.RepeatWrapping;
  washiBumpTex.wrapT = THREE.RepeatWrapping;
  washiBumpTex.repeat.set(1, 1);
  washiBumpTex.anisotropy = 8;

  return { deskTex, washiBumpTex };
}

/**
 * Soft radial contact-shadow texture placed underneath origami towers so
 * they sit grounded on the paper sheet with realistic ambient occlusion.
 */
export function createContactShadowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = get2d(canvas);
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, r * 0.15, r, r, r);
  grad.addColorStop(0, 'rgba(38, 30, 22, 0.34)');
  grad.addColorStop(0.55, 'rgba(38, 30, 22, 0.16)');
  grad.addColorStop(1, 'rgba(38, 30, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a fine procedural cotton-cardstock bump texture as immediate fallback
 * while the Nano Banana 3 Washi texture loads.
 */
export function createPaperGrainTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = get2d(canvas);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = 128 + (Math.random() - 0.5) * 26;
    data[i] = n;
    data[i + 1] = n;
    data[i + 2] = n;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Subtle fiber streaks
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 6 + Math.random() * 14;
    const ang = Math.random() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

/**
 * Draws the cream top-surface texture of the 6x6 origami sheet:
 * subtle dashed crease grid + double-line indigo ink road.
 */
/**
 * High-contrast grayscale Washi paper heightmap (soft handmade paper-pulp hills
 * + crisp kozo fiber ridges) so directional studio light visibly rakes across
 * the board at normal gameplay zoom.
 */
export function createWashiBumpTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = get2d(canvas);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Soft organic handmade paper-pulp undulations (visible at isometric distance!)
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 14 + Math.random() * 34;
    const bright = Math.random() > 0.5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, bright ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Crisp raised kozo paper fiber strands
  ctx.lineCap = 'round';
  for (let i = 0; i < 320; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 14 + Math.random() * 38;
    const ang = Math.random() * Math.PI * 2;
    const cx = x + Math.cos(ang + 0.4) * len * 0.5;
    const cy = y + Math.sin(ang + 0.4) * len * 0.5;
    ctx.strokeStyle = Math.random() > 0.4 ? 'rgba(255,255,255,0.34)' : 'rgba(25,25,25,0.28)';
    ctx.lineWidth = 1.0 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(cx, cy, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Draws clearly visible organic Japanese Washi kozo-paper fibers & warm pulp
 * mottling onto the 1024x1024 board texture so it reads strongly at game zoom.
 */
function drawWashiFibers(ctx: CanvasRenderingContext2D, res: number, alphaScale = 1.0) {
  // Soft handmade paper-pulp clouds (gives that tactile crinkled Washi depth from board_concept.jpg!)
  for (let i = 0; i < 320; i++) {
    const x = Math.random() * res;
    const y = Math.random() * res;
    const r = 18 + Math.random() * 44;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = Math.random() > 0.45;
    g.addColorStop(
      0,
      warm
        ? `rgba(155, 138, 112, ${(0.075 * alphaScale).toFixed(4)})`
        : `rgba(255, 253, 248, ${(0.11 * alphaScale).toFixed(4)})`
    );
    g.addColorStop(1, 'rgba(248, 243, 232, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Distinct curved kozo mulberry fibers (clearly readable at isometric zoom!)
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * res;
    const y = Math.random() * res;
    const len = 14 + Math.random() * 38;
    const ang = Math.random() * Math.PI * 2;
    const cx = x + Math.cos(ang + 0.42) * len * 0.55;
    const cy = y + Math.sin(ang + 0.42) * len * 0.55;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;

    ctx.strokeStyle =
      Math.random() > 0.35
        ? `rgba(128, 108, 82, ${(0.19 * alphaScale).toFixed(4)})`
        : `rgba(255, 255, 252, ${(0.38 * alphaScale).toFixed(4)})`;
    ctx.lineWidth = 1.0 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
  }
  ctx.restore();
}

/** Canvas pixels per drawing unit of the two board textures, whose sizes below are all written for 1024 units. */
const BOARD_SHARPNESS = 2;

function boardCanvas(res: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res * BOARD_SHARPNESS;
  const ctx = get2d(canvas);
  ctx.scale(BOARD_SHARPNESS, BOARD_SHARPNESS);
  return { canvas, ctx };
}

/**
 * Damp washi over the wet tiles: one patch with a wavering edge and a darker tide line where it dries. `cells` are 'col,row'.
 * A road tile between two wet ones is damp too, so the road does not cut the patch in two.
 */
function paintDamp(ctx: CanvasRenderingContext2D, wet: Set<string>, road: Set<string>, n: number, res: number) {
  const isWet = (c: number, r: number) => wet.has(`${c},${r}`);
  const grid = Array.from({ length: n * n }, (_, i) => {
    const [c, r] = [i % n, Math.floor(i / n)];
    const between = (isWet(c, r - 1) || r === 0) && (isWet(c, r + 1) || r === n - 1);
    const across = (isWet(c - 1, r) || c === 0) && (isWet(c + 1, r) || c === n - 1);
    return isWet(c, r) || (road.has(`${c},${r}`) && (between || across)) ? 1 : 0;
  });
  const hash = (x: number, y: number) => Math.abs(Math.sin(x * 127.1 + y * 311.7) * 43758.5453) % 1;
  const smooth = (k: number) => k * k * (3 - 2 * k);
  /** Interpolates `at` between whole numbers. */
  const blend = (x: number, y: number, at: (x: number, y: number) => number) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [smooth(x - x0), smooth(y - y0)];
    return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
  };
  const size = 768;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c2 = canvas.getContext('2d')!;
  const image = c2.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [((i % size) / size) * n, (Math.floor(i / size) / size) * n]; // in tiles
    const waver = 0.6 * blend(x * 1.7, y * 1.7, hash) + 0.28 * blend(x * 5, y * 5, hash) + 0.12 * blend(x * 14, y * 14, hash) - 0.5;
    const depth = blend(x - 0.5, y - 0.5, (c, r) => (c < 0 || r < 0 || c >= n || r >= n ? 0 : grid[r * n + c])) - 0.5 + waver * 0.3 - 0.1; // it dries in from the edge of the sheet
    if (depth < -0.02) continue;
    const body = Math.min(1, (depth + 0.02) / 0.035);
    const tide = Math.max(0, 1 - Math.abs(depth - 0.03) / 0.03);
    // Where the puddle has already stood lower once, an older and fainter line is left.
    const pool = blend(x * 1.1 + 9, y * 1.1, hash) * 0.75 + blend(x * 4 + 3, y * 4, hash) * 0.25;
    const old = Math.max(0, 1 - Math.abs(pool - 0.52) / 0.022) * Math.min(1, Math.max(0, depth * 5));
    const line = Math.max(tide, old * 0.45);
    const deep = pool > 0.52 ? 0.1 : 0;
    image.data.set([62 + 34 * line, 76 - 4 * line, 100 - 48 * line, 255 * body * (0.27 + deep + 0.34 * line)], i * 4);
  }
  c2.putImageData(image, 0, 0);
  ctx.drawImage(canvas, 0, 0, res, res);
}

export function createBoardTopTexture(roads: Point2[][], boardSize = 12, res = 1024, damp?: { wet: Set<string>; road: Set<string> }) {
  const { canvas, ctx } = boardCanvas(res);

  // Crisp, bright warm-ivory Japanese Washi cardstock (real Nano Banana 3 Kozo Washi photograph!)
  ctx.fillStyle = '#fbf7ee';
  ctx.fillRect(0, 0, res, res);

  const paperImage = boardPaperImage || cachedWashiImage;
  if (paperImage) {
    // Draw full-bleed real photographed paper at 100% fidelity (zero fake canvas lines!)
    ctx.drawImage(paperImage, 0, 0, res, res);
  }

  if (damp) paintDamp(ctx, damp.wet, damp.road, Math.round(boardSize / 2), res);

  // Ultra-subtle crisp paper edge bevel (no thick pink border painted on top!)
  ctx.strokeStyle = 'rgba(255, 253, 248, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, res - 2, res - 2);

  const toPx = (v: number) => ((v + boardSize / 2) / boardSize) * res;

  // Debossed dashed crease grid (scales automatically with boardSize: 8x8 at boardSize=16)
  const cells = Math.max(2, Math.round(boardSize / 2));
  const drawGridLines = (offset: number, style: string, lw: number) => {
    ctx.save();
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.setLineDash([10, 10]);
    for (let i = 1; i < cells; i++) {
      const p = (i / cells) * res;
      ctx.beginPath();
      ctx.moveTo(p + offset, 0);
      ctx.lineTo(p + offset, res);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p + offset);
      ctx.lineTo(res, p + offset);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawGridLines(1.5, 'rgba(255, 253, 248, 0.55)', 2.0);
  drawGridLines(0, 'rgba(65, 58, 48, 0.30)', 2.1);

  // Subtle corner diagonal fold guides
  ctx.save();
  ctx.strokeStyle = 'rgba(65, 58, 48, 0.16)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(toPx(-6), toPx(0)); ctx.lineTo(toPx(0), toPx(-6));
  ctx.moveTo(toPx(0), toPx(-6)); ctx.lineTo(toPx(6), toPx(0));
  ctx.moveTo(toPx(-6), toPx(0)); ctx.lineTo(toPx(0), toPx(6));
  ctx.moveTo(toPx(0), toPx(6)); ctx.lineTo(toPx(6), toPx(0));
  ctx.stroke();
  ctx.restore();

  // Road 2: only a soft contact shadow is painted here; the folded ribbon itself is real geometry (roadStrip.ts)
  const lines = roads.map((road) => road.map((pt) => ({ x: toPx(pt.x), y: toPx(pt.y) })));
  const HALF_W = 38;

  // 1. Soft contact shadow under the 3D ribbon. The shape is drawn off-canvas; only its blurred shadow lands here.
  ctx.save();
  const away = res * 2;
  ctx.translate(-away, 0);
  ctx.shadowColor = 'rgba(38, 31, 22, 0.45)';
  // The canvas scale does not reach shadows.
  ctx.shadowBlur = 11 * BOARD_SHARPNESS;
  ctx.shadowOffsetX = (away + 3) * BOARD_SHARPNESS;
  ctx.shadowOffsetY = 4 * BOARD_SHARPNESS;
  // Bevel joins give the chamfered outer corners of the folded strip.
  ctx.beginPath();
  for (const pts of lines) pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineWidth = HALF_W * 2;
  ctx.lineJoin = 'bevel';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#000';
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

/**
 * Draws the deep Sumi-e Indigo (Aizome) Washi bottom-surface texture of the 6x6 origami sheet:
 * Kozo Washi fibers, delicate Kinpaku-gold border and fold grid — clean book-page back with no
 * duplicated road so 180° stamp-flips look crisp and uncluttered.
 */
/**
 * The road as it shows on the back of the sheet: pressed through the paper, pale on the indigo, with the way it runs.
 * Whoever walks under the sheet walks on this, and a flap turned over brings its piece of it to the top.
 */
function paintRoadShowingThrough(ctx: CanvasRenderingContext2D, road: Point2[], toPx: (v: number) => number, width: number) {
  if (road.length < 2) return;
  const pts = road.map((p) => [toPx(p.x), toPx(p.y)] as const);
  const along = () => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(232, 222, 200, 0.5)';
  ctx.lineWidth = width + 5;
  along();
  ctx.strokeStyle = '#34445d';
  ctx.lineWidth = width - 3;
  along();
  // Chevrons that point the way the beetles go.
  ctx.strokeStyle = 'rgba(232, 222, 200, 0.42)';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  const [step, arm] = [width * 1.7, width * 0.2];
  for (let i = 1; i < pts.length; i++) {
    const [[ax, ay], [bx, by]] = [pts[i - 1], pts[i]];
    const length = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    for (let d = step * 0.75; d < length - step * 0.4; d += step) {
      const [x, y] = [ax + ux * d, ay + uy * d];
      ctx.beginPath();
      ctx.moveTo(x - ux * arm - uy * arm, y - uy * arm + ux * arm);
      ctx.lineTo(x + ux * arm, y + uy * arm);
      ctx.lineTo(x - ux * arm + uy * arm, y - uy * arm - ux * arm);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function createBoardBottomTexture(roads: Point2[][], _boardSize = 12, res = 1024) {
  const { canvas, ctx } = boardCanvas(res);

  // Deep Aizome / Sumi-e Indigo Washi base
  ctx.fillStyle = '#253348';
  ctx.fillRect(0, 0, res, res);

  // Subtle Kozo Washi paper texture multiplied into the indigo dye
  if (cachedWashiImage) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.65;
    const half = res / 2;
    ctx.drawImage(cachedWashiImage, 0, 0, half, half);
    ctx.drawImage(cachedWashiImage, half, 0, half, half);
    ctx.drawImage(cachedWashiImage, 0, half, half, half);
    ctx.drawImage(cachedWashiImage, half, half, half, half);
    ctx.restore();
  }

  // Subtle gold-leaf & ivory paper flecks (authentic Japanese chiyogami/washi back)
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * res;
    const y = Math.random() * res;
    const r = Math.random();
    if (r < 0.08) {
      ctx.fillStyle = 'rgba(218, 184, 108, 0.16)';
      ctx.fillRect(x, y, 2.2, 2.2);
    } else if (r < 0.5) {
      ctx.fillStyle = 'rgba(245, 240, 228, 0.035)';
      ctx.fillRect(x, y, 2, 1.5);
    } else {
      ctx.fillStyle = 'rgba(10, 16, 28, 0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  for (const road of roads) paintRoadShowingThrough(ctx, road, (v) => ((v + _boardSize / 2) / _boardSize) * res, (0.9 / _boardSize) * res);

  // Crisp double-framed Kinpaku gold border on underside
  ctx.strokeStyle = 'rgba(214, 182, 114, 0.34)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, res - 8, res - 8);
  ctx.strokeStyle = 'rgba(214, 182, 114, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(14, 14, res - 28, res - 28);

  // Delicate Kinpaku-gold dashed fold grid
  const cells = Math.max(2, Math.round(_boardSize / 2));
  ctx.save();
  ctx.strokeStyle = 'rgba(218, 190, 128, 0.24)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 12]);
  for (let i = 1; i < cells; i++) {
    const p = (i / cells) * res;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, res);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(res, p);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export function createPaperMaterials(grainTex: THREE.Texture) {
  const make = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.92,
      metalness: 0.0,
      bumpMap: grainTex,
      bumpScale: 0.015,
      flatShading: true,
      ...extra,
    });

  return {
    whitePaper: make(0xf7f4ec),
    creamPaper: make(0xf3eee1),
    terracotta: make(0xb85346),
    slateBlue: make(0x52738c),
    ochre: make(0xc99649),
    ochreDark: make(0x6e4e21),
    beetleCharcoal: make(0x26282e, { roughness: 0.8 }),
    beetleHighlight: make(0x3a3e48, { roughness: 0.75 }),
    inkDark: make(0x22294a, { roughness: 0.7 }),
    goldFoil: new THREE.MeshStandardMaterial({
      color: 0xd9ad55,
      roughness: 0.42,
      metalness: 0.36,
      bumpMap: grainTex,
      bumpScale: 0.018,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    vellum: new THREE.MeshStandardMaterial({
      color: 0xf4f7f8,
      roughness: 0.65,
      metalness: 0.0,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    creaseLine: new THREE.LineBasicMaterial({
      color: 0x3b2f24,
      transparent: true,
      opacity: 0.24,
    }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(128),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  };
}
