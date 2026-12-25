// German is the source language: every text in the code stays German and is its own key.
// English comes from the dictionaries in src/i18n/; a missing entry falls back to German.
import { readStored } from './storage.ts';
import { EN_UI } from './i18n/en-ui.ts';
import { EN_GAME } from './i18n/en-game.ts';
import { EN_DATA } from './i18n/en-data.ts';

export type Lang = 'de' | 'en';
export const LANG: Lang = readStored('crease_lang') === 'en' ? 'en' : 'de';

const EN: Record<string, string> = { ...EN_DATA, ...EN_UI, ...EN_GAME };
const missing = new Set<string>(); // texts without an English entry, for spotting gaps (window.__i18nMissing)

/** Translate a German text. `{name}` placeholders are filled from vars in both languages. */
export function t(de: string, vars?: Record<string, string | number>): string {
  let s = de;
  if (LANG === 'en') {
    // Level files carry free text: a name like "constructor" must not find Object.prototype.
    const en = Object.hasOwn(EN, de) ? EN[de] : undefined;
    if (en === undefined) missing.add(de);
    else s = en;
  }
  // A number and its per cent sign stay on one line.
  s = s.replaceAll(' %', '\u00a0%');
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

/** Translate the static markup of index.html in place (exact matches of trimmed text and attributes). */
export function translateDom(root: ParentNode = document.body): void {
  if (LANG !== 'en') return;
  document.documentElement.lang = 'en';
  document.title = t(document.title);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? '';
    const text = raw.trim();
    if (text && /[A-Za-zÄÖÜäöüß]/.test(text)) n.nodeValue = raw.replace(text, t(text));
  }
  for (const el of root.querySelectorAll<HTMLElement>(ATTRS.map((a) => `[${a}]`).join(','))) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) el.setAttribute(a, t(v));
    }
  }
}

if (typeof window !== 'undefined') window.__i18nMissing = missing;
