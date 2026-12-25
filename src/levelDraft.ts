// The level editor's draft: a level file that is always valid. Every edit builds a candidate file and sends it through
// parseLevelFile; the draft becomes the candidate only if the door lets it in. Pure, so npm test checks each edit.
import * as THREE from 'three';
import type { FoldType } from './foldEngine.ts';
import { pointToSegDist } from './gameDefs.ts';
import type { TowerKey } from './gameDefs.ts';
import { streamsOf } from './levels.ts';
import type { Level, Wave, WaveStream } from './levels.ts';
import { LEVEL_FORMAT, LEVEL_VERSION, levelFileText, parseLevelFile, toLevelFile } from './levelFile.ts';
import type { LevelFile } from './levelFile.ts';
import { roadTilesOf } from './sim/route.ts';
import { creaseLines, foldLineKey, tileToCenter } from './sim/rules.ts';
import type { FoldCandidate } from './sim/types.ts';

export interface Tile {
  col: number;
  row: number;
}

/** A level the door let in: its file, the level made of it, and the canonical text it is stored as. */
export interface Draft {
  readonly file: LevelFile;
  readonly level: Level;
  readonly text: string;
}

export type Tried = { ok: true; draft: Draft } | { ok: false; problems: string[] };

/** Reads a stored or loaded text. */
export function openDraft(text: string): Tried {
  const parsed = parseLevelFile(text);
  if (!parsed.ok) return parsed;
  return { ok: true, draft: { file: toLevelFile(parsed.level), level: parsed.level, text: levelFileText(parsed.level) } };
}

/** The one way an edit lands: the candidate goes through the same door as a file from outside. */
export const tryDraft = (candidate: LevelFile): Tried => openDraft(JSON.stringify(candidate));

/** A new sheet: a short road from the left edge into the sheet, one watchtower beside it, one small wave. */
export const templateFile = (name: string, goal: string): LevelFile => ({
  format: LEVEL_FORMAT, version: LEVEL_VERSION, name, goal, startPaper: 0, lives: 5, lockTowers: true,
  road: [[-7, 1], [1, 1]],
  towers: [{ col: 2, row: 3, type: 'watchtower' }],
  waves: [{ count: 4, hp: 30, speed: 1, interval: 1.2, boss: false }],
});

export const onBoard = ({ col, row }: Tile) => col >= 0 && col < 8 && row >= 0 && row < 8;
const same = (a: Tile, b: Tile) => a.col === b.col && a.row === b.row;
const centre = ({ col, row }: Tile): [number, number] => {
  const { x, z } = tileToCenter(col, row);
  return [x, z];
};

/** A road being drawn, one click per tile. The last tile again takes it back; any other must share its row or column. null: refused. */
export function stepRoad(points: Tile[], tile: Tile): Tile[] | null {
  const last = points.at(-1);
  if (!last) return [tile];
  if (same(last, tile)) return points.slice(0, -1);
  return last.col === tile.col || last.row === tile.row ? [...points, tile] : null;
}

/** Tile keys "col,row" the drawn road covers, as the game will count them. */
export const roadTiles = (points: Tile[]): Set<string> =>
  points.length < 2 ? new Set(points.map((p) => `${p.col},${p.row}`)) : roadTilesOf(points.map((p) => new THREE.Vector2(...centre(p))));

type XZ = [number, number];

/** The file's roads, road 1 first, whichever of "road" and "roads" it uses. */
export const roadsOf = (file: LevelFile): XZ[][] => file.roads ?? [file.road!];

/** One road as "road", several as "roads": a level has one text. */
function withRoads(file: LevelFile, roads: XZ[][]): LevelFile {
  const { road: _, roads: __, ...rest } = file;
  return roads.length > 1 ? { ...rest, roads } : { ...rest, road: roads[0] };
}

/** The tile is the lotus's, or one of them when the lotus lies on a tile edge. */
export function touchesLotus(file: LevelFile, tile: Tile): boolean {
  const [x, z] = roadsOf(file)[0].at(-1)!;
  const [cx, cz] = centre(tile);
  return Math.abs(cx - x) <= 1 && Math.abs(cz - z) <= 1;
}

/** The file with road `at` (one past the last: a new road) through these tile centres. Towers the road now runs over go, and are returned. */
export function withRoad(file: LevelFile, points: Tile[], at = 0): { file: LevelFile; removed: LevelFile['towers'] } {
  const covered = roadTiles(points);
  const removed = file.towers.filter((tw) => covered.has(`${tw.col},${tw.row}`));
  const road = points.map(centre);
  const lotus = roadsOf(file)[0].at(-1)!;
  const before = road.at(-2);
  // A later road ends exactly where road 1 does, also on a lotus off the tile centre, as long as its last leg stays straight.
  if (at > 0 && before && touchesLotus(file, points.at(-1)!) && (before[0] === lotus[0] || before[1] === lotus[1])) road[road.length - 1] = lotus;
  const roads = roadsOf(file).toSpliced(at, 1, road);
  return { file: withRoads({ ...file, towers: file.towers.filter((tw) => !removed.includes(tw)) }, roads), removed };
}

/** The file without road `at`. A stream through its gate comes through gate 1 now, one through a later gate one gate lower. */
export function withoutRoad(file: LevelFile, at: number): LevelFile {
  const moved = <T extends WaveStream>(st: T): T => (st.road === undefined || st.road < at ? st : { ...st, road: (st.road === at ? 0 : st.road - 1) || undefined });
  return withRoads({ ...file, waves: file.waves.map((w) => ({ ...moved(w), also: w.also?.map(moved) })) }, roadsOf(file).filter((_, i) => i !== at));
}

export const towerAt = (file: LevelFile, tile: Tile) => file.towers.find((tw) => same(tw, tile));

export const withTower = (file: LevelFile, { col, row }: Tile, type: TowerKey): LevelFile => ({ ...file, towers: [...file.towers, { col, row, type }] });

export const withoutTower = (file: LevelFile, tile: Tile): LevelFile => ({ ...file, towers: file.towers.filter((tw) => !same(tw, tile)) });

/** A quarter turn clockwise, as R turns a tower in the game. */
export const turnedTower = (file: LevelFile, tile: Tile): LevelFile => ({
  ...file,
  towers: file.towers.map((tw) => (same(tw, tile) ? { ...tw, facing: ((tw.facing ?? 0) + 1) % 4 } : tw)),
});

export const withText = (file: LevelFile, field: 'name' | 'goal', value: string): LevelFile => ({ ...file, [field]: value });

export function withoutDetours(file: LevelFile): LevelFile {
  const { detours: _, ...rest } = file;
  return rest;
}

/** Name, goal or a field of the sheet. A field set to undefined leaves the file. */
export const withFields = (file: LevelFile, fields: Partial<LevelFile>): LevelFile => ({ ...file, ...fields });

/** Stream j of wave i with these fields changed: 0 is the wave's own walkers, 1 and on its "also". A field set to undefined leaves it; every other field is carried as it is. */
export const withWave = (file: LevelFile, i: number, fields: Partial<Wave>, j = 0): LevelFile => ({
  ...file,
  waves: file.waves.map((w, k) => (k !== i ? w : j === 0 ? { ...w, ...fields } : { ...w, also: w.also!.map((st, m) => (m === j - 1 ? { ...st, ...fields } : st)) })),
});

/** Wave i with one more stream, a copy of its last without the boss: Hasami and Kami-Oru walk only in the first. */
export function withStreamAdded(file: LevelFile, i: number): LevelFile {
  const streams = streamsOf(file.waves[i]);
  const { gliderCount: _, also: __, ...last } = streams[streams.length - 1] as Wave;
  return withBoss(withWave(file, i, { also: [...(file.waves[i].also ?? []), last] }), i, 'none', streams.length);
}

/** Wave i without stream j. The next stream takes the place of the first, and the wave keeps its gliders. */
export function withoutStream(file: LevelFile, i: number, j: number): LevelFile {
  return {
    ...file,
    waves: file.waves.map((w, k) => {
      if (k !== i) return w;
      const [first, ...also] = streamsOf(w).filter((_, m) => m !== j);
      return { ...first, gliderCount: w.gliderCount, also: also.length ? also : undefined };
    }),
  };
}

/** A new last wave, a copy of the one before. */
export const withWaveAdded = (file: LevelFile): LevelFile => ({ ...file, waves: [...file.waves, { ...file.waves[file.waves.length - 1] }] });

export const withoutWave = (file: LevelFile, i: number): LevelFile => ({ ...file, waves: file.waves.filter((_, j) => j !== i) });

/** Who walks last: no boss, the plain boss, or one of the named ones. */
export type BossChoice = 'none' | 'boss' | 'scorpion' | 'hasami' | 'kamioru';

export const bossOf = (w: WaveStream): BossChoice =>
  !w.boss ? 'none' : w.scorpionBoss ? 'scorpion' : w.hasamiBoss ? 'hasami' : w.kamioruBoss ? 'kamioru' : 'boss';

/** The file's shape for a boss: "boss" true or false, and at most one kind set, the other kinds gone. */
export const withBoss = (file: LevelFile, i: number, boss: BossChoice, j = 0): LevelFile => withWave(file, i, {
  boss: boss !== 'none',
  scorpionBoss: boss === 'scorpion' || undefined,
  hasamiBoss: boss === 'hasami' || undefined,
  kamioruBoss: boss === 'kamioru' || undefined,
}, j);

export type OfferList = 'towers' | 'folds' | 'cuts';

/** What one list of the offer holds, cuts as "col,row". null: the list is missing, so everything of its kind is allowed. */
export function offerOf(file: LevelFile, list: OfferList): string[] | null {
  const items: (string | [number, number])[] | undefined = file.offer?.[list];
  return items ? items.map((x) => (typeof x === 'string' ? x : x.join(','))) : null;
}

/** The offer with this list: null leaves the list out (everything allowed), [] allows nothing. An offer with no list left goes. */
export function withOffer(file: LevelFile, list: OfferList, items: string[] | null): LevelFile {
  const value = items === null ? undefined : list === 'cuts' ? items.map((k) => k.split(',').map(Number) as [number, number]) : items;
  const offer = { ...file.offer, [list]: value };
  const { offer: _, ...rest } = file;
  return Object.values(offer).some((v) => v !== undefined) ? { ...rest, offer } : rest;
}

/** The item in the list if it was not, out of it if it was. A list that loses its last item stays, empty. */
export function toggledOffer(file: LevelFile, list: OfferList, item: string): LevelFile {
  const now = offerOf(file, list) ?? [];
  return withOffer(file, list, now.includes(item) ? now.filter((x) => x !== item) : [...now, item]);
}

/** The crease of this type nearest to a point of the sheet, if one is close. The centre diagonals' key is ambiguous, so they are left out. */
export function nearestCrease(type: FoldType, x: number, z: number): { key: string; line: FoldCandidate } | null {
  let best: { key: string; line: FoldCandidate } | null = null;
  let bestDist = 1.15;
  for (const line of creaseLines(type)) {
    const key = foldLineKey(type, line);
    const d = pointToSegDist(x, z, line.a, line.b);
    if (d < bestDist && !key.endsWith(' d=0,0')) [best, bestDist] = [{ key, line }, d];
  }
  return best;
}

export const HISTORY_CAP = 100;

/** Draft texts to go back and forward to. Each is a text the door let in. */
export interface History {
  readonly past: readonly string[];
  readonly future: readonly string[];
}

export const NO_HISTORY: History = { past: [], future: [] };

/** After a commit: the text it replaced can be gone back to, and nothing undone can be redone any more. */
export const committed = (h: History, before: string): History => ({ past: [...h.past, before].slice(-HISTORY_CAP), future: [] });

/** One step back or forward from the text now held; null when there is none that way. */
export function stepped(h: History, now: string, back: boolean): { history: History; text: string } | null {
  const from = back ? h.past : h.future;
  const text = from[from.length - 1];
  if (text === undefined) return null;
  const rest = from.slice(0, -1);
  const to = [...(back ? h.future : h.past), now];
  return { text, history: back ? { past: rest, future: to } : { past: to, future: rest } };
}
