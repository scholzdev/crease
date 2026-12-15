// Hooks the dev tools and the puzzle search (scripts/search_puzzles.ts) hang on window.
interface Window {
  webkitAudioContext?: typeof AudioContext;
  __skipMenu?: boolean;
  __searchStarted?: boolean;
  __loadError?: string;
  __vt?: number;
  __q?: FrameRequestCallback[];
  __seed?: number;
  __t?: any;
  __i18nMissing?: Set<string>;
}
