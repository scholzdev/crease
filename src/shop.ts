import { readStored, writeStored, readStoredList } from './storage.ts';
import { INK_TYPES } from './gameDefs.ts';
import { byId, need } from './dom.ts';

export type ShopItem = {
  id: string;
  shelf: string;
  name: string;
  desc: string;
  price: number;
  color?: number;
  requires?: string | null;
  texture?: string;
};
export type ShopAction = { label: string; primary?: boolean; onClick: () => void };
export type ShopOpenOptions = { subtitle?: string; earned?: [string, number][]; buttons?: ShopAction[] };
export type ShopOptions = {
  isSolved: (id: string) => boolean;
  levelLabel: (id: string) => string;
  onBuy: (item: ShopItem) => void;
  onEquip: (item: ShopItem) => void;
  onClose: () => void;
};


// Origami-Laden: Siegel (persistent currency) buy permanent unlocks. Every item is bought once and kept.
// shelf 'ink': inks for the brush (needs the puzzle in `requires` solved first)
// shelf 'workshop': free-play-only bonuses; shelf 'folds': folding upgrades that apply everywhere.
const inkItem = (key: keyof typeof INK_TYPES, price: number): ShopItem => ({
  id: `ink-${key}`,
  shelf: 'ink',
  name: INK_TYPES[key].name,
  desc: INK_TYPES[key].desc,
  color: INK_TYPES[key].color,
  requires: INK_TYPES[key].unlock,
  price,
});

export const SHOP_ITEMS: ShopItem[] = [
  inkItem('red', 25),
  inkItem('turquoise', 40),
  inkItem('gold', 50),
  inkItem('ember', 60),
  { id: 'thick-paper', shelf: 'workshop', name: 'Dickeres Papier', desc: '+15 Start-Papier.', price: 30 },
  { id: 'clean-unfold', shelf: 'workshop', name: 'Sauberes Auffalten', desc: 'Auffalten erstattet 90 % statt 75 %.', price: 45 },
  { id: 'fourth-relic', shelf: 'workshop', name: 'Vierte Relikt-Karte', desc: 'Relikt-Wahl aus 4 statt 3 Karten.', price: 60 },
  { id: 'tough-paper', shelf: 'folds', name: 'Zähes Papier', desc: 'Eine Falz hält 4 statt 3 Knicke, bevor sie reißt.', price: 35 },
  { id: 'big-sheet', shelf: 'folds', name: 'Größeres Blatt', desc: '6 statt 5 eigene Falzlinien.', price: 50 },
  { id: 'soft-fiber', shelf: 'folds', name: 'Weiche Faser', desc: 'Jede weitere Falz kostet nur +15 % statt +25 %.', price: 40 },
  { id: 'paper-washi', shelf: 'paper', name: 'Washi Creme', desc: 'Das Standard-Blatt.', texture: 'washi_cream.jpg', price: 0 },
  { id: 'paper-kraft', shelf: 'paper', name: 'Kraftpapier', desc: 'Braun, grobe Faser.', texture: 'paper_kraft.jpg', price: 25 },
  { id: 'paper-kuro', shelf: 'paper', name: 'Kuro-Washi', desc: 'Schwarzes Washi mit hellen Fasern.', texture: 'paper_kuro_washi.jpg', price: 50 },
  { id: 'practiced-hand', shelf: 'folds', name: 'Geübte Hand', desc: 'Kürzere Wartezeit nach dem Umklappen: 0,8 s statt 1,1 s, Flip 2,4 s statt 3,2 s.', price: 45 },
];

const TEXTURE_BASE = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}textures/`;

const SHELVES: [string, string][] = [
  ['ink', 'Tinten für den Pinsel'],
  ['folds', 'Falten · gilt überall'],
  ['workshop', 'Werkstatt · gilt nur im freien Spiel'],
  ['paper', 'Papiersorten fürs Brett · nur Optik'],
];

let seals = Math.max(0, Math.floor(Number(readStored('crease_seals')) || 0));
const owned = new Set(readStoredList('crease_owned'));

export const getSeals = () => seals;
export const owns = (id: string) => owned.has(id) || SHOP_ITEMS.find((i) => i.id === id)?.price === 0;

// The board skin in use (an item of the 'paper' shelf); falls back to washi if the saved one is not owned.
export function activePaper(): ShopItem {
  const id = readStored('crease_paper');
  return SHOP_ITEMS.find((i) => i.id === id && i.shelf === 'paper' && owns(i.id)) ?? SHOP_ITEMS.find((i) => i.id === 'paper-washi')!;
}

export function addSeals(n: number) {
  seals += n;
  writeStored('crease_seals', String(seals));
}

function buy(item: ShopItem) {
  if (owns(item.id) || seals < item.price) return false;
  addSeals(-item.price);
  owned.add(item.id);
  writeStored('crease_owned', JSON.stringify([...owned]));
  return true;
}

export function resetShop() {
  seals = 0;
  owned.clear();
  writeStored('crease_seals', '0');
  writeStored('crease_owned', '[]');
  writeStored('crease_paper', '');
}

export function createShop({ isSolved, levelLabel, onBuy, onEquip, onClose }: ShopOptions) {
  const overlay = byId('shop-overlay');
  const card = need(overlay.querySelector<HTMLElement>('.shop-card'), '.shop-card missing from index.html');
  const subEl = byId('shop-sub');
  const sealsEl = byId('shop-seals');
  const earnedEl = byId('shop-earned');
  const breakdownEl = byId('shop-breakdown');
  const shelvesEl = byId('shop-shelves');
  const actionsEl = byId('shop-actions');
  let opened = false;
  let actions: ShopAction[] = [];

  const behind = () => ([...document.body.children] as HTMLElement[]).filter((el) => el !== overlay);

  function renderItem(item: ShopItem) {
    const swatch = item.texture
      ? `<i class="shop-swatch shop-swatch-paper" style="background-image:url(${TEXTURE_BASE}${item.texture})"></i>`
      : item.color != null ? `<i class="shop-swatch" style="background:#${item.color.toString(16).padStart(6, '0')}"></i>` : '';
    let foot;
    if (item.shelf === 'paper' && owns(item.id)) {
      foot = activePaper().id === item.id
        ? '<span class="shop-owned">✓ Aktiv</span>'
        : `<span class="shop-owned">Gekauft</span><button type="button" data-equip="${item.id}">Anlegen</button>`;
    } else if (owns(item.id)) foot = '<span class="shop-owned">✓ Gekauft</span>';
    else if (item.requires && !isSolved(item.requires)) foot = `<span class="shop-locked">🔒 ab ${levelLabel(item.requires)}</span>`;
    else foot = `<b>${item.price}</b><button type="button" data-buy="${item.id}" class="${seals < item.price ? 'short' : ''}">Kaufen</button>`;
    return `<div class="shop-item"><strong>${swatch}${item.name}</strong><small>${item.desc}</small><div class="shop-foot">${foot}</div></div>`;
  }

  function render() {
    sealsEl.textContent = `${seals} Siegel`;
    shelvesEl.innerHTML = SHELVES.map(([shelf, title]) => `
      <p class="shop-shelf">${title}</p>
      <div class="shop-grid">${SHOP_ITEMS.filter((i) => i.shelf === shelf).map(renderItem).join('')}</div>
    `).join('');
  }

  // earned: [[label, amount], ...] shown as the seal breakdown of the level just played (empty when opened from the menu).
  function open({ subtitle = '', earned = [], buttons = [] }: ShopOpenOptions = {}) {
    overlay.classList.remove('hidden');
    overlay.inert = false; // the main menu marks every other overlay inert, the shop included
    for (const el of behind()) el.inert = true;
    opened = true;
    subEl.textContent = subtitle;
    const total = earned.reduce((a, [, n]) => a + n, 0);
    earnedEl.textContent = total > 0 ? `+${total} in diesem Level` : '';
    breakdownEl.innerHTML = earned.map(([label, n]) => `<span>${label} +${n}</span>`).join('');
    actions = buttons;
    actionsEl.innerHTML = buttons
      .map((b, i) => `<button type="button" data-action="${i}" class="${b.primary ? 'btn-primary' : 'btn-ghost-text'}">${b.label}</button>`)
      .join('');
    render();
    card.focus({ preventScroll: true });
  }

  function close() {
    if (!opened) return;
    opened = false;
    overlay.classList.add('hidden');
    for (const el of behind()) el.inert = false;
    onClose();
  }

  overlay.addEventListener('click', (e) => {
    const equipId = (e.target as Element).closest<HTMLElement>('[data-equip]')?.dataset.equip;
    if (equipId) {
      writeStored('crease_paper', equipId);
      onEquip(activePaper());
      render();
      return;
    }
    const buyId = (e.target as Element).closest<HTMLElement>('[data-buy]')?.dataset.buy;
    if (buyId) {
      const item = SHOP_ITEMS.find((i) => i.id === buyId);
      if (item && buy(item)) onBuy(item);
      render();
      return;
    }
    const idx = (e.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (idx != null) {
      const action = actions[Number(idx)];
      close();
      action.onClick();
    }
  });

  return { open, close, isOpen: () => opened };
}
