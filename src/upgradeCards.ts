// The upgrade cards: one after every newly solved level, kept until "new game", and one after every wave of free play, kept for that run.
// Every number the sim uses is in `values`; a card changes nothing that is not written there.
// A card of the campaign never adds damage, range, rate or slowness: the levels are won by a hair, so any of those wins a wrong plan (proof point 9).
// The fold cards pay paper for kills that folded paper had a part in, and paper buys folds. Everything that hits harder is `freePlay`.
import type { InkColor } from './inkBrushVariants.ts';
import { readStored, writeStored } from './storage.ts';

const BASE = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');

export const CARD_TAGS = {
  tinte: 'TINTE',
  gold: 'GOLD-SIEGEL',
  falz: 'FALZ',
};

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
  /** Only free play deals it, and only there it counts: it needs free tiles, pays paper for nothing, or makes towers and ink stronger, which would decide a puzzle. */
  freePlay?: boolean;
}

export const UPGRADE_CARDS: UpgradeCard[] = [
  // ── FALZ-MODIFIER (Indigo) ─────────────────────────────────────────────────
  {
    id: 'falz-scharfe-kante',
    category: 'falz',
    name: 'Scharfe Kante',
    desc: 'Käfer, die ein Turm auf einer Wand oder einem Sockel erlegt, lassen 50 % mehr Papier fallen',
    icon: `${BASE}ui/cards/icons/icon_falz_wall90.png`,
    values: { wallPaper: 0.5 },
  },
  {
    id: 'falz-feder-knick',
    category: 'falz',
    name: 'Feder-Knick',
    desc: 'Wer auf einem Grat stirbt, lässt 50 % mehr Papier fallen',
    icon: `${BASE}ui/cards/icons/icon_falz_pleat.png`,
    values: { ridgePaper: 0.5 },
  },
  {
    id: 'falz-goldweg',
    category: 'falz',
    name: 'Goldweg',
    desc: 'Wer auf einer goldenen Straße stirbt, lässt 50 % mehr Papier fallen',
    icon: `${BASE}ui/cards/icons/icon_falz_flip180.png`,
    values: { goldRoadPaper: 0.5 },
  },
  {
    id: 'falz-fallhoehe',
    category: 'falz',
    name: 'Fallhöhe',
    desc: 'Wer einmal von einer Wand gestürzt ist, lässt doppelt so viel Papier fallen',
    icon: `${BASE}ui/cards/icons/icon_falz_wall90.png`,
    values: { fallPaper: 1 },
  },
  {
    id: 'falz-papierschnitt',
    category: 'falz',
    name: 'Papierschnitt',
    desc: 'Wer genau auf einer Falzlinie stirbt, lässt doppelt so viel Papier fallen',
    icon: `${BASE}ui/cards/icons/icon_falz_kirigami.png`,
    values: { creasePaper: 1 },
  },

  // ── TINTEN-MODIFIER (Zinnober · wechseln die Pinsel-Farbe) ─────────────────
  {
    id: 'tinte-zinnober',
    category: 'tinte',
    inkColor: 'red',
    name: 'Zinnober-Siegel',
    desc: 'Treffer kleben: 35 % langsamer, und der Klecks wird größer',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'none',
    values: {
      inkSlowFactor: 0.65,
      inkSplashMult: 1.25,
    },
    freePlay: true,
  },
  {
    id: 'tinte-glut',
    category: 'tinte',
    inkColor: 'ember',
    name: 'Glut-Tusche',
    desc: 'Treffer brennen 3 Sekunden nach',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(16deg) saturate(1.35) brightness(1.04)',
    values: {
      burnDps: 9,
      burnDuration: 3.0,
    },
    freePlay: true,
  },
  {
    id: 'tinte-tuerkis',
    category: 'tinte',
    inkColor: 'turquoise',
    name: 'Türkis-Lasur',
    desc: 'Ein Treffer springt auf den nächsten Käfer über',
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
    desc: 'Pfützen bleiben 4 Sekunden länger nass und bremsen stärker',
    icon: `${BASE}ui/cards/icons/icon_tinte_seal.png`,
    iconFilter: 'hue-rotate(215deg) saturate(0.95) brightness(0.92)',
    values: {
      puddleDuration: 4.0,
      puddleSlowFactor: 0.45,
    },
    freePlay: true,
  },
  {
    id: 'tinte-gold',
    category: 'tinte',
    inkColor: 'gold',
    name: 'Gold-Tusche',
    desc: 'Wen die Tinte trifft, der lässt 20 % mehr Papier fallen',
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
    desc: 'Zwei freie Felder werden golden: Türme darauf treffen 50 % härter',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      goldTilesCount: 2,
    },
    freePlay: true,
  },
  {
    id: 'gold-fokus-meister',
    category: 'gold',
    name: 'Fokus-Meister',
    desc: 'Türme treffen nach vorn 45 % härter statt 35 %, und in einem breiteren Winkel',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      frontFocusAngleBonusDeg: 10,
      frontFocusDmgMult: 1.45,
    },
    freePlay: true,
  },
  {
    id: 'gold-meister-falter',
    category: 'gold',
    name: 'Meister-Falter',
    desc: 'Türme, die nebeneinander stehen, schießen 20 % schneller',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: {
      adjacentFireRateMult: 1.2,
    },
    freePlay: true,
  },

  {
    id: 'falz-karton',
    category: 'falz',
    name: 'Schwerer Karton',
    desc: 'Der Stempel einer Klappe macht 65 statt 30 Schaden und betäubt fast doppelt so lang',
    icon: `${BASE}ui/cards/icons/icon_falz_flip180.png`,
    values: { stampDamage: 65, stampStun: 1.6 },
    freePlay: true,
  },
  {
    id: 'falz-salve',
    category: 'falz',
    name: 'Snap-Salve',
    desc: 'Legst du in einer Welle eine Falz um, schießen alle Türme sofort',
    icon: `${BASE}ui/cards/icons/icon_falz_pleat.png`,
    values: {  },
    freePlay: true,
  },
  {
    id: 'gold-laschen',
    category: 'gold',
    name: 'Blatt entfalten',
    desc: 'Am Rand klappen zwei neue Streifen auf, aus Pergament oder Goldfolie',
    icon: `${BASE}ui/cards/icons/icon_falz_kirigami.png`,
    values: { tabs: 2 },
    freePlay: true,
  },
  {
    id: 'gold-werkstatt',
    category: 'gold',
    name: 'Falt-Werkstatt',
    desc: 'Sofort 75 Papier, und jeder Käfer bringt ein Viertel mehr',
    icon: `${BASE}ui/cards/icons/icon_gold_crane.png`,
    values: { paper: 75, rewardMult: 1.25 },
    freePlay: true,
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
      // The old mirror card never did anything in the game; whoever took it gets the card in its place.
      for (const id of data.ids.map((x: unknown) => (x === 'falz-origami-spiegel' ? 'falz-goldweg' : x))) if (UPGRADE_CARDS.some((c) => c.id === id)) activeUpgradeIds.add(id);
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

export function applyUpgradeCard(card: UpgradeCard): void {
  activeUpgradeIds.add(card.id);
  if (card.inkColor) {
    activeInkColor = card.inkColor;
  }
  saveUpgrades();
}

export function hasUpgrade(id: string): boolean {
  return activeUpgradeIds.has(id);
}

export function getActiveInkColor() {
  return activeInkColor;
}

/** What may be dealt now. An ink card before the first brush, or the gold road before the first one, would be a promise for later: those wait. */
export const cardPool = (inHand: (id: string) => boolean, where: { freePlay: boolean; ink: boolean; goldRoad: boolean }) =>
  UPGRADE_CARDS.filter((c) => !inHand(c.id) && (where.freePlay || !c.freePlay) && (where.ink || c.category !== 'tinte') && (where.goldRoad || c.id !== 'falz-goldweg'));

/** Up to `n` cards of the pool, one of each kind first. */
export function drawCards(pool: UpgradeCard[], n = 3): UpgradeCard[] {
  const mixed = pool.map((c) => [Math.random(), c] as const).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  const firsts = mixed.filter((c, i) => mixed.findIndex((o) => o.category === c.category) === i);
  return [...firsts, ...mixed.filter((c) => !firsts.includes(c))].slice(0, n);
}
