import * as THREE from 'three';
import type { Point2 } from './gameDefs.ts';

let cachedWashiImage: CanvasImageSource | null = null;
let boardPaperImage: CanvasImageSource | null = null; // shop skin for the board's top side; null = the default washi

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

export function createBoardTopTexture(roadPoints: Point2[], boardSize = 12, res = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = get2d(canvas);

  // Crisp, bright warm-ivory Japanese Washi cardstock (real Nano Banana 3 Kozo Washi photograph!)
  ctx.fillStyle = '#fbf7ee';
  ctx.fillRect(0, 0, res, res);

  const paperImage = boardPaperImage || cachedWashiImage;
  if (paperImage) {
    // Draw full-bleed real photographed paper at 100% fidelity (zero fake canvas lines!)
    ctx.drawImage(paperImage, 0, 0, res, res);
  }

  // Ultra-subtle crisp paper edge bevel (no thick pink border painted on top!)
  ctx.strokeStyle = 'rgba(255, 253, 248, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, res - 2, res - 2);

  const toPx = (v: number) => ((v + boardSize / 2) / boardSize) * res;

  // Debossed dashed 6x6 crease grid (subtle highlight + warm charcoal dash)
  const drawGridLines = (offset: number, style: string, lw: number) => {
    ctx.save();
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.setLineDash([10, 10]);
    for (let i = 1; i < 6; i++) {
      const p = (i / 6) * res;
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

  // Road 2: Gefaltetes Origami-Papierband (Schiefergrau / Warm-Taupe Washi + 45°-Faltkanten + geprägte Pfeile)
  const pts = roadPoints.map((pt) => ({ x: toPx(pt.x), y: toPx(pt.y) }));
  const HALF_W = 36; // 72px wide folded origami paper ribbon

  // Compute left/right mitered ribbon boundary vertices at every road waypoint
  const leftEdge: { x: number; y: number }[] = [];
  const rightEdge: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i === 0 || i === pts.length - 1) {
      const a = i === 0 ? pts[0] : pts[i - 1];
      const b = i === 0 ? pts[1] : pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      leftEdge.push({ x: p.x + nx * HALF_W, y: p.y + ny * HALF_W });
      rightEdge.push({ x: p.x - nx * HALF_W, y: p.y - ny * HALF_W });
    } else {
      const prev = pts[i - 1];
      const next = pts[i + 1];
      const d1x = p.x - prev.x, d1y = p.y - prev.y;
      const l1 = Math.hypot(d1x, d1y) || 1;
      const n1x = -d1y / l1, n1y = d1x / l1;

      const d2x = next.x - p.x, d2y = next.y - p.y;
      const l2 = Math.hypot(d2x, d2y) || 1;
      const n2x = -d2y / l2, n2y = d2x / l2;

      const mx = n1x + n2x;
      const my = n1y + n2y;
      const mLen = Math.hypot(mx, my) || 1;
      const ux = mx / mLen, uy = my / mLen;
      const dot = Math.max(0.35, ux * n1x + uy * n1y);
      const miterLen = Math.min(HALF_W * 1.65, HALF_W / dot);
      leftEdge.push({ x: p.x + ux * miterLen, y: p.y + uy * miterLen });
      rightEdge.push({ x: p.x - ux * miterLen, y: p.y - uy * miterLen });
    }
  }

  // 1. Soft 1mm paper-thickness drop shadow cast onto the Washi board
  ctx.save();
  ctx.shadowColor = 'rgba(42, 35, 26, 0.30)';
  ctx.shadowBlur = 9;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 5;
  ctx.beginPath();
  ctx.moveTo(leftEdge[0].x, leftEdge[0].y);
  for (let i = 1; i < leftEdge.length; i++) ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
  for (let i = rightEdge.length - 1; i >= 0; i--) ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
  ctx.closePath();
  ctx.fillStyle = '#aba196';
  ctx.fill();
  ctx.restore();

  // 2. Alternating Slate-Grey & Warm-Taupe folded origami paper segments
  const palette = [
    ['#9ba3a4', '#868f91'], // Slate-blue/grey Washi ribbon
    ['#bdb0a4', '#a99c8f'], // Warm taupe-sand Washi ribbon
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const aL = leftEdge[i], bL = leftEdge[i + 1];
    const bR = rightEdge[i + 1], aR = rightEdge[i];
    const [cTop, cBot] = palette[i % 2];
    const grad = ctx.createLinearGradient(aL.x, aL.y, aR.x, aR.y);
    grad.addColorStop(0, cTop);
    grad.addColorStop(0.5, cTop);
    grad.addColorStop(1, cBot);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(aL.x, aL.y);
    ctx.lineTo(bL.x, bL.y);
    ctx.lineTo(bR.x, bR.y);
    ctx.lineTo(aR.x, aR.y);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle paper-edge bevel lines along the ribbon sides
    ctx.strokeStyle = 'rgba(255, 250, 242, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(aL.x, aL.y);
    ctx.lineTo(bL.x, bL.y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(46, 39, 32, 0.32)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(aR.x, aR.y);
    ctx.lineTo(bR.x, bR.y);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Crisp 45° mitered origami corner fold creases
  ctx.save();
  for (let i = 1; i < pts.length - 1; i++) {
    const L = leftEdge[i];
    const R = rightEdge[i];
    ctx.strokeStyle = 'rgba(44, 38, 32, 0.46)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(L.x, L.y);
    ctx.lineTo(R.x, R.y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 250, 242, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(L.x + 1.5, L.y + 1.5);
    ctx.lineTo(R.x + 1.5, R.y + 1.5);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Subtle embossed origami directional chevrons along each straight segment
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const steps = Math.max(1, Math.floor(len / 128));
    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      const cx = a.x + dx * t;
      const cy = a.y + dy * t;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      // Soft embossed shadow
      ctx.strokeStyle = 'rgba(46, 40, 34, 0.28)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-7, -9);
      ctx.lineTo(6, 0);
      ctx.lineTo(-7, 9);
      ctx.stroke();
      // Subtle top highlight
      ctx.strokeStyle = 'rgba(255, 251, 244, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-8.5, -9);
      ctx.lineTo(4.5, 0);
      ctx.lineTo(-8.5, 9);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Draws the matte terracotta bottom-surface texture of the full 6x6 origami sheet:
 * subtle cream dashed grid + crisp white-ink underside road.
 */
export function createBoardBottomTexture(roadPoints: Point2[], boardSize = 12, res = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = get2d(canvas);

  // Matte terracotta Washi cardstock
  ctx.fillStyle = '#b85346';
  ctx.fillRect(0, 0, res, res);

  if (cachedWashiImage) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.55;
    const half = res / 2;
    ctx.drawImage(cachedWashiImage, 0, 0, half, half);
    ctx.drawImage(cachedWashiImage, half, 0, half, half);
    ctx.drawImage(cachedWashiImage, 0, half, half, half);
    ctx.drawImage(cachedWashiImage, half, half, half, half);
    ctx.restore();
  } else {
    for (let i = 0; i < 3200; i++) {
      const x = Math.random() * res;
      const y = Math.random() * res;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,245,235,0.045)' : 'rgba(55,15,10,0.05)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Crisp paper-edge border on underside
  ctx.strokeStyle = 'rgba(250, 246, 236, 0.28)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, res - 6, res - 6);

  const toPx = (v: number) => ((v + boardSize / 2) / boardSize) * res;

  // Cream dashed grid
  ctx.save();
  ctx.strokeStyle = 'rgba(246, 242, 232, 0.25)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  for (let i = 1; i < 6; i++) {
    const p = (i / 6) * res;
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

  // White-ink underside road matching the same waypoints
  const traceRoundedRoad = () => {
    const r = 44;
    ctx.beginPath();
    const pts = roadPoints.map((pt) => ({ x: toPx(pt.x), y: toPx(pt.y) }));
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];
      const v1x = prev.x - curr.x;
      const v1y = prev.y - curr.y;
      const l1 = Math.hypot(v1x, v1y) || 1;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const rad = Math.min(r, l1 * 0.4, l2 * 0.4);
      ctx.lineTo(curr.x + (v1x / l1) * rad, curr.y + (v1y / l1) * rad);
      ctx.quadraticCurveTo(curr.x, curr.y, curr.x + (v2x / l2) * rad, curr.y + (v2y / l2) * rad);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  traceRoundedRoad();
  ctx.strokeStyle = '#f6f2e8';
  ctx.lineWidth = 56;
  ctx.stroke();

  traceRoundedRoad();
  ctx.strokeStyle = '#a44539';
  ctx.lineWidth = 42;
  ctx.stroke();

  traceRoundedRoad();
  ctx.strokeStyle = 'rgba(246, 242, 232, 0.36)';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 16]);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
