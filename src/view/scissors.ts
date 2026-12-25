// The scissors sign that stands for Hasami's cut: cream blades, vermilion grips, readable on white washi and on indigo.

/** One half around the pivot at the origin, blade along +x, grip at the back left; about 115 units to each side. */
function drawHalf(ctx: CanvasRenderingContext2D) {
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(114, 3);
    ctx.lineTo(20, -17);
    ctx.lineTo(-14, -11);
    ctx.lineTo(-50, 12);
    ctx.lineTo(-40, 28);
    ctx.lineTo(0, 10);
    ctx.closePath();
  };
  const ring = () => {
    ctx.beginPath();
    ctx.ellipse(-70, 32, 29, 21, -0.35, 0, Math.PI * 2);
  };
  ctx.lineJoin = 'round';
  for (const [extra, color] of [[26, '#fff6e4'], [14, '#242938']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = extra;
    trace();
    ctx.stroke();
    ctx.lineWidth = 14 + extra;
    ring();
    ctx.stroke();
  }
  ctx.fillStyle = '#fff6e4';
  trace();
  ctx.fill();
  ctx.strokeStyle = '#d93a1e';
  ctx.lineWidth = 14;
  ring();
  ctx.stroke();
}

/** `upper` is the half whose blade opens upwards. `open` in radians. */
export function drawScissorHalf(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, open: number, upper: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, upper ? scale : -scale);
  ctx.rotate(-open);
  drawHalf(ctx);
  ctx.restore();
}
