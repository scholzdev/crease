// Board size, tower stats and geometry helpers shared by the simulation (sim/), the view and the UI.

import type { FoldType } from './foldEngine.ts';

export const BOARD_SIZE = 16;
export const GRID_N = 8;
export const TILE_SIZE = BOARD_SIZE / GRID_N; // 2.0

export type TowerKey = 'watchtower' | 'crane' | 'mortar' | 'prism' | 'ink' | 'ridge' | 'snapper' | 'stapler' | 'pinwheel' | 'lantern';

export interface TowerDef {
  name: string;
  role: string;
  cost: number;
  range: number;
  fireRate: number;
  damage: number;
  projSpeed: number;
  splash: number;
  color: number;
  wallNote: string;
  groundOnly?: boolean;
  /** Its shots fly over a paper ridge; every other tower needs to see its target. */
  lobs?: boolean;
  flatOnly?: boolean;
  pierce?: boolean;
  onFold?: FoldType[];
  siteHint?: string;
  snap?: { radius: number; damage: number };
  slow?: { mult: number; time: number };
  /** No shot: a gust in its front cone moves walkers `push` along their road the way it faces, `high` from a wall or a pedestal; one enemy at most every `again` seconds. */
  gust?: { push: number; high: number; again: number };
  /** No shot: within `radius` of it the paper lets everything through, so every tower hits walkers on the other face and under a flap there. */
  glow?: { radius: number };
}

/** How far a lantern's light falls. The sim and the glow on the paper both read it from the lantern's `glow`. */
const LANTERN_GLOW = 2.6;

export const TOWER_DEFS: Record<TowerKey, TowerDef> = {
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
    lobs: true,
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
    lobs: true,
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
    flatOnly: true,
    slow: { mult: 0.7, time: 0.9 },
    wallNote: 'Nur auf flachem Papier. Billig, schnell, bremst leicht.',
    siteHint: 'Der Tacker braucht flaches Papier.',
  },
  pinwheel: {
    name: 'Windrad',
    role: 'Kein Schaden · bläst, wohin es zeigt',
    cost: 70,
    range: 4.2,
    fireRate: 1 / 2.6,
    damage: 0,
    projSpeed: 0,
    splash: 0,
    color: 0xf0502c,
    gust: { push: 1.1, high: 1.9, again: 3 },
    wallNote: 'Der Wind weht, wohin das Windrad zeigt: Gegenwind wirft Käfer zurück, Rückenwind trägt sie voran. Wer an einer Wand hängt, stürzt ab, außer der Wind drückt ihn an sie. Von oben bläst es weiter.',
  },
  lantern: {
    name: 'Laterne',
    role: 'Kein Schaden · scheint durch Papier',
    cost: 65,
    range: LANTERN_GLOW,
    fireRate: 0,
    damage: 0,
    projSpeed: 0,
    splash: 0,
    color: 0xd4ad5a,
    glow: { radius: LANTERN_GLOW },
    wallNote: 'In ihrem Schein treffen deine Türme auch, wer unter dem Papier läuft oder unter einer Klappe steckt. Sie leuchtet auch selbst durch eine Klappe hindurch.',
  },
};

export interface Point2 {
  x: number;
  y: number;
}

export function pointToSegDist(px: number, pz: number, a: Point2, b: Point2): number {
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

// Ink tower: the ink chosen at the Lv 2 upgrade decides what its puddles do (the brush tip only follows the color).
// slow: speed factor on the puddle, dps: damage per second, vuln: damage taken from all sources,
// goldMult: kill reward, bothSides: soaks through the sheet, igniteRadius: turns nearby puddles into this ink.
export type InkKey = 'indigo' | 'red' | 'turquoise' | 'gold' | 'ember';

export interface InkType {
  short: string;
  name: string;
  color: number;
  core: number;
  slow: number;
  dps: number;
  dur: number;
  desc: string;
  vuln?: number;
  bothSides?: boolean;
  goldMult?: number;
  igniteRadius?: number;
}

export const INK_TYPES: Record<InkKey, InkType> = {
  indigo: { short: 'Indigo', name: 'Indigo', color: 0x22294a, core: 0xd9ad55, slow: 0.6, dps: 15, dur: 9.5, desc: 'Bremst Käfer um 40 % und ätzt 15 Schaden pro Sekunde.' },
  red: { short: 'Rot', name: 'Siegellack-Rot', color: 0x9e2f27, core: 0xe0a07a, slow: 1, dps: 0, vuln: 1.35, dur: 9.5, desc: 'Kein eigener Schaden, aber Käfer in der Pfütze nehmen +35 % Schaden von allen Türmen.' },
  turquoise: { short: 'Türkis', name: 'Türkis', color: 0x2f9c94, core: 0xbfe8e2, slow: 0.75, dps: 8, dur: 9.5, bothSides: true, desc: 'Sickert durchs Papier: wirkt oben und unten zugleich, dafür schwächer (−25 % Tempo, 8/s).' },
  gold: { short: 'Gold', name: 'Blattgold', color: 0xc99649, core: 0xf6e2a8, slow: 1, dps: 5, goldMult: 1.6, dur: 9.5, desc: 'Käfer, die auf der Pfütze sterben, geben +60 % Papier.' },
  ember: { short: 'Glut', name: 'Glut', color: 0x2a1d1a, core: 0xff6a2a, slow: 1, dps: 35, dur: 4, igniteRadius: 2.4, desc: 'Brennt 35 Schaden pro Sekunde für 4 Sekunden und entzündet Pfützen in der Nähe.' },
};
export const INK_KEYS = Object.keys(INK_TYPES) as InkKey[];
