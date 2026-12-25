# CREASE level files

A level file is one CREASE level as JSON. Players load these files on the main-menu page "Eigene Blätter" (Custom Sheets). There they play, export and delete them. This page describes format version 1 for players and modders. The format is a public contract: the in-game editor and Workshop sharing will write and read the same files.

The code that reads and writes the format is `src/levelFile.ts`. Its checks run in `npm test` (`scripts/test_game.ts`, the "Level files" lines).

## What a loaded level can and cannot do

- A loaded level is played bare. Upgrade cards, tower mastery, shop items and run levels do not apply, and the ink is indigo.
- A loaded level never changes campaign progress, gold, seals, cards or mastery. Kills on it do not count toward mastery.
- A win marks the level "selbst gelöst" (solved by you) in this browser, with your best lives and least paper. The mark is stored under the level's id. It is never read from a file and never written into one.
- The game names a loaded level itself: `custom:` followed by a hash of the level's canonical text. The same level always gets the same id, whatever whitespace its file had. A file may not carry an `id`.
- The browser keeps at most 50 levels, under the storage key `crease_custom_levels`. Loading a file that is already there changes nothing.

## The coordinate system

The sheet is 16 by 16 units, from -8 to 8 on both axes. Points are `[x, z]` pairs. The sheet has 8 by 8 tiles of 2 units each. Tiles are `[col, row]` pairs from 0 to 7.

```
          x = -8    -6    -4    -2     0     2     4     6     8
   z = -8  +-----+-----+-----+-----+-----+-----+-----+-----+
           | 0,0 | 1,0 | 2,0 | 3,0 | 4,0 | 5,0 | 6,0 | 7,0 |
   z = -6  +-----+-----+-----+-----+-----+-----+-----+-----+
           | 0,1 | 1,1 |     |     |     |     |     | 7,1 |
   z = -4  +-----+-----+-----+-----+-----+-----+-----+-----+
            ...                                         ...
   z =  6  +-----+-----+-----+-----+-----+-----+-----+-----+
           | 0,7 | 1,7 |     |     |     |     |     | 7,7 |
   z =  8  +-----+-----+-----+-----+-----+-----+-----+-----+
```

- The centre of tile `[col, row]` is at `x = -7 + 2 * col`, `z = -7 + 2 * row`. Tile `[0, 0]` is centred at `[-7, -7]`.
- A point at `[x, z]` lies on tile `col = floor((x + 8) / 2)`, `row = floor((z + 8) / 2)`.
- Crease lines lie on the even numbers. A road may run through tile centres (odd numbers) or along a crease. A road along a tile border belongs to the tiles on both sides.

## Fields

Every field not marked optional is required. Fields not listed here are refused.

| Field | Type | Range | Meaning |
|---|---|---|---|
| `format` | text | `"crease-level"` | Marks the file as a CREASE level. |
| `version` | whole number | `1` | Format version. A higher version means the file was made by a newer CREASE. |
| `name` | text | 1 to 40 characters | The level's title. |
| `goal` | text | 1 to 300 characters | One or two sentences under the title. |
| `hints` | list of text | optional, 2 to 3 entries, each 1 to 400 characters | Hints, opened one at a time. |
| `startPaper` | whole number | 0 to 2000 | Paper at the start. |
| `par` | whole number | optional, 0 to 2000 | Paper the intended solution spends. |
| `lives` | whole number | 1 to 20 | Lives of the lotus. Each enemy that reaches it takes one, a boss more. At 0 the level is lost. |
| `lockTowers` | true or false | | True: the player cannot build or sell towers. The puzzle is solved by folding. |
| `maxTowers` | whole number | optional, 0 to 64 | The most towers the player may buy. |
| `noPay` | true or false | optional | True: kills and waves pay no paper. |
| `offer` | object | optional | What the player may use. See below. |
| `road` | list of points | 2 to 100 points | The road of a level with one road. The first point is the gate, the last is the lotus. |
| `roads` | list of roads | 2 to 4 roads, each like `road` | The roads of a level with several gates, in place of `road`. See below. |
| `towers` | list of towers | 0 to 64 | Towers already standing. See below. |
| `folds` | list of crease keys | optional | Creases the sheet comes with. They open and shut like any other but cannot be removed. |
| `wet` | list of tiles | optional | Tiles of wet paper. No tower stands on them. |
| `detours` | list of detours | optional, 1 to 8 | Roads printed on the back of a flip flap. See below. |
| `gliderFrom` | list of points | optional, 1 to 16, each coordinate -16 to 16 | Where paper gliders take off, one lane each in turn. Without it they come over the far edge. |
| `waves` | list of waves | 1 to 20 | The waves, in order. See below. |

### `road` and `roads`

A file has exactly one of the two. A level with one road always uses `road`, so a level has one text and one id. A level with two to four roads uses `roads`. Road 1 is `roads[0]`.

- Each road follows the rules of `road`: 2 to 100 points from -8 to 8, each segment along x or along z, no point repeating the one before it.
- Every road ends at the lotus, which is the last point of road 1.
- Two roads share no tile except the tiles of the lotus.
- A level with several roads has no `detours` and no Kami-Oru yet.

### `offer`

A missing list means everything of that kind is allowed. An empty list means nothing of that kind is allowed.

| Field | Type | Meaning |
|---|---|---|
| `towers` | list of tower kinds | Towers the player may buy. |
| `folds` | list of crease keys | Creases the player may fold. |
| `cuts` | list of tiles | Tiles the player may cut with the scissors (kirigami). |

### Tower kinds

`watchtower` (Wachturm), `crane` (Kranich), `mortar` (Mörser), `prism` (Prisma-Laser), `ink` (Kalligrafie-Pinsel), `ridge` (Gratwächter), `snapper` (Klappmaul), `stapler` (Tacker), `pinwheel` (Windrad), `lantern` (Laterne).

### `towers`

Each entry is `{ "col": 0, "row": 4, "type": "mortar" }` with an optional `"facing"`. `col` and `row` are 0 to 7. `facing` is 0 to 3, quarter turns from +z, for a tower that has to look another way.

### Crease keys

A crease key is a fold type, a space and a line:

- `wall`: `x=N` or `z=N` with N in -6, -4, ..., 6. Diagonals `d=A,B` with A and B from -6 to 6, `|A| = |B|`.
- `pleat`: `x=N` or `z=N` with N in -4, -2, 0, 2, 4. Diagonals `d=A,B` with A and B from -3 to 3, `|A| = |B|`.
- `flip`: the same lines as `wall`.

What the line means:

- `x=N` is the crease along the line `x = N`, from one edge of the sheet to the other. `z=N` is the crease along `z = N`.
- `d=A,B` is the 45° crease whose middle, clipped to the sheet, lies at `[A, B]`. `d=A,A` is the line `x + z = 2A`. `d=A,-A` is the line `x - z = 2A`.
- `d=0,0` names both centre diagonals at once, so version 1 refuses it.

Examples: `"wall x=-4"`, `"pleat z=0"`, `"flip d=3,3"` (the line `x + z = 6`), `"wall d=6,-6"` (the line `x - z = 12`). The full list is what `creaseLines` in `src/sim/rules.ts` produces.

### `detours`

Each entry is `{ "fold": "flip x=4", "road": [[x, z], ...] }`. The road is drawn on the back of the flap, in flat sheet coordinates of the flap. It lies on top while that flip is shut. A detour is refused unless:

- `fold` is a flip crease, and `offer.folds` offers it when `offer.folds` is given.
- The flap neither carries nor covers the gate or the lotus, and does not lie on the flap of an earlier detour.
- Every point lies on the flap. Both ends lie on the flap's free edge (`|x| = 8` or `|z| = 8`).
- When the flap is shut, both ends land on the main road, the detour runs in the road's direction, and the main road between the two junctions lies under the flap.

### `waves`

| Field | Type | Range | Meaning |
|---|---|---|---|
| `count` | whole number | 0 to 60 | Enemies walking the road. |
| `hp` | number | 1 to 5000 | Hit points of each. |
| `speed` | number | 0.2 to 4 | Units per second. |
| `interval` | number | 0.1 to 10 | Seconds between two enemies. |
| `boss` | true or false | | The last enemy of `count` is a boss. |
| `bossFirst` | true or false | optional | The boss walks first instead. |
| `undersideChance` | number | optional, 0 to 1 | Share of enemies that walk under the sheet. |
| `chewerChance` | number | optional, 0 to 1 | Share of enemies that chew through the paper. |
| `chewerCount` | whole number | optional, 0 to `count` | That many of `count` are chewers for certain, spread evenly. |
| `chewAt` | number | optional, 0 to 1 | The share of the road where every chewer bites through. |
| `gliderCount` | whole number | optional, 0 to 60 | Paper gliders, on top of `count`. |
| `frogCount` | whole number | optional, 0 to `count` | That many of `count` are frogs. |
| `snailCount` | whole number | optional, 0 to `count` | That many of `count` are snails. |
| `scorpionBoss` | true or false | optional | The boss is the scorpion. |
| `hasamiBoss` | true or false | optional | The boss is Hasami. |
| `kamioruBoss` | true or false | optional | The boss is Kami-Oru. |
| `road` | whole number | optional, 0 to 3 | The road whose gate the walkers come through: 0 is road 1. It names a road of the level. Without it, road 1. |
| `also` | list of streams | optional, 1 to 3 | Further walkers that start with the wave, each through its own gate. See below. |

A wave needs at least one enemy: `count + gliderCount` is at least 1. A boss walks as one of `count`, so a wave with a boss needs `count` of at least 1. `scorpionBoss`, `hasamiBoss` and `kamioruBoss` need `"boss": true`, and a wave names at most one of them.

A stream is one file of walkers through one gate. It takes the walker fields of a wave: `count`, `hp`, `speed`, `interval`, `boss`, `bossFirst`, `undersideChance`, `chewerChance`, `chewerCount`, `chewAt`, `frogCount`, `snailCount`, `scorpionBoss`, `hasamiBoss`, `kamioruBoss` and `road`. It takes no `gliderCount` and no `also`: gliders fly with the wave. Every rule of a wave below holds for each stream on its own, except that "at least one enemy" counts the whole wave: the `count` of the wave and of each stream, plus `gliderCount`. Hasami and Kami-Oru walk only in the wave's own walkers, never in a stream of `also`.

Every walker of `count` has a place in the wave's row. The boss takes the last place, or the first with `bossFirst`. Then frogs, snails and sure chewers each spread evenly over the row, and a taken place gives way to the nearest free one. So the boss, `frogCount`, `snailCount` and `chewerCount` together need at most `count` places; a file that asks for more is refused, because some of them would never come.

## Example

The first campaign level, "Die Klippe", as a file:

```json
{
  "format": "crease-level",
  "version": 1,
  "name": "Die Klippe",
  "goal": "Die Käfer wollen zum Lotus, und deine Mörser reichen nicht so weit.",
  "hints": [
    "Was wird aus dem Papier hinter einer Falz, wenn du sie aufstellst?",
    "Von oben reicht ein Mörser weiter. Falte so, dass beide mit hinauffahren, und zwar mehr als nur eine Stufe."
  ],
  "startPaper": 75,
  "par": 45,
  "lives": 3,
  "lockTowers": true,
  "noPay": true,
  "offer": {
    "folds": ["wall x=-4", "wall x=-6", "wall z=-4"],
    "cuts": []
  },
  "road": [
    [7, -7],
    [7, 1],
    [1, 1]
  ],
  "towers": [
    { "col": 0, "row": 4, "type": "mortar" },
    { "col": 0, "row": 5, "type": "mortar" }
  ],
  "waves": [
    { "count": 8, "hp": 100, "speed": 1.4, "interval": 0.5, "boss": false }
  ]
}
```

A level with two gates, "Zwei Tore". Its third wave comes through both gates at once:

```json
{
  "format": "crease-level",
  "version": 1,
  "name": "Zwei Tore",
  "goal": "Zwei Tore, ein Lotus. Deine Mörser stehen zu weit weg von beiden Straßen, und in der letzten Welle kommen sie durch beide Tore zugleich.",
  "hints": [
    "Welche Stelle des Blatts liegt an beiden Straßen zugleich?",
    "Stell die Mörser so hoch, dass sie von oben beide Straßen am Lotus erreichen. Die unterste Stufe reicht nicht.",
    "Kommen sie durch beide Tore zugleich, reicht eine Wand nicht. Was die ersten Wellen einbringen, bezahlt einen Grat zwischen Wand und Straße."
  ],
  "startPaper": 60,
  "par": 110,
  "lives": 3,
  "lockTowers": true,
  "offer": {
    "folds": [
      "wall x=-6",
      "wall x=-4",
      "pleat x=-2",
      "pleat z=4"
    ],
    "cuts": []
  },
  "roads": [
    [
      [-1, -7],
      [-1, 1]
    ],
    [
      [7, 1],
      [-1, 1]
    ]
  ],
  "towers": [
    {
      "col": 0,
      "row": 5,
      "type": "mortar"
    },
    {
      "col": 0,
      "row": 6,
      "type": "mortar"
    }
  ],
  "waves": [
    {
      "count": 6,
      "hp": 130,
      "speed": 1.4,
      "interval": 0.6,
      "boss": false
    },
    {
      "count": 6,
      "hp": 130,
      "speed": 1.4,
      "interval": 0.6,
      "boss": false,
      "road": 1
    },
    {
      "count": 6,
      "hp": 130,
      "speed": 1.4,
      "interval": 0.8,
      "boss": false,
      "also": [
        {
          "count": 6,
          "hp": 130,
          "speed": 1.4,
          "interval": 0.8,
          "boss": false,
          "road": 1
        }
      ]
    }
  ]
}
```

## What is refused, and why

The game refuses a file rather than repairing it. It lists every problem it finds, each with the path of the field, for example `waves[0].hp: must be a number from 1 to 5000`. The problem lines are in English in both languages, because they name JSON fields.

| Refused | Why |
|---|---|
| Not JSON, not a JSON object, or longer than 65,536 characters | The file is not a level, or is too large to be one. |
| `format` other than `"crease-level"`, `version` other than 1 | A version above 1 was made by a newer CREASE and may mean something this game does not know. |
| Unknown fields, at any level | A misspelt field would otherwise be ignored without a word. |
| `id`, `isRoguelike`, `advancedRules`, `hasUnfoldingWings` | The game names loaded levels itself. The other three belong to free play, which has no file. |
| Text that is empty, too long, or contains control characters, `<` or `>` | Level text is shown on screen. It never needs markup. |
| Numbers that are not finite, not whole where a whole number is asked, or out of range | The ranges above keep a level playable and the game fast. They may grow in a later version. |
| Unknown tower kinds, a list naming the same kind, crease or tile twice | |
| Towers off the sheet, on the road, on wet paper, or two on one tile | |
| Both `road` and `roads`, or `roads` with fewer than 2 or more than 4 roads | A level with one road has one text. |
| A road that does not end at the lotus, two roads on one tile other than the lotus's, or a wave `road` that names no road of the level | Every gate leads to the one lotus, and roads do not cross. |
| `detours` or Kami-Oru on a level with several roads, Hasami or Kami-Oru in a stream of `also` | Not supported yet. |
| A stream with `gliderCount` or `also`, or `also` with no stream or more than 3 | Gliders fly with the wave. |
| A road with fewer than 2 points, points outside -8 to 8, a point repeating the one before it, or a segment that runs neither along x nor along z | Enemies walk straight lines along the grid. |
| Crease keys that are not creases of the sheet, the key `d=0,0`, and detours that break the rules above | |
| A road end that only grazes its tile, less than a step inside it | The road's tiles are found by walking the road a small step in from each end. An end placed a hair inside a tile would leave that tile free for a tower. Put each end on a tile centre line or a tile edge. |
| More than 5 starting `folds`, two on one line, or a starting flip that carries or covers the gate or the lotus | A player could not lay these either. |
| A boss kind without `"boss": true`, or two boss kinds in one wave or stream | Either would do nothing, or not what the file says. |
| A boss, frogs, snails and sure chewers that need more places than `count` | Some of them would never walk. |
| Anything else the game cannot set up | The file is checked by starting the level once. |

The road's tiles are not part of the file. The game works them out from `road`, so a tower can never stand on a road the file forgot to mark.

## Changing the format

Widening a range keeps version 1: every old file still loads. Version 1 gained `roads` and the wave fields `road` and `also` without a new version number, so every file written before keeps its text and its id. The cost: a build older than these fields refuses a file that uses them as an unknown field, not as a file "made by a newer CREASE". Any other change raises `version`, a new optional field included, because an older game refuses a field it does not know. This page and `src/levelFile.ts` change together.
