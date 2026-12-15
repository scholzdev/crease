// Board size, tower stats and geometry helpers shared by the game (main.js) and scripts/verify_balance.mjs,
// so the balance check always tests the numbers the game uses.

export const BOARD_SIZE = 12;
export const GRID_N = 6;
export const TILE_SIZE = BOARD_SIZE / GRID_N; // 2.0

export const TOWER_DEFS = {
  watchtower: {
    name: 'Wachturm',
    role: 'Schnellfeuer · Einzelziel',
    cost: 60,
    range: 4.1,
    fireRate: 1.55,
    damage: 16,
    projSpeed: 14,
    splash: 0,
    color: 0xf7f4ec,
    wallNote: 'An 90°-Wand: +75% Reichweite, +38% DMG',
  },
  crane: {
    name: 'Kranich',
    role: 'Langstrecken-Sniper',
    cost: 90,
    range: 5.8,
    fireRate: 0.72,
    damage: 34,
    projSpeed: 19,
    splash: 0,
    color: 0x52738c,
    wallNote: 'An 90°-Wand: +75% Reichweite, +38% DMG',
  },
  mortar: {
    name: 'Mörser',
    role: 'Artillerie · Flächenschaden',
    cost: 80,
    range: 4.65,
    fireRate: 0.65,
    damage: 28,
    projSpeed: 10.5,
    splash: 1.65,
    color: 0xc99649,
    groundOnly: true,
    wallNote: 'An 90°-Wand: Rote Piercing-Linie quer übers Blatt!',
  },
  prism: {
    name: 'Prisma-Laser',
    role: 'Spiegel-Strahl · Prallt an 90°-Wand ab',
    cost: 85,
    range: 7.5,
    fireRate: 0.9,
    damage: 24,
    projSpeed: 0,
    splash: 0,
    color: 0x3b8ea5,
    wallNote: 'Strahl prallt an jeder 90°-Wand (+35% DMG) quer übers Blatt ab!',
  },
  ink: {
    name: 'Kalligrafie-Pinsel',
    role: 'Nasse Tinte · Slow + Säure + Rorschach',
    cost: 75,
    range: 4.5,
    fireRate: 0.58,
    damage: 14,
    projSpeed: 11.5,
    splash: 1.35,
    color: 0x22294a,
    groundOnly: true,
    wallNote: '180°-Flip stempelt nasse Tinte als Rorschach-Kopie an die Spiegelstelle über der Falzlinie!',
  },
  ridge: {
    name: 'Gratwächter',
    role: 'Piercing-Linie · nur auf Wand',
    cost: 95,
    range: 3.2,
    fireRate: 0.95,
    damage: 18,
    projSpeed: 15,
    splash: 0,
    color: 0xb85346,
    extra: true,
    onFold: ['wall'],
    groundOnly: true,
    pierce: true,
    wallNote: 'Nur auf einer 90°-Wand. Durchbohrt eine ganze Linie.',
    siteHint: 'Der Gratwächter braucht eine aufgestellte 90°-Wand.',
  },
  snapper: {
    name: 'Klappmaul',
    role: 'Schnapp-Falle · reagiert auf Falz',
    cost: 70,
    range: 2.8,
    fireRate: 0,
    damage: 0,
    projSpeed: 0,
    splash: 0,
    color: 0xc99649,
    extra: true,
    onFold: ['flip', 'pleat'],
    snap: { radius: 2.8, damage: 55 },
    wallNote: 'Nur auf Flip- oder Pleat-Falz. Schnappt zu, wenn seine Falz auf- oder zuklappt.',
    siteHint: 'Das Klappmaul braucht eine gefaltete Flip- oder Pleat-Falz.',
  },
  stapler: {
    name: 'Tacker',
    role: 'Billig · schnell · bremst',
    cost: 40,
    range: 3.0,
    fireRate: 2.4,
    damage: 8,
    projSpeed: 16,
    splash: 0,
    color: 0x52738c,
    extra: true,
    flatOnly: true,
    slow: { mult: 0.7, time: 0.9 },
    wallNote: 'Nur auf flachem Papier. Billig, schnell, bremst leicht.',
    siteHint: 'Der Tacker braucht flaches Papier.',
  },
};

export function pointToSegDist(px, pz, a, b) {
  const vx = b.x - a.x;
  const vz = b.y - a.y;
  const wx = px - a.x;
  const wz = pz - a.y;
  const c1 = vx * wx + vz * wz;
  if (c1 <= 0) return Math.hypot(px - a.x, pz - a.y);
  const c2 = vx * vx + vz * vz;
  if (c2 <= c1) return Math.hypot(px - b.x, pz - b.y);
  const t = c1 / c2;
  return Math.hypot(px - (a.x + t * vx), pz - (a.y + t * vz));
}
