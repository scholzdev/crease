// =============================================================================
// CREASE — Upgrade-Karten & Balancing-Konfiguration
// Alle Zahlenwerte für die 12 Level-Belohnungskarten an einem Ort anpassbar.
// =============================================================================

import type { InkColor } from './inkBrushVariants.ts';
import { readStored, writeStored } from './storage.ts';

const BASE = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');

export const UPGRADE_CONFIG = {
  /** Bonus-Papier beim Klick auf "Überspringen" (wird im nächsten Level gutgeschrieben) */
  skipPaperBonus: 25,
  /** Kostenlose Rerolls pro Karten-Slot (1 = jede Karte darf genau 1× gratis neu gewürfelt werden) */
  freeRerollsPerSlot: 1,
  /** Wahrscheinlichkeit, dass Slot 2 (Mitte) ein seltenes Gold-Siegel zeigt */
  goldSlotChance: 0.45,
  /** Popup-Hintergrundbild */
  popupBg: `${BASE}ui/cards/popup_panel_bg.jpg`,
};

export const CARD_FRAMES = {
  tinte: `${BASE}ui/cards/card_frame_tinte.jpg`,
  gold: `${BASE}ui/cards/card_frame_gold.jpg`,
  falz: `${BASE}ui/cards/card_frame_falz.jpg`,
};

export const CARD_TAGS = {
  tinte: 'TINTE',
  gold: 'GOLD-SIEGEL',
  falz: 'FALZ-MODIFIER',
};

/**
 * Alle 12 Upgrade-Karten.
 * Tipp fürs Balancing: Einfach die Zahlen in `values` und den Text in `desc` anpassen!
 */
export type CardCategory = 'falz' | 'tinte' | 'gold';

export interface UpgradeCard {
  id: string;
  category: CardCategory;
  name: string;
  desc: string;
  icon: string;
  values: Record<string, number>;
  inkColor?: InkColor;
  iconFilter?: string;
}

export const UPGRADE_CARDS: UpgradeCard[] = [
  // ── FALZ-MODIFIER (Indigo) ─────────────────────────────────────────────────
  {
    id: 'falz-scharfe-kante',
    category: 'falz',
    name: 'Scharfe Kante',
    desc: 'Türme auf 90°-Wänden erhalten +10% Reichweite',
    icon: `${BASE}ui/cards/icons/icon_falz_wall90.png`,
    values: {
      wallRangeMult: 1.1,
    },
  },
  {
    id: 'falz-feder-knick',
    category: 'falz',
    name: 'Feder-Knick',
    desc: 'Käfer auf Pleat-Feldern sind 25% langsamer',
    icon: `${BASE}ui/cards/icons/icon_falz_pleat.png`,
    values: {
      pleatSlowFactor: 0.75,
    },
  },
  {
    id: 'falz-origami-spiegel',
    category: 'falz',
    name: 'Origami-Spiegel',
    desc: 'Türme auf einer 180°-Klappe machen +40% DMG',
    icon: `${BASE}ui/cards/icons/icon_falz_flip180.png`,
    values: {
      flipDmgMult: 1.4,
    },
  },
  {
    id: 'falz-papierschnitt',
    category: 'falz',
    name: 'Papierschnitt',
    desc: 'Falzlinien verursachen Blutungsschaden an Käfern',
    icon: `${BASE}ui/cards/icons/icon_falz_kirigami.png`,
    values: {
      creaseBleedDps: 8,
      creaseBleedDuration: 3.0,
    },
  },

  // ── TINTEN-MODIFIER (Zinnober · wechseln die Pinsel-Farbe) ─────────────────
  {
    id: 'tinte-zinnober',
    category: 'tinte',
    inkColor: 'red',
    name: 'Zinnober-Siegel',
    desc: 'Klebt Käfer fest (−35% Tempo) · +25% Splash',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'none',
    values: {
      inkSlowFactor: 0.65,
      inkSplashMult: 1.25,
    },
  },
  {
    id: 'tinte-glut',
    category: 'tinte',
    inkColor: 'ember',
    name: 'Glut-Tusche',
    desc: 'Treffer entzünden Käfer (Brandschaden 3 Sek.)',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(16deg) saturate(1.35) brightness(1.04)',
    values: {
      burnDps: 9,
      burnDuration: 3.0,
    },
  },
  {
    id: 'tinte-tuerkis',
    category: 'tinte',
    inkColor: 'turquoise',
    name: 'Türkis-Lasur',
    desc: 'Tinten-Treffer springen 1× auf Nachbar-Käfer über',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(175deg) saturate(1.1)',
    values: {
      chainCount: 1,
      chainRange: 2.2,
      chainDmgMult: 0.65,
    },
  },
  {
    id: 'tinte-indigo',
    category: 'tinte',
    inkColor: 'indigo',
    name: 'Indigo-Flut',
    desc: 'Tintenpfützen halten 4 Sek. länger und bremsen stärker',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(215deg) saturate(0.95) brightness(0.92)',
    values: {
      puddleDuration: 4.0,
      puddleSlowFactor: 0.7,
    },
  },
  {
    id: 'tinte-gold',
    category: 'tinte',
    inkColor: 'gold',
    name: 'Gold-Tusche',
    desc: 'Getroffene Käfer droppen +20% mehr Papier',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(36deg) saturate(1.25) brightness(1.08)',
    values: {
      goldPaperBonus: 0.2,
    },
  },

  // ── GOLD-SIEGEL (Kinpaku-Gold · selten) ────────────────────────────────────
  {
    id: 'gold-kintsugi',
    category: 'gold',
    name: 'Kintsugi-Gold',
    desc: 'Prägt 2 Gold-Felder (+50% DMG für Türme darauf)',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      goldTilesCount: 2,
      goldTileDmgMult: 1.5,
    },
  },
  {
    id: 'gold-fokus-meister',
    category: 'gold',
    name: 'Fokus-Meister',
    desc: 'Front-Fokus +10° breiter & +45% statt +35% DMG',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      frontFocusAngleBonusDeg: 10,
      frontFocusDmgMult: 1.45,
    },
  },
  {
    id: 'gold-meister-falter',
    category: 'gold',
    name: 'Meister-Falter',
    desc: 'Benachbarte Türme schießen +20% schneller',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      adjacentFireRateMult: 1.2,
    },
  },
];

// ── Laufzeit-Status (aktive Upgrades im aktuellen Run) ──────────────────────
const STORE_KEY = 'crease_upgrades';
const activeUpgradeIds = new Set<string>();
let activeInkColor: InkColor = 'indigo';

function saveUpgrades() {
  writeStored(STORE_KEY, JSON.stringify({ ids: [...activeUpgradeIds], ink: activeInkColor }));
}

function loadUpgrades() {
  try {
    const data = JSON.parse(readStored(STORE_KEY) || '{}');
    if (Array.isArray(data.ids)) {
      for (const id of data.ids) if (UPGRADE_CARDS.some((c) => c.id === id)) activeUpgradeIds.add(id);
    }
    if (UPGRADE_CARDS.some((c) => c.inkColor === data.ink)) activeInkColor = data.ink;
  } catch (_) {}
}
loadUpgrades();

export function resetRunUpgrades() {
  activeUpgradeIds.clear();
  activeInkColor = 'indigo';
  saveUpgrades();
}

/** Test hook (puzzle search): sets the active cards and ink colour without touching localStorage. */
export function setUpgradesForTest(ids: string[], ink: InkColor): void {
  activeUpgradeIds.clear();
  ids.forEach((id) => activeUpgradeIds.add(id));
  activeInkColor = ink;
}

export function applyUpgradeCard(card: UpgradeCard | null | undefined): void {
  if (!card) return;
  activeUpgradeIds.add(card.id);
  if (card.inkColor) {
    activeInkColor = card.inkColor;
  }
  saveUpgrades();
}

export function hasUpgrade(id: string): boolean {
  return activeUpgradeIds.has(id);
}

export function getActiveUpgradeIds() {
  return Array.from(activeUpgradeIds);
}

export function getActiveInkColor() {
  return activeInkColor;
}

export function getUpgradeCard(id: string): UpgradeCard | null {
  return UPGRADE_CARDS.find((c) => c.id === id) || null;
}

export function getUpgradeValue<T>(id: string, key: string, fallback: T): number | T {
  if (!activeUpgradeIds.has(id)) return fallback;
  const card = getUpgradeCard(id);
  return card?.values?.[key] ?? fallback;
}

function pickRandom<T>(pool: T[]): T | null {
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Zieht 3 verschiedene Karten für das Level-Abschluss-Popup:
 * Slot 0: bevorzugt Tinte, Slot 1: bevorzugt Gold-Siegel (oder Fallback), Slot 2: bevorzugt Falz.
 */
export function drawUpgradeDraft(): UpgradeCard[] {
  const unowned = UPGRADE_CARDS.filter((c) => !activeUpgradeIds.has(c.id));
  const source = unowned.length >= 3 ? unowned : UPGRADE_CARDS;
  const chosen: UpgradeCard[] = [];
  const take = (predicate: (c: UpgradeCard) => boolean) => {
    const pool = source.filter((c) => !chosen.includes(c) && predicate(c));
    const pick = pickRandom(pool) || pickRandom(source.filter((c) => !chosen.includes(c)));
    if (pick) chosen.push(pick);
  };

  take((c) => c.category === 'tinte');
  if (Math.random() < UPGRADE_CONFIG.goldSlotChance) {
    take((c) => c.category === 'gold');
  } else {
    take((c) => c.category !== 'tinte');
  }
  take((c) => c.category === 'falz');

  while (chosen.length < 3) {
    const rest = UPGRADE_CARDS.filter((c) => !chosen.includes(c));
    const pick = pickRandom(rest);
    if (!pick) break;
    chosen.push(pick);
  }
  return chosen;
}

/**
 * Würfelt genau einen Karten-Slot neu (schließt die aktuell sichtbaren 3 Karten aus).
 */
export function rerollUpgradeSlot(currentCards: UpgradeCard[], slotIndex: number) {
  const excludedIds = new Set(currentCards.map((c) => c.id));
  const currentCat = currentCards[slotIndex]?.category;
  const unowned = UPGRADE_CARDS.filter((c) => !activeUpgradeIds.has(c.id) && !excludedIds.has(c.id));
  const fallback = UPGRADE_CARDS.filter((c) => !excludedIds.has(c.id));
  const pool = unowned.length ? unowned : fallback;
  const sameCat = pool.filter((c) => c.category === currentCat);
  return pickRandom(sameCat) || pickRandom(pool) || currentCards[slotIndex];
}
