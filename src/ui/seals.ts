// The three vermilion seals of a level, drawn. The same marks stand in the folding book and on the win screen.
import type { Seals } from '../progress.ts';

export type SealKind = 'solved' | 'whole' | 'elegant';
export const SEAL_KINDS: SealKind[] = ['solved', 'whole', 'elegant'];

const MARKS: Record<SealKind, string> = {
  // a raised fold, a lotus with all its petals, a single sheet
  solved: '<path d="M5 17 12 7l7 10M12 7v10"/>',
  whole: '<path d="M12 18c-5 0-8-3-8-6 3-.4 5 .6 6 2-.6-3 .4-6 2-8 1.6 2 2.6 5 2 8 1-1.4 3-2.4 6-2 0 3-3 6-8 6Z"/>',
  elegant: '<path d="M12 5 20 12l-8 7-8-7ZM4 12h16"/>',
};

export const sealMark = (kind: SealKind, on: boolean) =>
  `<svg class="seal${on ? ' on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="2.5"/>${MARKS[kind]}</svg>`;

export const hasSeal = (seals: Seals | undefined, kind: SealKind) => !!seals && (kind === 'solved' || seals[kind]);
export const sealRow = (seals: Seals | undefined) => `<span class="seals">${SEAL_KINDS.map((k) => sealMark(k, hasSeal(seals, k))).join('')}</span>`;
