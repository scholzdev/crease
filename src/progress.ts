// What the player has reached in the campaign. Pure, so npm test can check the rules and the migration of old saves.
import { CAMPAIGN, SHEETS } from './levels.ts';
import type { Level } from './levels.ts';

/** The two seals on top of "solved"; a level that has an entry is solved. */
export interface Seals {
  whole: boolean;
  elegant: boolean;
}
export type Progress = Record<string, Seals>;

const FREE_PLAY_AFTER = 2; // sheets
export const GOLD_PER_SEAL = 8;
const GOLD_FOR_REPLAY = 2;

export const sealsOf = (level: Level, run: { lives: number; spent: number }): Seals => ({
  whole: run.lives >= level.lives,
  elegant: run.spent <= (level.par ?? 0),
});

/** Adds a won run to the level's best and says what it pays: only seals the player did not have count in full. */
export function recordWin(progress: Progress, level: Level, seals: Seals): { fresh: string[]; gold: number } {
  const best = progress[level.id];
  const fresh = [...(best ? [] : ['solved']), ...(['whole', 'elegant'] as const).filter((k) => seals[k] && !best?.[k])];
  progress[level.id] = { whole: seals.whole || !!best?.whole, elegant: seals.elegant || !!best?.elegant };
  return { fresh, gold: fresh.length * GOLD_PER_SEAL || GOLD_FOR_REPLAY };
}

/** The level "continue" leads to; null once the campaign is finished. */
export const nextLevel = (progress: Progress) => CAMPAIGN.find((l) => !progress[l.id]) ?? null;
/** Where "next" leads after a win of `level`: to the first unsolved level, else to the one after it. Null after the last level of a finished campaign: there the ending plays. */
export const levelAfter = (progress: Progress, level: Level) => nextLevel(progress) ?? CAMPAIGN[CAMPAIGN.indexOf(level) + 1] ?? null;
/** Old saves can have gaps, so a solved level stays open wherever it lies. */
export const isOpen = (progress: Progress, level: Level) => !!progress[level.id] || level === nextLevel(progress);
export const isFreePlayOpen = (progress: Progress) => SHEETS.slice(0, FREE_PLAY_AFTER).every((s) => s.levels.every((id) => progress[id]));

/** `stored` is the current save. Without one, `oldSolved` is the id list of the version with puzzle-1 to puzzle-8. */
export function readProgress(stored: string | null, oldSolved: string[]): Progress {
  const progress: Progress = {};
  if (stored) {
    let saved: Record<string, Partial<Seals> | null> = {};
    try {
      saved = JSON.parse(stored) ?? {};
    } catch (_) {}
    for (const { id } of CAMPAIGN) if (saved[id]) progress[id] = { whole: !!saved[id].whole, elegant: !!saved[id].elegant };
    return progress;
  }
  // None of the old puzzles is in the new campaign, but each was one step of the same way: whoever solved N of them has
  // solved the first N levels. Their other two seals stay to be earned. Levels that exist in both keep their own mark.
  const steps = new Set(oldSolved.filter((id) => /^puzzle-[1-8]$/.test(id))).size;
  const kept = oldSolved.map((id) => (id === 'rorschach-2' ? 'rorschach' : id));
  CAMPAIGN.forEach(({ id }, i) => {
    if (i < steps || kept.includes(id)) progress[id] = { whole: false, elegant: false };
  });
  return progress;
}
