// The end of the campaign. Every crease the player learned appears once more on one sheet, then the sheet folds up and a crane stands there.
// It reads the campaign from levels.ts, so it always belongs to the real last level.
import { byId } from '../dom.ts';
import { t } from '../i18n.ts';
import { CAMPAIGN } from '../levels.ts';
import type { Progress } from '../progress.ts';
import { creaseEnds } from '../view/foldPicture.ts';
import { levelLabel } from './campaignMap.ts';
import { openLayer } from './layers.ts';
import { SEAL_KINDS, hasSeal, sealMark } from './seals.ts';

const EACH = 0.62; // seconds per crease

export function createEnding({ onFreePlay, onMap, onEsc }: { onFreePlay: () => void; onMap: () => void; onEsc: () => void }) {
  const overlay = byId('ending-overlay');
  const finish = () => overlay.firstElementChild?.classList.add('done');
  overlay.addEventListener('click', (e) => {
    const go = (e.target as Element).closest<HTMLElement>('[data-ending]')?.dataset.ending;
    if (go === 'free') onFreePlay();
    else if (go === 'map') onMap();
    else finish();
  });
  overlay.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') finish(); });

  return {
    /** `crane` is a picture of the game's own crane on white. */
    open(progress: Progress, crane: string) {
      const creases = CAMPAIGN.filter((l) => l.allow?.folds).map((l, i) => {
        const { a, b } = creaseEnds(l.allow!.folds![0]);
        return `<path pathLength="1" style="--i:${i}" d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
      }).join('');
      const sheet = `<svg viewBox="-8 -8 16 16" aria-hidden="true">${creases}</svg>`;
      const won = CAMPAIGN.reduce((n, l) => n + SEAL_KINDS.filter((k) => hasSeal(progress[l.id], k)).length, 0);
      overlay.innerHTML = `
        <div class="ending" role="dialog" aria-modal="true" aria-labelledby="ending-title" tabindex="-1" style="--fold-at:${CAMPAIGN.length * EACH + 0.9}s; --each:${EACH}s">
          <div class="ending-stage">
            <div class="ending-sheet" aria-hidden="true">
              <div class="ending-core">${sheet}</div>
              ${[0, 1, 2, 3].map((i) => `<div class="ending-flap" style="--n:${i}"><div class="front">${sheet}</div><div class="rear"></div></div>`).join('')}
            </div>
            <img class="ending-crane" src="${crane}" alt="" />
            <div class="ending-names" aria-hidden="true">${CAMPAIGN.map((l, i) => `<span style="--i:${i}">${levelLabel(l)}</span>`).join('')}</div>
          </div>
          <div class="ending-words">
            <h2 id="ending-title">${t('Ein Blatt vergisst keine Falte.')}</h2>
            <p>${t('Aus deinen ist ein Kranich geworden.')}</p>
            <p class="ending-seals">${sealMark('solved', true)} ${t('{n} von {max} Siegeln', { n: won, max: CAMPAIGN.length * SEAL_KINDS.length })}</p>
            <div class="end-actions">
              <button type="button" class="btn-indigo" data-ending="free">${t('Freies Spiel')}</button>
              <button type="button" class="paper-link" data-ending="map">${t('Faltbuch')}</button>
            </div>
          </div>
        </div>`;
      openLayer(overlay, onEsc);
      (overlay.firstElementChild as HTMLElement).focus({ preventScroll: true });
    },
  };
}
