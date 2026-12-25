// The level editor: a slip on the desk and clicks on the sheet that change one level file. The draft is always a level the
// door let in (src/levelDraft.ts); an edit the door refuses leaves the draft as it was and shows why. Level text only ever
// reaches the page through textContent and input values.
import { byId } from '../dom.ts';
import type { FoldType } from '../foldEngine.ts';
import { TOWER_DEFS } from '../gameDefs.ts';
import type { TowerKey } from '../gameDefs.ts';
import { t } from '../i18n.ts';
import { CAPS, WAVE_RULES } from '../levelFile.ts';
import type { LevelFile, NumberRule } from '../levelFile.ts';
import { streamsOf } from '../levels.ts';
import type { Level, Wave } from '../levels.ts';
import {
  NO_HISTORY, bossOf, committed, nearestCrease, offerOf, onBoard, openDraft, roadTiles, roadsOf, stepRoad, stepped, templateFile, toggledOffer, touchesLotus, towerAt,
  tryDraft, turnedTower, withBoss, withFields, withOffer, withRoad, withStreamAdded, withText, withTower, withWave, withWaveAdded, withoutDetours, withoutRoad,
  withoutStream, withoutTower, withoutWave,
} from '../levelDraft.ts';
import type { BossChoice, Draft, History, OfferList, Tile } from '../levelDraft.ts';
import type { FoldCandidate } from '../sim/types.ts';
import { readStored, writeStored } from '../storage.ts';
import type { EditMarks, MarkLook } from '../view/editMarks.ts';
import { MAX_LEVELS, storeCustomLevel } from './customLevels.ts';
import { FIELD_LABELS, inGerman } from './editorText.ts';
import { waveChips } from './waveChips.ts';

/** Set while the editor holds a draft, so a reload comes back to it; empty once it is closed. */
const DRAFT_KEY = 'crease_editor_draft';
const ARM_MS = 2500;

type Tool =
  | { kind: 'road'; points: Tile[] }
  | { kind: 'tower'; type: TowerKey }
  | { kind: 'waves' }
  | { kind: 'sheet' }
  /** What a click on the sheet offers or takes back: creases of one fold type, or tiles to cut. */
  | { kind: 'offer'; pick: FoldType | 'cut' };
type ToolKind = Tool['kind'];

/** `from`: the stored text a save replaces, null for a sheet not in the list yet. `clean`: the text as last opened or saved. */
interface Held {
  draft: Draft;
  from: string | null;
  clean: string;
  history: History;
}

type WaveNumber = 'count' | 'hp' | 'speed' | 'interval' | 'frogCount' | 'snailCount' | 'chewerCount' | 'gliderCount' | 'undersideChance';
/** The wave form, in order. `extra`: an optional field that leaves the file at 0. `percent`: the file holds a share, the field per cent. */
const WAVE_FIELDS: { key: WaveNumber; step: number; extra?: true; percent?: true }[] = [
  { key: 'count', step: 1 },
  { key: 'hp', step: 10 },
  { key: 'speed', step: 0.1 },
  { key: 'interval', step: 0.1 },
  { key: 'frogCount', step: 1, extra: true },
  { key: 'snailCount', step: 1, extra: true },
  { key: 'chewerCount', step: 1, extra: true },
  { key: 'gliderCount', step: 1, extra: true },
  { key: 'undersideChance', step: 5, extra: true, percent: true },
];
const BOSSES: [BossChoice, string][] = [['none', t('Kein Boss')], ['boss', t('Boss')], ['scorpion', t('Skorpion')], ['hasami', t('Hasami')], ['kamioru', t('Kami-Oru')]];
type SheetField = 'startPaper' | 'lives' | 'par' | 'maxTowers' | 'lockTowers' | 'noPay';
const SHEET_RULES: Record<'startPaper' | 'lives' | 'par' | 'maxTowers', NumberRule> = { startPaper: CAPS.startPaper, lives: CAPS.lives, par: CAPS.par, maxTowers: CAPS.maxTowers };
const OPTIONAL: SheetField[] = ['par', 'maxTowers', 'noPay'];

export interface EditorOptions {
  towerPictures: Record<TowerKey, string>;
  foldNames: Record<FoldType, string>;
  marks: EditMarks;
  /** Draws the crease under the pointer, or nothing for null. `offered`: the level offers it now. */
  showCrease: (line: FoldCandidate | null, offered: boolean) => void;
  /** Puts the level on the board. `fresh`: as a level just opened, view framed; otherwise the view stays as it is. */
  show: (level: Level, fresh: boolean) => void;
  /** Plays the level the way a custom level is played. */
  play: (level: Level) => void;
  /** The editor closed: back to the list of custom levels. */
  onClose: () => void;
}

const key = ({ col, row }: Tile) => `${col},${row}`;
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ');
const numberText = (v: number | undefined) => (v === undefined ? '' : String(v));

/** One button per label, built anew only when their number changed, so a click on one is never lost. */
function buttons(list: HTMLElement, labels: string[], data: string, at: number) {
  if (list.children.length !== labels.length) {
    list.replaceChildren(...labels.map((_, i) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'editor-tool' });
      b.setAttribute(data, String(i));
      return b;
    }));
  }
  labels.forEach((label, i) => {
    const b = list.children[i];
    b.textContent = label;
    b.setAttribute('aria-pressed', String(i === at));
  });
}

export function createEditor({ towerPictures, foldNames, marks, showCrease, show, play, onClose }: EditorOptions) {
  const panel = byId('editor');
  const help = byId('editor-help');
  const kinds = byId('editor-kinds');
  const done = byId<HTMLButtonElement>('editor-done');
  const name = byId<HTMLInputElement>('editor-name');
  const goal = byId<HTMLTextAreaElement>('editor-goal');
  const status = byId('editor-status');
  const problems = byId('editor-problems');
  const noDetours = byId<HTMLButtonElement>('editor-nodetours');
  const close = byId<HTMLButtonElement>('editor-close');
  const panes: Partial<Record<ToolKind, HTMLElement>> = { road: byId('editor-roads'), waves: byId('editor-waves'), sheet: byId('editor-sheet'), offer: byId('editor-offer') };
  const roadList = byId('editor-road-list');
  const addRoad = byId<HTMLButtonElement>('editor-road-add');
  const removeRoad = byId<HTMLButtonElement>('editor-road-remove');
  const streamList = byId('editor-stream-list');
  const addStream = byId<HTMLButtonElement>('editor-stream-add');
  const removeStream = byId<HTMLButtonElement>('editor-stream-remove');
  const waveList = byId('editor-wave-list');
  const waveFields = byId('editor-wave-fields');
  const addWave = byId<HTMLButtonElement>('editor-wave-add');
  const removeWave = byId<HTMLButtonElement>('editor-wave-remove');
  const picks = byId('editor-picks');
  const offerKinds = byId('editor-offer-kinds');
  const towersFixed = byId('editor-towers-fixed');
  const undo = byId<HTMLButtonElement>('editor-undo');
  const redo = byId<HTMLButtonElement>('editor-redo');
  const toolButtons = [...panel.querySelectorAll<HTMLButtonElement>('[data-edit-tool]')];
  const sheetInputs = [...panel.querySelectorAll<HTMLInputElement>('[data-sheet]')];
  const hintInputs = [...panel.querySelectorAll<HTMLInputElement>('[data-hint]')];
  const switches = [...panel.querySelectorAll<HTMLButtonElement>('[data-offer]')];
  name.maxLength = CAPS.name;
  goal.maxLength = CAPS.goal;
  for (const input of hintInputs) input.maxLength = CAPS.hint;
  for (const input of sheetInputs) {
    const rule = SHEET_RULES[input.dataset.sheet as keyof typeof SHEET_RULES];
    if (rule) Object.assign(input, { min: String(rule.min), max: String(rule.max), step: '1' });
  }

  const towerButton = (k: TowerKey, data: string) =>
    `<button type="button" class="editor-kind" ${data}="${k}" title="${t(TOWER_DEFS[k].name)}"><img src="${towerPictures[k]}" alt="${t(TOWER_DEFS[k].name)}" draggable="false" /></button>`;
  const towerKinds = Object.keys(TOWER_DEFS) as TowerKey[];
  kinds.innerHTML = towerKinds.map((k) => towerButton(k, 'data-kind')).join('');
  offerKinds.innerHTML = towerKinds.map((k) => towerButton(k, 'data-offer-kind')).join('');
  const kindButtons = [...kinds.querySelectorAll<HTMLButtonElement>('[data-kind]')];
  const offerKindButtons = [...offerKinds.querySelectorAll<HTMLButtonElement>('[data-offer-kind]')];
  const pickNames: [FoldType | 'cut', string][] = [...(Object.entries(foldNames) as [FoldType, string][]).map(([k, n]): [FoldType, string] => [k, t(n)]), ['cut', t('Kirigami')]];
  picks.innerHTML = pickNames.map(([k, n]) => `<button type="button" class="editor-tool" data-pick="${k}">${n}</button>`).join('');
  const pickButtons = [...picks.querySelectorAll<HTMLButtonElement>('[data-pick]')];

  waveFields.innerHTML = WAVE_FIELDS.map(({ key: k, step, percent }) => {
    const { min, max } = WAVE_RULES[k] as NumberRule;
    const scale = percent ? 100 : 1;
    return `<label class="editor-field"><span>${FIELD_LABELS[k]}</span><input type="number" data-wave="${k}" min="${min * scale}" max="${max * scale}" step="${step}" /></label>`;
  }).join('') + `<label class="editor-field"><span>${t('Boss')}</span><select id="editor-boss">${BOSSES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>`
    + `<label class="editor-field"><span>${t('Tor')}</span><select id="editor-gate"></select></label>`;
  const waveInputs = [...waveFields.querySelectorAll<HTMLInputElement>('[data-wave]')];
  const boss = byId<HTMLSelectElement>('editor-boss');
  const gate = byId<HTMLSelectElement>('editor-gate');

  let held: Held | null = null;
  let tool: Tool = { kind: 'road', points: [] };
  let kind: TowerKey = 'watchtower';
  let pick: FoldType | 'cut' = 'wall';
  let waveAt = 0;
  /** The stream of the wave the fields edit: 0 is the wave's own walkers. */
  let streamAt = 0;
  /** The road the gesture draws; one past the last while a new road is being drawn. */
  let roadAt = 0;
  let hovered: Tile | null = null;
  let pointer: { x: number; z: number } | null = null;
  let lastTower: Tile | null = null;
  /** The last refused edit, if the door takes it once its detours are gone, and what to say then. */
  let detourless: { file: LevelFile; said: string } | null = null;
  let active = false;
  let testing = false;
  let armed: ReturnType<typeof setTimeout> | undefined;

  const say = (text: string, refused: string[] = []) => {
    status.textContent = text;
    problems.hidden = !refused.length;
    problems.replaceChildren(...[...new Set(refused.map(inGerman))].map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  };

  // `open`: a reload comes back into the editor only if it was open (or test playing), not after the player went to play something else.
  const remember = () => writeStored(DRAFT_KEY, held ? JSON.stringify({ text: held.draft.text, from: held.from, clean: held.clean, open: active || testing }) : '');

  function arm(on: boolean) {
    clearTimeout(armed);
    armed = on ? setTimeout(() => arm(false), ARM_MS) : undefined;
    close.textContent = on ? t('Ungespeichert. Wirklich schließen?') : t('Schließen');
  }

  /** Every field shows the draft. The wave list is built anew only when the number of waves changed, so a click on it is never lost. */
  function fill() {
    if (!held) return;
    const { file } = held.draft;
    name.value = file.name;
    goal.value = file.goal;
    for (const input of sheetInputs) {
      const value = file[input.dataset.sheet as SheetField];
      if (input.type === 'checkbox') input.checked = !!value;
      else input.value = numberText(value as number | undefined);
    }
    hintInputs.forEach((input, i) => (input.value = file.hints?.[i] ?? ''));

    waveAt = Math.min(waveAt, file.waves.length - 1);
    if (waveList.children.length !== file.waves.length) {
      waveList.replaceChildren(...file.waves.map((_, i) => {
        const li = document.createElement('li');
        li.append(Object.assign(document.createElement('button'), { type: 'button', className: 'editor-wave' }));
        li.firstElementChild!.setAttribute('data-wave-at', String(i));
        return li;
      }));
    }
    const roads = roadsOf(file);
    file.waves.forEach((w, i) => {
      const b = waveList.children[i].firstElementChild as HTMLButtonElement;
      b.textContent = b.title = `${i + 1}. ${waveChips(w, roads.length).map((c) => c.text).join(', ')}`;
      b.setAttribute('aria-pressed', String(i === waveAt));
    });
    const wave = file.waves[waveAt];
    const streams = streamsOf(wave);
    streamAt = Math.min(streamAt, streams.length - 1);
    const stream = streams[streamAt];
    buttons(streamList, streams.map((_, j) => t('Zug {n}', { n: j + 1 })), 'data-stream-at', streamAt);
    addStream.disabled = streams.length >= CAPS.streams;
    removeStream.disabled = streams.length <= 1;
    for (const input of waveInputs) {
      const f = WAVE_FIELDS.find((x) => x.key === input.dataset.wave)!;
      // Gliders fly with the wave, so they are set on its first stream.
      input.closest('label')!.hidden = f.key === 'gliderCount' && streamAt > 0;
      const v = (f.key === 'gliderCount' ? wave.gliderCount : stream[f.key]) ?? 0;
      input.value = String(f.percent ? Math.round(v * 100) : v);
    }
    boss.value = bossOf(stream);
    for (const o of boss.options) o.disabled = (o.value === 'hasami' || o.value === 'kamioru') && streamAt > 0 || (o.value === 'kamioru' && roads.length > 1);
    if (gate.options.length !== roads.length) gate.replaceChildren(...roads.map((_, r) => new Option(t('Tor {n}', { n: r + 1 }), String(r))));
    gate.value = String(stream.road ?? 0);
    gate.closest('label')!.hidden = roads.length < 2;
    addWave.disabled = file.waves.length >= CAPS.waves[1];
    removeWave.disabled = file.waves.length <= CAPS.waves[0];


    for (const b of switches) {
      const list = offerOf(file, b.dataset.offer as OfferList);
      const only = b.dataset.only === '1';
      b.setAttribute('aria-pressed', String(only === (list !== null)));
      if (only) b.textContent = list ? t('Nur diese ({n})', { n: list.length }) : t('Nur diese');
    }
    const towers = offerOf(file, 'towers');
    towersFixed.hidden = !file.lockTowers;
    for (const b of switches) if (b.dataset.offer === 'towers') b.disabled = file.lockTowers;
    offerKinds.hidden = file.lockTowers || towers === null;
    for (const b of offerKindButtons) b.setAttribute('aria-pressed', String(!!towers?.includes(b.dataset.offerKind!)));
    undo.disabled = !held.history.past.length;
    redo.disabled = !held.history.future.length;
  }

  function paint() {
    const tiles = new Map<string, MarkLook>();
    let crease: ReturnType<typeof nearestCrease> = null;
    if (active && held) {
      const { file, level } = held.draft;
      if (tool.kind === 'road') {
        for (const k of roadTiles(tool.points)) tiles.set(k, 'road');
        const next = hovered && stepRoad(tool.points, hovered);
        if (hovered && (!next || next.length < tool.points.length)) tiles.set(key(hovered), 'refused');
        else if (next) for (const k of roadTiles(next.slice(-2))) if (!tiles.has(k)) tiles.set(k, 'next');
      } else if (tool.kind === 'tower' && hovered) {
        const taken = towerAt(file, hovered) || level.roadTiles.has(key(hovered));
        tiles.set(key(hovered), taken ? 'refused' : 'tile');
      } else if (tool.kind === 'offer' && tool.pick === 'cut') {
        for (const k of offerOf(file, 'cuts') ?? []) tiles.set(k, 'road');
        if (hovered) tiles.set(key(hovered), 'tile');
      } else if (tool.kind === 'offer' && tool.pick !== 'cut' && pointer) crease = nearestCrease(tool.pick, pointer.x, pointer.z);
    }
    marks.show(tiles);
    const folds = held && offerOf(held.draft.file, 'folds');
    showCrease(crease?.line ?? null, !!crease && (folds === null || !!folds?.includes(crease.key)));
  }

  function helpText(): string {
    if (tool.kind === 'tower') return t('{tower}: klicke ein freies Feld. Ein Klick auf einen Turm nimmt ihn weg, R dreht ihn.', { tower: t(TOWER_DEFS[tool.type].name) });
    if (tool.kind === 'road' && roadAt > 0) {
      return tool.points.length ? t('Weiter Feld für Feld, in gerader Linie. Am Lotus ist die Straße fertig. Das letzte Feld noch einmal nimmt es zurück, Esc verwirft sie.')
        : t('Straße {n}: klicke das Feld, an dem die Käfer hereinkommen. Sie endet am Lotus, am Ende von Straße 1.', { n: roadAt + 1 });
    }
    if (tool.kind === 'road') {
      return tool.points.length ? t('Weiter Feld für Feld, in gerader Linie. Das letzte Feld noch einmal nimmt es zurück. Enter: fertig, Esc: verwerfen.')
        : t('Neue Straße: klicke das Feld, an dem die Käfer hereinkommen.');
    }
    if (tool.kind === 'waves') return t('Die Wellen kommen der Reihe nach. Die Anzahl zählt alle, die zu Fuß kommen: Frösche, Schnecken, Beißer und der Boss gehören dazu.');
    if (tool.kind === 'sheet') return '';
    const file = held!.draft.file;
    if (tool.pick === 'cut') {
      return offerOf(file, 'cuts') ? t('Klicke ein Feld: Dort darf der Spieler schneiden. Noch ein Klick nimmt es zurück.')
        : t('Alle Felder dürfen geschnitten werden. Mit „Nur diese“ wählst du einzelne.');
    }
    return offerOf(file, 'folds') ? t('{fold}: klicke eine Falzlinie. Gestrichelt heißt angeboten, noch ein Klick nimmt sie zurück.', { fold: t(foldNames[tool.pick]) })
      : t('Alle Falzen sind erlaubt. Mit „Nur diese“ bietest du einzelne an.');
  }

  /** The slip shows the tool in hand: its pane, its help and its marks on the sheet. */
  function showTool() {
    const drawing = tool.kind === 'road' && tool.points.length > 0;
    if (held) {
      const roads = roadsOf(held.draft.file).length;
      roadAt = Math.min(roadAt, tool.kind === 'road' ? roads : roads - 1);
      const adding = roadAt === roads;
      buttons(roadList, Array.from({ length: adding ? roads + 1 : roads }, (_, r) => t('Straße {n}', { n: r + 1 })), 'data-road-at', roadAt);
      addRoad.disabled = adding || roads >= CAPS.roads[1];
      removeRoad.disabled = !adding && roads < 2;
    }
    for (const b of toolButtons) b.setAttribute('aria-pressed', String(b.dataset.editTool === tool.kind));
    for (const b of kindButtons) b.setAttribute('aria-pressed', String(tool.kind === 'tower' && b.dataset.kind === tool.type));
    for (const b of pickButtons) b.setAttribute('aria-pressed', String(b.dataset.pick === pick));
    for (const [k, pane] of Object.entries(panes)) pane.hidden = k !== tool.kind;
    kinds.hidden = tool.kind !== 'tower';
    done.hidden = !drawing;
    if (held) help.textContent = helpText();
    paint();
  }

  function refreshTool() {
    // A refused road offered to drop its detours; once the gesture changes, that offer is for a road no longer shown.
    detourless = null;
    noDetours.hidden = true;
    showTool();
  }

  function put(draft: Draft) {
    held!.draft = draft;
    remember();
    fill();
    show(draft.level, false);
    showTool();
  }

  /** The draft becomes the candidate if the door lets it in. Either way the slip says what happened. */
  function land(candidate: LevelFile, said = ''): boolean {
    const tried = tryDraft(candidate);
    if (!tried.ok) {
      const without = candidate.detours ? withoutDetours(candidate) : null;
      detourless = without && tryDraft(without).ok ? { file: without, said } : null;
      noDetours.hidden = !detourless;
      say(t('Das lässt das Blatt nicht zu:'), tried.problems);
      return false;
    }
    if (tried.draft.text !== held!.draft.text) held!.history = committed(held!.history, held!.draft.text);
    detourless = null;
    noDetours.hidden = true;
    say(said);
    put(tried.draft);
    return true;
  }

  /** Undo (back) or redo. A step is a commit like any edit: it is stored at once. */
  function step(back: boolean) {
    if (!held) return;
    const next = stepped(held.history, held.draft.text, back);
    if (!next) return say(back ? t('Nichts mehr rückgängig zu machen.') : t('Nichts mehr zu wiederholen.'));
    const opened = openDraft(next.text);
    if (!opened.ok) throw new Error(`a text in the editor's history no longer opens: ${opened.problems.join('; ')}`);
    held.history = next.history;
    // The road being drawn or chosen may not be in the text stepped to.
    if (tool.kind === 'road') tool = { kind: 'road', points: [] };
    roadAt = Math.min(roadAt, roadsOf(opened.draft.file).length - 1);
    detourless = null; // its road was refused on the draft before this step
    noDetours.hidden = true;
    say(back ? t('Rückgängig gemacht.') : t('Wiederholt.'));
    put(opened.draft);
  }

  function finishRoad() {
    if (tool.kind !== 'road' || !held) return;
    if (tool.points.length < 2) return say(t('Eine Straße braucht mindestens zwei Felder.'));
    const { file, removed } = withRoad(held.draft.file, tool.points, roadAt);
    const towers = removed.map((tw) => `${t(TOWER_DEFS[tw.type as TowerKey].name)} (${tw.col},${tw.row})`).join(', ');
    if (!land(file, removed.length ? t('Die neue Straße hat diese Türme verdrängt: {towers}.', { towers }) : '')) return;
    tool = { kind: 'road', points: [] };
    refreshTool();
  }

  function turnTower() {
    if (!held) return;
    const file = held.draft.file;
    const at = [hovered, lastTower].find((tile) => tile && towerAt(file, tile));
    if (at && land(turnedTower(file, at))) lastTower = at;
  }

  function enter() {
    active = true;
    testing = false;
    document.body.classList.add('editing'); // before the board is framed: the slips it must keep clear of change
    panel.hidden = false;
    arm(false);
    say('');
    fill();
    show(held!.draft.level, true);
    refreshTool();
    remember();
  }

  function leave() {
    active = false;
    testing = false;
    hovered = null;
    pointer = null;
    if (tool.kind === 'road') tool = { kind: 'road', points: [] };
    if (held) roadAt = Math.min(roadAt, roadsOf(held.draft.file).length - 1);
    document.body.classList.remove('editing');
    panel.hidden = true;
    marks.show(new Map());
    showCrease(null, false);
    remember();
  }

  function hold(draft: Draft, from: string | null, clean = draft.text) {
    held = { draft, from, clean, history: NO_HISTORY };
    tool = { kind: 'road', points: [] };
    waveAt = 0;
    streamAt = 0;
    roadAt = 0;
    lastTower = null;
    detourless = null;
    noDetours.hidden = true;
    remember();
  }

  const toolOf = (k: ToolKind): Tool =>
    k === 'tower' ? { kind: 'tower', type: kind } : k === 'offer' ? { kind: 'offer', pick } : k === 'road' ? { kind: 'road', points: [] } : { kind: k };

  panel.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b || !held) return;
    b.blur(); // the space bar must not press it again
    const file = held.draft.file;
    const act = b.dataset.edit;
    if (b.dataset.editTool) {
      tool = toolOf(b.dataset.editTool as ToolKind);
      if (problems.hidden) say(''); // a refused value may still stand in a field: its reason stays
      refreshTool();
    } else if (b.dataset.kind) {
      kind = b.dataset.kind as TowerKey;
      tool = { kind: 'tower', type: kind };
      refreshTool();
    } else if (b.dataset.pick) {
      pick = b.dataset.pick as FoldType | 'cut';
      tool = { kind: 'offer', pick };
      refreshTool();
    } else if (b.dataset.offer) {
      const list = b.dataset.offer as OfferList;
      land(withOffer(file, list, b.dataset.only === '1' ? (offerOf(file, list) ?? []) : null));
    } else if (b.dataset.offerKind) land(toggledOffer(file, 'towers', b.dataset.offerKind));
    else if (b.dataset.waveAt) {
      waveAt = Number(b.dataset.waveAt);
      streamAt = 0;
      fill();
    } else if (b.dataset.streamAt) {
      streamAt = Number(b.dataset.streamAt);
      fill();
    } else if (b === addStream) {
      if (land(withStreamAdded(file, waveAt))) {
        streamAt = streamsOf(held.draft.file.waves[waveAt]).length - 1;
        fill();
      }
    } else if (b === removeStream) land(withoutStream(file, waveAt, streamAt));
    else if (b.dataset.roadAt || b === addRoad) {
      roadAt = b === addRoad ? roadsOf(file).length : Number(b.dataset.roadAt);
      tool = { kind: 'road', points: [] };
      say('');
      refreshTool();
    } else if (b === removeRoad) {
      // A road not drawn yet: removing it only stops the drawing.
      if (roadAt < roadsOf(file).length && !land(withoutRoad(file, roadAt))) return;
      tool = { kind: 'road', points: [] };
      roadAt = Math.max(0, roadAt - 1);
      refreshTool();
    } else if (b === addWave) {
      if (land(withWaveAdded(file))) {
        waveAt = held.draft.file.waves.length - 1;
        fill();
      }
    } else if (b === removeWave) land(withoutWave(file, waveAt));
    else if (b === undo || b === redo) step(b === undo);
    else if (b === done) finishRoad();
    else if (b === noDetours && detourless) {
      const { file: without, said } = detourless;
      if (land(without, [said, t('Die Umleitungen sind entfernt.')].filter(Boolean).join(' ')) && tool.kind === 'road') {
        tool = { kind: 'road', points: [] };
        refreshTool();
      }
    } else if (act === 'play') editor.testPlay();
    else if (act === 'save') {
      const result = storeCustomLevel(held.draft.text, held.from);
      if (result === 'full') return say(t('Hier liegen schon {n} eigene Blätter. Lösche erst eines.', { n: MAX_LEVELS }));
      if (result === 'storage') return say(t('Der Speicher des Browsers ist voll, {name} ließ sich nicht ablegen.', { name: held.draft.level.name }));
      held.from = held.clean = held.draft.text;
      remember();
      say(t('Gespeichert unter Eigene Blätter.'));
    } else if (act === 'close') {
      if (held.draft.text !== held.clean && !armed) return arm(true);
      held = null;
      remember();
      leave();
      onClose();
    }
  });

  // A refused value stays in its field to be mended; the problems say why. Line breaks cannot stand in a level's text.
  for (const [input, field] of [[name, 'name'], [goal, 'goal']] as const) {
    input.addEventListener('change', () => held && land(withText(held.draft.file, field, oneLine(input.value))));
  }
  for (const input of sheetInputs) {
    input.addEventListener('change', () => {
      if (!held) return;
      const field = input.dataset.sheet as SheetField;
      const empty = OPTIONAL.includes(field) ? undefined : input.type === 'checkbox' ? false : NaN;
      // Text a number field cannot read ("1e", "-") leaves .value empty: that is a typo for the door to refuse, not a cleared field.
      const value = input.type === 'checkbox' ? input.checked || empty : input.validity.badInput ? NaN : input.value.trim() === '' ? empty : Number(input.value);
      land(withFields(held.draft.file, { [field]: value }));
    });
  }
  for (const input of hintInputs) {
    input.addEventListener('change', () => {
      if (!held) return;
      const hints = hintInputs.map((h) => oneLine(h.value)).filter((h) => h.trim());
      land(withFields(held.draft.file, { hints: hints.length ? hints : undefined }));
    });
  }
  for (const input of waveInputs) {
    input.addEventListener('change', () => {
      if (!held) return;
      const f = WAVE_FIELDS.find((x) => x.key === input.dataset.wave)!;
      // An empty required field goes to the door as null and is refused there, with the field's range.
      const typed = input.validity.badInput ? NaN : input.value.trim() === '' ? (f.extra ? 0 : NaN) : Number(input.value) / (f.percent ? 100 : 1);
      land(withWave(held.draft.file, waveAt, { [f.key]: f.extra && typed === 0 ? undefined : typed } as Partial<Wave>, f.key === 'gliderCount' ? 0 : streamAt));
    });
  }
  boss.addEventListener('change', () => held && land(withBoss(held.draft.file, waveAt, boss.value as BossChoice, streamAt)));
  // Gate 1 leaves the file: a stream without "road" comes through it.
  gate.addEventListener('change', () => held && land(withWave(held.draft.file, waveAt, { road: Number(gate.value) || undefined }, streamAt)));

  const editor = {
    get active() {
      return active;
    },
    /** A test play of the draft is running: its end cards lead back here. */
    get testing() {
      return testing;
    },
    /** The fold type whose offered creases the sheet shows while the editor has them in hand, else null. */
    get creases(): FoldType | null {
      return active && tool.kind === 'offer' && tool.pick !== 'cut' ? tool.pick : null;
    },
    /** Opens a stored text, or a new sheet for null. An unsaved draft is never thrown away for it: that draft comes back instead. */
    open(text: string | null) {
      if (held && held.draft.text !== held.clean) {
        enter();
        return say(t('Erst diesen Entwurf speichern oder schließen.'));
      }
      const tried = text === null ? tryDraft(templateFile(t('Neues Blatt'), t('Halte die Käfer vom Lotus fern.'))) : openDraft(text);
      if (!tried.ok) throw new Error(`the editor cannot open this level: ${tried.problems.join('; ')}`);
      hold(tried.draft, text);
      enter();
    },
    /** After a reload: back into the draft the editor held, if any. */
    restore(): boolean {
      let stored: Partial<Record<'text' | 'from' | 'clean' | 'open', unknown>> | null = null;
      try {
        stored = JSON.parse(readStored(DRAFT_KEY) || 'null');
      } catch (_) {}
      const tried = typeof stored?.text === 'string' ? openDraft(stored.text) : null;
      if (!tried?.ok) return false;
      hold(tried.draft, typeof stored!.from === 'string' ? stored!.from : null, typeof stored!.clean === 'string' ? stored!.clean : '');
      if (stored!.open === false) return false; // held, and Neues Blatt or Bearbeiten brings it back
      enter();
      return true;
    },
    /** Something else is played now. The draft stays held. */
    leave,
    testPlay() {
      if (!held) return;
      play(held.draft.level);
      testing = true;
      remember();
    },
    /** From a test play's end card back to the draft. */
    resume() {
      if (held) enter();
    },
    /** The pointer over the sheet: the tile under it and the point of the sheet, null off the sheet. */
    hover(tile: Tile | null, point: { x: number; z: number } | null) {
      hovered = tile && onBoard(tile) ? tile : null;
      pointer = point;
      paint();
    },
    click(tile: Tile | null, point: { x: number; z: number } | null) {
      if (!held) return;
      const file = held.draft.file;
      if (tool.kind === 'offer') {
        const list: OfferList = tool.pick === 'cut' ? 'cuts' : 'folds';
        const item = tool.pick === 'cut' ? tile && onBoard(tile) && key(tile) : point && nearestCrease(tool.pick, point.x, point.z)?.key;
        if (!item) return;
        if (!offerOf(file, list)) return say(t('Erst „Nur diese“ wählen.'));
        land(toggledOffer(file, list, item));
        return;
      }
      if (!tile || !onBoard(tile)) return;
      if (tool.kind === 'road') {
        const next = stepRoad(tool.points, tile);
        if (!next) return say(t('Nur in gerader Linie: in der Zeile oder Spalte des letzten Feldes.'));
        const longer = next.length > tool.points.length;
        tool.points = next;
        say('');
        if (roadAt > 0 && longer && next.length > 1 && touchesLotus(file, tile)) return finishRoad();
        return refreshTool();
      }
      if (tool.kind !== 'tower') return;
      if (towerAt(file, tile)) {
        if (land(withoutTower(file, tile))) lastTower = null;
      } else if (land(withTower(file, tile, tool.type))) lastTower = tile;
    },
    /** The editor's keys. True when the key was its own. */
    key(e: KeyboardEvent): boolean {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        step(!e.shiftKey);
        return true;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return false;
      const drawing = tool.kind === 'road' && tool.points.length > 0;
      if (drawing && e.key === 'Enter') finishRoad();
      else if (drawing && e.key === 'Escape') {
        tool = { kind: 'road', points: [] };
        roadAt = Math.min(roadAt, roadsOf(held!.draft.file).length - 1);
        say('');
        refreshTool();
      } else if (e.key.toLowerCase() === 'r' && tool.kind === 'tower') turnTower();
      else return false;
      return true;
    },
  };
  return editor;
}
