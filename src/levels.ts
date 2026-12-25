import * as THREE from 'three';

/** One file of walkers through one gate. */
export type WaveStream = {
  count: number;
  hp: number;
  speed: number;
  interval: number;
  boss: boolean;
  bossFirst?: boolean;
  undersideChance?: number;
  chewerChance?: number;
  /** That many of `count` are chewers for certain, spread evenly through the wave. */
  chewerCount?: number;
  /** The share of the road where every chewer of the wave bites through. Without it each picks its own place between 0.36 and 0.56. */
  chewAt?: number;
  /** That many of `count` are frogs, or snails, spread evenly through the wave. */
  frogCount?: number;
  snailCount?: number;
  scorpionBoss?: boolean;
  hasamiBoss?: boolean;
  kamioruBoss?: boolean;
  /** Index into Level.roads: the gate it comes through. */
  road?: number;
};

export type Wave = WaveStream & {
  gliderCount?: number;
  /** Further streams that start with the wave, through their own gates. */
  also?: WaveStream[];
};

/** The wave's streams, its own first. */
export const streamsOf = (w: Wave): WaveStream[] => [w, ...(w.also ?? [])];

export type Level = {
  id: string;
  short: string;
  name: string;
  goal: string;
  /** Steps of help, opened one at a time: a question that points the eye, then the idea without the exact crease. A third may name it. */
  hints?: [string, string, ...string[]];
  startGold: number;
  /** Paper the authored solution spends; whoever needs no more earns the elegant seal. npm test holds the two together. */
  par?: number;
  lives: number;
  lockTowers: boolean;
  /** At most this many towers may be bought: more of them must not stand in for the fold. */
  maxTowers?: number;
  /** Neither kills nor waves pay: the start paper is all this level needs. */
  noPay?: boolean;
  /** Offered moves; a missing list means everything of that kind is allowed. */
  allow?: { towers?: string[]; folds?: string[]; kirigami?: string[] };
  /** Each road runs from its own torii gate to the one lotus, which is the last point of every road. Road 0 carries the detours. */
  roads: THREE.Vector2[][];
  /** Every road's tiles. */
  roadTiles: Set<string>;
  /** `facing`: quarter turns from +z, for a tower that has to look another way than towards the player. */
  starterTowers: { col: number; row: number; type: string; facing?: number }[];
  /** Creases the sheet comes with. They open and shut like any other, but cannot be taken away. */
  starterFolds?: string[];
  /** Tiles of wet paper, 'col,row': they carry no tower. */
  wet?: Set<string>;
  /** Roads printed on the back, in flat sheet coordinates of the flap; they lie on top while that flip is shut. */
  detours?: { fold: string; points: THREE.Vector2[] }[];
  /** Where the gliders take off, one lane each in turn; they fly straight to the lotus. Without it they come over the far edge. */
  gliderFrom?: THREE.Vector2[];
  waves: Wave[];
  advancedRules?: boolean;
  hasUnfoldingWings?: boolean;
  isRoguelike?: boolean;
  /** Loaded from a level file (src/levelFile.ts): it never touches campaign progress, gold, cards or mastery. */
  custom?: true;
};

/** The campaign in play order: every level in LEVELS before free play belongs to exactly one sheet; probes come after it. */
export const SHEETS: { name: string; levels: string[] }[] = [
  { name: 'Berg und Tal', levels: ['klippe', 'grat', 'sichtlinie', 'doppelfalz'] },
  { name: 'Die Rückseite', levels: ['zwei-seiten', 'umleitung', 'rorschach', 'hasami'] },
  { name: 'Wind und Wasser', levels: ['froschteich', 'windmuehle', 'nasses-papier', 'falsche-faehrte'] },
  { name: 'Licht und Gold', levels: ['spiegel', 'laternenfest', 'sturmkante', 'kami-oru'] },
];

export const LEVELS: Level[] = [
  {
    id: 'klippe',
    short: '1',
    name: 'Die Klippe',
    goal: 'Die Käfer wollen zum Lotus, und deine Mörser reichen nicht so weit.',
    hints: [
      'Was wird aus dem Papier hinter einer Falz, wenn du sie aufstellst?',
      'Von oben reicht ein Mörser weiter. Falte so, dass beide mit hinauffahren, und zwar mehr als nur eine Stufe.',
    ],
    startGold: 75,
    par: 45,
    lives: 3,
    lockTowers: true,
    noPay: true,
    // The answer, a crease that lifts the mortars by one step only, and one that lifts a strip nobody stands on.
    allow: { folds: ['wall x=-4', 'wall x=-6', 'wall z=-4'], kirigami: [] },
    roads: [[
      new THREE.Vector2(7, -7),
      new THREE.Vector2(7, 1),
      new THREE.Vector2(1, 1),
    ]],
    roadTiles: new Set(['7,0', '7,1', '7,2', '7,3', '7,4', '6,4', '5,4', '4,4']),
    starterTowers: [
      { col: 0, row: 4, type: 'mortar' },
      { col: 0, row: 5, type: 'mortar' },
    ],
    // A tight column: the second volley down the lane knocks over all eight.
    waves: [
      { count: 8, hp: 100, speed: 1.4, interval: 0.5, boss: false },
    ],
  },
  {
    id: 'grat',
    short: '2',
    name: 'Der Grat',
    goal: 'Sprinter! Für deine Mörser sind sie zu weit weg und zu schnell vorbei.',
    hints: [
      'Ein Grat zieht das Papier zusammen. Was rückt dabei zueinander, und wo wird der Weg steil?',
      'Der Grat gehört zwischen Mörser und Straße, so nah an die Straße, dass die Käfer über seinen Hang waten.',
    ],
    startGold: 85,
    par: 65,
    lives: 3,
    lockTowers: true,
    noPay: true,
    // The answer, a ridge that pulls but does not slow them, and one that slows them but does not pull.
    allow: { folds: ['pleat z=0', 'pleat z=-2', 'pleat z=2'], kirigami: [] },
    // 1.1 instead of 1: a mortar with every bonus reaches 6.03.
    roads: [[
      new THREE.Vector2(-7, 7),
      new THREE.Vector2(-7, 1.1),
      new THREE.Vector2(5, 1.1),
    ]],
    roadTiles: new Set(['0,7', '0,6', '0,5', '0,4', '1,4', '2,4', '3,4', '4,4', '5,4', '6,4']),
    starterTowers: [
      { col: 2, row: 1, type: 'mortar' },
      { col: 4, row: 1, type: 'mortar' },
      { col: 6, row: 1, type: 'mortar' },
    ],
    waves: [
      { count: 9, hp: 80, speed: 2.8, interval: 0.45, boss: false },
    ],
  },
  {
    id: 'sichtlinie',
    short: '3',
    name: 'Sichtlinie',
    goal: 'Der Grat holt die Straße heran, aber dein Turm sieht nicht hinüber. Und drüben ist das Papier nass.',
    hints: [
      'Von wo aus sieht man über einen Berg?',
      'Wer auf dem flachen Blatt am weitesten von der Falz weg steht, steht auf der Wand am höchsten. Die unterste Reihe ist noch zu niedrig.',
    ],
    // A wall and a tower, and enough left to put one of them right.
    startGold: 120,
    par: 105,
    lives: 3,
    lockTowers: false,
    noPay: true,
    // The answer, a wall too far back and a wall too low; the stapler only stands on flat paper.
    allow: { towers: ['watchtower', 'stapler'], folds: ['wall z=-2', 'wall z=-4', 'wall x=-6'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-7, 5),
      new THREE.Vector2(5, 5),
    ]],
    roadTiles: new Set(['0,6', '1,6', '2,6', '3,6', '4,6', '5,6', '6,6']),
    starterTowers: [],
    starterFolds: ['pleat z=0'],
    // Everything beyond the ridge.
    wet: new Set([
      '0,4', '1,4', '2,4', '3,4', '4,4', '5,4', '6,4', '7,4',
      '0,5', '1,5', '2,5', '3,5', '4,5', '5,5', '6,5', '7,5',
      '7,6', '0,7', '1,7', '2,7', '3,7', '4,7', '5,7', '6,7', '7,7',
    ]),
    waves: [
      { count: 6, hp: 44, speed: 1.2, interval: 1.3, boss: false },
    ],
  },
  {
    id: 'doppelfalz',
    short: '4',
    name: 'Doppelfalz',
    goal: 'Der erste Boss. Ein einziger Gang durch dein Feuer bringt ihn nicht zu Fall.',
    hints: [
      'Er klettert an deiner Wand hinauf. Woran hält er sich dabei fest?',
      'Ein Grat bremst ihn, aber nur vor dem Kamm sieht ihn dein Turm. Und wenn er hoch oben hängt: Zieh ihm die Wand weg, er fällt bis an ihren Fuß zurück. Dann stell sie wieder auf.',
    ],
    startGold: 45,
    par: 110,
    lives: 3,
    lockTowers: true,
    // Wall and ridge of the answer, a wall that stays too low and a ridge that hides the road from the tower.
    allow: { folds: ['wall x=-2', 'wall x=-4', 'pleat z=4', 'pleat z=2'], kirigami: [] },
    roads: [[
      new THREE.Vector2(3, 3),
      new THREE.Vector2(-7, 3),
      new THREE.Vector2(-7, 7),
      new THREE.Vector2(1, 7),
    ]],
    roadTiles: new Set(['5,5', '4,5', '3,5', '2,5', '1,5', '0,5', '0,6', '0,7', '1,7', '2,7', '3,7', '4,7']),
    starterTowers: [
      { col: 1, row: 2, type: 'watchtower' },
    ],
    // Five beetles pay for one ridge, not for a second.
    waves: [
      { count: 5, hp: 70, speed: 1.5, interval: 1.2, boss: false },
      { count: 1, hp: 500, speed: 1.9, interval: 1, boss: true },
    ],
  },
  {
    id: 'zwei-seiten',
    short: '5',
    name: 'Zwei Seiten',
    goal: 'Sie laufen unter dem Papier (Taste F), und deine Türme sehen nur, was oben liegt.',
    hints: [
      'Ein Blatt hat zwei Seiten. Wo liegt die untere, wenn du ein Stück davon umschlägst?',
      'Schlag ein Stück Straße um, dann laufen die Käfer dort oben auf. Achte darauf, was unter der Klappe verschwindet.',
    ],
    startGold: 80,
    par: 80,
    lives: 3,
    lockTowers: true,
    noPay: true,
    // The answer, a bigger flap that buries both towers and a corner that turns too little road.
    allow: { folds: ['flip x=4', 'flip x=2', 'flip d=4,-4'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-7, -5),
      new THREE.Vector2(5, -5),
      new THREE.Vector2(5, 5),
      new THREE.Vector2(-7, 5),
    ]],
    roadTiles: new Set(['0,1', '1,1', '2,1', '3,1', '4,1', '5,1', '6,1', '6,2', '6,3', '6,4', '6,5', '6,6', '5,6', '4,6', '3,6', '2,6', '1,6', '0,6']),
    starterTowers: [
      { col: 3, row: 3, type: 'crane' },
      { col: 3, row: 2, type: 'mortar' },
    ],
    waves: [
      { count: 8, hp: 78, speed: 1.5, interval: 1.05, boss: false, undersideChance: 1 },
    ],
  },
  {
    id: 'umleitung',
    short: '6',
    name: 'Die Umleitung',
    goal: 'Deine Türme reichen nicht bis zur Straße. Was steht eigentlich auf der Rückseite?',
    hints: [
      'Die goldene Straße liegt obenauf. Wer von den Käfern kann sie überhaupt sehen?',
      'Wer auf einer Klappe steht, wenn du sie öffnest, bleibt oben liegen. Hol sie herauf, bevor sie zur Abzweigung kommen.',
    ],
    startGold: 80,
    par: 160,
    lives: 3,
    lockTowers: true,
    // The gold road and the page that lifts them onto it; a strip that tears the print from its road, and a wall that turns them only halfway.
    allow: { folds: ['flip x=4', 'flip x=-6', 'flip x=6', 'wall x=-6'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-3, 7),
      new THREE.Vector2(-7, 7),
      new THREE.Vector2(-7, 1),
      new THREE.Vector2(1, 1),
      new THREE.Vector2(1, 3),
      new THREE.Vector2(-3, 3),
    ]],
    roadTiles: new Set(['2,7', '1,7', '0,7', '0,6', '0,5', '0,4', '1,4', '2,4', '3,4', '4,4', '4,5', '3,5', '2,5']),
    starterTowers: [
      { col: 3, row: 0, type: 'watchtower' },
      { col: 3, row: 1, type: 'watchtower' },
    ],
    detours: [
      {
        fold: 'flip x=4',
        points: [
          new THREE.Vector2(8, 1),
          new THREE.Vector2(7, 1),
          new THREE.Vector2(7, -7),
          new THREE.Vector2(5, -7),
          new THREE.Vector2(5, 3),
          new THREE.Vector2(8, 3),
        ],
      },
    ],
    waves: [
      { count: 6, hp: 75, speed: 1.5, interval: 1.05, boss: false },
      { count: 5, hp: 100, speed: 1.3, interval: 0.8, boss: false, undersideChance: 1 },
    ],
  },
  {
    id: 'rorschach',
    short: '7',
    name: 'Rorschach',
    goal: 'Deine Türme stehen zu tief. Und die Tinte, die die Käfer bremst, liegt nur vorn am Weg, nie auf dem Rückweg.',
    hints: [
      'Die nasse Tinte liegt auf dem Hinweg. Was macht sie mit dem Papier, das du darauflegst?',
      'Ein Abdruck zeigt nur, was beim Zuklappen nass ist, und unter der Klappe trifft kein Turm. Warte auf genug Kleckse, dann klapp zu und gleich wieder auf.',
    ],
    startGold: 45,
    par: 125,
    lives: 3,
    lockTowers: true,
    // The wall that lifts the brush and the mirror between both ways; a wall that lifts it too little and a corner that falls on the bend, where no ink lies.
    allow: { folds: ['wall z=-4', 'flip z=4', 'wall z=-6', 'flip d=6,6'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-1, -1),
      new THREE.Vector2(-1, 1),
      new THREE.Vector2(3, 1),
      new THREE.Vector2(3, 7),
      new THREE.Vector2(-3, 7),
      new THREE.Vector2(-3, -1),
    ]],
    roadTiles: new Set(['3,3', '3,4', '4,4', '5,4', '5,5', '5,6', '5,7', '4,7', '3,7', '2,7', '2,6', '2,5', '2,4', '2,3']),
    starterTowers: [
      { col: 7, row: 0, type: 'ink' },
      { col: 1, row: 0, type: 'mortar' },
      { col: 2, row: 0, type: 'watchtower' },
    ],
    waves: [
      { count: 5, hp: 160, speed: 1.6, interval: 1.0, boss: false },
      { count: 8, hp: 400, speed: 1.6, interval: 0.6, boss: false },
    ],
  },
  {
    id: 'hasami',
    short: '8',
    name: 'Hasami',
    goal: 'Hasami schneidet weg, was du faltest. Alle 9 Sekunden nimmt er sich die nächste Falz vor.',
    hints: [
      'Welche Falz ist ihm am nächsten, wenn er zum Schnitt ansetzt? Nicht wo er losläuft zählt, sondern wo er dann steht.',
      'Papier ist geduldig: Gib ihm billige Falze zum Schneiden, bis er im Feuer deiner Türme steht. Genug Treffer brechen den Schnitt ab.',
    ],
    startGold: 80,
    par: 190,
    lives: 3,
    lockTowers: true,
    // The gold road, two decoys that lie where he will be, one he has already passed and one in front of the towers, farther off than the gold road.
    allow: { folds: ['flip x=4', 'wall z=-6', 'pleat x=-4', 'pleat z=2', 'pleat z=4'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-7, -1),
      new THREE.Vector2(-7, -3),
      new THREE.Vector2(1, -3),
      new THREE.Vector2(1, -5),
      new THREE.Vector2(-5, -5),
    ]],
    roadTiles: new Set(['0,3', '0,2', '1,2', '2,2', '3,2', '4,2', '4,1', '3,1', '2,1', '1,1']),
    starterTowers: [
      { col: 3, row: 6, type: 'watchtower' },
      { col: 3, row: 7, type: 'watchtower' },
    ],
    detours: [
      {
        fold: 'flip x=4',
        points: [
          new THREE.Vector2(8, -3),
          new THREE.Vector2(7, -3),
          new THREE.Vector2(7, 7),
          new THREE.Vector2(5, 7),
          new THREE.Vector2(5, -5),
          new THREE.Vector2(8, -5),
        ],
      },
    ],
    waves: [
      { count: 5, hp: 75, speed: 1.5, interval: 1.05, boss: false },
      { count: 5, hp: 32, speed: 1.5, interval: 1.1, boss: true, hasamiBoss: true },
    ],
  },
  {
    id: 'froschteich',
    short: '9',
    name: 'Froschteich',
    goal: 'Frösche springen über jede Falz auf ihrem Weg. Und einer deiner Türme steht zu weit von der Straße.',
    hints: [
      'Wo landet ein Frosch, wenn mitten im Schussfeld eine Falz liegt?',
      'Jede Falz quer zur Straße schenkt ihm einen Sprung. Ein Schnitt ist keine Falz: Er hebt nur das eine Feld.',
    ],
    startGold: 45,
    par: 95,
    lives: 3,
    lockTowers: true,
    // The wall that holds the road up to the towers, one that lifts it out of reach, and three ridges that each give the frog a leap through the field of fire.
    allow: { folds: ['wall z=-4', 'wall z=-2', 'pleat x=-4', 'pleat x=-2', 'pleat x=0'], kirigami: ['2,5'] },
    roads: [[
      new THREE.Vector2(-7, -7),
      new THREE.Vector2(5, -7),
      new THREE.Vector2(5, -3),
    ]],
    roadTiles: new Set(['0,0', '1,0', '2,0', '3,0', '4,0', '5,0', '6,0', '6,1', '6,2']),
    // The wall rises at the far edge and shows its road to the player; the towers look at it.
    starterTowers: [
      { col: 2, row: 3, type: 'watchtower', facing: 2 },
      { col: 2, row: 5, type: 'watchtower', facing: 2 },
    ],
    waves: [
      { count: 5, hp: 60, speed: 1.5, interval: 1.2, boss: false, frogCount: 5 },
      { count: 10, hp: 80, speed: 1.6, interval: 0.8, boss: false, frogCount: 6 },
    ],
  },
  {
    id: 'windmuehle',
    short: '10',
    name: 'Windmühle',
    goal: 'Kein Turm hier macht Schaden. Das Windrad bläst die Käfer nur ein Stück weit dorthin, wohin es zeigt.',
    hints: [
      'Was geschieht mit einem Käfer, den der Wind erwischt, während er an einer Wand hängt?',
      'Lass sie hoch klettern, bevor der Wind sie trifft: Das Windrad darf selbst an der Wand stehen und an ihr entlang blasen. Von vorn drückt es die Käfer nur an sie. Wer zu schnell hindurch ist, den bremst ein Grat. Steht das Windrad aber auf seinem Hang, kippt es und bläst an ihnen vorbei.',
    ],
    startGold: 115,
    par: 180,
    lives: 3,
    lockTowers: false,
    maxTowers: 1,
    // The high wall, one too low to fall from, a ridge that slows the climb on either side of the road (one of them tips the pinwheel that stands on its slope, so that it blows past the road), and one that slows them on flat paper.
    allow: { towers: ['pinwheel'], folds: ['wall x=-2', 'wall x=-4', 'pleat z=2', 'pleat z=0', 'pleat x=0'], kirigami: [] },
    roads: [[
      new THREE.Vector2(7, 1),
      new THREE.Vector2(-7, 1),
    ]],
    roadTiles: new Set(['0,4', '1,4', '2,4', '3,4', '4,4', '5,4', '6,4', '7,4']),
    starterTowers: [],
    waves: [
      { count: 5, hp: 40, speed: 1.4, interval: 1.2, boss: false },
      { count: 8, hp: 40, speed: 2.4, interval: 0.8, boss: false },
    ],
  },
  {
    id: 'nasses-papier',
    short: '11',
    name: 'Nasses Papier',
    goal: 'Schnecken weichen jede Falz auf, die sie kreuzen. Dann klappt deine Wand auf und muss erst trocknen.',
    hints: [
      'Wo genau kriecht die Schnecke über deine Falz? Und wer kommt gleich hinter ihr?',
      'Über offenes Papier kriecht sie, ohne etwas aufzuweichen. Lass sie erst hinüber, dann stell die Wand auf.',
    ],
    startGold: 45,
    par: 45,
    lives: 3,
    lockTowers: true,
    noPay: true,
    // The wall that lifts the towers, and one that lifts only the road. Both creases cross the road right behind the gate.
    allow: { folds: ['wall x=-4', 'wall z=4'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-5, 7),
      new THREE.Vector2(-1, 7),
      new THREE.Vector2(-1, -7),
    ]],
    roadTiles: new Set(['1,7', '2,7', '3,7', '3,6', '3,5', '3,4', '3,3', '3,2', '3,1', '3,0']),
    starterTowers: [
      { col: 0, row: 2, type: 'watchtower' },
      { col: 0, row: 3, type: 'watchtower' },
    ],
    // Two snails far apart show what happens to the wall. Then a snail leads the boss: the wall it soaks is down while he walks past.
    waves: [
      { count: 2, hp: 60, speed: 1.5, interval: 6, boss: false, snailCount: 2 },
      // 144: the wall may go up again any time from 1.4 to 6.7 s after the snail has crossed (5.3 s). Soaked paper dries for 6 s, so waiting for that (8.4 s) is too late.
      { count: 2, hp: 144, speed: 1.5, interval: 1, boss: true, snailCount: 1 },
    ],
  },
  {
    id: 'falsche-faehrte',
    short: '12',
    name: 'Falsche Fährte',
    goal: 'Deine Türme reichen nicht bis zur Straße. Diesmal ist das Blatt auf zwei Rückseiten bedruckt.',
    hints: [
      'Lies beide Rückseiten, bevor du faltest: Welche Straße führt an deinen Türmen vorbei, und welche kürzt nur ab?',
      'Solange die große Seite zu ist, hilft ihre Abkürzung den Käfern. Aber wer unter einer Seite steht, wenn sie zufällt, wird gestempelt. Wie viele passen unter die große?',
    ],
    startGold: 80,
    par: 160,
    lives: 3,
    lockTowers: true,
    // The strip with the long road past the towers, and the big page: a short cut on its back, the long loop of the main road beneath it.
    allow: { folds: ['flip x=-6', 'flip x=4'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-1, 1),
      new THREE.Vector2(-5, 1),
      new THREE.Vector2(-5, 3),
      new THREE.Vector2(-3, 3),
      new THREE.Vector2(-3, 7),
      new THREE.Vector2(3, 7),
      new THREE.Vector2(3, -1),
      new THREE.Vector2(1, -1),
      new THREE.Vector2(1, 5),
      new THREE.Vector2(-1, 5),
    ]],
    roadTiles: new Set(['3,4', '2,4', '1,4', '1,5', '2,5', '2,6', '2,7', '3,7', '4,7', '5,7', '5,6', '5,5', '5,4', '5,3', '4,3', '4,4', '4,5', '4,6', '3,6']),
    starterTowers: [
      { col: 2, row: 0, type: 'watchtower' },
      { col: 2, row: 1, type: 'watchtower' },
    ],
    detours: [
      {
        // Two lanes on a strip one tile wide: up along the edge to the towers and back down along the crease.
        fold: 'flip x=-6',
        points: [
          new THREE.Vector2(-8, 1),
          new THREE.Vector2(-7.55, 1),
          new THREE.Vector2(-7.55, -7),
          new THREE.Vector2(-6.45, -7),
          new THREE.Vector2(-6.45, 3),
          new THREE.Vector2(-8, 3),
        ],
      },
      {
        fold: 'flip x=4',
        points: [
          new THREE.Vector2(8, 7),
          new THREE.Vector2(7, 7),
          new THREE.Vector2(7, 5),
          new THREE.Vector2(8, 5),
        ],
      },
    ],
    waves: [
      { count: 6, hp: 75, speed: 1.5, interval: 1.05, boss: false },
      // Slow and many: the towers on the strip thin them out from the front, and what is left walks the loop under the big page for more than 11 s.
      { count: 30, hp: 30, speed: 1.6, interval: 0.3, boss: false },
    ],
  },
  {
    id: 'spiegel',
    short: '13',
    name: 'Der Spiegel',
    goal: 'Das Prisma leuchtet nur geradeaus, und sein Licht läuft an der Straße vorbei.',
    hints: [
      'Wohin läuft das Licht, wenn es auf Papier trifft, das schräg vor ihm steht?',
      'Eine Wand ist ein Spiegel. Stell sie so, dass das Licht die Straße entlangläuft, nicht nur quer darüber. Und was ein Spiegel kann, kann ein zweiter noch einmal.',
    ],
    startGold: 45,
    par: 90,
    lives: 3,
    lockTowers: true,
    // The mirror that lays the light along the first stretch and the one that carries it on to the last; a corner that turns it one row too late, and a straight wall that throws it back.
    allow: { folds: ['wall d=-5,-5', 'wall d=-5,5', 'wall d=-6,6', 'wall x=-6'], kirigami: [] },
    roads: [[
      new THREE.Vector2(-5, -3),
      new THREE.Vector2(-5, 3),
      new THREE.Vector2(-1, 3),
      new THREE.Vector2(-1, 5),
      new THREE.Vector2(5, 5),
    ]],
    roadTiles: new Set(['1,2', '1,3', '1,4', '1,5', '2,5', '3,5', '3,6', '4,6', '5,6', '6,6']),
    // At the right edge, looking along a row with no road in it: more than its ring away from every step of the road.
    starterTowers: [
      { col: 7, row: 1, type: 'prism', facing: 3 },
    ],
    waves: [
      { count: 5, hp: 90, speed: 1.5, interval: 1.2, boss: false },
      // 130: the boss walks out of the light after the first stretch with health left. From 90 to 170 only the second mirror, along the last stretch, brings him down.
      { count: 4, hp: 130, speed: 1.5, interval: 1.2, boss: true },
    ],
  },
  {
    id: 'laternenfest',
    short: '14',
    name: 'Laternenfest',
    goal: 'Papier-Beißer fressen sich durchs Blatt und laufen darunter weiter. Dort trifft sie kein Turm, außer im Schein der Laterne. Und die steht in der Ecke.',
    hints: [
      'Wo müsste die Laterne stehen, damit dein Turm sieht, was unter der Straße läuft? Und was kann Papier mit sich tragen?',
      'Licht geht durch Papier: Die Laterne leuchtet auch unter einer Klappe weiter. Schlag ihre Ecke so weit um, dass ihr Schein auf die Straße fällt. Später gilt: Wo es hell ist, lohnt sich jeder Turm, der hinreicht.',
    ],
    startGold: 80,
    par: 125,
    lives: 3,
    lockTowers: true,
    // The corner that carries the lantern to the bend of the road and one that drops it halfway; the wall that lifts the far towers and one that lifts a strip nobody stands on.
    allow: { folds: ['flip d=5,-5', 'flip d=6,-6', 'wall x=-4', 'wall x=-6'], kirigami: [] },
    // In from the near edge, up the right side, round two bends and along the far side to the lotus.
    roads: [[
      new THREE.Vector2(5, 7),
      new THREE.Vector2(5, -1),
      new THREE.Vector2(1, -1),
      new THREE.Vector2(1, -5),
      new THREE.Vector2(-3, -5),
    ]],
    roadTiles: new Set(['6,7', '6,6', '6,5', '6,4', '6,3', '5,3', '4,3', '4,2', '4,1', '3,1', '2,1']),
    // The lantern in the far corner, more than its light away from every step of the road. One tower at the bends, two out of reach of them.
    starterTowers: [
      { col: 7, row: 0, type: 'lantern' },
      { col: 3, row: 2, type: 'watchtower', facing: 1 },
      { col: 1, row: 2, type: 'watchtower', facing: 1 },
      { col: 1, row: 3, type: 'watchtower', facing: 1 },
    ],
    // All of them bite through at the same place, long before the first tower: from there on the whole road is walked below.
    waves: [
      { count: 6, hp: 36, speed: 1.5, interval: 1.2, boss: false, chewerCount: 6, chewAt: 0.2 },
      { count: 8, hp: 80, speed: 1.5, interval: 1.0, boss: false, chewerCount: 8, chewAt: 0.2 },
    ],
  },
  {
    id: 'sturmkante',
    short: '15',
    name: 'Sturmkante',
    goal: 'Papierflieger halten sich an keine Straße. Sie kommen über die hintere Kante, höher, als deine Türme reichen.',
    hints: [
      'Die gestrichelten Linien zeigen, wo sie fliegen. Was müsste dort stehen, damit sie nicht weiterkommen?',
      'Eine Wand quer zur Flugbahn fängt sie ab: Sie fallen zerknüllt auf die Straße. Aber eine Wand, die allein steht, drückt der Skorpion flach. Zwei Wände, die sich kreuzen, halten einander.',
    ],
    startGold: 45,
    par: 90,
    lives: 3,
    lockTowers: true,
    // The wall across the flight lanes and the one that crosses it, which also lifts the towers; and a ridge, which is too low to stop a glider.
    allow: { folds: ['wall z=-6', 'wall x=-6', 'pleat z=-4'], kirigami: [] },
    // In from the right, along the foot of the far edge, round the corner and back to the lotus in the middle.
    roads: [[
      new THREE.Vector2(7, -1),
      new THREE.Vector2(7, -5),
      new THREE.Vector2(-5, -5),
      new THREE.Vector2(-5, 3),
      new THREE.Vector2(1, 3),
      new THREE.Vector2(1, -1),
    ]],
    roadTiles: new Set(['7,3', '7,2', '7,1', '6,1', '5,1', '4,1', '3,1', '2,1', '1,1', '1,2', '1,3', '1,4', '1,5', '2,5', '3,5', '4,5', '4,4', '4,3']),
    // They cover the road's way back, far from every flight lane.
    starterTowers: [
      { col: 0, row: 5, type: 'watchtower', facing: 1 },
      { col: 0, row: 6, type: 'watchtower', facing: 1 },
    ],
    // From beyond the far edge, so that a wall raised there stands in their way and they do not appear over the sheet.
    gliderFrom: [new THREE.Vector2(-3, -10), new THREE.Vector2(-1, -10), new THREE.Vector2(1, -10), new THREE.Vector2(3, -10)],
    waves: [
      { count: 0, hp: 50, speed: 1.5, interval: 1, boss: false, gliderCount: 4 },
      { count: 1, hp: 50, speed: 1.5, interval: 1, boss: true, scorpionBoss: true, gliderCount: 6 },
    ],
  },
  {
    id: 'kami-oru',
    short: '16',
    name: 'Kami-Oru',
    goal: 'Kami-Oru faltet dein Blatt wieder auf. An jeder Biegung der Straße bleibt er stehen und bricht die Falz auf, die ihm am nächsten liegt.',
    hints: [
      'Sein Plan steht unter dem Ziel, Biegung für Biegung. Nimm die Wand in die Hand und halte sie über eine der blassen Linien: Der Plan rechnet diese Falz schon mit, bevor du Papier ausgibst.',
      'Aufbrechen kann er nur eine Falz, die keine zweite Wand kreuzt. Dein Spiegel ist so eine. Sicher ist er nur, wenn an jeder Biegung eine andere Falz näher liegt, und zwar eine, die hält.',
      'Zum kurzen Spiegel in der vorderen Ecke gehören die Wand an der linken Kante und die Wand an der hinteren Kante. Sie kreuzen sich, liegen an jeder Biegung näher als dieser Spiegel und stehen in den Bahnen beider Häute. Der lange Spiegel liegt Biegung A näher als jede Wand: Hast du ihn gelegt, nimm ihn zurück und leg den kurzen.',
    ],
    // 45 buy the first mirror. The other 21 pay for one change of mind: a fold taken back returns 31 of its 45, so whoever took the long
    // mirror for wave 1 can take it back and still buy the corner mirror and both walls (66 - 45 + 97 + 31 = 149, and 135 are needed),
    // even after one more stray buy-and-take-back. Two folds before wave 1 (90) and three before wave 2 without a take-back (118 of 135) stay out of reach.
    startGold: 66,
    par: 135,
    lives: 3,
    lockTowers: true,
    // Two mirrors: the corner one lights the first stretch of the road, the long one the last. At the first bend the long one is the nearest
    // crease of all (2.83), the left wall comes next (5.00), the corner mirror last (5.83). The two walls cross in the far corner, away from the eye.
    allow: { folds: ['wall d=6,6', 'wall d=4,4', 'wall x=-6', 'wall z=-6'], kirigami: [] },
    // In from the near edge, round three bends and back to the lotus in the middle: an open hook, the lantern inside it.
    roads: [[new THREE.Vector2(-1, 7), new THREE.Vector2(-1, 5), new THREE.Vector2(-5, 5), new THREE.Vector2(-5, 1), new THREE.Vector2(-1, 1)]],
    roadTiles: new Set(['3,7', '3,6', '2,6', '1,6', '1,5', '1,4', '2,4', '3,4']),
    // The prism looks down the right edge, further than its ring from every step of the road. The lantern shows both stretches from below.
    starterTowers: [
      { col: 7, row: 1, type: 'prism', facing: 0 },
      { col: 2, row: 5, type: 'lantern' },
    ],
    // His first skin comes in from the left, his second over the far edge: one wall each, and neither lane crosses the light.
    gliderFrom: [
      new THREE.Vector2(-12, -0.9), new THREE.Vector2(-12, 0.9), new THREE.Vector2(-12, 2.7),
      new THREE.Vector2(-2, -12), new THREE.Vector2(-3.5, -12), new THREE.Vector2(-5, -12),
    ],
    // The chewers pay for the two walls; either mirror shows them to the prism under the lantern.
    waves: [
      { count: 3, hp: 40, speed: 1.3, interval: 1.2, boss: false, chewerCount: 3, chewAt: 0.1 },
      { count: 1, hp: 60, speed: 0.8, interval: 1, boss: true, kamioruBoss: true },
    ],
  },
  {
    id: 'sandbox',
    short: 'Frei',
    name: 'Freies Spiel',
    goal: 'Acht Wellen. Nach jeder nimmst du eine Karte mit, und nach der zweiten, vierten und sechsten wächst das Blatt.',
    startGold: 80,
    lives: 10,
    lockTowers: false,
    isRoguelike: true,
    hasUnfoldingWings: true,
    advancedRules: true,
    roads: [[
      new THREE.Vector2(-1, -6),
      new THREE.Vector2(-1, -5),
      new THREE.Vector2(5, -5),
      new THREE.Vector2(5, -1),
      new THREE.Vector2(-1, -1),
      new THREE.Vector2(-1, 3),
      new THREE.Vector2(3, 3),
      new THREE.Vector2(3, 6),
    ]],
    roadTiles: new Set([
      '3,1', '4,1', '5,1', '6,1',
      '6,2', '6,3',
      '5,3', '4,3', '3,3',
      '3,4', '3,5',
      '4,5', '5,5', '5,6',
    ]),
    starterTowers: [
      { col: 1, row: 1, type: 'watchtower' },
    ],
    waves: [
      { count: 8, hp: 46, speed: 1.42, interval: 1.12, boss: false, undersideChance: 0, chewerChance: 0, gliderCount: 0 },
      { count: 12, hp: 64, speed: 1.54, interval: 0.94, boss: false, undersideChance: 0, chewerChance: 0.3, gliderCount: 0 },
      { count: 14, hp: 82, speed: 1.64, interval: 0.86, boss: true, undersideChance: 0.3, chewerChance: 0.25, gliderCount: 0 },
      { count: 16, hp: 98, speed: 1.72, interval: 0.78, boss: false, undersideChance: 0.3, chewerChance: 0.3, gliderCount: 3, frogCount: 3 },
      { count: 18, hp: 118, speed: 1.78, interval: 0.72, boss: true, scorpionBoss: true, undersideChance: 0.35, chewerChance: 0.25, gliderCount: 4 },
      { count: 22, hp: 136, speed: 1.84, interval: 0.68, boss: false, undersideChance: 0.4, chewerChance: 0.35, gliderCount: 5, frogCount: 4, snailCount: 2 },
      { count: 24, hp: 158, speed: 1.88, interval: 0.64, boss: true, undersideChance: 0.45, chewerChance: 0.35, gliderCount: 5 },
      { count: 26, hp: 182, speed: 1.92, interval: 0.60, boss: true, scorpionBoss: true, undersideChance: 0.45, chewerChance: 0.4, gliderCount: 6, frogCount: 4, snailCount: 3 },
    ],
  },
  // A probe for several roads, on no sheet yet: dev builds open it with ?level=zwei-tore.
  {
    id: 'zwei-tore',
    short: 'T',
    name: 'Zwei Tore',
    goal: 'Zwei Tore, ein Lotus. Deine Mörser stehen zu weit weg von beiden Straßen, und in der letzten Welle kommen sie durch beide Tore zugleich.',
    hints: [
      'Welche Stelle des Blatts liegt an beiden Straßen zugleich?',
      'Stell die Mörser so hoch, dass sie von oben beide Straßen am Lotus erreichen. Die unterste Stufe reicht nicht.',
      'Kommen sie durch beide Tore zugleich, reicht eine Wand nicht. Was die ersten Wellen einbringen, bezahlt einen Grat zwischen Wand und Straße.',
    ],
    startGold: 60,
    par: 110,
    lives: 3,
    lockTowers: true,
    // wall x=-6 lifts them too little; pleat z=4 pulls them towards each other, not towards the roads.
    allow: { folds: ['wall x=-6', 'wall x=-4', 'pleat x=-2', 'pleat z=4'], kirigami: [] },
    // Gate 1 on the far edge, gate 2 on the right one: the last legs meet at the lotus at a right angle.
    roads: [
      [new THREE.Vector2(-1, -7), new THREE.Vector2(-1, 1)],
      [new THREE.Vector2(7, 1), new THREE.Vector2(-1, 1)],
    ],
    roadTiles: new Set(['3,0', '3,1', '3,2', '3,3', '3,4', '4,4', '5,4', '6,4', '7,4']),
    starterTowers: [
      { col: 0, row: 5, type: 'mortar' },
      { col: 0, row: 6, type: 'mortar' },
    ],
    // The wall alone holds either gate, not both at once: the third wave needs the pleat the first two pay for.
    waves: [
      { count: 6, hp: 130, speed: 1.4, interval: 0.6, boss: false },
      { count: 6, hp: 130, speed: 1.4, interval: 0.6, boss: false, road: 1 },
      { count: 6, hp: 130, speed: 1.4, interval: 0.8, boss: false, also: [{ count: 6, hp: 130, speed: 1.4, interval: 0.8, boss: false, road: 1 }] },
    ],
  },
];

export const CAMPAIGN: Level[] = SHEETS.flatMap((sheet) => sheet.levels.map((id) => LEVELS.find((l) => l.id === id)!));
export const FREE_PLAY = LEVELS.find((l) => l.isRoguelike)!;
