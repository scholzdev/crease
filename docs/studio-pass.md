# CREASE studio pass: design and contract

One rule decides every question below: **the sheet is the game**. If a feature would work the same on a flat board, it does not belong here.

## 1. What was wrong

- Folding changed height, side and speed, but never where anyone walked.
- `npm test` checked a hand-copied simulator that had drifted from the game (stamp cooldown 9 s in the test, 6 s in the game).
- Flips always reopened after 0.72 s and the code that lifts underside beetles never ran (`e.side` does not exist). "Die Rückseite" was still winnable (real-game search: 2 of 480 plans), but only through the short moment the flap was shut.
- Real-game search of the old levels 1, 2 and 4 under maximum bonuses found other winning folds (level 1: `wall x=2` alone). Every one of them still used a fold. Several good folds are fine. Winning without any fold is not.
- Real-game search of levels 5 to 7: "Der Spiegel" **cannot be won with its intended fold** and no bonuses, although the old test said PASS. "Rorschach" can be won by doing nothing once all upgrades are owned. Upgrades must never replace the fold, so each level has to deny the no-fold win by geometry (out of reach, wrong side, out of sight), not by hit points.
- Puzzles were one wave long and the banner told the player the answer.
- Two draft systems (relics, cards), an unreachable shop, an unreachable level page, two settings that did nothing, no ending.
- Near-side walls hid the battlefield. Enemies died without a sound or a motion.

## 2. Core mechanics

World units: sheet spans ±8 on x and z, 8x8 tiles of 2 units, tile centre `-7 + 2*index`, row = z, col = x. The moving flap is always the side the fold normal points to, which is the side nearer the board edge.

### 2.1 Roads on the back (Umleitung)

The back of the sheet is indigo. Some levels have a **gold road printed on it**. Fold that flap over and the print lies on top: it covers part of the old road, and its ends meet the old road at the flap's free edge. Beetles that reach the junction follow the gold road.

```ts
interface Detour {
  fold: string;          // fold line key, e.g. 'flip x=2' or 'flip d=-3,3'
  points: Vector2[];     // polyline in flat sheet coordinates of the flap (underside)
  from: number; to: number; // arc length on the main road that the flap covers; derived, not authored
}
```

- `from` and `to` are computed: mirror the first and last detour point over the crease, find them on the main road.
- **Beetles step onto a closed flap only at its free edge** (the board edge in flat coordinates, x or z = 8 or -8, that the flap carries with it). At the crease the base top runs into the sandwich, so nobody can enter there.
- A level is invalid, and `npm test` fails, if: a detour end is not on the flap's free edge, or misses the main road by more than 0.05 after mirroring; a detour point lies outside the flap; the main road between `from` and `to` is not fully under the flap, or crosses the crease. `flip x=0` and `flip z=0` can never carry a detour, because their free edge lands on the opposite board edge. All checks use the real sheet edge, 8, not the old `flapSpan` limit of 6.
- An enemy chooses at `from`, when it gets there. Flip closed (progress >= 0.9): detour. Otherwise: main road.
- Enemies already under a closing flap stay on the main road, are stamped, and walk on **covered**.
- Opening a flip with enemies on the detour shakes them off: same fraction of the covered main arc, 0.8 s stun. No stalling by toggling.
- Underside enemies ignore detours.
- A detour can be longer (good), pass other towers (good), or be a short cut (a trap, or a weapon for a boss).
- The player discovers detours by turning the sheet (F, and a visible button) and by a faint show-through of the gold road on the top side.

### 2.2 Flips stay shut

Closing a flip stamps (damage, stun, ink transfer, lifts underside enemies that stand on the flap). It then **stays closed** until the player opens it. Opening and closing again is the Rorschach stamp. The global stamp damage cooldown is 6 s.

**Tired paper.** A crease can be toggled **twice per wave**. Building it does not count, nor does toggling between waves. After that it refuses (`tired`) until the wave is over; nothing tears, and the dock shows what is left. With three toggles, mashing still won "Die Umleitung" and an earlier "Rorschach" from the start of the wave; with two it does not, and every authored solution keeps one to spare. Free play keeps its own wear (three toggles, then the crease tears) until it is rebuilt.

### 2.3 Cover and line of sight

- **A closed flap has four surfaces.** One function, `surfaceOf(flat point, face)`, answers for everything:

  | Surface | State | Who is there |
  |---|---|---|
  | Back of the flap, now facing up | open, counts as top | detour walkers, underside enemies that stood on the flap |
  | Top of the flap, now facing down | **covered** | main road and towers on the flap |
  | Base sheet under the flap | **covered** | main road and towers under the flap |
  | Back of the base sheet | bottom, as always | underside enemies |

- **Covered** enemies cannot be targeted or splashed, except within the glow of a lantern. Covered towers are dormant, except the lantern, which shines on. Covered enemies crawl at 0.65 speed.
- So a closed flip over a road without a detour is bad for the player, and that is intended: it hides the beetles, they come out the other side with full health, and slowness alone never wins. It costs paper to hurt yourself. The stamp's 6 s cooldown keeps open-and-shut from being a weapon by itself (tested).
- **Ridge blocks sight**: a pleat is a paper mountain (height `1.5*sin(0.92*progress)`). Direct fire (watchtower, crane, stapler, ridge) cannot pass over the crest from low ground. Mortar and ink lob over. A tower on a wall or a kirigami pedestal sees over. Work it out in the pleat's local frame: if the two ends are on different sides of the crest, the sight line's height at the crest must exceed the crest.
- The range ring shows blocked sight, so the rule can be seen before it is paid for.
- **What the eye is owed** (from play feedback, 2026-12-18):
  - A lobbed shell (mortar, ink) is drawn on a high arc (`LOB` in `view/units.ts`); the sim still flies it straight. Drawn straight, it went through the ridge it is meant to clear.
  - A reach raised by a wall or pedestal is gold. Vermilion means "no tower here" and nothing else.
  - The reach picture shows what that tower does (`reachOf` in `main.ts`, `shape` in `view/sight.ts`): a disc where it hits all around, with its strong side as a faint striped fan on top; only the fan for a pinwheel, which acts nowhere else; a plain disc for a snapper, which needs no line of sight. One line under the sheet says what the picture means while it is drawn (`#reach-key`).
  - The main road shows through on the back of the sheet (`paintRoadShowingThrough` in `paperMaterials.ts`), pale with chevrons. Underside walkers walk on it, and a flap turned over brings its piece of road to the top. The gold detour ribbon stays the only gold road.
  - An underside walker below a shut flap is two sheets down and shows no silhouette; it comes out at the flap's edge onto the flap's road.
  - A ridge that stands between the eye and the road lets the road show through as a soft band (`shoji.ts`, the pleat branch). Walkers on its far slope stand out above the crest.
  - Kami-Oru's plan lies on the sheet before he comes (`view/seals.ts`): a vermilion seal on every bend he has not reached, and from each a thread to the point of the crease he takes there, vermilion if it opens, gold on an ink line if it holds. The whole crease he takes carries a band in the same colour, because a short thread beside a long wall was easy to miss. A crease under the pointer counts as bought, so the thread answers before paper is spent. While he stands, the crack runs jagged along the crease for the whole tell; a broken crease keeps a pale scar and its tag says "offen" until he falls; a crease that held lies in gold for a moment.
  - **The plan has its words** (from play feedback, 2026-12-18: wave 2 of level 16 could not be read, with or without hints). Under the goal the level slip says, for every bend he has not left, which crease lies nearest, how far off it is in tiles, and what becomes of it: no second wall crosses it yet and he breaks it open, with the offered wall that would brace it named by its edge ("Halten würde sie mit einer Wand an der hinteren Kante"); no offered wall can cross it, so only a nearer crease that holds can shield it (the mirror, 2026-12-19: a blind reader took "no wall crosses it" as "cross the mirror with a wall"); a second wall crosses it and it holds; it lies flat and he breaks it all the same, or he finds no crease and walks on (`planWords` in `view/seals.ts`, shown by `showPlan` in `hud.ts`). While he stands on a bend, its line names the crease he tears at and says how the crack will end, by the rule the sim ends it with (`braceOf`). The words are read off the very marks that are drawn (`sealPlan`), so they change with the crease under the pointer as the threads do. A crease is named by its number in the dock ("Falz 2, eine Wand", "Falz 1, dein Spiegel" for a diagonal wall); the bends carry letters A, B, C on the sheet and in the words, so that they cannot be taken for those numbers. The rule that two crossing walls hold each other stands there once. On the boss wave the same block says what a skin is, when each comes off, over which edge it flies in, and whether a wall stands in its lanes (`laneReach`). One line is the key to the two colours. On a phone the block is folded shut and opens on a tap.
  - Flight lanes carry arrowheads towards the lotus (`view/lanes.ts`); without them a reader took the lanes for paths leading away from it. A wall under the pointer counts as raised for the lanes as well: the lane ends at it before paper is spent (`laneReach` with `inHand`).
  - With a fold tool in hand, a level that names its creases (`allow.folds`) shows the creases of that tool as faint ink dashes (`view/offered.ts`), minus those already folded. Before, a crease showed only when the pointer came within 1.15 of it, and nobody knew that two edge walls were on offer. Ink, because the dashes say where a fold may go and not what comes of it. Free play offers every line and shows none.
  - The loss card of a level with Kami-Oru names what he broke open and at which bend, and that it lay nearest with no second wall across it (`ui/endScreens.ts`). What happened, never what to do.
  - The glow of a lantern lies on the folded sheet as a warm pool with a gold rim (`view/glow.ts`), on both faces, with exactly the radius the sim uses (`TowerDef.glow.radius`). A lantern under a flap shows as a bright core on the flap. Whoever the paper hides inside the glow stands on it as a full dark silhouette (`SHADE_LIT` in `view/units.ts`, driven by the sim's `enemy.lit`); outside the glow the pale ghost stays, which no tower fires at. Before a flip is shut, a gold ring shows where the light of a lantern on its flap will fall. The hole of a chewer lies on the road ribbon, not under it.

### 2.4 Falling

An enemy on a raised wall (world height > 0.8 on a wall fold) that is pushed, or whose wall is opened or closed under it, **falls**: damage `18 * height`, stun 0.7 s, back to the crease. Each enemy can fall once every 4 s.

Wind is drawn and done the same way: the streaks leave the pinwheel along its facing, and a walker slides the way they go (`blowAlong` in `view/units.ts`). So a pinwheel turned with the walkers helps them, and one that blows at a wall from the front throws nobody off it. Where it stands and how it is turned is the puzzle of "Windmühle".

### 2.6 Folds together

- **One order.** Folds act in the order flip, wall, pleat, whatever order they were bought in (`inOrder` in `foldEngine.ts`). Measured over all 5,359 pairs of creases, this order keeps the sheet in one piece; a wall bought before a flip, or a pleat before a wall, used to tear it.
- **Paper does not stretch.** `sheetStretch` measures how far the folded sheet pulls neighbouring points apart (1 is paper). A new crease that would take any set of folds above 1.5 is refused (`wouldTear`): today that is a wall crossing another wall at 45 degrees. Where a pleat crosses another crease a small notch remains (1.34 at most).
- `npm test` runs `scripts/test_folds.ts`: no pair holds in one buying order and tears in the other, and only walls crossing at 45 degrees tear.
- Still weak in free play: two pleats crossing on the road crumple it, and a diagonal wall near the middle lifts half the sheet edge-on to the default camera.

### 2.5 Wet paper

A wet crease (snail trail) goes limp after 1.2 s: the wall or pleat opens by itself and cannot be refolded for 6 s (5 s until 2026-12-18; with 6 the second wave of "Nasses Papier" leaves 5.3 s to raise the wall behind the snail, and waiting for the paper to dry still comes too late). The blue band pales while it dries. The moment it is dry the band is gone, a gold pulse runs along the crease, a note sounds and the sheet says so (`creaseDry`). Wet paper also makes ink run: puddles touching a wet trail get 1.5x radius and duration.

## 3. Roster

Existing towers and enemies keep their identity. New ones:

| Tower | Key | Cost | Idea |
|---|---|---|---|
| Windrad (Kazaguruma) | `pinwheel` | 70 | No damage. Every 2.6 s a gust in its cone. The wind blows the way the pinwheel faces, and a walker goes along its road by the share of the wind that lies along its way: 1.1 back in a headwind, 1.1 **forward** in a tailwind, nowhere in a crosswind (1.9 with height; same enemy at most every 3 s). Whoever hangs on a wall falls, unless the wind blows into that wall's face (steeper than 30 degrees), which only presses it on. Knocks gliders down, spreads ink puddles. |
| Laterne (Andon) | `lantern` | 65 | No shot, no upgrade. Within 2.6 of it (measured over the folded sheet) the paper hides nobody: every tower can hit underside and covered enemies there. No damage bonus. A flap that covers the lantern does not put it out, and carries it along; only Hasami's cut darkens it. |

| Enemy | Key | Idea | Tell | Answer |
|---|---|---|---|---|
| Frosch (Kaeru) | `frog` | Leaps 2.6 over any active crease, skipping wall or pleat. Airborne 0.5 s, ground-only towers miss it. | crouches 0.45 s | Crease where he lands in front of your towers, or use a detour, which he cannot leap. |
| Schnecke (Katatsumuri) | `snail` | Slow, tough. Crossing an active wall or pleat wets that crease. | trail and dripping crease | Kill it before the crease, or use its water for ink. |
| Hasami, the mantis | `hasami` | Boss. Every 9 s picks the fold nearest to him, draws a vermilion dashed line for 2.6 s, then cuts: the fold is gone, no refund. With no fold to cut, he cuts the tile of the nearest tower: dormant 6 s. | dashed line, raised blades | 12 % of his max HP during the tell breaks the cut and stuns him 1.5 s. Or feed him a cheap decoy fold. |
| Kami-Oru, the folding dragon | `kamioru` | Last boss. He stops at every bend of the road and breaks open the crease nearest to him, standing or lying: 3 s of crack, then the fold lies flat and can neither be raised nor bought again while he lives. His death mends it. At 66 % and 33 % of his health he sheds a skin: 3 gliders with 0.7 of a glider's health on the level's next lanes. Stops are counted in road, not seconds. | vermilion seals on the bends from the start of the level, a thread from each seal to the crease he takes there (vermilion: opens, gold: holds), a vermilion crack along the crease for the whole 3 s, he rears up | A braced wall (two walls crossing) holds: the crack ends in gold. So the fold that must stay has to lie farther from his bend than a braced wall. A wall across each skin's lane tears it. |

Boss actions only ever use the same folds the player has. No hidden rules.

## 4. Campaign

Four sheets with four levels each. A level introduces **one** thing, or combines things already taught. Two to four waves. The banner states the problem, never the answer. A hint button reveals the idea in two steps; a level may carry a third that names the creases (level 16 does), and the button steps through however many there are.

| # | Name | New | Idea |
|---|---|---|---|
| **I Berg und Tal** | | | |
| 1 | Die Klippe | wall | Mortars out of reach. Raise them. |
| 2 | Der Grat | pleat | Pull the outer mortars in and slow sprinters. Three pleats fit, one is right. |
| 3 | Sichtlinie | sight, placing towers | A ridge slows them and blinds you. Decide who sits high. |
| 4 | Doppelfalz | two folds | Wall and pleat together against the first boss beetle. |
| **II Die Rückseite** | | | |
| 5 | Zwei Seiten | underside, flip | They walk below. Turn the flap and they are on top. |
| 6 | Die Umleitung | road on the back | The road is too short. The back has a longer one. |
| 7 | Rorschach | ink, stamp | Ink dries on one side. Print it on the other. |
| 8 | Hasami | boss | He cuts what you fold. |
| **III Wind und Wasser** | | | |
| 9 | Froschteich | frog, kirigami | Creases help him. Choose where he lands. |
| 10 | Windmühle | pinwheel, falling | Make them climb, then blow. |
| 11 | Nasses Papier | snail | Your wall will go limp. Plan for the second wave. |
| 12 | Falsche Fährte | two detours | One back road is long, one is a short cut. |
| **IV Licht und Gold** | | | |
| 13 | Der Spiegel | prism | A diagonal wall turns the beam. |
| 14 | Laternenfest | lantern, chewers | Light shows what is under the paper. |
| 15 | Sturmkante | gliders, scorpion | Brace the corner, catch the flyers. |
| 16 | Kami-Oru | last boss | He opens the fold nearest to each bend. Give him a braced corner that lies nearer than your mirror. |

Free play stays as the endless sheet. It unlocks after sheet II.

**Built (2026-12-18):** the campaign is whole: four sheets of four, levels 1 to 16 (`SHEETS`, `CAMPAIGN` in `levels.ts`). The ending plays after 16 "Kami-Oru" and the seal total is 48. The old puzzles are gone and old saves migrate (`progress.ts`). A save from before a level joined keeps its seals and finds the new level open as the next one; a win leads to the first unsolved level, and the ending comes only after the last level of a finished campaign (`levelAfter`). The map is the Faltbuch (`ui/campaignMap.ts`), with win and loss screens, card deal, shop and ending in `src/ui/`. The separate tutorial is gone: levels 1, 2 and 5 carry one guide line each (`ui/guide.ts`). Level 3 has a second answer since the fold order was fixed: `wall x=-6` with a watchtower on (0,3), the corner where wall and ridge meet. It is the same idea (who sits high sees over), so it stays.

**Rules that came with sheet IV:**
- **The light of a prism** (`prismPath`, `prismLight` in `sim/towers.ts`, drawn by `view/light.ts`). A prism aims freely inside its ring, as before. With nobody in the ring it shines straight ahead, and fires when a walker stands in that light. The light runs to the sheet edge, the first two raised walls it meets turn it (a diagonal wall by a quarter, a straight wall back on itself), a third wall or a ridge ends it. Each turn makes it 1.35 times stronger. The trace on the paper and the flash are the same path. Teal as it leaves the crystal, gold after a mirror.
- **Kami-Oru** (`stepKamioru` in `sim/sim.ts`; `crackTarget`, `sealPlan`, `braceOf`, `KAMIORU` in `sim/enemies.ts`; drawn by `view/seals.ts`). His stops are the bends of the main road (`bendsOf` in `sim/route.ts`), a rule the player can read off the sheet. At a bend he takes the crease nearest to where he stands, measured to the crease as it lies on the folded sheet; ties go to the older fold. After 3 s of game time a wall braced by another holds (`wallHeld`, the scorpion's rule and the same code, `braceOf`). Anything else is broken open: it lies flat, its line is in `state.cracked`, and `addFold` and `toggleFold` refuse it with `cracked` until he is dead. A crease laid flat or taken away during the crack is broken all the same, so there is no way round him by timing. `sealPlan` says before he comes what he will do at each bend with the sheet as it is, and with a crease in hand counted as bought; the view draws exactly that, and `npm test` checks that the drawn seals are the places where he stops. A skin has 0.7 of a glider's health, less than the 72 % a wall takes, so a caught skin does not drop onto the road. Dropped from the earlier plan: the wall-clock rhythm of 10 s, the gold crack (gold stays the colour of good news: the hold), breaking the tell with 10 % of his health, the 3 s shield, and shutting a short-cut flip.
  - **Start paper 66, and no dead end** (2026-12-18). With 45 to start, whoever took the long mirror for wave 1 could not win by any move before wave 2: taken back it returns 31 of its 45, and 97 + 31 = 128 buy the corner mirror and one wall, with 7 missing for the other. The sheet gave no warning before wave 1, when both mirrors read alike. Now 45 buy the first mirror and 21 pay for a change of mind: 66 - 45 + 97 = 118 after wave 1, 149 with the long mirror taken back, 135 for the corner mirror and both walls, and the 14 left cover one more stray buy-and-take-back. That way costs 180, more than par (135), so it earns two seals of three. Held in `npm test`: the recovery wins at 1x and 2x with every life, also with the stray step; 66 do not buy two folds before wave 1 and 118 do not buy three before wave 2; the long mirror kept with both walls still loses, as does every other plan in `WRONG_PLANS`, with no card and with every card. The test line that used to hold the dead end itself ("taking it back: the paper does not reach") is gone for that reason. A side way that was there before and is no wider now: both mirrors and the left wall before wave 2, and the far wall bought during it between 15.3 s (he falls and pays) and 20 s.
  - Level 16 as built: prism on the right edge, lantern inside a hooked road, two mirrors on offer and two edge walls. The corner mirror (5.83 from the first bend) lights the first stretch; the long mirror (2.83) lights the last and is the nearest crease of all. The left wall lies 5.00 from the first bend and 1.00 from the other two, so with the far wall across it every stop ends in a hold and the corner mirror is never touched: margin 0.83 at the first bend, the least this board allows. With the long mirror the same braced corner loses, because he opens the mirror before any light has reached him; against a boss of his health and pace without the rule the long mirror wins (430 of 360). The two walls also stand across the lanes of his two skins. A second braced pair cannot be offered on this board: every other pair tears with a mirror or lifts road or prism.
- **Glider lanes** (`gliderLane`, `laneReach`, `wallInTheAir` in `sim/enemies.ts`, drawn by `view/lanes.ts`). A level may say where its gliders take off (`gliderFrom`); without it they come over the far edge as before. A wall stops a glider only where its paper stands as high as the glider flies. The lanes of the coming wave are dashed vermilion lines that end at the wall that stops them.
- **Proof point 8** counts gliders that no tower reaches in the air, also when towers reach the road.
- **The glow of a lantern** (`inGlow`, `updateLight` in `sim/towers.ts`, drawn by `view/glow.ts`). `canHit` is the one gate for every tower: a walker on the other face or under a shut flap can be hit only within the glow of an awake lantern. This holds for shots, splash, the prism, the snapper and the gust alike. A shot in flight is dropped when its target is under a flap and out of the light; a shot already on its way to a walker on the other face still lands, as it always did. A lantern is not put to sleep by a flap over it. `enemy.lit` marks whoever the paper hides and a lantern shows.
- **Chewers by count** (`chewerCount`, `chewAt` on a wave). A wave may say how many of its walkers are chewers and how far along the road all of them bite through (a share of the road). Free play names neither and keeps its chewers by chance, each with a hole of its own.
- **Level 14 "Laternenfest".** The lantern stands in the far corner. The corner flip `flip d=5,-5` carries it under the flap to (3,-3), inside the two bends of the road, and its glow spills onto the open road. Wave 1: six chewers bite through at a fifth of the road, and the one tower at the bends kills them in the light. Wave 2: eight tougher ones; `wall x=-4`, paid by wave 1, lifts the two far towers so that they reach the light. No road lies under the flap or where it lands, so nothing is stamped or turned up.
- **Proof point 8** counts the chewers of a wave with `chewAt` when no tower reaches any road before the hole (plus `CHEW_ROOM`) at its best reach, no starter lantern lights a road step a tower reaches, and no lantern can be bought.

**Proof, per level, in `npm test` on the real simulation:**
1. Roads and detours are geometrically valid.
2. The authored solution wins with no bonuses, at 1x and 2x speed, with at least one life to spare, also after a pause of 3 s and of 12 s before every wave (ink dries meanwhile).
3. Without any fold, the level is lost even with maximum bonuses, for every tower placement the search tries (at least do nothing, greedy best-tile, and 200 seeded random plans within budget).
4. Where the solution needs two folds, each one alone loses with no bonuses. Under maximum bonuses other folds may win; no fold may not.
5. **No watching.** A level that teaches one idea has exactly one wave. In every other level the opening action alone loses, with no bonuses: the authored solution needs an action in at least two waves. The natural choice is already in the rules: a shut flap puts towers to sleep, opening it shakes enemies off.
6. **No spam.** Toggling any one fold as fast as the rules allow loses with no bonuses, unless toggling is the authored solution. So does mashing a fold of the solution from the start of its wave on top of all its other moves, after five different rests, at 1x and 2x.
   - A win is luck with the first stroke, not mashing, if the same start also wins when it stops after as many toggles of that fold as the solution makes in that wave.
   - The proof prints the share of start moments (every 0.5 s until the wave is over; bought and mashed, bought and mashed 3.8 s later, bought before the wave) from which mashing wins. Aim for at most 15 %.
7. **No dead paper.** On a level with locked towers, paper either buys something that matters later in the level or is not paid out.
8. **Geometry says no.** Each level asserts the reason why it cannot be won flat (reach, side, sight or cover), as "Die Umleitung" does with its reach of 5.31 of 6.
9. **Cards do not solve it.** With every card the campaign can have dealt before the level in hand at once (`cardsBefore`), and with the brush colour of each ink card among them: the flat sheet still loses, every plan in `WRONG_PLANS` (`src/sim/solutions.ts`, next to the authored solution) still loses, and the solution still keeps every life. At 1x and 2x.

**No win by stopwatch** (2026-12-18). A timed step that decides a level must win over a wide span of start times, and the sheet must say when to act. `npm test` holds the spans at 1x and 2x with every life kept:
- Level 11 "Nasses Papier". Wave 1: the soaked wall may go up again from 8.4 s (dry) to 29.6 s (21 s; all lives until 25.1 s). Cue for its start: the blue band pales, and when the crease is dry the band is gone, a gold pulse runs along the crease, a note sounds, the sheet says "Trocken!", and the dock drops "nass". Wave 2: the wall is opened beforehand, so it is never soaked, and may go up any time from 1.4 to 6.7 s (5.3 s; before: 4.7 s with a hole at 6.2 s). Cue: the snail has crossed the line and the boss has not reached it. The boss has 144 HP and soaked paper dries for 6 s, so that letting the wall get soaked and waiting for it to dry (8.4 s) is too late. 144 is a narrow value: at 141 and at 145 to 150 the hole near 6.2 s comes back.
- Level 12 "Falsche Fährte", wave 2: 30 slow beetles (speed 1.6) instead of 20 fast ones. The big page wins when shut between 28 and 39.5 s (11.5 s; all lives 29 to 37.5 s; before: 7 s). It is still a timed step. Cue: see the stamp preview.
- Level 7 "Rorschach" is unchanged (flip shut between 3.5 and 11.5 s when reopened 1.5 s later).
- **Stamp preview.** While the flip tool, or a flip in the dock, shows its ghost, the sheet draws what shutting it would do now: a ring in the ink's colour where every print of wet ink will land, and a gold ring over every main-road walker the flap will squash (none while the stamp rests). The view asks the sim's own `stampTargets`, which `stampFlip` also uses, so picture and deed cannot differ.

**Bought towers must not stand in for a fold** (2026-12-18). Proof point 9 plays the wrong plans as written; it does not try "a wrong plan plus whatever the paper buys". Two drivers do, on every level that sells towers (`.audit/drivers/cardpaper.ts`: random extra towers; `.audit/drivers/pinwheel10.ts`: upgrading, turning and moving the one pinwheel, before and during a wave), each with no card, every card before the level, and maximum bonuses.
- Level 3 "Sichtlinie": no win in 400 samples of any hand.
- Level 10 "Windmühle" was open: two more pinwheels (140 paper) won it without its second fold, in 77 of 400 samples with no card. It now carries **one pinwheel** (`maxTowers` on a level, `towerLimitHit` in `sim/rules.ts`, refusal `towerLimit` with its own line and a vermilion tile). The pinwheel may still be unfolded and set down elsewhere. The wrong plan that bought two pinwheels left `WRONG_PLANS`; a test holds the refusal instead.
- What is left on level 10, measured with one pinwheel and no card (400 samples each): without the second fold, moving the pinwheel for wave 2 scrapes through with one life in 3 samples, never with every life. With the wall and the "wrong" ridge `pleat z=0`, turning the pinwheel during wave 2 wins in 21 samples, 18 of them with every life: a second answer that still takes two folds, and timing. Under maximum bonuses the wall alone wins with one life, which the proof allows.
- Free play: its `roadTiles` lay one tile off the road, so towers stood on the road and free tiles beside it refused them without a word. Fixed; `roadTileProblems` (`sim/proof.ts`) now runs for every level in `npm test`, not only for those with a proof.

"Die Umleitung" was played by hand on 2026-12-16: it reads at once, but after its one fold the player watches for about 80 s with 330 unspendable paper. It breaks rules 5 and 7 and gets rebuilt with sheet II.

**Seals (Siegel), three per level:** solved, no life lost, elegant (at or under the par paper cost).

## 5. Between levels

One draft system. Cards (`upgradeCards.ts`) are the only upgrades; the six relics become cards that appear in free play only, the relic overlay goes.

**A campaign card never adds damage, range, rate, slowness or stun** (rule of 2026-12-18, proof point 9). Measured on the real levels: they are won by a hair. A boss leaves "Doppelfalz" or "Nasses Papier" with a sliver of health when one fold of two is wrong; in "Rorschach" the right wall alone already stops 4 of 8. So every card with killing power won a wrong plan, also the five that only worked on folded paper (10 of 12 campaign cards broke rows on 7 of 12 levels, each one alone). Making a bonus depend on a fold does not help, because a wrong plan has folds too.

What the campaign deals instead:

| Card | In the campaign |
|---|---|
| `falz-scharfe-kante` | A kill by a tower on a wall or pedestal pays +50 % paper. |
| `falz-feder-knick` | Whoever dies on a ridge pays +50 %. |
| `falz-goldweg` | Whoever dies on a gold road pays +50 %. |
| `falz-fallhoehe` | Whoever has fallen off a wall pays double. |
| `falz-papierschnitt` | Whoever dies right on a crease line pays double. |
| `tinte-tuerkis`, `tinte-gold` | As before (the jump to the next beetle, +20 % paper). They pass point 9 as measured, not by construction. |

The shares add up (`foldPay` in `sim/enemies.ts`). Paper buys folds, and folds are geometry, so these cards reward folding without replacing it. `tinte-zinnober`, `tinte-glut`, `tinte-indigo`, `gold-fokus-meister` and `gold-meister-falter` hit harder or slow more, so they are `freePlay` now: dealt and counted only there. An old save that holds one keeps it for free play; in a puzzle neither the card nor its brush colour counts.

Not measured by point 9: what a player buys with the extra paper. Points 3 and 4 and the notes "under maximum bonuses" still say that no fold wins nothing, with the cards in `MAX_BONUSES`.

The shop opens from the campaign map and from the win screen. New Game asks before it wipes anything.

## 6. Look, motion, sound

- **Folding is a gesture** (built: `view/foldDrag.ts`, one spring in `view/spring.ts`, curl in `foldEngine.ts`, backlit walls in `view/shoji.ts`). Press on a crease and pull: the flap follows the pointer with paper resistance, past 55 % it snaps shut, before that it springs back and costs nothing. A plain click still folds. The bone folder scores the line first (0.12 s), the sheet leans the wrong way a little, then folds, overshoots by 4 % and settles. Fibres puff from the crease. The flap bends while it moves, because far paper lags.
- **Shoji.** Raised paper seen from behind turns into backlit washi: light comes through, and everything on the other side shows as a silhouette.
- **Towers** unfold from a flat square, breathe, aim, recoil. **Enemies** flash and squash on a hit, then crumple into a paper ball or unfold into a flat crease pattern that flutters off.
- All motion honours `prefers-reduced-motion`.
- **Picture finish** (built 2026-12-19: `view/post.ts`, switch "Bildeffekte" under Einstellungen → Video & Sprache, key `crease_post`, on unless set to `0`). After the scene is drawn as before, the canvas is copied and drawn once more with a washi grade: a soft vignette, a fine paper grain that holds still (moving, it would crawl over a sheet that does not), indigo in the shadows and a warm breath in the lights. It works on the finished picture, so materials that skip tone mapping on purpose (range disc, cut lines, veils, glow, lantern halo) keep their colour; measured on and off: the vermilion seal moves by 0.1 of 255, the sheet by about 2, the outer corners darken by about 17 %. Cost, measured on a synthetic scene in a second renderer at 2880×1800 with a pixel readback per frame, not in the game loop: about 1.5 ms a frame, and one 21 MB copy of the picture. At Mittel (pixel ratio 1) it should be about a quarter (not measured). A GPU that refuses to copy the antialiased canvas is meant to keep the plain picture (not tested). Not checked: Safari, and a lost and restored GPU context with the finish on. Tried and dropped: a tilt-shift desk (only even linen lies around the sheet, so it showed nothing) and, not built, bloom: the lantern has its own halo, and a bright-pass would likely catch the cream sheet as well (not measured). Sammlung and the model lab keep their own renderers without it.
- **Sound** is synthesised paper: score, crease, snap, stamp thud, cut, wet squelch, wood block for a hit, crumple for a kill, low drum for a lost life, koto-like pluck for UI and win.
- **HUD** shows only tools this level offers. Washi panels, navy Georgia headings, one token set.

## 7. Architecture

```
src/sim/      pure, seeded, no DOM, no meshes. THREE math only.
  types.ts    SimState, SimTower, SimEnemy, SimFold, SimEvent, Command results
  route.ts    one route per road (road 0 holds the detours): sample(leg, dist), remaining(leg, dist), validateLevel(level)
  sim.ts      createSim(level, bonuses, seed); step(dt); commands
  enemies.ts  table: kind -> stats and behaviour
  towers.ts   targeting, sight, firing
src/view/     meshes, effects, input; reads SimState, plays SimEvents
src/ui/       campaign map, HUD, overlays
scripts/test_game.ts   replaces verify_balance.ts; drives src/sim
```

- Commands return `{ ok: true } | { ok: false, reason }`. The UI translates reasons.
- The simulation emits events (`enemyHit`, `enemyDied`, `towerFired`, `foldStamped`, `bossTell`, ...). Only the view turns them into motion, sound or text.
- The simulation runs on a fixed 1/60 s step. Fold progress in the simulation is logical. The view follows it with a spring, so feel never changes balance.
- Bonuses (cards, mastery, shop) enter as one plain `Bonuses` object. The simulation never reads storage.
- Adding an enemy or tower means one table entry, one model factory, one line in each language.
- A level has `roads`: each starts at its own torii gate, and all end at the one lotus. A wave is one stream of walkers through one gate (`road`), plus `also` streams that start with it through others; gliders stay per wave. `validateLevel` refuses roads that miss the lotus or share a tile, unknown gates, and, for now, detours and Kami-Oru on a level with several roads. Level files carry it too: one road stays `road`, two to four use `roads`, and a wave may name its `road` and carry `also`; the editor draws several roads and edits each stream with its gate. The proof counts reach per road and walkers per stream; the probe level `zwei-tore` sits after free play, on no sheet, and is proved on all nine points in `npm test`.
- Levels from outside come in as level files through one door, `parseLevelFile` in `src/levelFile.ts`. It builds the `Level` from a whitelist, derives `roadTiles` from the road, and refuses rather than repairs. A loaded level carries `custom: true`, plays with `ZERO_BONUSES` and never touches progress, gold, cards or mastery. The format is a public contract for the editor and Workshop sharing: [level-format.md](level-format.md).

### Build order

Each unit ends with typecheck, build and test green. Typecheck was red when this started (2 errors, `e.side`).

1. Extract `src/sim` without changing behaviour. `main.ts` calls it and `verify_balance.ts` goes in the same unit. The 24 old cases are the acceptance test.
2. One vertical slice: flips stay shut, one detour level, played in the browser.
3. Sheets I and II with feel, sound and HUD. **Cut line: the game is whole if work stops here.**
4. Sheets III and IV as table entries. First cuts if needed: wet paper, snail, falling, pinwheel.

### Constraints

- German is the source language and the translation key. `npm test` fails on a missing English string.
- Old saves keep working: `crease_solved` ids (`puzzle-1` ...) map to the new level ids once, on load. Unknown card ids are dropped.
- `scripts/search_puzzles*` and `scripts/generate_puzzles*` hook names inside `main.ts`. They move to `src/sim` or stay working. They are never left silently broken.
- The new towers and enemies have no GLB, every old one does. They go through the same `upgrade...WithGlb` hook, so a model can be dropped in later. Compare them side by side in the collection.
- A win in the simulation does not prove a person can do it. Every authored solution is played once through the real UI.

## 8. Not doing

Multiplayer, a level editor, new currencies, post-processing passes, new dependencies.
