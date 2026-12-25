// Types shared by the generator driver (generate_puzzles.ts) and the browser worker page (generate_puzzles.client.ts).
// Everything here is plain JSON so it can cross the HTTP channel between them.

export type Wave = { count: number; hp: number; speed: number; interval: number; boss: boolean };

/** A level as JSON; the worker page turns it into a Level (Vector2, Set) and injects it into LEVELS. */
export type Spec = {
  id: string;
  startGold: number;
  lives: number;
  folds: string[]; // allow.folds, e.g. 'wall x=-2'
  kirigami: string[]; // allow.kirigami, 'col,row'
  road: [number, number][]; // the level's one road, world x/z
  roadTiles: string[]; // 'col,row'
  starters: { col: number; row: number; type: string }[];
  wave: Wave;
};

// A purchase or fold toggle made mid-wave, `at` game seconds after the wave starts. `buy` is a move label.
export type Step = { at: number; buy?: string; toggle?: boolean; remove?: boolean };

/** Env 'ZERO' = no bonuses; any other value is an ink colour and means MAX (all cards, mastery 5, owned items, +25 paper). */
export type Job = { spec: Spec; env: string; before: string[]; policy: string; timeline: Step[]; hz: number; speed: number; seed: number };

export type Result = { used: string[]; won: boolean; lives: number; timedOut: boolean; damage: number; refused: boolean };

export type Info = { fold: Record<string, number>; kiri: number };

export type ToClient = { id: number; job: Job | 'info' } | { quit: true };
export type FromClient = { id: number; result?: Result; info?: Info; error?: string };
