// The one spring everything made of paper moves on.
export interface Spring { x: number; v: number }

export const spring = (x = 0): Spring => ({ x, v: 0 });
/** Damping that overshoots by 4 %. */
export const PAPER = 0.716;

/** Pulls `s` towards `goal`. `stiff` is its speed in radians a second. Short steps of its own make it the same at every frame rate. */
export function pull(s: Spring, goal: number, stiff: number, damping: number, dt: number) {
  const steps = Math.ceil(dt / 0.008);
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += (stiff * stiff * (goal - s.x) - 2 * damping * stiff * s.v) * h;
    s.x += s.v * h;
  }
}

export const atRest = (s: Spring, goal: number) => Math.abs(s.x - goal) < 5e-4 && Math.abs(s.v) < 0.01;
