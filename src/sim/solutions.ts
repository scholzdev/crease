// The authored solution of every level. Only scripts import this file, so it never reaches the player's bundle.

/**
 * One list of moves per wave, played in order.
 *   'wall x=-2'  'pleat z=0'  'flip d=3,3'            buy a fold (it falls shut at once)
 *   'open flip x=4'  'shut flip x=4'  'unfold flip x=4'
 *   'spam flip x=4'                                   toggle it whenever its cooldown allows, until this wave ends
 *   'kiri(0,7)'  'crane(2,5)'  'crane(2,5,1)'         cut a tile, place a tower (third number: quarter turns)
 *   'up(2,5)'  'turn(2,5,1)'                          upgrade a tower, face it to that quarter
 *   'wait 6'                                          let cooldowns run out before the wave
 * A move happens before its wave starts; with '@4.5 ' in front, 4.5 game seconds after. A later move waits for an earlier one.
 */
export type Solution = string[][];

export const SOLUTIONS: Record<string, Solution> = {
  klippe: [['wall x=-4']],
  grat: [['pleat z=0']],
  sichtlinie: [['wall z=-2', 'watchtower(3,1)']],
  doppelfalz: [['wall x=-2'], ['pleat z=4', '@23 open wall x=-2', '@24.5 shut wall x=-2']],
  'zwei-seiten': [['flip x=4']],
  umleitung: [['flip x=4'], ['flip x=-6', '@6.5 open flip x=-6']],
  rorschach: [['wall z=-4'], ['@8 flip z=4', '@9.5 open flip z=4']],
  hasami: [['flip x=4'], ['@6 wall z=-6', '@19 pleat z=2']],
  froschteich: [['wall z=-4'], ['kiri(2,5)']],
  windmuehle: [['wall x=-2', 'pinwheel(2,3,3)'], ['pleat z=2']],
  'nasses-papier': [['wall x=-4', '@10 shut wall x=-4'], ['open wall x=-4', '@2.2 shut wall x=-4']],
  'falsche-faehrte': [['flip x=-6'], ['@33 flip x=4']],
  spiegel: [['wall d=-5,-5'], ['wall d=-5,5']],
  laternenfest: [['flip d=5,-5'], ['wall x=-4']],
  sturmkante: [['wall z=-6'], ['wall x=-6']],
  'kami-oru': [['wall d=6,6'], ['wall x=-6', 'wall z=-6']],
  'zwei-tore': [['wall x=-4'], [], ['pleat x=-2']],
};

/**
 * Plausible wrong plans of every level: each has to lose, with no card and with every card (proof point 9), and none of its moves may be refused.
 * They are what a player tries who has half the idea: the wrong crease, the right one too late, one fold of two.
 */
export const WRONG_PLANS: Record<string, Solution[]> = {
  klippe: [[['wall x=-6']], [['wall z=-4']]],
  grat: [[['pleat z=-2']], [['pleat z=2']]],
  sichtlinie: [
    [['watchtower(3,3)']], [['watchtower(3,3)', 'watchtower(4,3)']], [['open pleat z=0', 'watchtower(3,3)']], [['stapler(2,2)', 'stapler(4,2)']],
    [['wall z=-2', 'watchtower(3,2)']], ...[0, 1, 2, 3].map((row): Solution => [['wall z=-4', `watchtower(3,${row})`]]), [['wall x=-6', 'watchtower(0,2)']],
  ],
  doppelfalz: [
    [['wall x=-2'], ['pleat z=4']], [['wall x=-2'], ['pleat z=4', '@23 open wall x=-2']],
    // Without a ridge the boss is through after 18 s, behind the wrong one he takes longer.
    ...[6, 9, 12, 15].map((at): Solution => [['wall x=-2'], [`@${at} open wall x=-2`, `@${at + 1.5} shut wall x=-2`]]),
    ...[12, 15, 18, 21, 22.5, 24].flatMap((at): Solution[] => [['wall x=-2', 'pleat z=2'], ['wall x=-4', 'pleat z=4']].map(([wall, ridge]) => [[wall], [ridge, `@${at} open ${wall}`, `@${at + 0.6} shut ${wall}`]])),
  ],
  'zwei-seiten': [[['flip x=2']], [['flip d=4,-4']]],
  umleitung: [[['flip x=6']], [['flip x=4'], ['flip x=-6']], [['flip x=4'], ['wall x=-6']], [['flip x=4'], ['wall x=-6', '@6.5 open wall x=-6']]],
  rorschach: [...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap((t): Solution[] => [[['wall z=-6'], [`@${t} flip z=4`, `@${t + 1.5} open flip z=4`]], [['wall z=-4'], [`@${t} flip d=6,6`, `@${t + 1.5} open flip d=6,6`]]]), [['wall z=-4'], ['flip z=4']]],
  hasami: [[['flip x=4'], ['wall z=-6']], [['flip x=4'], ['@6 pleat x=-4', '@19 pleat z=2']], [['flip x=4'], ['@6 wall z=-6', '@19 pleat z=4']], [['flip x=4'], ['@6 wall z=-6', '@19 pleat x=-4']], [['flip x=4'], ['@14 unfold flip x=4', '@16.2 flip x=4']]],
  // Wave 2 without help, behind each ridge the frogs leap, and from the wall that lifts the road out of reach.
  // The wall never raised again, raised again only once it has dried (in wave 2 the boss is past by then), and the wall that lifts the road instead of the towers.
  'nasses-papier': [[['wall x=-4'], []], [['wall x=-4', '@10 shut wall x=-4'], []], ...[8.5, 9, 10].map((t): Solution => [['wall x=-4', '@10 shut wall x=-4'], [`@${t} shut wall x=-4`]]), [['wall z=4'], []]],
  // The strip alone, the big page alone, the page shut before anyone stands under it, and slammed too early or too late (the window is 28 to 39.5 s).
  'falsche-faehrte': [[['flip x=-6'], []], [['flip x=4'], []], [['flip x=4'], ['flip x=-6']], [['flip x=-6'], ['flip x=4']], ...[8, 16, 24, 40].map((t): Solution => [['flip x=-6'], [`@${t} flip x=4`]])],
  froschteich: [[['wall z=-4'], []], ...['pleat x=-4', 'pleat x=-2', 'pleat x=0'].map((ridge): Solution => [['wall z=-4'], [ridge]]), [['wall z=-2'], ['kiri(2,5)']]],
  // No ridge against the sprinters, the low wall, a ridge that tips the pinwheel away from the road or lies on flat paper, and wind without a wall.
  // In front of the wall the pinwheel loses the first wave already: turned towards the wall it carries them on and presses them to it, turned against them it only holds them up.
  windmuehle: [
    [['wall x=-2', 'pinwheel(2,3,3)'], []], [['wall x=-4', 'pinwheel(1,3,3)'], ['pleat z=2']], [['wall x=-2', 'pinwheel(2,3,3)'], ['pleat z=0']], [['wall x=-2', 'pinwheel(2,5,3)'], ['pleat z=2']],
    [['wall x=-2', 'pinwheel(2,3,3)'], ['pleat x=0']], [['wall x=-2', 'pinwheel(4,3,3)'], []], [['wall x=-2', 'pinwheel(3,3,3)'], []], [['wall x=-2', 'pinwheel(4,3,1)'], []],
  ],
  // A straight wall, which throws the light back along itself; the second mirror with no light to turn; the first mirror alone;
  // the light turned one row past the last stretch; and the first mirror opened again for the second.
  spiegel: [
    [['wall x=-6'], []], [['wall d=-5,5'], []], [['wall d=-6,6'], []], [['wall d=-5,-5'], []], [['wall d=-5,-5'], ['wall d=-6,6']],
    [['wall d=-5,-5'], ['open wall d=-5,-5', 'wall d=-5,5']], [['wall d=-5,-5'], ['wall d=-5,5', '@3 open wall d=-5,-5']],
  ],
  // The corner turned too little, so that the light falls short of the road, with and without the wall; the far towers raised into the dark;
  // the light at the bends with one tower for the second wave; the wall that lifts a strip nobody stands on; the lantern taken back to its
  // corner once the wall stands; and the corner turned again, too little, for the second wave.
  laternenfest: [
    [['flip d=6,-6'], []], [['flip d=6,-6'], ['wall x=-4']], [['wall x=-4'], []], [['flip d=5,-5'], []], [['flip d=5,-5'], ['wall x=-6']],
    [['flip d=5,-5'], ['open flip d=5,-5', 'wall x=-4']], [['flip d=5,-5'], ['unfold flip d=5,-5', 'flip d=6,-6', 'wall x=-4']],
  ],
  // The wall that only lifts the towers; the catching wall left alone before the scorpion; a ridge in place of the second wall;
  // the catching wall laid down to save it; and the second wall raised once the first is already flat.
  sturmkante: [
    [['wall x=-6'], []], [['wall z=-6'], []], [['wall z=-6'], ['pleat z=-4']],
    [['wall z=-6'], ['open wall z=-6', 'wall x=-6']], [['wall z=-6'], ['@6 wall x=-6']],
  ],
  // The mirror alone, which he opens at the first bend; one wall of two, which he opens or which catches one skin only; the corner with the
  // long mirror, which lies nearer to his first bend than the corner does; the long mirror as bait for the corner mirror, a wall short;
  // and the corner without light.
  'kami-oru': [
    [['wall d=6,6'], []], [['wall d=4,4'], []], [['wall d=6,6'], ['wall x=-6']], [['wall d=6,6'], ['wall z=-6']],
    [['wall d=4,4'], ['wall x=-6', 'wall z=-6']], [['wall d=6,6'], ['wall d=4,4', 'wall x=-6']], [['wall d=6,6'], ['wall d=4,4', 'wall z=-6']],
    [['wall x=-6'], ['wall z=-6']],
  ],
  // The low wall, which loses the first wave already; the ridge between the mortars, which pulls them together but not towards the roads;
  // a second wall in place of the ridge; and the one wall watched to the end.
  'zwei-tore': [[['wall x=-6'], [], ['pleat x=-2']], [['wall x=-4'], [], ['pleat z=4']], [['wall x=-4'], [], ['wall x=-6']], [['wall x=-4']]],
};
