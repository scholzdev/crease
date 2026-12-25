# Campaign plan: 36 levels

Draft of 2026-12-19. The user wants 30 to 40 levels, "deutlich ausgereifter" than the 16 of the preview. This plan proposes nine sheets of four levels, 36 in all. Sheets I to III stay in place, and their levels get reworked where play showed a problem. Sheets IV to IX are mostly new.

## Quality bar

The proof (nine points, `proveLevel`) shows that a level is solvable and that folding matters. It does not show that a level reads well: every level the user complained about had passed it. So each level must also pass these checks:

1. **One idea, named.** The table below gives each level one new idea, or a combination of ideas already taught. The banner states the problem, never the answer.
2. **Cold read.** A fresh reader sees only the banner and a screenshot of the start. They must be able to say what threatens the lotus and what the sheet offers to stop it. If they cannot, the level fails.
3. **Hand play.** The level is played with real clicks on the dev server. Losing for the reason the level is about must feel fair, and the loss card names what happened.
4. **No watching.** Every level with more than one wave needs an action in at least two waves (proof point 5), and paper buys something that matters (point 7).
5. **Two to four waves, three to six minutes.**

## Production

- **Order fixed once.** Inserting levels changes `cardsBefore` (proof point 9), the seal total, the ending and save migration. This table is the order. New sheets are added at the end; the final boss moves to level 36.
- **Level files per sheet.** `src/levels.ts` becomes one file per sheet, so several builders can work at once without editing the same file. Solutions and wrong plans move with them.
- **Per-level proof filter.** `npm test` takes 13 minutes at 16 levels. A filter (`LEVEL=id npm run prove`) proves one level while it is being built. The full run happens once per delivered sheet.
- **Delivery in sheets.** Each sheet ships to the play window (5174) when its four levels pass the bar, and the user plays it before the next sheet starts.

## The table

| # | Sheet | Name | New | Idea |
|---|---|---|---|---|
| 1 | I Berg und Tal | Die Klippe | wall | Mortars out of reach. Raise them. |
| 2 | | Der Grat | pleat | Pull the outer mortars in and slow sprinters. |
| 3 | | Sichtlinie | sight, placing towers | A ridge slows them and blinds you. Decide who sits high. |
| 4 | | Doppelfalz | two folds | Wall and pleat together against the first boss beetle. |
| 5 | II Die Rückseite | Zwei Seiten | underside, flip | They walk below. Turn the flap and they are on top. **Rework:** the user found the direction of the underside walkers unclear. |
| 6 | | Die Umleitung | road on the back | The road is too short. The back has a longer one. |
| 7 | | Rorschach | ink, stamp | Ink dries on one side. Print it on the other. **Rework:** the user found it odd. |
| 8 | | Hasami | boss | He cuts what you fold. |
| 9 | III Wind und Wasser | Froschteich | frog, kirigami | Creases help him. Choose where he lands. |
| 10 | | Windmühle | pinwheel, falling | Make them climb, then blow. |
| 11 | | Nasses Papier | snail | Your wall will go limp. Plan for the second wave. |
| 12 | | Falsche Fährte | two detours | One back road is long, one is a short cut. |
| 13 | IV Licht | Der Spiegel | prism | A diagonal wall turns the beam. |
| 14 | | Laternenfest | lantern, chewers | Light shows what is under the paper. |
| 15 | | Sturmkante | gliders, scorpion | Brace the corner, catch the flyers. |
| 16 | | Kranichflug *(new)* | crane | The long-range sniper on a wall reaches two bends. The level asks which wall carries it. |
| 17 | V Zwei Tore | Zwei Tore | second gate | Two gates, one wave each. One wall serves both roads if it stands where they pass close. |
| 18 | | Zangengriff | streams together | Both gates at once. One pleat across the middle slows both. Your mortars can cover only one side. |
| 19 | | Ungleiche Gäste | kinds per gate | Frogs from gate 1, underside beetles from gate 2, at the same time. A wall does nothing against frogs and a flip is needed below. The budget covers both only if one fold works twice. |
| 20 | | Scherenschnitt | Hasami on two roads | Hasami walks one road while a swarm takes the other. He cuts the fold nearest to him, so the fold that guards both roads needs a decoy. |
| 21 | VI Werkstatt | Gratwächter | ridge tower | Only on a wall, it pierces a whole line. Lay the wall so its line runs along the road. |
| 22 | | Klappmaul | snapper | It snaps when its crease opens or shuts. Each toggle is a bite, and paper tires after two toggles per wave. |
| 23 | | Tacker | stapler | Cheap and fast, but only on flat paper. Every fold you make takes ground from it. |
| 24 | | Die Werkstatt | all four | Few places, many towers. The folds decide which towers can stand at all. |
| 25 | VII Tinte | Siegellack | red ink | Red ink makes walkers in the pool take more damage. Stamp it where the roads meet. |
| 26 | | Türkis | turquoise ink | Turquoise seeps through the paper and works on both faces. Underside walkers without a flip. |
| 27 | | Glut | ember ink | Ember sets nearby pools alight. Print a chain with one stamp. |
| 28 | | Druckerei | stamp across roads | A flip carries ink from one road to the other. Two gates, one print. |
| 29 | VIII Vorgefaltet | Altes Blatt | starter folds | The sheet comes folded. These creases cannot be taken away, only opened and shut. The given fold is wrong for wave 2. |
| 30 | | Eselsohr | starter flip, detour | A dog-eared corner hides a road on its back. Open it at the right moment. |
| 31 | | Nasser Rand | wet tiles | Wet paper carries no tower. Snails make more of it. |
| 32 | | Gefaltetes Gold | starter folds, gold seals | Many creases are given. One change opens the board. |
| 33 | IX Kami-Oru | Sturm über zwei Toren | gliders, two gates, pinwheel | Gliders cross both roads. The pinwheel decides which road they fall onto. |
| 34 | | Skorpion und Schere | two bosses | Scorpion and Hasami in one level. Braced walls hold against one and are cut by the other. |
| 35 | | Drei Tore | three gates | All tools. The lotus sits in the middle. |
| 36 | | Kami-Oru | last boss | He opens the fold nearest to each bend. **Rework:** the user could not read wave 2 even with the hints. |

## Sheet V in detail (first new sheet, built right after the road editor)

Every level here uses the numbered gates and the slip's "Tor n" lines as its main cue. The probe `zwei-tore` was the sketch of level 17 and is replaced by it.

**17 Zwei Tore.** *Teaches:* a second gate.
- **Board.** Two gates on neighbouring edges. The roads pass close to each other once, two tiles apart, before they reach the lotus at a right angle. Two locked mortars stand in the corner between the roads, too low for either road.
- **Offer.** Two walls: one lifts the mortars over both roads, the other only over the nearer one.
- **Waves.** One wave per gate, then both gates at once.
- **Answer.** The wall at the place where the roads pass close.
- **Must lose.** The near wall alone, and no fold.
- **Banner.** Names two gates and that the mortars sit low. It never names the wall.

**18 Zangengriff.** *Teaches:* streams that start together.
- **Board.** Two gates on opposite edges. Their roads run parallel for a while, then turn in to the lotus.
- **Towers.** One bought tower, plus a pleat on offer that lies across both roads where they run parallel.
- **Waves.** Every wave comes through both gates at once, so the towers cannot do one road after the other.
- **Answer.** The pleat slows both streams in one fold, so the towers have time for both.
- **Must lose.**
  - Two walls, one per road. The paper buys only one.
  - A pleat that slows one road only.
- **Cue.** The slip shows two "Tor" lines in every wave from the first one on.

**19 Ungleiche Gäste.** *Teaches:* different kinds per gate at the same time. It uses only existing rules; the kinds make the difference, not a damage table.
- **Board.** Gate 1 sends frogs, which leap over walls, and ground-only mortars miss them in the air. Gate 2 sends underside beetles, which need a flip to be reached.
- **Offer.** A wall, a flip and one wrong pleat.
- **Answer.** The flip over the gate 2 road turns the underside beetles up. The flap also lifts a tower so it reaches the frogs' landing spots on road 1. One fold works twice.
- **Must lose.** The wall, which does nothing against frogs, and the flip placed only for gate 2.
- **Cue.** The slip lines "Tor 1: 4× Frosch" and "Tor 2: 6× Unterseite". The underside road shows through with its chevrons.

**20 Scherenschnitt.** *Teaches:* a boss on one road while a swarm takes the other.
- **Board.** Hasami walks road 1 (he may walk only in the first stream). A beetle swarm takes road 2 at the same time.
- **Rule at work.** Hasami cuts the fold nearest to him every 9 s.
- **Offer.** The fold that guards road 2 lies near his road. A cheap decoy fold is on offer.
- **Answer.** Lay the decoy where it is nearer to Hasami than the guarding fold, so he cuts the decoy and the swarm still meets the guard.
- **Must lose.** No decoy (he cuts the guard), and a decoy placed farther than the guard.
- **Cue.** Hasami's dashed vermilion line shows which fold he picks, before he cuts.

Each of these must pass the quality bar above. The cold read is done on the start screenshot, before any hint.

## Engine work this table needs

| Sheet | Needs |
|---|---|
| V Zwei Tore | Several roads and streams (in progress). Hasami on a level with several roads. |
| VI Werkstatt | Nothing new. All four towers exist. |
| VII Tinte | A level must be able to set the ink colour. Today the colours come only from cards. |
| VIII Vorgefaltet | Nothing new for starter folds and wet tiles. Gold seals need checking. |
| IX Kami-Oru | Kami-Oru stays on one road. "Drei Tore" needs three roads, which the road work allows. |

## Found by the first cold read (probe `zwei-tore`, 2026-12-19)

- **Mortars do not read as towers.** From the start screenshot alone, a fresh reader saw "two orange diamonds" and did not find the mortars the banner names. This likely holds for every level that starts with locked towers seen from afar. Fix it once, before the level pass: a tower must read as a tower at the start camera distance.
- **The reach is not on the picture.** The reader said they could not see why the mortars fall short, because no range is drawn until the pointer rests on a tower. Proposal: before the first wave, every locked tower shows its reach as a faint ink ring, the same shape `reachOf` draws on hover. Then "too far" is visible at a glance, and the banner no longer has to say it. This is a view change only; the sim and the proof are untouched.
- **Two roads meeting at the lotus read as one road from two sources.** The direction was still understood: enemies come from both gates and go to the lotus. This is acceptable as long as the gates carry numbers and the slip names the gate.

## Open questions to the user

- **What "ausgereifter" means most:** longer levels with more waves, harder ones, more variety, or clearer ones. The answer changes how much the 16 preview levels get reworked.
- **Is 36 right, or should sheets have five levels** (8 × 5 = 40)? The Faltbuch map is laid out for four per sheet.
