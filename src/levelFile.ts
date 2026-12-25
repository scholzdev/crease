// A level as a JSON file: what players load, play, share and later build in the editor. The format is a public
// contract, documented in docs/level-format.md; change it only together with that page, as its last section says.
// Pure, so npm test can check every refusal. Nothing from the file reaches a Level except through the whitelist below.
import * as THREE from 'three';
import type { FoldType } from './foldEngine.ts';
import { TOWER_DEFS } from './gameDefs.ts';
import { streamsOf } from './levels.ts';
import type { Level, Wave, WaveStream } from './levels.ts';
import { roadTilesOf, validateLevel } from './sim/route.ts';
import { coversRoadEnd, creaseLines, foldLineKey } from './sim/rules.ts';
import { ZERO_BONUSES, createSim } from './sim/sim.ts';

export const LEVEL_FORMAT = 'crease-level';
export const LEVEL_VERSION = 1;
export const MAX_FILE_CHARS = 64 * 1024;
/** What a custom level shows where a campaign level shows its number. */
export const CUSTOM_SHORT = '✎';

type XZ = [number, number];
type ColRow = [number, number];

export interface LevelFile {
  format: typeof LEVEL_FORMAT;
  version: typeof LEVEL_VERSION;
  name: string;
  goal: string;
  hints?: string[];
  startPaper: number;
  par?: number;
  lives: number;
  lockTowers: boolean;
  maxTowers?: number;
  noPay?: boolean;
  offer?: { towers?: string[]; folds?: string[]; cuts?: ColRow[] };
  /** Exactly one of `road` and `roads`: one road keeps `road`, two or more use `roads`. */
  road?: XZ[];
  roads?: XZ[][];
  towers: { col: number; row: number; type: string; facing?: number }[];
  folds?: string[];
  wet?: ColRow[];
  detours?: { fold: string; road: XZ[] }[];
  gliderFrom?: XZ[];
  waves: Wave[];
}

export type ParsedLevel = { ok: true; level: Level } | { ok: false; problems: string[] };

export type NumberRule = { kind: 'int' | 'num'; min: number; max: number };
export type Rule = NumberRule | { kind: 'bool' };
const int = (min: number, max: number): NumberRule => ({ kind: 'int', min, max });
const num = (min: number, max: number): NumberRule => ({ kind: 'num', min, max });
const bool: Rule = { kind: 'bool' };

/** The numbers and switches of a wave, in file order. A Record over keyof Wave, so a new wave field cannot be forgotten here. */
export const WAVE_RULES: Record<Exclude<keyof Wave, 'road' | 'also'>, Rule> = {
  count: int(0, 60),
  hp: num(1, 5000),
  speed: num(0.2, 4),
  interval: num(0.1, 10),
  boss: bool,
  bossFirst: bool,
  undersideChance: num(0, 1),
  chewerChance: num(0, 1),
  chewerCount: int(0, 60),
  chewAt: num(0, 1),
  gliderCount: int(0, 60),
  frogCount: int(0, 60),
  snailCount: int(0, 60),
  scorpionBoss: bool,
  hasamiBoss: bool,
  kamioruBoss: bool,
};
/** Every key of a stream, in file order: the walkers' fields and the gate. Gliders fly with the wave, so a stream has no gliderCount. */
const STREAM_KEYS = [...Object.keys(WAVE_RULES).filter((k) => k !== 'gliderCount'), 'road'];
const WAVE_KEYS = [...Object.keys(WAVE_RULES), 'road', 'also'];
const WAVE_REQUIRED = ['count', 'hp', 'speed', 'interval', 'boss'];
const BOSS_KINDS = ['scorpionBoss', 'hasamiBoss', 'kamioruBoss'] as const;
/** Both centre diagonals have this key, so it cannot say which one is meant. */
const AMBIGUOUS_CREASE = / d=0,0$/;

export const CAPS = {
  name: 40, goal: 300, hint: 400, hints: [2, 3], waves: [1, 20], lives: int(1, 20), startPaper: int(0, 2000), par: int(0, 2000),
  maxTowers: int(0, 64), facing: int(0, 3), tile: int(0, 7), roadPoints: [2, 100], road: 8, roads: [2, 4], streams: 4, glider: 16, gliders: [1, 16], detours: 8,
  /** As many creases as a player may lay on the sheet without the workshop's bigger sheet. */
  starterFolds: 5,
} as const;

const TOP_KEYS = ['format', 'version', 'name', 'goal', 'hints', 'startPaper', 'par', 'lives', 'lockTowers', 'maxTowers', 'noPay', 'offer', 'road', 'roads', 'towers', 'folds', 'wet', 'detours', 'gliderFrom', 'waves'];
const REFUSED_KEYS: Record<string, string> = {
  id: 'the game names a loaded level itself',
  isRoguelike: 'free play is not a level file',
  advancedRules: 'this belongs to free play',
  hasUnfoldingWings: 'this belongs to free play',
};

const xz = (p: THREE.Vector2): XZ => [p.x, p.y];
const colRow = (key: string) => key.split(',').map(Number) as ColRow;
/** The keys a stream or wave carries, always in file order whatever order the level was written in, so its text and id are one. */
const fields = (w: WaveStream, keys: string[]) => Object.fromEntries(keys.filter((k) => w[k as keyof WaveStream] !== undefined).map((k) => [k, w[k as keyof WaveStream]]));

/** The file of a level. Free play has rules no file can carry, so it has none. */
export function toLevelFile(level: Level): LevelFile {
  if (level.isRoguelike || level.advancedRules || level.hasUnfoldingWings) throw new Error(`${level.id}: free play cannot be saved as a level file`);
  const { allow } = level;
  const file: LevelFile = {
    format: LEVEL_FORMAT, version: LEVEL_VERSION, name: level.name, goal: level.goal, hints: level.hints && [...level.hints],
    startPaper: level.startGold, par: level.par, lives: level.lives, lockTowers: level.lockTowers, maxTowers: level.maxTowers, noPay: level.noPay,
    offer: allow && { towers: allow.towers && [...allow.towers], folds: allow.folds && [...allow.folds], cuts: allow.kirigami?.map(colRow) },
    road: level.roads.length === 1 ? level.roads[0].map(xz) : undefined,
    roads: level.roads.length > 1 ? level.roads.map((road) => road.map(xz)) : undefined,
    towers: level.starterTowers.map(({ col, row, type, facing }) => ({ col, row, type, facing })),
    folds: level.starterFolds && [...level.starterFolds],
    wet: level.wet && [...level.wet].map(colRow),
    detours: level.detours?.map((d) => ({ fold: d.fold, road: d.points.map(xz) })),
    gliderFrom: level.gliderFrom?.map(xz),
    waves: level.waves.map((w) => ({ ...fields(w, WAVE_KEYS), also: w.also?.map((st) => fields(st, STREAM_KEYS)) }) as Wave),
  };
  // A field the level leaves out stays out of the file; JSON.stringify drops undefined, so the text is canonical.
  return JSON.parse(JSON.stringify(file)) as LevelFile;
}

/** The text a level is stored and exported as. Pairs stay on one line; a newline never stands inside a JSON string, so text values keep theirs. */
export const levelFileText = (level: Level) => JSON.stringify(toLevelFile(level), null, 2).replace(/\[\n\s*(-?[\d.e+-]+),\n\s*(-?[\d.e+-]+)\n\s*\]/g, '[$1, $2]');

/** FNV-1a over the compact file text: short, stable, synchronous. Not a security measure, only a name. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a parsed JSON value field by field. Every wrong field leaves one problem, named by its path, and an undefined. */
function reader(problems: string[]) {
  const bad = (path: string, text: string) => void problems.push(`${path}: ${text}`);
  const r = {
    keys(o: Obj, allowed: string[], path: string) {
      for (const k of Object.keys(o)) {
        if (allowed.includes(k)) continue;
        const why = path === '' && Object.hasOwn(REFUSED_KEYS, k) ? REFUSED_KEYS[k] : undefined;
        bad(path ? `${path}.${k}` : k, why ? `not allowed, ${why}` : 'unknown field');
      }
    },
    number(v: unknown, path: string, rule: NumberRule): number | undefined {
      const ok = typeof v === 'number' && Number.isFinite(v) && (rule.kind === 'num' || Number.isInteger(v)) && v >= rule.min && v <= rule.max;
      if (ok) return v as number;
      bad(path, `must be ${rule.kind === 'int' ? 'a whole number' : 'a number'} from ${rule.min} to ${rule.max}`);
    },
    bool(v: unknown, path: string): boolean | undefined {
      if (typeof v === 'boolean') return v;
      bad(path, 'must be true or false');
    },
    text(v: unknown, path: string, max: number): string | undefined {
      if (typeof v !== 'string' || v.trim().length === 0 || v.length > max) return bad(path, `must be a text of 1 to ${max} characters`);
      // Level text ends up on screen; "<" and ">" never belong in it, control characters never print.
      if (/[\u0000-\u001f\u007f<>]/.test(v)) return bad(path, 'must not contain control characters, "<" or ">"');
      return v;
    },
    list(v: unknown, path: string, min: number, max: number): unknown[] | undefined {
      if (Array.isArray(v) && v.length >= min && v.length <= max) return v;
      bad(path, `must be a list of ${min === max ? min : `${min} to ${max}`} entries`);
    },
    names(v: unknown, path: string, known?: string[]): string[] | undefined {
      const list = r.list(v, path, 0, 64);
      if (!list) return;
      const out = list.map((x, i) => (typeof x === 'string' ? x : bad(`${path}[${i}]`, 'must be a text')));
      out.forEach((x, i) => {
        if (x !== undefined && known && !known.includes(x)) bad(`${path}[${i}]`, `unknown kind "${x}"`);
        if (x !== undefined && out.indexOf(x) !== i) bad(`${path}[${i}]`, `"${x}" is listed twice`);
      });
      return out.every((x) => x !== undefined) ? (out as string[]) : undefined;
    },
    tiles(v: unknown, path: string): string[] | undefined {
      const list = r.list(v, path, 0, 64);
      if (!list) return;
      const out = list.map((x, i) => {
        const p = r.pair(x, `${path}[${i}]`, CAPS.tile);
        return p && `${p[0]},${p[1]}`;
      });
      out.forEach((x, i) => x !== undefined && out.indexOf(x) !== i && bad(`${path}[${i}]`, 'is listed twice'));
      return out.every((x) => x !== undefined) ? (out as string[]) : undefined;
    },
    pair(v: unknown, path: string, rule: NumberRule): [number, number] | undefined {
      if (!Array.isArray(v) || v.length !== 2) return bad(path, 'must be a pair [a, b]');
      const a = r.number(v[0], `${path}[0]`, rule);
      const b = r.number(v[1], `${path}[1]`, rule);
      if (a !== undefined && b !== undefined) return [a, b];
    },
    /** A road: points in sheet coordinates, each segment along x or along z. */
    road(v: unknown, path: string): THREE.Vector2[] | undefined {
      const list = r.list(v, path, CAPS.roadPoints[0], CAPS.roadPoints[1]);
      if (!list) return;
      const read = list.map((p, i) => r.pair(p, `${path}[${i}]`, num(-CAPS.road, CAPS.road)));
      const points = read.filter((p) => p !== undefined);
      if (points.length < read.length) return;
      let ok = true;
      for (let i = 1; i < points.length; i++) {
        const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
        if (ax === bx && az === bz) ok = !!bad(`${path}[${i}]`, 'repeats the point before it');
        else if (ax !== bx && az !== bz) ok = !!bad(`${path}[${i}]`, 'the segment to it runs neither along x nor along z');
      }
      return ok ? points.map(([x, z]) => new THREE.Vector2(x, z)) : undefined;
    },
  };
  return r;
}

const TOWER_KINDS = Object.keys(TOWER_DEFS);

/** The only door into the game for a level from outside. It refuses rather than repairs, and says why. */
export function parseLevelFile(text: string): ParsedLevel {
  const fail = (...problems: string[]): ParsedLevel => ({ ok: false, problems });
  if (text.length > MAX_FILE_CHARS) return fail(`the file is larger than ${MAX_FILE_CHARS / 1024} KB`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (_) {
    return fail('the file is not JSON');
  }
  if (!isObj(raw)) return fail('the file is not a JSON object');
  const file = raw;
  if (raw.format !== LEVEL_FORMAT) return fail(`format: must be "${LEVEL_FORMAT}"`);
  if (typeof raw.version === 'number' && raw.version > LEVEL_VERSION) return fail(`version: this level was made by a newer CREASE (format version ${raw.version}, this game reads version ${LEVEL_VERSION})`);
  if (raw.version !== LEVEL_VERSION) return fail(`version: must be ${LEVEL_VERSION}`);

  const problems: string[] = [];
  const r = reader(problems);
  const opt = <T>(key: string, read: (v: unknown, path: string) => T | undefined) => (file[key] === undefined ? undefined : read(file[key], key));
  r.keys(raw, TOP_KEYS, '');

  const name = r.text(raw.name, 'name', CAPS.name);
  const goal = r.text(raw.goal, 'goal', CAPS.goal);
  const hints = opt('hints', (v, path) => {
    const list = r.list(v, path, CAPS.hints[0], CAPS.hints[1]);
    const out = list?.map((h, i) => r.text(h, `${path}[${i}]`, CAPS.hint));
    return out?.every((h) => h !== undefined) ? (out as [string, string, ...string[]]) : undefined;
  });
  const startGold = r.number(raw.startPaper, 'startPaper', CAPS.startPaper);
  const par = opt('par', (v, path) => r.number(v, path, CAPS.par));
  const lives = r.number(raw.lives, 'lives', CAPS.lives);
  const lockTowers = r.bool(raw.lockTowers, 'lockTowers');
  const maxTowers = opt('maxTowers', (v, path) => r.number(v, path, CAPS.maxTowers));
  const noPay = opt('noPay', (v, path) => r.bool(v, path));
  const allow = opt('offer', (v, path) => {
    if (!isObj(v)) return notObject(path);
    r.keys(v, ['towers', 'folds', 'cuts'], path);
    return {
      towers: v.towers === undefined ? undefined : r.names(v.towers, `${path}.towers`, TOWER_KINDS),
      folds: v.folds === undefined ? undefined : r.names(v.folds, `${path}.folds`),
      kirigami: v.cuts === undefined ? undefined : r.tiles(v.cuts, `${path}.cuts`),
    };
  });
  const roads = raw.roads === undefined ? [r.road(raw.road, 'road')]
    : raw.road !== undefined ? void problems.push('roads: a file has either "road" or "roads", not both')
    : r.list(raw.roads, 'roads', CAPS.roads[0], CAPS.roads[1])?.map((v, i) => r.road(v, `roads[${i}]`));
  const starterTowers = r.list(raw.towers, 'towers', 0, 64)?.map((tw, i) => {
    const path = `towers[${i}]`;
    if (!isObj(tw)) return notObject(path);
    r.keys(tw, ['col', 'row', 'type', 'facing'], path);
    const col = r.number(tw.col, `${path}.col`, CAPS.tile);
    const row = r.number(tw.row, `${path}.row`, CAPS.tile);
    const type = typeof tw.type === 'string' && TOWER_KINDS.includes(tw.type) ? tw.type : void problems.push(`${path}.type: must be one of ${TOWER_KINDS.join(', ')}`);
    const facing = tw.facing === undefined ? undefined : r.number(tw.facing, `${path}.facing`, CAPS.facing);
    return { col, row, type, facing };
  });
  const starterFolds = opt('folds', (v, path) => r.names(v, path));
  const wet = opt('wet', (v, path) => r.tiles(v, path));
  const detours = opt('detours', (v, path) => r.list(v, path, 1, CAPS.detours)?.map((d, i) => {
    if (!isObj(d)) return notObject(`${path}[${i}]`);
    r.keys(d, ['fold', 'road'], `${path}[${i}]`);
    const fold = typeof d.fold === 'string' ? d.fold : void problems.push(`${path}[${i}].fold: must be a text`);
    return { fold, points: r.road(d.road, `${path}[${i}].road`) };
  }));
  const gliderFrom = opt('gliderFrom', (v, path) => r.list(v, path, CAPS.gliders[0], CAPS.gliders[1])?.map((p, i) => {
    const pair = r.pair(p, `${path}[${i}]`, num(-CAPS.glider, CAPS.glider));
    return pair && new THREE.Vector2(pair[0], pair[1]);
  }));
  const waves = r.list(raw.waves, 'waves', CAPS.waves[0], CAPS.waves[1])?.map((w, i) => {
    const path = `waves[${i}]`;
    const wave = stream(w, path, WAVE_KEYS) as Wave | undefined;
    if (!wave || !isObj(w)) return wave;
    if (w.also !== undefined) {
      wave.also = r.list(w.also, `${path}.also`, 1, CAPS.streams - 1)?.map((st, j) => stream(st, `${path}.also[${j}]`, STREAM_KEYS)) as WaveStream[] | undefined;
    }
    const counts = streamsOf(wave).map((st) => st?.count);
    // An unreadable count has its own problem already.
    if (counts.every((c) => typeof c === 'number') && counts.reduce((a, b) => a + b, 0) + Number(wave.gliderCount ?? 0) < 1) {
      problems.push(`${path}: a wave needs at least one enemy (count or gliderCount)`);
    }
    return wave;
  });
  /** A wave's own walkers or one of its further streams: the same fields under the same rules. */
  function stream(w: unknown, path: string, keys: string[]): WaveStream | undefined {
    if (!isObj(w)) return notObject(path);
    r.keys(w, keys, path);
    for (const k of WAVE_REQUIRED) if (w[k] === undefined) problems.push(`${path}.${k}: missing`);
    const st: Partial<Record<keyof Wave, number | boolean>> = {};
    for (const k of keys) {
      const rule = k === 'road' ? int(0, CAPS.roads[1] - 1) : WAVE_RULES[k as keyof typeof WAVE_RULES];
      if (!rule || w[k] === undefined) continue;
      st[k as keyof Wave] = rule.kind === 'bool' ? r.bool(w[k], `${path}.${k}`) : r.number(w[k], `${path}.${k}`, rule);
    }
    if (st.road === 0) delete st.road; // gate 1 is the default: written or not, one level has one text and one id
    // An unreadable count has its own problem already; the rules that hang on it would only add noise.
    if (typeof st.count !== 'number') return st as WaveStream;
    const count = st.count;
    const kinds = BOSS_KINDS.filter((k) => st[k]);
    if (kinds.length > 1) problems.push(`${path}: one boss kind per wave, not ${kinds.join(' and ')}`);
    if (kinds.length && !st.boss) problems.push(`${path}.${kinds[0]}: needs "boss": true`);
    if (count === 0 && st.boss) problems.push(`${path}: a boss walks as one of count, so count must be at least 1`);
    for (const k of ['chewerCount', 'frogCount', 'snailCount'] as const) {
      if (typeof st[k] === 'number' && st[k] > count) problems.push(`${path}.${k}: more than count (${count})`);
    }
    const placed = ['chewerCount', 'frogCount', 'snailCount'].reduce((n, k) => n + Number(st[k as keyof Wave] ?? 0), st.boss ? 1 : 0);
    if (placed > count) problems.push(`${path}: the boss, frogs, snails and chewers need ${placed} places, but count is ${count}`);
    return st as WaveStream;
  }
  function notObject(path: string) {
    problems.push(`${path}: must be an object { ... }`);
    return undefined;
  }
  if (problems.length) return fail(...problems);

  // Every field read cleanly; from here on the shapes hold and only the level as a whole can be wrong.
  const level: Level = {
    id: '', short: CUSTOM_SHORT, name: name!, goal: goal!, hints, startGold: startGold!, par, lives: lives!, lockTowers: lockTowers!, maxTowers, noPay,
    allow: allow && Object.fromEntries(Object.entries(allow).filter(([, v]) => v !== undefined)),
    roads: roads as THREE.Vector2[][], roadTiles: new Set(roads!.flatMap((road) => [...roadTilesOf(road!)])),
    starterTowers: starterTowers!.map((tw) => Object.fromEntries(Object.entries(tw!).filter(([, v]) => v !== undefined)) as Level['starterTowers'][number]),
    starterFolds, wet: wet && new Set(wet),
    detours: detours?.map((d) => ({ fold: d!.fold!, points: d!.points! })),
    gliderFrom: gliderFrom as THREE.Vector2[] | undefined,
    waves: waves as Wave[], custom: true,
  };
  for (const k of Object.keys(level) as (keyof Level)[]) if (level[k] === undefined) delete level[k];
  level.starterTowers.forEach(({ col, row }, i) => {
    const tile = `${col},${row}`;
    if (level.roadTiles.has(tile)) problems.push(`towers[${i}]: stands on the road at tile ${tile}`);
    if (level.wet?.has(tile)) problems.push(`towers[${i}]: stands on wet paper at tile ${tile}`);
    if (level.starterTowers.findIndex((o) => o.col === col && o.row === row) < i) problems.push(`towers[${i}]: a second tower on tile ${tile}`);
  });
  const starters = level.starterFolds ?? [];
  if (starters.length > CAPS.starterFolds) problems.push(`folds: at most ${CAPS.starterFolds} creases`);
  starters.forEach((key, i) => {
    const at = key.slice(key.indexOf(' '));
    if (starters.findIndex((k) => k.endsWith(at)) < i) problems.push(`folds[${i}]: a second crease on the line of "${starters.find((k) => k.endsWith(at))}"`);
  });
  for (const key of [...(level.allow?.folds ?? []), ...(level.starterFolds ?? []), ...(level.detours ?? []).map((d) => d.fold)]) {
    if (AMBIGUOUS_CREASE.test(key)) problems.push(`fold "${key}" could be either centre diagonal; version ${LEVEL_VERSION} does not take it`);
  }
  if (problems.length) return fail(...problems);
  try {
    problems.push(...validateLevel(level));
    for (const key of starters.filter((k) => k.startsWith('flip '))) {
      const line = creaseLines('flip' as FoldType).find((c) => foldLineKey('flip', c) === key);
      if (line && coversRoadEnd(level, line)) problems.push(`folds: "${key}" would carry or cover the gate or the lotus`);
    }
    if (!problems.length) createSim(level, ZERO_BONUSES, 1);
  } catch (e) {
    problems.push(`the game cannot set this level up: ${(e as Error).message}`);
  }
  if (problems.length) return fail(...problems);
  level.id = `custom:${hash(JSON.stringify(toLevelFile(level)))}`;
  return { ok: true, level };
}
