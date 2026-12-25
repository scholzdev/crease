// "Eigene Blätter": levels loaded from files, kept in this browser, played, exported and deleted.
// Level text from a file only ever reaches the page through textContent.
import { byId } from '../dom.ts';
import { t } from '../i18n.ts';
import type { Level } from '../levels.ts';
import { levelFileText, parseLevelFile } from '../levelFile.ts';
import { readStored, readStoredList, writeStored } from '../storage.ts';

/** Canonical file texts. An entry this version cannot read stays stored and is left out of the list. */
const LEVELS_KEY = 'crease_custom_levels';
/** Per level id: the best run, kept here and never in a file. */
const RESULTS_KEY = 'crease_custom_results';
export const MAX_LEVELS = 50;
const ARM_MS = 2500;

export interface CustomResult {
  lives: number;
  spent: number;
}

function readResults(): Record<string, CustomResult> {
  try {
    const results = JSON.parse(readStored(RESULTS_KEY) || '{}');
    return results && typeof results === 'object' && !Array.isArray(results) ? results : {};
  } catch (_) {
    return {};
  }
}

/** A won custom level: most lives kept and least paper spent, each its own best. */
export function recordCustomWin(level: Level, run: CustomResult) {
  const results = readResults();
  const best = results[level.id];
  results[level.id] = best ? { lives: Math.max(best.lives, run.lives), spent: Math.min(best.spent, run.spent) } : { ...run };
  writeStored(RESULTS_KEY, JSON.stringify(results));
}

/** Stores the list and says whether it stuck: a full storage throws, and writeStored swallows that. */
function saveTexts(texts: string[]) {
  const json = JSON.stringify(texts);
  writeStored(LEVELS_KEY, json);
  return readStored(LEVELS_KEY) === json;
}

function forgetResult(id: string) {
  const results = readResults();
  delete results[id];
  writeStored(RESULTS_KEY, JSON.stringify(results));
}

/** Puts a canonical text in the list, in the place of `replacing` if that is still there, else at the end. A changed level
 * is a new level: the old entry's result goes with it. */
export function storeCustomLevel(text: string, replacing: string | null): 'saved' | 'full' | 'storage' {
  const texts = readStoredList(LEVELS_KEY);
  if (text === replacing && texts.includes(text)) return 'saved';
  const at = replacing === null ? -1 : texts.indexOf(replacing);
  const rest = texts.filter((x) => x !== replacing && x !== text);
  if (at < 0 && !texts.includes(text) && rest.length >= MAX_LEVELS) return 'full';
  rest.splice(at < 0 ? rest.length : Math.min(at, rest.length), 0, text);
  if (!saveTexts(rest)) return 'storage';
  const old = at < 0 ? undefined : parseLevelFile(replacing!);
  if (old?.ok) forgetResult(old.level.id);
  return 'saved';
}

export function createCustomLevels({ onPlay, onEdit }: { onPlay: (level: Level) => void; onEdit: (text: string | null) => void }) {
  const page = byId('menu-custom');
  const input = byId<HTMLInputElement>('custom-file');
  const list = byId('custom-list');
  const empty = byId('custom-empty');
  const status = byId('custom-status');
  const problems = byId('custom-problems');

  const say = (text: string, refused: string[] = []) => {
    status.textContent = text;
    problems.hidden = !refused.length;
    problems.replaceChildren(...refused.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  };

  function load(text: string, fileName: string) {
    const parsed = parseLevelFile(text);
    if (!parsed.ok) return say(t('{file} lässt sich nicht laden:', { file: fileName }), parsed.problems);
    const canonical = levelFileText(parsed.level);
    const texts = readStoredList(LEVELS_KEY);
    const name = parsed.level.name;
    if (texts.includes(canonical)) say(t('{name} liegt schon hier.', { name }));
    else if (texts.length >= MAX_LEVELS) say(t('Hier liegen schon {n} eigene Blätter. Lösche erst eines.', { n: MAX_LEVELS }));
    else if (!saveTexts([...texts, canonical])) say(t('Der Speicher des Browsers ist voll, {name} ließ sich nicht ablegen.', { name }));
    else say(t('{name} ist geladen.', { name }));
    render();
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    // Read no more than the door lets in; the size check in parseLevelFile then refuses it with its own words.
    load(await file.slice(0, 2 * 64 * 1024).text(), file.name);
  }

  function exportLevel(level: Level, text: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `${level.name.replace(/[\\/:*?"|]+/g, '-').trim()}.crease.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function remove(text: string, id: string) {
    saveTexts(readStoredList(LEVELS_KEY).filter((x) => x !== text));
    forgetResult(id);
    render();
  }

  function row(level: Level, text: string, won: boolean) {
    const li = document.createElement('li');
    li.className = 'custom-item';
    li.innerHTML = `<div class="custom-text"><strong></strong><small></small></div>
      <div class="custom-actions"><button type="button" class="btn-indigo" data-custom="play">${t('Spielen')}</button><button type="button" class="paper-link" data-custom="edit">${t('Bearbeiten')}</button><button type="button" class="paper-link" data-custom="export">${t('Exportieren')}</button><button type="button" class="paper-link danger" data-custom="delete"></button></div>`;
    li.querySelector('strong')!.textContent = level.name;
    const waves = level.waves.length === 1 ? t('1 Welle') : t('{n} Wellen', { n: level.waves.length });
    li.querySelector('small')!.textContent = won ? `${waves} · ${t('selbst gelöst')}` : waves;
    const del = li.querySelector<HTMLButtonElement>('[data-custom="delete"]')!;
    let armed: ReturnType<typeof setTimeout> | undefined;
    const arm = (on: boolean) => {
      clearTimeout(armed);
      armed = on ? setTimeout(() => arm(false), ARM_MS) : undefined;
      del.textContent = on ? t('Wirklich löschen?') : t('Löschen');
    };
    arm(false);
    li.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-custom]')?.dataset.custom;
      if (act === 'play') onPlay(level);
      else if (act === 'edit') onEdit(text);
      else if (act === 'export') exportLevel(level, text);
      else if (act === 'delete') armed ? remove(text, level.id) : arm(true);
    });
    return li;
  }

  function render() {
    const results = readResults();
    const rows = readStoredList(LEVELS_KEY).flatMap((text) => {
      const parsed = parseLevelFile(text);
      return parsed.ok ? [row(parsed.level, text, !!results[parsed.level.id])] : [];
    });
    list.replaceChildren(...rows);
    empty.hidden = rows.length > 0;
  }

  byId('custom-load').addEventListener('click', () => input.click());
  byId('custom-new').addEventListener('click', () => onEdit(null));
  input.addEventListener('change', () => {
    void loadFile(input.files?.[0]);
    input.value = ''; // the same file again is a new choice
  });
  // A file dropped anywhere must not make the browser leave the game for it; on this page it is loaded.
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    page.classList.toggle('dropping', !page.hidden);
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) page.classList.remove('dropping');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    page.classList.remove('dropping');
    if (!page.hidden && page.offsetParent) void loadFile(e.dataTransfer?.files[0]);
  });

  return {
    /** The page opens: fresh list, no old message. */
    show() {
      say('');
      render();
    },
  };
}
