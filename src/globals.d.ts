// Hooks the dev tools and the puzzle generator (scripts/generate_puzzles.ts) hang on window.
interface Window {
  __skipMenu?: boolean;
  __searchStarted?: boolean;
  __loadError?: string;
  __vt?: number;
  __q?: FrameRequestCallback[];
  __seed?: number;
  __t?: any;
  __i18nMissing?: Set<string>;
  __sfxLog?: { t: number; from: string; name: string; played: boolean }[];
  __board?: (x: number, z: number, y?: number) => [number, number];
  __sim?: () => import('./sim/sim.ts').Sim;
  __level?: (id: string) => void;
}
