// Up to three upgrade cards on the table, one of them to take. The win screen and the waves of free play deal with it.
import { t } from '../i18n.ts';
import { CARD_TAGS, drawCards } from '../upgradeCards.ts';
import type { UpgradeCard } from '../upgradeCards.ts';

/** `done` gets null when the player leaves the cards where they are. */
export function dealCards(host: HTMLElement, pool: UpgradeCard[], skip: string, done: (card: UpgradeCard | null) => void) {
  const cards = drawCards(pool);
  const swapped = cards.map(() => false);
  const spare = () => pool.filter((c) => !cards.includes(c));

  function render() {
    host.innerHTML = `<div class="deal">${cards.map((c, i) => `
      <div class="rcard-slot">
        <button type="button" class="rcard rcard-${c.category}" data-card="${i}">
          <span class="rcard-tag">${t(CARD_TAGS[c.category])}</span>
          <img class="rcard-icon" src="${c.icon}" alt="" style="filter:${c.iconFilter || 'none'}" />
          <span class="rcard-body"><strong>${t(c.name)}</strong><small>${t(c.desc)}</small></span>
        </button>
        ${swapped[i] || !spare().length ? '' : `<button type="button" class="paper-link" data-reroll="${i}">${t('Andere Karte')}</button>`}
      </div>`).join('')}</div>
      <button type="button" class="paper-link" data-skip>${skip}</button>`;
  }
  render();

  host.onclick = (e) => {
    const el = e.target as Element;
    const reroll = el.closest<HTMLElement>('[data-reroll]')?.dataset.reroll;
    const taken = el.closest<HTMLElement>('[data-card]')?.dataset.card;
    if (reroll) {
      const i = Number(reroll);
      [cards[i]] = drawCards(spare(), 1);
      swapped[i] = true;
      render();
      host.querySelector<HTMLElement>(`[data-card="${i}"]`)?.focus();
    } else if (taken || el.closest('[data-skip]')) {
      host.onclick = null;
      done(taken ? cards[Number(taken)] : null);
    }
  };
}
