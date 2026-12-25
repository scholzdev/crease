// What lies on the table when a try is over: won, lost, or the end of a free-play run; and the cards between its waves.
import { byId, escapeHtml, need } from '../dom.ts';
import { t } from '../i18n.ts';
import type { Level } from '../levels.ts';
import type { Seals } from '../progress.ts';
import type { EnemyKind } from '../sim/types.ts';
import type { UpgradeCard } from '../upgradeCards.ts';
import { SEAL_NAMES, levelText } from './campaignMap.ts';
import { dealCards } from './cardDeal.ts';
import { closeLayer, openLayer } from './layers.ts';
import { SEAL_KINDS, hasSeal, sealMark } from './seals.ts';
import type { SealKind } from './seals.ts';

/** A beetle that reached the lotus. */
export interface Leak {
  kind: EnemyKind;
  way: 'top' | 'bottom' | 'air';
}

export interface EndScreenOptions {
  onAgain: () => void;
  onMap: () => void;
  onEsc: () => void;
  onShop: () => void;
  /** Opens the next hint of the level and returns its text. */
  onHint: () => string;
}

export const LEAK_NAMES: Record<EnemyKind, string> = { beetle: 'Käfer', boss: 'Boss', scorpion: 'Skorpion', hasami: 'Hasami', kamioru: 'Kami-Oru', glider: 'Papierflieger', frog: 'Frosch', snail: 'Schnecke' };
export const LEAK_WAYS: Record<Leak['way'], string> = { top: 'auf dem Blatt', bottom: 'unter dem Blatt', air: 'durch die Luft' };

/** "3× Käfer unter dem Blatt, Hasami auf dem Blatt": what got through and where, never what to do about it. */
export function leakLine(leaks: Leak[]): string {
  const groups = new Map<string, number>();
  for (const { kind, way } of leaks) {
    const what = `${t(LEAK_NAMES[kind])} ${t(LEAK_WAYS[way])}`;
    groups.set(what, (groups.get(what) ?? 0) + 1);
  }
  return [...groups].map(([what, n]) => (n > 1 ? `${n}× ${what}` : what)).join(', ');
}

export function createEndScreens({ onAgain, onMap, onEsc, onShop, onHint }: EndScreenOptions) {
  const overlay = byId('end-overlay');
  let next: (() => void) | null = null;

  /** Esc never throws anything away: the menu opens on top and leads back here. */
  function show(cls: string, title: string, body: string) {
    overlay.innerHTML = `<div class="end-card ${cls}" role="dialog" aria-modal="true" aria-labelledby="end-title" tabindex="-1">
        <h2 id="end-title">${title}</h2>${body}</div>`;
    openLayer(overlay, onEsc);
    const card = need(overlay.querySelector<HTMLElement>('.end-card'), '.end-card');
    // Not a button: somebody may still be hammering the space bar.
    card.focus({ preventScroll: true });
    return { card, part: (sel: string) => need(card.querySelector<HTMLElement>(sel), sel) };
  }

  const button = (end: string, label: string, primary = false) => `<button type="button" class="${primary ? 'btn-indigo' : 'paper-link'}" data-end="${end}">${escapeHtml(label)}</button>`;
  const solved = (level: Level) => t('{level} ist gelöst', { level: escapeHtml(levelText(level, level.name)) });

  overlay.addEventListener('click', (e) => {
    const end = (e.target as Element).closest<HTMLElement>('[data-end]')?.dataset.end;
    if (end === 'again') onAgain();
    else if (end === 'map') onMap();
    else if (end === 'shop') onShop();
    else if (end === 'next') next?.();
    else if (end === 'hint') {
      need(overlay.querySelector('.end-hint'), '.end-hint').textContent = onHint();
      (e.target as HTMLElement).closest('button')!.textContent = t('Noch ein Hinweis');
    }
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === 'r' && overlay.querySelector('[data-end="again"]:not([hidden] *)')) onAgain();
  });

  const sealNote = (kind: SealKind, level: Level, run: { lives: number; spent: number }, best: Seals): string => {
    const par = level.par ?? 0;
    if (kind === 'solved') return t('Der Lotus steht noch.');
    if (kind === 'whole') {
      if (run.lives >= level.lives) return t('Alle {n} Leben übrig.', { n: level.lives });
      return best.whole ? t('Schon früher verdient.') : t('{n} von {max} Leben übrig. Lass keinen durch.', { n: run.lives, max: level.lives });
    }
    if (run.spent <= par) return t('{n} Papier gebraucht.', { n: run.spent });
    return best.elegant ? t('Schon früher verdient.') : t('{n} Papier gebraucht, {par} reichen.', { n: run.spent, par });
  };

  return {
    win(w: {
      level: Level; run: { lives: number; spent: number }; best: Seals; fresh: string[]; gold: number;
      pool: UpgradeCard[]; skip: string; onCard: (card: UpgradeCard | null) => void; nextLabel: string; onNext: () => void;
    }) {
      next = w.onNext;
      const { card, part } = show('win-card', solved(w.level), `
        <ul class="won-seals">${SEAL_KINDS.map((k) => {
          const on = hasSeal(w.best, k);
          return `<li class="${on ? '' : 'missing'}${w.fresh.includes(k) ? ' fresh' : ''}">${sealMark(k, on)}<div><strong>${t(SEAL_NAMES[k])}</strong><small>${sealNote(k, w.level, w.run, w.best)}</small></div></li>`;
        }).join('')}</ul>
        <p class="won-gold">${w.fresh.length ? t('+{n} Gold', { n: w.gold }) : t('+{n} Gold, alle Siegel hattest du schon', { n: w.gold })}</p>
        <div class="won-cards" hidden><p class="end-sub">${t('Nimm eine Karte mit. Sie bleibt dir für alle Blätter.')}</p><div class="deal-host"></div></div>
        <p class="end-taken" role="status"></p>
        <div class="end-actions">${button('next', w.nextLabel, true)}${button('again', t('Nochmal'))}${button('map', t('Faltbuch'))}${button('shop', t('Laden'))}</div>`);
      if (!w.pool.length) return;
      const [cards, actions] = [part('.won-cards'), part('.end-actions')];
      cards.hidden = false;
      actions.hidden = true;
      dealCards(part('.deal-host'), w.pool, w.skip, (c) => {
        cards.hidden = true;
        actions.hidden = false;
        part('.end-taken').textContent = c ? `${t(c.name)}: ${t(c.desc)}.` : '';
        w.onCard(c);
        need(card.querySelector<HTMLElement>('[data-end="next"]'), 'next').focus();
      });
    },

    /** A level from a file: no seals, gold or cards, only how it went. `mapLabel`: where "map" leads, the list or the editor. */
    customWin({ level, run, mapLabel }: { level: Level; run: { lives: number; spent: number }; mapLabel: string }) {
      show('win-card', solved(level), `
        <p class="end-sub">${t('{n} von {max} Leben übrig, {paper} Papier gebraucht.', { n: run.lives, max: level.lives, paper: run.spent })}</p>
        <div class="end-actions">${button('map', mapLabel, true)}${button('again', t('Nochmal'))}</div>`);
    },

    /** `opened`: the creases the last boss broke open in this try, each with its bend. `mapLabel`: where "map" leads. */
    lose({ leaks, opened, hasHint, mapLabel }: { leaks: Leak[]; opened: string[]; hasHint: boolean; mapLabel: string }) {
      show('lose-card', t('Der Lotus ist zu'), `
        <p class="end-leaks">${t('Durchgekommen: {what}.', { what: leakLine(leaks) })}${opened.length ? ` ${t('Aufgebrochen hat er: {what}.', { what: opened.join('; ') })} ${t('Was er aufbrach, lag ihm dort am nächsten, und keine zweite Wand kreuzte es.')}` : ''}</p>
        <p class="end-hint" role="status"></p>
        <div class="end-actions"><button type="button" class="btn-indigo" data-end="again">${t('Nochmal')} <kbd>R</kbd></button>${hasHint ? button('hint', t('Hinweis zeigen')) : ''}${button('map', mapLabel)}</div>`);
    },

    /** The end of a free-play run. */
    runOver({ won, waves, gold, leaks }: { won: boolean; waves: number; gold: number; leaks: Leak[] }) {
      show('lose-card', won ? t('Das Blatt hat gehalten') : t('Der Lotus ist zu'), `
        <p class="end-leaks">${won ? t('Alle {n} Wellen überstanden.', { n: waves }) : `${t('Überstandene Wellen: {n}.', { n: waves })} ${t('Durchgekommen: {what}.', { what: leakLine(leaks) })}`}</p>
        <p class="won-gold">${gold ? t('+{n} Gold', { n: gold }) : ''}</p>
        <div class="end-actions"><button type="button" class="btn-indigo" data-end="again">${t('Nochmal')} <kbd>R</kbd></button>${button('map', t('Faltbuch'))}${button('shop', t('Laden'))}</div>`);
    },

    /** Between two waves of free play. */
    deal(wave: number, pool: UpgradeCard[], onCard: (card: UpgradeCard | null) => void) {
      const { part } = show('win-card', t('Welle {n} geschafft', { n: wave }), `<p class="end-sub">${t('Eine Karte für diesen Lauf.')}</p><div class="deal-host"></div>`);
      dealCards(part('.deal-host'), pool, t('Ohne Karte weiter'), (card) => {
        closeLayer(overlay);
        onCard(card);
      });
    },
  };
}
