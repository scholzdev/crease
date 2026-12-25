// The paper shop: gold from the seals of the campaign and the waves of free play buys things once and for good.
import { readStored, writeStored, readStoredList } from './storage.ts';
import { byId } from './dom.ts';
import { t } from './i18n.ts';
import { closeLayer, openLayer } from './ui/layers.ts';

export type ShopItem = {
  id: string;
  shelf: 'everywhere' | 'free' | 'paper';
  name: string;
  desc: string;
  price: number;
  texture?: string;
};
export type ShopOptions = {
  onBuy: (item: ShopItem) => void;
  onEquip: (item: ShopItem) => void;
  onClose: () => void;
};

// A level pays up to 24 gold, so a thing costs one to three levels.
export const SHOP_ITEMS: ShopItem[] = [
  { id: 'soft-fiber', shelf: 'everywhere', name: 'Weiche Faser', desc: 'Jede weitere Falz kostet 15 % mehr als die erste, nicht 25 %.', price: 40 },
  { id: 'practiced-hand', shelf: 'everywhere', name: 'Geübte Hand', desc: 'Eine Falz ruht nach dem Umlegen 0,8 statt 1,1 Sekunden, eine Klappe 2,8 statt 3,8.', price: 45 },
  { id: 'thick-paper', shelf: 'free', name: 'Dickeres Papier', desc: 'Du beginnst mit 15 Papier mehr.', price: 30 },
  { id: 'tough-paper', shelf: 'free', name: 'Zähes Papier', desc: 'Eine Falz hält vier Knicke, bevor sie reißt, statt drei.', price: 35 },
  { id: 'clean-unfold', shelf: 'free', name: 'Sauberes Auffalten', desc: 'Auffalten gibt 90 % des Papiers zurück statt 75 %.', price: 45 },
  { id: 'big-sheet', shelf: 'free', name: 'Größeres Blatt', desc: 'Platz für sechs eigene Falzen statt fünf.', price: 50 },
  { id: 'paper-washi', shelf: 'paper', name: 'Washi Creme', desc: 'Das Blatt, mit dem du angefangen hast.', texture: 'washi_cream.jpg', price: 0 },
  { id: 'paper-kraft', shelf: 'paper', name: 'Kraftpapier', desc: 'Braun, mit grober Faser.', texture: 'paper_kraft.jpg', price: 25 },
  { id: 'paper-kuro', shelf: 'paper', name: 'Kuro-Washi', desc: 'Schwarz, mit hellen Fasern.', texture: 'paper_kuro_washi.jpg', price: 50 },
];
/** No longer sold, with what they cost; an old save gets its gold back. */
const RETIRED: Record<string, number> = { 'fourth-relic': 60 };

const TEXTURE_BASE = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}textures/`;

export const SHELVES: [ShopItem['shelf'], string][] = [
  ['everywhere', 'Für jedes Blatt'],
  ['free', 'Für das freie Spiel'],
  ['paper', 'Anderes Papier, nur fürs Auge'],
];

// Stored as `crease_seals` since before seals were the marks of a level.
let gold = Math.max(0, Math.floor(Number(readStored('crease_seals')) || 0));
const owned = new Set(readStoredList('crease_owned'));
for (const [id, price] of Object.entries(RETIRED)) {
  if (!owned.delete(id)) continue;
  addGold(price);
  writeStored('crease_owned', JSON.stringify([...owned]));
}

export const getGold = () => gold;
export const owns = (id: string) => owned.has(id) || SHOP_ITEMS.find((i) => i.id === id)?.price === 0;
export const boughtCount = () => owned.size;

// The board skin in use (an item of the 'paper' shelf); falls back to washi if the saved one is not owned.
export function activePaper(): ShopItem {
  const id = readStored('crease_paper');
  return SHOP_ITEMS.find((i) => i.id === id && i.shelf === 'paper' && owns(i.id)) ?? SHOP_ITEMS.find((i) => i.id === 'paper-washi')!;
}

export function addGold(n: number) {
  gold += n;
  writeStored('crease_seals', String(gold));
}

function buy(item: ShopItem) {
  if (owns(item.id) || gold < item.price) return false;
  addGold(-item.price);
  owned.add(item.id);
  writeStored('crease_owned', JSON.stringify([...owned]));
  return true;
}

/** Test hook (puzzle search): replaces the owned items, in memory only. */
export function setOwnedForTest(ids: string[]) {
  owned.clear();
  ids.forEach((id) => owned.add(id));
}

export function resetShop() {
  gold = 0;
  owned.clear();
  writeStored('crease_seals', '0');
  writeStored('crease_owned', '[]');
  writeStored('crease_paper', '');
}

export function createShop({ onBuy, onEquip, onClose }: ShopOptions) {
  const overlay = byId('shop-overlay');

  function renderItem(item: ShopItem) {
    const swatch = item.texture ? `<i class="shop-swatch" style="background-image:url(${TEXTURE_BASE}${item.texture})"></i>` : '';
    const missing = item.price - gold;
    const foot = owns(item.id)
      ? item.shelf !== 'paper' ? `<span class="shop-owned">${t('Gehört dir')}</span>`
        : activePaper().id === item.id ? `<span class="shop-owned">${t('Liegt auf')}</span>`
        : `<button type="button" class="btn-indigo" data-equip="${item.id}">${t('Auflegen')}</button>`
      : `<b>${t('{n} Gold', { n: item.price })}</b>` + (missing > 0
        ? `<span class="shop-short">${t('{n} fehlen', { n: missing })}</span>`
        : `<button type="button" class="btn-indigo" data-buy="${item.id}">${t('Kaufen')}</button>`);
    return `<li class="shop-item">${swatch}<strong>${t(item.name)}</strong><p>${t(item.desc)}</p><div class="shop-foot">${foot}</div></li>`;
  }

  function render() {
    overlay.innerHTML = `<div class="end-card shop-card" role="dialog" aria-modal="true" aria-labelledby="shop-title" tabindex="-1">
        <header class="shop-head">
          <button type="button" class="paper-link" data-shop="back">${t('← Zurück')}</button>
          <h2 id="shop-title">${t('Laden')}</h2>
          <span class="gold-purse" role="status">${t('{n} Gold', { n: gold })}</span>
        </header>
        <p class="end-sub">${t('Jedes neue Siegel bringt 8 Gold, jede Welle im freien Spiel 3.')}</p>
        ${SHELVES.map(([shelf, title]) => `<h3>${t(title)}</h3><ul class="shop-grid">${SHOP_ITEMS.filter((i) => i.shelf === shelf).map(renderItem).join('')}</ul>`).join('')}
      </div>`;
    (overlay.firstElementChild as HTMLElement).focus({ preventScroll: true });
  }

  function close() {
    closeLayer(overlay);
    onClose();
  }

  overlay.addEventListener('click', (e) => {
    const { equip, buy: buyId, shop } = (e.target as Element).closest<HTMLElement>('[data-equip], [data-buy], [data-shop]')?.dataset ?? {};
    if (shop) return close();
    const item = SHOP_ITEMS.find((i) => i.id === (equip ?? buyId));
    if (!item) return;
    if (equip) {
      writeStored('crease_paper', equip);
      onEquip(item);
    } else if (buy(item)) onBuy(item);
    const { scrollTop } = overlay.firstElementChild!;
    render();
    overlay.firstElementChild!.scrollTop = scrollTop;
  });

  return {
    open() {
      openLayer(overlay, close);
      render();
    },
  };
}
