import * as THREE from 'three';

/**
 * 8 hand-crafted, simulation-verified Puzzle Levels where folding is strictly
 * required to win (0 lives without the right fold!), plus 8-wave Free Play.
 */
export type Wave = {
  count: number;
  hp: number;
  speed: number;
  interval: number;
  boss: boolean;
  bossFirst?: boolean;
  undersideChance?: number;
  chewerChance?: number;
  gliderCount?: number;
  scorpionBoss?: boolean;
};

export type Level = {
  id: string;
  short: string;
  name: string;
  goal: string;
  startGold: number;
  lives: number;
  lockTowers: boolean;
  /** Offered moves; a missing list means everything of that kind is allowed. */
  allow?: { towers?: string[]; folds?: string[]; kirigami?: string[] };
  roadPoints: THREE.Vector2[];
  roadTiles: Set<string>;
  starterTowers: { col: number; row: number; type: string }[];
  waves: Wave[];
  advancedRules?: boolean;
  hasUnfoldingWings?: boolean;
  isRoguelike?: boolean;
  autoUnfoldWings?: boolean;
  vellumNearRoad?: boolean;
};

export const LEVELS: Level[] = [
  {
    id: 'puzzle-1',
    short: 'P1',
    name: 'Puzzle 1: Die Klippe',
    goal: 'Deine 2 Mörser links erreichen die Straße nicht. Klappe sie mit einer 90°-Wand hoch, damit sie quer über das Blatt feuern!',
    startGold: 45,
    lives: 3,
    lockTowers: true,
    // Offered moves only; each list is the answer plus lines that lose in every affordable combination.
    allow: { folds: ['wall x=-2', 'wall x=2', 'wall x=4', 'wall z=2'], kirigami: [] },
    roadPoints: [
      new THREE.Vector2(3, -6),
      new THREE.Vector2(3, -1),
      new THREE.Vector2(1, -1),
      new THREE.Vector2(1, 3),
      new THREE.Vector2(3, 3),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set(['4,0', '4,1', '4,2', '3,2', '3,3', '3,4', '4,4', '4,5']),
    starterTowers: [
      { col: 0, row: 1, type: 'mortar' },
      { col: 0, row: 3, type: 'mortar' },
    ],
    waves: [
      { count: 10, hp: 56, speed: 1.55, interval: 0.95, boss: false },
    ],
  },
  {
    id: 'puzzle-2',
    short: 'P2',
    name: 'Puzzle 2: Der Grat',
    goal: 'Alle 4 Mörser außen stehen knapp außer Reichweite der Mittelstraße! Ziehe einen Pleat-Grat, um sie heranzuziehen & die Sprinter zu bremsen!',
    startGold: 65,
    lives: 3,
    lockTowers: true,
    allow: { folds: ['pleat x=-2', 'pleat x=0', 'pleat x=2', 'wall z=-4', 'wall z=4'], kirigami: [] },
    roadPoints: [
      new THREE.Vector2(0, -6),
      new THREE.Vector2(0, 6),
    ],
    roadTiles: new Set(['2,0', '3,0', '2,1', '3,1', '2,2', '3,2', '2,3', '3,3', '2,4', '3,4', '2,5', '3,5']),
    starterTowers: [
      { col: 0, row: 1, type: 'mortar' },
      { col: 5, row: 1, type: 'mortar' },
      { col: 0, row: 4, type: 'mortar' },
      { col: 5, row: 4, type: 'mortar' },
    ],
    waves: [
      { count: 10, hp: 64, speed: 2.35, interval: 0.85, boss: false },
    ],
  },
  {
    id: 'puzzle-3',
    short: 'P3',
    name: 'Puzzle 3: Die Rückseite',
    goal: 'Weiße Käfer krabbeln UNTER dem Papier (Taste F)! Klappe sie per 180°-Flip nach oben (oder deine Türme nach unten), damit sie getroffen werden!',
    startGold: 80,
    lives: 3,
    lockTowers: true,
    roadPoints: [
      new THREE.Vector2(-1, -6),
      new THREE.Vector2(-1, 1),
      new THREE.Vector2(3, 1),
      new THREE.Vector2(3, 5),
      new THREE.Vector2(5, 5),
      new THREE.Vector2(5, 6),
    ],
    roadTiles: new Set(['2,0', '2,1', '2,2', '2,3', '3,3', '4,3', '4,4', '4,5', '5,5']),
    starterTowers: [
      { col: 1, row: 1, type: 'crane' },
      { col: 1, row: 3, type: 'watchtower' },
    ],
    waves: [
      { count: 8, hp: 56, speed: 1.4, interval: 1.05, boss: false, undersideChance: 1.0 },
    ],
  },
  {
    id: 'puzzle-4',
    short: 'P4',
    name: 'Puzzle 4: Doppel-Origami',
    goal: 'Ein einzelner Fold reicht hier nicht! Verschachtle 90°-Wand UND Pleat-Grat gleichzeitig!',
    startGold: 110,
    lives: 3,
    lockTowers: true,
    allow: { folds: ['wall x=-2', 'wall x=2', 'wall z=2', 'pleat x=0', 'pleat x=-2'], kirigami: [] },
    roadPoints: [
      new THREE.Vector2(1, -6),
      new THREE.Vector2(1, 6),
    ],
    roadTiles: new Set(['3,0', '3,1', '3,2', '3,3', '3,4', '3,5']),
    starterTowers: [
      { col: 0, row: 1, type: 'mortar' },
      { col: 0, row: 3, type: 'mortar' },
      { col: 5, row: 2, type: 'watchtower' },
    ],
    waves: [
      { count: 12, hp: 108, speed: 2.15, interval: 0.78, boss: true },
    ],
  },
  {
    id: 'puzzle-5',
    short: 'P5',
    name: 'Puzzle 5: Der Spiegel',
    goal: 'Der Prisma-Laser trifft nur die erste Kurve! Nutze eine 90°-Wand als Spiegel (auch diagonal möglich), um den Strahl die Straße entlangzulenken!',
    startGold: 45,
    lives: 3,
    lockTowers: true,
    allow: { folds: ['wall d=3,-3', 'wall d=3,3', 'wall d=-3,3', 'wall x=2', 'wall z=2'], kirigami: [] },
    roadPoints: [
      new THREE.Vector2(1, -6),
      new THREE.Vector2(1, -3),
      new THREE.Vector2(3, -3),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set(['3,0', '3,1', '4,1', '4,2', '4,3', '4,4', '4,5']),
    starterTowers: [
      { col: 0, row: 1, type: 'prism' },
    ],
    waves: [
      { count: 10, hp: 56, speed: 1.7, interval: 0.88, boss: false },
    ],
  },
  {
    id: 'puzzle-6',
    short: 'P6',
    name: 'Puzzle 6: Rorschach & Kirigami',
    goal: 'Kirigami allein reicht nicht! Hebe einen Mörser per Kirigami (50) an UND klappe kurz einen 180°-Flip (80) zu & wieder auf, um die Tinte rüberzustempeln! Warte damit, bis die ersten Käfer um die zweite Kurve gebogen sind!',
    startGold: 130,
    lives: 3,
    lockTowers: true,
    allow: { folds: ['flip x=0', 'flip d=-3,3'], kirigami: ['2,5'] },
    roadPoints: [
      new THREE.Vector2(-3, -6),
      new THREE.Vector2(-3, -3),
      new THREE.Vector2(3, -3),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set(['1,0', '1,1', '2,1', '3,1', '4,1', '4,2', '4,3', '4,4', '4,5']),
    starterTowers: [
      { col: 0, row: 1, type: 'ink' },
      { col: 2, row: 5, type: 'mortar' },
    ],
    waves: [
      { count: 9, hp: 220, speed: 1.6, interval: 0.95, boss: false },
    ],
  },
  {
    id: 'puzzle-7',
    short: 'P7',
    name: 'Puzzle 7: Flieger & Skorpion',
    goal: 'Der Skorpion marschiert voraus und drückt Einzelwände flach, bevor die Papierflieger kommen! Baue 2 senkrechte 90°-Wände als stabile L-Ecke!',
    startGold: 90,
    lives: 3,
    lockTowers: true,
    allow: { folds: ['wall x=4', 'wall z=4', 'wall d=3,-3', 'wall d=-3,3', 'wall d=3,3'], kirigami: [] },
    roadPoints: [
      new THREE.Vector2(3, -6),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set(['4,0', '4,1', '4,2', '4,3', '4,4', '4,5']),
    starterTowers: [
      { col: 5, row: 1, type: 'mortar' },
      { col: 5, row: 3, type: 'mortar' },
      { col: 3, row: 5, type: 'mortar' },
    ],
    waves: [
      {
        count: 6,
        hp: 100,
        speed: 1.75,
        interval: 0.9,
        boss: true,
        bossFirst: true,
        scorpionBoss: true,
        gliderCount: 6,
      },
    ],
  },
  {
    id: 'puzzle-8',
    short: 'P8',
    name: 'Puzzle 8: Pergament & Gold',
    goal: 'Alle Käfer laufen UNTER dem Blatt und du hast 0 Start-Türme! Baue einen Prisma-Laser (85) so, dass er durchs Blatt feuern kann!',
    startGold: 85,
    lives: 3,
    lockTowers: false,
    allow: { towers: ['watchtower', 'crane', 'prism'] },
    autoUnfoldWings: true,
    vellumNearRoad: true,
    roadPoints: [
      new THREE.Vector2(-3, -6),
      new THREE.Vector2(-3, 3),
      new THREE.Vector2(3, 3),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set(['1,0', '1,1', '1,2', '1,3', '1,4', '2,4', '3,4', '4,4', '4,5']),
    starterTowers: [],
    waves: [
      {
        count: 9,
        hp: 46,
        speed: 1.4,
        interval: 0.95,
        boss: false,
        undersideChance: 1.0,
      },
    ],
  },
  {
    id: 'sandbox',
    short: 'Frei',
    name: 'Freies Spiel (8 Wellen · Multi-Papier)',
    goal: 'Überlebe 8 Wellen! Nach Welle 2, 4 & 6 entfalten sich zufällige Pergament- oder Goldfolien-Laschen — kombiniere Türme, Hochfalten (U) und Falzen!',
    startGold: 80,
    lives: 10,
    lockTowers: false,
    isRoguelike: true,
    hasUnfoldingWings: true,
    advancedRules: true,
    roadPoints: [
      new THREE.Vector2(-1, -6),
      new THREE.Vector2(-1, -5),
      new THREE.Vector2(5, -5),
      new THREE.Vector2(5, -1),
      new THREE.Vector2(-1, -1),
      new THREE.Vector2(-1, 3),
      new THREE.Vector2(3, 3),
      new THREE.Vector2(3, 6),
    ],
    roadTiles: new Set([
      '2,0', '3,0', '4,0', '5,0',
      '5,1', '5,2',
      '4,2', '3,2', '2,2',
      '2,3', '2,4',
      '3,4', '4,4', '4,5',
    ]),
    starterTowers: [
      { col: 1, row: 1, type: 'watchtower' },
    ],
    waves: [
      { count: 8, hp: 46, speed: 1.42, interval: 1.12, boss: false, undersideChance: 0, chewerChance: 0, gliderCount: 0 },
      { count: 12, hp: 64, speed: 1.54, interval: 0.94, boss: false, undersideChance: 0, chewerChance: 0.3, gliderCount: 0 },
      { count: 14, hp: 82, speed: 1.64, interval: 0.86, boss: true, undersideChance: 0.3, chewerChance: 0.25, gliderCount: 0 },
      { count: 16, hp: 98, speed: 1.72, interval: 0.78, boss: false, undersideChance: 0.3, chewerChance: 0.3, gliderCount: 3 },
      { count: 18, hp: 118, speed: 1.78, interval: 0.72, boss: true, scorpionBoss: true, undersideChance: 0.35, chewerChance: 0.25, gliderCount: 4 },
      { count: 22, hp: 136, speed: 1.84, interval: 0.68, boss: false, undersideChance: 0.4, chewerChance: 0.35, gliderCount: 5 },
      { count: 24, hp: 158, speed: 1.88, interval: 0.64, boss: true, undersideChance: 0.45, chewerChance: 0.35, gliderCount: 5 },
      { count: 26, hp: 182, speed: 1.92, interval: 0.60, boss: true, scorpionBoss: true, undersideChance: 0.45, chewerChance: 0.4, gliderCount: 6 },
    ],
  },
];
