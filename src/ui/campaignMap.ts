// The folding book: the whole campaign as one long strip of paper lying on the desk. Every level is a leaf with a picture of its
// real sheet; what is still ahead stays folded shut. A new sheet in levels.ts appears here by itself.
import { byId, need } from '../dom.ts';
import { t } from '../i18n.ts';
import { CAMPAIGN, FREE_PLAY, SHEETS } from '../levels.ts';
import type { Level } from '../levels.ts';
import { isFreePlayOpen, isOpen, nextLevel } from '../progress.ts';
import type { Progress } from '../progress.ts';
import { levelPicture } from '../view/foldPicture.ts';
import { closeLayer, openLayer } from './layers.ts';
import { SEAL_KINDS, hasSeal, sealMark, sealRow } from './seals.ts';
import type { SealKind } from './seals.ts';

export interface MapOptions {
  progress: () => Progress;
  gold: () => number;
  onLevel: (level: Level) => void;
  onShop: () => void;
  onCollection: () => void;
}

export const SEAL_NAMES: Record<SealKind, string> = { solved: 'Gelöst', whole: 'Kein Leben verloren', elegant: 'Kein Papier zu viel' };
export const numeral = (i: number) => ['I', 'II', 'III', 'IV', 'V', 'VI'][i];
/** "3 Sichtlinie" */
/** A level's own text in the player's language: a loaded level's text is the author's, never a key to translate. */
export const levelText = (level: Level, text: string) => (level.custom ? text : t(text));
export const levelLabel = (level: Level) => (level.isRoguelike ? t('Freies Spiel') : `${level.short} ${levelText(level, level.name)}`);

export function createCampaignMap({ progress, gold, onLevel, onShop, onCollection }: MapOptions) {
  const overlay = byId('map-overlay');
  overlay.innerHTML = `
    <div class="map-desk" role="dialog" aria-modal="true" aria-labelledby="map-title" tabindex="-1">
      <header class="map-head">
        <button type="button" class="desk-link" data-map="back">${t('← Zurück')}</button>
        <h2 id="map-title">${t('Das Faltbuch')}</h2>
        <nav class="map-doors">
          <span class="gold-purse" id="map-gold"></span>
          <button type="button" class="desk-link" data-map="shop">${t('Laden')}</button>
          <button type="button" class="desk-link" data-map="collection">${t('Sammlung')}</button>
        </nav>
      </header>
      <div class="book-tray"><div class="book" id="book"></div></div>
      <footer class="map-foot">
        <ul class="seal-legend">${SEAL_KINDS.map((k) => `<li>${sealMark(k, true)}${t(SEAL_NAMES[k])}</li>`).join('')}</ul>
        <p id="map-note" role="status"></p>
      </footer>
    </div>`;
  const desk = need(overlay.querySelector<HTMLElement>('.map-desk'), '.map-desk');
  const book = byId('book');
  const tray = book.parentElement!;
  // A mouse wheel turns the pages.
  tray.addEventListener('wheel', (e) => { if (!e.deltaX) tray.scrollLeft += e.deltaY; }, { passive: true });
  const note = byId('map-note');

  function leaf(level: Level, p: Progress) {
    const seals = p[level.id];
    if (!isOpen(p, level)) {
      return `<button type="button" class="leaf shut" data-level="${level.id}" aria-disabled="true" aria-label="${t('{level}, noch zugefaltet', { level: levelLabel(level) })}"><b>${level.short}</b></button>`;
    }
    const isNext = level === nextLevel(p);
    const said = [levelLabel(level), ...(seals ? SEAL_KINDS.filter((k) => hasSeal(seals, k)).map((k) => t(SEAL_NAMES[k])) : [t('Als Nächstes')])].join(', ');
    return `<button type="button" class="leaf${isNext ? ' next' : ''}" data-level="${level.id}" aria-label="${said}">
        <b>${level.short}</b>
        ${levelPicture(level, !!seals)}
        <strong>${t(level.name)}</strong>
        ${isNext ? `<span class="leaf-next">${t('Als Nächstes')}</span>` : sealRow(seals)}
      </button>`;
  }

  function render() {
    const p = progress();
    byId('map-gold').textContent = t('{n} Gold', { n: gold() });
    const free = isFreePlayOpen(p);
    book.innerHTML = SHEETS.map((sheet, i) => {
      const levels = sheet.levels.map((id) => CAMPAIGN.find((l) => l.id === id)!);
      return `<h3 class="leaf spine"><span><i>${numeral(i)}</i> ${t(sheet.name)}</span></h3>${levels.map((l) => leaf(l, p)).join('')}`;
    }).join('') + `<button type="button" class="leaf cover${free ? '' : ' locked'}" data-level="${FREE_PLAY.id}" aria-disabled="${!free}">
        ${levelPicture(FREE_PLAY, false)}
        <strong>${t('Freies Spiel')}</strong>
        <small>${free ? t('Acht Wellen, jede mit neuen Karten') : t('Öffnet sich nach Blatt II')}</small>
      </button>`;
    note.textContent = '';
    fit();
  }
  /** The whole strip in view where the desk is wide enough, larger while it is short; on a phone it scrolls at full size. */
  function fit() {
    book.style.zoom = '';
    book.style.zoom = String(Math.min(1.2, Math.max(window.innerWidth < 700 ? 1 : 0.78, (tray.clientWidth - 72) / book.scrollWidth)));
  }
  window.addEventListener('resize', fit);

  const leaves = () => [...book.querySelectorAll<HTMLButtonElement>('button')];
  /** In the middle, where the strip is longer than the desk. */
  const bring = (el: HTMLElement) => el.scrollIntoView({ block: 'nearest', inline: 'center' });

  overlay.addEventListener('click', (e) => {
    const el = e.target as Element;
    const door = el.closest<HTMLElement>('[data-map]')?.dataset.map;
    if (door === 'back') close();
    else if (door === 'shop') onShop();
    else if (door === 'collection') onCollection();
    const id = el.closest<HTMLElement>('[data-level]')?.dataset.level;
    if (!id) return;
    const p = progress();
    const level = id === FREE_PLAY.id ? FREE_PLAY : CAMPAIGN.find((l) => l.id === id)!;
    // Dev builds open what is still folded shut with the Alt key.
    if ((level === FREE_PLAY ? isFreePlayOpen(p) : isOpen(p, level)) || ((import.meta.env.DEV || import.meta.env.MODE === 'review') && (e as MouseEvent).altKey)) return onLevel(level);
    const next = nextLevel(p);
    if (next) note.textContent = t('Noch zugefaltet. Zuerst kommt {level}.', { level: levelLabel(next) });
  });
  overlay.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const i = leaves().indexOf(document.activeElement as HTMLButtonElement);
    if (!step || i === -1) return;
    e.preventDefault();
    const to = leaves()[i + step];
    to?.focus({ preventScroll: true });
    if (to) bring(to);
  });

  const close = () => closeLayer(overlay);

  return {
    open() {
      openLayer(overlay, close);
      render();
      const here = book.querySelector<HTMLElement>('.next') ?? leaves().at(-1)!;
      bring(here);
      here.focus({ preventScroll: true });
      if (!desk.contains(document.activeElement)) desk.focus({ preventScroll: true });
    },
    /** After the shop, which lies on top of it. */
    refreshGold: () => void (byId('map-gold').textContent = t('{n} Gold', { n: gold() })),
  };
}
