// The sound set as physics sketches: paper is a hail of tiny crackles, wood and skin are a few damped modes, a koto is a
// plucked delay line, ink is bubbles. Pure number crunching, no WebAudio, so it renders ahead of time and in node alike.
import type { TowerKey } from '../gameDefs.ts';

export const RATE = 44100;

export type SfxName =
  | 'score' | 'foldWall' | 'foldPleat' | 'foldFlip' | 'foldOpen' | 'foldTear' | 'foldWorn' | 'foldReady'
  | 'stamp' | 'stampWet' | 'squash' | 'cut' | 'place' | 'takeDown' | 'upgrade' | 'rotate' | 'dormant' | 'newWay'
  | `shot-${TowerKey}` | 'hit' | 'burst' | 'splash' | 'inkDrip'
  | 'spawn' | 'spawnGlider' | 'bossArrive' | 'kill' | 'killBoss' | 'chew' | 'dive' | 'crash' | 'wallCrush' | 'wallHold' | 'lifeLost'
  | 'bossTell' | 'bossCut' | 'bossBreak' | 'bossMiss' | 'fall'
  | 'waveStart' | 'waveClear' | 'win' | 'lose' | 'tap' | 'denied' | 'card' | 'page' | 'seal'
  // later levels of docs/studio-pass.md
  | 'springBack' | 'strain' | 'frogCrouch' | 'frogLeap' | 'squelch' | 'crackTell';

type Shape = (x: number) => number;
const fade: Shape = (x) => (1 - x) ** 2;
const hump: Shape = (x) => Math.sin(Math.PI * x);
const swell: Shape = (x) => x * x * Math.min(1, (1 - x) * 12);

/** Overtones of a struck thing, as multiples of its lowest mode. */
const CARD = [1, 1.83, 2.94];
const WOOD = [1, 2.57, 4.3, 6.1];
const TUBE = [1, 2.9, 5.2];
const SKIN = [1, 1.59, 2.14, 2.65, 3.16];
const BLADE = [1, 1.47, 2.09, 2.56];

const SCALE = [0, 1, 5, 7, 10];
/** In-sen scale (D Eb G A C) degree to Hz; five degrees make an octave. */
const deg = (i: number) => 293.66 * 2 ** ((SCALE[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)) / 12);

function mulberry(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** All times in seconds, all levels relative: the finished clip is brought to the loudness its recipe names. */
function createClip(secs: number, rnd: () => number, variant: number) {
  const d = new Float32Array(Math.ceil(secs * RATE));
  const near = (x: number, by: number) => x * (1 + (rnd() * 2 - 1) * by);

  const clip = {
    d, rnd, variant, near,

    /** n crackles between two bands. Few strong ones, many faint ones, each a resonance knocked by a speck of noise. */
    crackle(at: number, dur: number, n: number, f0: number, f1: number, level: number, shape: Shape = fade, { spread = 0.6, ring = 0.7, even = false } = {}) {
      for (let k = 0; k < n; k++) {
        let x = rnd();
        if (even) x = Math.min(1, (k + rnd() * 0.7) / n);
        else for (let tries = 0; tries < 8 && rnd() > shape(x); tries++) x = rnd();
        const a = level * shape(x) * (even ? 0.35 + 0.65 * rnd() : 0.09 / (0.09 + rnd()));
        const f = Math.min(9000, f0 * (f1 / f0) ** x * 2 ** ((rnd() + rnd() + rnd() - 1.5) * 2 * spread));
        const r = Math.exp(-1 / (ring * (0.5 + 1.5 * rnd()) * 0.001 * RATE));
        const w = 2 * r * Math.cos((2 * Math.PI * f) / RATE);
        const start = Math.floor((at + x * dur) * RATE);
        const speck = 6 + Math.floor(rnd() * 14);
        const drive = 2 * a * (1 - r) ** 0.5;
        let y1 = 0, y2 = 0, x1 = 0, x2 = 0;
        for (let i = 0, end = Math.min(d.length - start, Math.ceil(-7 / Math.log(r)) + speck); i < end; i++) {
          const x0 = i < speck ? (rnd() * 2 - 1) * drive : 0;
          const y = w * y1 - r * r * y2 + x0 - x2; // x0 - x2 takes the rumble out of the click
          y2 = y1; y1 = y; x2 = x1; x1 = x0;
          d[start + i] += y;
        }
      }
    },

    /** Moving air: dark noise with a flutter, for anything broad that swings. */
    air(at: number, dur: number, f0: number, f1: number, level: number, shape: Shape = hump) {
      let low = 0, band = 0, soft = 0, flut = 1, aim = 1;
      const n = Math.floor(dur * RATE), start = Math.floor(at * RATE);
      for (let i = 0; i < n && start + i < d.length; i++) {
        const x = i / n, f = f0 * (f1 / f0) ** x;
        if (i % 1200 === 0) aim = 0.15 + rnd() * 1.2;
        flut += (aim - flut) * 0.003;
        const g = 2 * Math.sin((Math.PI * f) / RATE);
        low += g * band;
        band += g * (rnd() * 2 - 1 - low - 1.1 * band);
        soft += (band - soft) * Math.min(1, g * 2.2);
        d[start + i] += soft * level * flut * shape(x);
      }
    },

    /** Something struck. tau is the ring time of the lowest mode in ms; glide bends the start of the note up (or down, below 0). */
    strike(at: number, f: number, level: number, modes: number[], tau: number, { glide = 0, soft = 1, press = 1 } = {}) {
      const start = Math.floor(at * RATE);
      modes.forEach((m, k) => {
        const t = (tau * 0.001 * RATE) / (1 + k * 0.9);
        const fk = near(f * m, modes === CARD ? 0.045 : 0.015), a = (level * near(1, 0.25)) / (1 + k * soft);
        let ph = 0;
        for (let i = 0, end = Math.min(d.length - start, t * 7); i < end; i++) {
          ph += (2 * Math.PI * fk * (1 + glide * Math.exp(-i / (0.03 * RATE)))) / RATE;
          d[start + i] += Math.sin(ph) * a * Math.exp(-i / t) * Math.min(1, i / (press * 0.001 * RATE));
        }
      });
    },

    /** A koto string: noise in a delay line that loses its highs first. ring is the time to fall 60 dB. */
    pluck(at: number, f: number, level: number, ring = 1.6, bright = 0.35) {
      const start = Math.floor(at * RATE), period = RATE / f;
      const s = 0.5 - 0.35 * bright, L = Math.floor(period - s - 0.1), frac = period - s - L;
      const c = (1 - frac) / (1 + frac), g = 10 ** (-3 / (f * ring));
      const line = new Float32Array(L);
      const pick = Math.floor(L * near(0.14, 0.2));
      let lp = 0;
      const raw = line.map(() => (lp += (rnd() * 2 - 1 - lp) * (0.25 + 0.5 * bright)));
      raw.forEach((v, i) => (line[i] = v - raw[(i + L - pick) % L]));
      const size = Math.hypot(...line) / Math.sqrt(L) || 1;
      let prev = 0, ap = 0, apIn = 0;
      for (let i = 0, p = 0; start + i < d.length; i++, p = (p + 1) % L) {
        const v = line[p];
        const damped = g * ((1 - s) * v + s * prev);
        prev = v;
        ap = c * damped + apIn - c * ap;
        apIn = damped;
        line[p] = ap;
        d[start + i] += (v / size) * level * 0.3 * Math.min(1, i / 30);
      }
      clip.strike(at, 196, level * 0.1, WOOD, 40); // the sound board takes the knock of the plectrum
      clip.crackle(at, 0.006, 3, 2200, 2200, level * 0.08);
    },

    /** A bubble in wet ink: a short note that rises while it dies. */
    bubble(at: number, f: number, level: number, tau = 16) {
      const start = Math.floor(at * RATE), t = tau * 0.001 * RATE, f0 = near(f, 0.15);
      let ph = 0;
      for (let i = 0, end = Math.min(d.length - start, t * 7); i < end; i++) {
        ph += (2 * Math.PI * f0 * (1 + (0.35 * i) / t)) / RATE;
        d[start + i] += Math.sin(ph) * level * Math.exp(-i / t) * Math.min(1, i / 90);
      }
    },
  };
  return clip;
}
type Clip = ReturnType<typeof createClip>;

/** loudness: the loudest 100 ms, K-weighted dBFS, before room and limiter. takes: how many versions are rendered. */
interface Recipe { loudness: number; secs: number; takes: number; run: (c: Clip) => void }
const r = (loudness: number, secs: number, takes: number, run: (c: Clip) => void): Recipe => ({ loudness, secs, takes, run });

const snip = (c: Clip, t: number, f: number) => {
  c.crackle(t, 0.07, 42, f * 0.75, f * 1.25, 0.8, swell, { even: true, spread: 0.3, ring: 0.5 });
  c.strike(t + 0.06, f, 0.1, BLADE, 14);
  c.strike(t + 0.066, 900, 0.35, WOOD, 9);
};
const crumple = (c: Clip, t: number, dur: number, n: number, f: number) => {
  for (let k = 0; k < 3; k++) c.crackle(t + dur * 0.25 * (k + c.rnd() * 0.6), dur * (0.25 + 0.2 * c.rnd()), n / 3, f * (1.3 - 0.2 * k), f * 0.8, 1 - 0.25 * k, fade, { spread: 0.8, ring: 1 });
};

export const RECIPES: Record<SfxName, Recipe> = {
  // ---------- folding ----------
  score: r(-27, 0.2, 4, (c) => { c.crackle(0, 0.16, 52, 1500, 2700, 1, hump, { even: true, spread: 0.35, ring: 0.6 }); c.air(0, 0.16, 500, 900, 0.5); }),
  foldWall: r(-21, 0.4, 5, (c) => {
    c.crackle(0, 0.12, 46, 1500, 2400, 0.8, swell); c.air(0, 0.17, 240, 480, 1.5, swell);
    c.strike(0.13, 235, 0.6, CARD, 18); c.crackle(0.128, 0.05, 34, 2300, 1500, 1.5);
    c.crackle(0.18, 0.16, 9, 1800, 1200, 0.35);
  }),
  foldPleat: r(-22, 0.36, 5, (c) => {
    [0, 0.09].forEach((t, k) => { c.crackle(t, 0.07, 30, 1700, 2700, 1, swell); c.strike(t + 0.068, 300 + 70 * k, 0.5, CARD, 12); c.crackle(t + 0.068, 0.03, 14, 2400, 1700, 0.8); });
    c.crackle(0.18, 0.12, 7, 1900, 1300, 0.3);
  }),
  foldFlip: r(-21, 0.62, 5, (c) => {
    c.crackle(0, 0.07, 24, 1700, 2300, 0.7); c.air(0, 0.44, 150, 430, 1.7, (x) => hump(x ** 1.6));
    c.crackle(0.06, 0.36, 60, 1000, 2000, 0.8, swell, { spread: 0.8 }); c.crackle(0.42, 0.18, 10, 1500, 900, 0.3);
  }),
  foldOpen: r(-23, 0.5, 5, (c) => {
    c.crackle(0, 0.3, 64, 1000, 2100, 0.8, hump, { spread: 0.8 }); c.air(0.02, 0.34, 320, 200, 1.1);
    c.strike(0.27, 190, 0.5, CARD, 18); c.crackle(0.27, 0.2, 14, 1700, 1100, 0.45);
  }),
  foldTear: r(-19, 0.46, 3, (c) => {
    for (let t = 0, k = 0; t < 0.3; t += 0.024 + 0.022 * c.rnd(), k++) c.crackle(t, 0.04, 26, 1300 + 60 * k, 1900 + 110 * k, 0.6 + 0.5 * c.rnd(), hump, { spread: 0.7, ring: 0.8 });
    c.air(0, 0.32, 500, 900, 1.2, swell); c.crackle(0.31, 0.12, 12, 2600, 1600, 0.6);
  }),
  foldWorn: r(-27, 0.3, 3, (c) => c.crackle(0, 0.26, 20, 2100, 1300, 1, fade, { spread: 0.9, ring: 1.4 })),
  foldReady: r(-32, 0.12, 4, (c) => { c.strike(0, 520, 0.7, CARD, 12); c.crackle(0, 0.05, 5, 2000, 1600, 0.4); }),
  stamp: r(-15, 0.6, 4, (c) => {
    c.strike(0, 92, 1, SKIN, 60, { glide: 0.5, press: 3 }); c.strike(0.002, 190, 0.8, WOOD, 34); c.crackle(0, 0.05, 70, 1300, 900, 1.3, fade, { spread: 0.8, ring: 1 });
    c.air(0, 0.26, 620, 220, 2.6, fade); c.crackle(0.05, 0.3, 16, 1500, 900, 0.35);
  }),
  stampWet: r(-23, 0.4, 3, (c) => {
    c.crackle(0, 0.2, 46, 520, 950, 1, hump, { spread: 0.5, ring: 2.2 });
    for (let k = 0; k < 6; k++) c.bubble(0.04 + 0.2 * c.rnd(), 330 + 420 * c.rnd(), 0.5);
  }),
  squash: r(-20, 0.3, 4, (c) => { c.strike(0, 130, 0.9, CARD, 34, { glide: 0.4 }); crumple(c, 0, 0.2, 60, 1000); }),

  // ---------- towers ----------
  cut: r(-22, 0.34, 4, (c) => { snip(c, 0, 2300); snip(c, 0.13, 2600); c.crackle(0.2, 0.1, 8, 1900, 1300, 0.4); }),
  place: r(-23, 0.4, 4, (c) => { c.crackle(0, 0.14, 34, 1300, 2300, 0.7, hump); c.strike(0.13, 225, 1, WOOD, 32); c.strike(0.165 + 0.03 * c.rnd(), 260, 0.35, WOOD, 22); c.crackle(0.13, 0.1, 12, 1900, 1300, 0.5); }),
  takeDown: r(-24, 0.4, 4, (c) => { c.crackle(0, 0.24, 56, 2100, 1000, 0.8, hump); c.air(0, 0.24, 420, 190, 0.8); c.strike(0.23, 170, 0.7, CARD, 24); }),
  upgrade: r(-21, 1.5, 2, (c) => { c.crackle(0, 0.06, 18, 2000, 2500, 0.4); c.pluck(0.04, deg(3), 0.8, 1.1); c.crackle(0.11, 0.05, 14, 2200, 2700, 0.3); c.pluck(0.16, deg(6), 0.9, 1.4); }),
  rotate: r(-29, 0.18, 4, (c) => { c.crackle(0, 0.08, 22, 1100, 1700, 0.6, hump, { even: true, ring: 0.8 }); c.strike(0.075, 400, 0.8, CARD, 13); }),
  dormant: r(-27, 0.45, 3, (c) => { c.air(0, 0.32, 420, 130, 1.4, fade); c.crackle(0.04, 0.3, 22, 1300, 600, 0.7, hump); c.strike(0.28, 120, 0.6, CARD, 30); }),
  newWay: r(-23, 1.5, 2, (c) => { c.crackle(0, 0.22, 40, 1100, 1900, 0.5, hump); c.pluck(0.1, deg(0), 0.8, 1.2); c.pluck(0.24, deg(2), 0.7, 1.2); }),

  'shot-watchtower': r(-31, 0.16, 8, (c) => { c.strike(0, c.near(610, 0.14), 0.8, CARD, c.near(9, 0.3)); c.crackle(0, 0.05, 12, 2300, 1700, c.near(1.1, 0.4)); c.air(0.004, 0.09, 700, 1300, 1.1, fade); }),
  'shot-crane': r(-30, 0.34, 8, (c) => { c.pluck(0, deg([5, 7, 8, 5][c.variant % 4]), 0.7, 0.16, 0.2); c.air(0, 0.08, 380, 600, 1.3); c.air(0.085, 0.1, 340, 520, 0.9); c.crackle(0.005, 0.16, 8, 1700, 1400, 0.35); }),
  'shot-mortar': r(-27, 0.34, 8, (c) => { c.strike(0, c.near(172, 0.07), 1.3, TUBE, c.near(42, 0.2), { glide: -0.22, press: 2 }); c.air(0, 0.17, 420, 160, 2.4, fade); c.crackle(0.01, 0.1, 12, 1100, 800, 0.4); }),
  'shot-prism': r(-32, 0.8, 8, (c) => { const k = [10, 12, 11, 13, 10, 13, 12, 8][c.variant % 8]; c.pluck(0, deg(k), 0.6, 0.55, 0.1); c.pluck(0.035, deg(k + 2), 0.35, 0.5, 0.1); c.crackle(0, 0.03, 4, 2300, 2300, 0.2); }),
  'shot-ink': r(-29, 0.28, 8, (c) => { c.air(0, 0.1, 380, 820, 1.6); c.crackle(0.02, 0.09, 16, 620, 900, 0.5, hump, { ring: 1.8 }); c.bubble(0.07, 400, 0.8, 20); c.bubble(0.115, 560, 0.45); }),
  'shot-ridge': r(-30, 0.22, 8, (c) => { c.crackle(0, 0.09, 40, 2900, 1700, 1, (x) => Math.min(1, x * 8) * (1 - x), { even: true, spread: 0.25, ring: 0.7 }); c.strike(0, 350, 0.5, CARD, 14); c.air(0, 0.1, 900, 500, 1); }),
  'shot-snapper': r(-22, 0.3, 6, (c) => { c.strike(0, 330, 1.1, CARD, 20); c.crackle(0, 0.03, 34, 1700, 1300, 1.1, fade, { ring: 1 }); c.strike(0.05, 250, 0.6, WOOD, 20); c.crackle(0.05, 0.1, 12, 1900, 1200, 0.5); }),
  'shot-stapler': r(-32, 0.13, 8, (c) => { c.strike(0, c.near(900, 0.1), 0.7, WOOD, 7, { soft: 2 }); c.strike(c.near(0.034, 0.25), c.near(640, 0.1), 0.9, WOOD, 10, { soft: 2 }); c.crackle(0.03, 0.03, 6, 2500, 2000, 0.4); }),

  hit: r(-31, 0.12, 8, (c) => { c.strike(0, c.near(760, 0.16), 0.9, WOOD, c.near(11, 0.3), { soft: 2 }); c.crackle(0, 0.04, 8, 1900, 1400, 0.9); }),
  burst: r(-27, 0.36, 8, (c) => { c.strike(0, c.near(150, 0.14), 0.6, CARD, c.near(26, 0.25), { glide: 0.5 }); c.air(0, 0.2, 700, 260, 1.8, fade); c.crackle(0, 0.28, 42, 1800, 1300, 0.8, fade, { spread: 0.9 }); }),
  splash: r(-28, 0.34, 8, (c) => { c.crackle(0, 0.14, 26, 800, 560, 0.8, fade, { ring: 2 }); c.bubble(0.01, 300, 0.8, 22); for (let k = 0; k < 4; k++) c.bubble(0.03 + 0.16 * c.rnd(), 430 + 420 * c.rnd(), 0.3 + 0.3 * c.rnd(), 12); }),
  inkDrip: r(-33, 0.16, 6, (c) => { c.bubble(0, 560, 1, 20); c.bubble(0.05, 800, 0.4, 12); }),

  // ---------- beetles ----------
  spawn: r(-36, 0.14, 8, (c) => { for (let k = 0, t = 0; k < 4; k++, t += 0.018 + 0.016 * c.rnd()) c.strike(t, 640 + 260 * c.rnd(), 0.4 + 0.5 * c.rnd(), CARD, 6); }),
  spawnGlider: r(-32, 0.5, 4, (c) => { c.air(0, 0.42, 300, 720, 2); c.crackle(0, 0.3, 14, 1700, 1900, 0.3, hump); }),
  bossArrive: r(-19, 1.1, 2, (c) => { [0, 0.32].forEach((t, k) => { c.strike(t, 88, 1.2 + 0.3 * k, SKIN, 150, { glide: 0.3, press: 4 }); c.strike(t, 205, 0.45, WOOD, 40); }); c.crackle(0.32, 0.4, 30, 1300, 800, 0.4); }),
  kill: r(-27, 0.34, 8, (c) => { crumple(c, 0, 0.26, 78, 1500); c.strike(0, 270, 0.25, CARD, 14); }),
  killBoss: r(-16, 1.7, 2, (c) => {
    c.strike(0, 78, 1.6, SKIN, 190, { glide: 0.5, press: 3 }); [0, 0.16, 0.36].forEach((t, k) => crumple(c, t, 0.36, 110, 1300 - 200 * k));
    c.air(0, 0.7, 520, 160, 3, fade); c.strike(0.5, 185, 0.5, WOOD, 40); c.pluck(0.55, deg(-5), 0.9, 1.6); c.pluck(0.6, deg(-2), 0.6, 1.5);
  }),
  chew: r(-25, 0.36, 4, (c) => { for (let k = 0, t = 0; k < 4; k++, t += 0.07 + 0.02 * c.rnd()) c.crackle(t, 0.05, 17, 1500, 850, 0.7 + 0.4 * c.rnd(), hump, { spread: 0.5, ring: 1.4 }); }),
  dive: r(-28, 0.36, 4, (c) => { c.crackle(0, 0.28, 34, 1100, 420, 0.9, fade, { ring: 1.8 }); c.strike(0.05, 165, 0.6, CARD, 26); }),
  crash: r(-21, 0.5, 4, (c) => { c.strike(0, 240, 0.9, CARD, 22); c.crackle(0, 0.06, 36, 2100, 1400, 1.1); c.air(0.06, 0.3, 420, 220, 1.2, fade); [0.16, 0.27, 0.35].forEach((t, k) => c.strike(t, 330, 0.3 * 0.7 ** k, CARD, 10)); }),
  wallCrush: r(-17, 0.7, 2, (c) => { c.strike(0, 92, 1.3, SKIN, 90, { glide: 0.5 }); crumple(c, 0, 0.5, 170, 1150); c.air(0, 0.36, 520, 200, 2.4, fade); }),
  wallHold: r(-19, 0.6, 2, (c) => { c.strike(0, 168, 1.2, WOOD, 75); c.strike(0.003, 236, 0.8, WOOD, 60); c.crackle(0.05, 0.26, 12, 900, 700, 0.5, hump, { even: true, ring: 2.2 }); }),
  lifeLost: r(-17, 1.4, 2, (c) => { c.strike(0, 98, 1.5, SKIN, 170, { glide: 0.35, press: 4 }); c.strike(0, 215, 0.5, WOOD, 40); c.pluck(0.02, deg(-5), 0.8, 1.2, 0.3); c.pluck(0.04, deg(-4), 0.5, 1, 0.3); }),
  // Two wooden clappers, faster and faster: the kabuki signal that something is about to happen.
  bossTell: r(-14, 1.5, 2, (c) => {
    [0, 0.25, 0.45, 0.6, 0.71, 0.79, 0.86].forEach((t, k) => { c.strike(t, 1020, 0.8 + 0.09 * k, WOOD, 20, { soft: 1.2 }); c.strike(t, 430, 0.35, WOOD, 16); });
    c.strike(0, 92, 0.4, SKIN, 200, { press: 5 }); c.pluck(0, deg(-5), 0.45, 1.3, 0.4); c.pluck(0.45, deg(-4), 0.45, 1.1, 0.4);
    c.crackle(0.1, 0.76, 170, 1300, 2800, 0.5, swell, { even: true, spread: 0.2, ring: 0.9 });
  }),
  // Kami-Oru's crack, as long as the crack itself: a slow drum, one beat a second, under paper that strains louder and higher until it gives.
  crackTell: r(-15, 3.1, 2, (c) => {
    [0, 1, 2].forEach((t, k) => { c.strike(t, 70, 1.1 + 0.25 * k, SKIN, 220, { glide: 0.3, press: 4 }); c.strike(t + 0.5, 1020, 0.5, WOOD, 20, { soft: 1.2 }); });
    c.crackle(0.05, 2.95, 280, 900, 2600, 0.7, swell, { even: true, spread: 0.3, ring: 1.2 });
  }),
  bossCut: r(-14, 0.8, 2, (c) => {
    c.crackle(0, 0.1, 64, 1700, 3000, 1, swell, { even: true, spread: 0.3 }); c.strike(0.095, 1900, 0.2, BLADE, 60); c.strike(0.1, 420, 1, WOOD, 28);
    c.strike(0.1, 96, 0.55, SKIN, 80, { glide: 0.5 }); c.crackle(0.1, 0.34, 60, 2100, 1100, 1);
  }),
  bossBreak: r(-15, 1.6, 2, (c) => { c.strike(0, 310, 1.2, WOOD, 45); c.strike(0.028, 205, 1, WOOD, 45); crumple(c, 0.02, 0.4, 100, 1300); c.pluck(0.2, deg(2), 0.9, 1.2); c.pluck(0.3, deg(5), 1, 1.4); }),
  bossMiss: r(-21, 0.5, 2, (c) => { c.air(0, 0.3, 380, 950, 2.4); c.crackle(0.05, 0.09, 40, 1900, 2900, 0.6, swell, { even: true, spread: 0.3 }); c.strike(0.14, 2100, 0.12, BLADE, 45); c.strike(0.145, 700, 0.5, WOOD, 12); }),
  fall: r(-24, 0.6, 4, (c) => { c.air(0, 0.2, 520, 240, 1.2); for (let k = 0, t = 0.12; k < 6; k++, t += 0.03 + 0.05 * c.rnd()) { c.strike(t, 300 + 160 * c.rnd(), 0.9 * 0.82 ** k, CARD, 13); c.crackle(t, 0.02, 5, 1800, 1300, 0.5 * 0.82 ** k); } }),

  // ---------- the run ----------
  waveStart: r(-21, 1.7, 1, (c) => { c.strike(0, 105, 0.4, SKIN, 110, { press: 4 }); c.pluck(0, deg(0), 0.8, 1.4); c.pluck(0.16, deg(3), 1, 1.6); }),
  waveClear: r(-20, 2.2, 1, (c) => { [0, 2, 3, 5].forEach((k, i) => c.pluck(i * 0.13, deg(k), 0.8 + 0.07 * i, 1.7)); c.pluck(0.52, deg(0), 0.5, 1.8, 0.3); }),
  win: r(-18, 4, 1, (c) => {
    [0, 2, 3, 5, 7, 8].forEach((k, i) => c.pluck(i * 0.15, deg(k), 0.8, 2.2)); for (let i = 0; i < 8; i++) c.pluck(1.05 + i * 0.045, deg(10 - i), 0.35 + 0.04 * i, 1.6, 0.4);
    [-5, 0, 2, 5].forEach((k, i) => c.pluck(1.5 + i * 0.03, deg(k), 0.9, 2.8)); c.strike(1.5, 98, 0.3, SKIN, 200, { press: 5 });
  }),
  lose: r(-19, 3.8, 1, (c) => { [6, 5, 3, 1, 0].forEach((k, i) => c.pluck(i * 0.34 + 0.03 * i * i, deg(k - 5), 0.9 - 0.08 * i, 1.6, 0.25)); c.strike(1.84, 82, 0.25, SKIN, 260, { press: 6 }); c.air(0.2, 1.4, 300, 140, 0.8); }),

  // ---------- desk ----------
  tap: r(-30, 0.1, 6, (c) => { c.strike(0, c.near(560, 0.07), 1, CARD, 10); c.crackle(0, 0.03, 5, 1900, 1500, 0.4); }),
  denied: r(-27, 0.24, 3, (c) => { c.strike(0, 205, 1, CARD, 20, { press: 2 }); c.strike(0.085, 165, 0.9, CARD, 24, { press: 2 }); c.crackle(0, 0.1, 6, 900, 700, 0.3); }),
  card: r(-26, 0.24, 5, (c) => { c.crackle(0, 0.09, 26, 1500, 2400, 0.7, swell, { even: true }); c.strike(0.09, 430, 0.8, CARD, 13); c.crackle(0.09, 0.05, 10, 2300, 1600, 0.6); }),
  page: r(-27, 0.4, 5, (c) => { c.air(0, 0.28, 300, 620, 0.75); c.crackle(0, 0.28, 44, 1200, 2100, 0.7, hump, { spread: 0.7 }); c.crackle(0.26, 0.1, 8, 1500, 1100, 0.4); }),
  seal: r(-19, 1.3, 2, (c) => { c.strike(0, 120, 1.1, SKIN, 50, { glide: 0.4, press: 2 }); c.strike(0, 250, 0.9, WOOD, 30); c.crackle(0.05, 0.12, 14, 700, 900, 0.4, hump, { ring: 2 }); c.pluck(0.12, deg(5), 0.6, 1); }),

  springBack: r(-24, 0.36, 4, (c) => { let t = 0; for (let k = 0; k < 6; k++) { c.strike(t, 310, 0.9 * 0.72 ** k, CARD, 12); c.crackle(t, 0.025, 8, 2100, 1500, 0.7 * 0.72 ** k); t += 0.062 * 0.83 ** k; } }),
  strain: r(-27, 2, 1, (c) => c.crackle(0, 1.97, 150, 1000, 1000, 1, () => 1, { spread: 0.8, ring: 1.6 })), // a loop, see tension()
  frogCrouch: r(-28, 0.26, 4, (c) => { c.crackle(0, 0.16, 30, 1300, 700, 0.8, hump, { ring: 1.2 }); c.strike(0.02, 150, 0.7, CARD, 30, { glide: 0.3 }); }),
  frogLeap: r(-25, 0.36, 4, (c) => { c.strike(0, 240, 1, CARD, 30, { glide: -0.35 }); c.crackle(0, 0.04, 20, 1900, 1500, 0.8); c.air(0.02, 0.26, 300, 760, 2); }),
  squelch: r(-26, 0.34, 4, (c) => { c.crackle(0, 0.22, 44, 420, 760, 1, hump, { spread: 0.4, ring: 2.6 }); c.bubble(0.05, 260, 0.8, 30); c.bubble(0.15, 380, 0.5, 20); }),
  // A lantern never shoots: this is its light catching somebody under the paper.
  'shot-lantern': r(-25, 1.4, 2, (c) => { c.crackle(0, 0.2, 40, 1500, 900, 0.7, hump, { ring: 1.2 }); c.air(0.04, 0.4, 260, 420, 1.2); c.pluck(0.14, deg(0), 0.6, 1.2, 0.1); c.pluck(0.18, deg(3), 0.5, 1.2, 0.1); }),
  'shot-pinwheel': r(-25, 0.9, 3, (c) => { c.air(0, 0.8, 230, 520, 3); c.crackle(0.1, 0.6, 40, 1200, 1500, 0.4, hump, { spread: 0.9 }); }),
};
export const SFX_NAMES = Object.keys(RECIPES) as SfxName[];

/** Loudest 100 ms in dBFS after a K-weighting (BS.1770 at 44.1 kHz), the ear's view of a short sound. */
export function loudness(d: Float32Array): number {
  const hop = Math.floor(RATE / 40), blocks = new Float64Array(Math.ceil(d.length / hop));
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = 1.53084 * x - 2.65098 * x1 + 1.16907 * x2 + 1.66365 * y1 - 0.71259 * y2; // head shelf
    const z = y - 2 * y1 + y2 + 1.98917 * z1 - 0.9892 * z2; // low cut
    x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
    blocks[Math.floor(i / hop)] += z * z;
  }
  let best = 0;
  for (let i = 0; i < blocks.length; i++) best = Math.max(best, blocks[i] + (blocks[i + 1] ?? 0) + (blocks[i + 2] ?? 0) + (blocks[i + 3] ?? 0));
  return 10 * Math.log10(best / (4 * hop) + 1e-12);
}

export function renderTake(name: SfxName, take: number): Float32Array<ArrayBuffer> {
  const { loudness: goal, secs, run } = RECIPES[name];
  const c = createClip(secs, mulberry(take * 7919 + [...name].reduce((h, ch) => Math.imul(h, 31) + ch.charCodeAt(0), 7)), take);
  run(c);
  const tail = Math.floor(0.02 * RATE);
  for (let i = 0; i < tail; i++) c.d[c.d.length - 1 - i] *= i / tail;
  const gain = 10 ** ((goal - loudness(c.d)) / 20);
  for (let i = 0; i < c.d.length; i++) c.d[i] *= gain;
  return c.d;
}
