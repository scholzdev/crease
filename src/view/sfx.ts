// Plays the recipes: one buffer per take, a shared desk (room, limiter, volume) and a cap on sounding voices.
import { RATE, RECIPES, SFX_NAMES, renderTake, type SfxName } from './sfxRecipes.ts';

export { SFX_NAMES, type SfxName };
export interface PlayOpts { gain?: number; pitch?: number; pan?: number; delay?: number; front?: boolean }
export type Desk = ReturnType<typeof createDesk>;

const MAX_VOICES = 24;
const ONE_TAKE = 0.035; // seconds; the same sound twice inside this only gets louder, so it plays once
// What the compressor adds by itself (WebAudio makeup gain for the settings below), taken back out.
const MAKEUP = 1.772;

const takes = new Map<string, AudioBuffer>();
function takeBuffer(name: SfxName, take: number) {
  let buf = takes.get(name + take);
  if (!buf) {
    const d = renderTake(name, take);
    buf = new AudioBuffer({ length: d.length, sampleRate: RATE });
    buf.copyToChannel(d, 0);
    takes.set(name + take, buf);
  }
  return buf;
}

/** Renders everything ahead, a slice per idle moment (about half a second of work in all). Needs no AudioContext. */
export function warmSfx() {
  const todo = SFX_NAMES.flatMap((n) => Array.from({ length: RECIPES[n].takes }, (_, i) => [n, i] as const));
  const slice = () => {
    for (const t0 = performance.now(); todo.length && performance.now() - t0 < 4; ) takeBuffer(...todo.shift()!);
    if (todo.length) setTimeout(slice, 30);
  };
  slice();
}

/** A small warm room: a few early bounces off the desk, then a dark tail of a third of a second. */
function roomImpulse(rate: number) { // a convolver takes no other rate than its context's
  const buf = new AudioBuffer({ length: Math.floor(0.42 * rate), numberOfChannels: 2, sampleRate: rate });
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (const [ms, a] of [[7, 0.5], [11.5, 0.42], [17, 0.34], [24, 0.26]]) d[Math.floor((ms + ch * 1.3) * 0.001 * rate)] = a;
    let lp = 0;
    for (let i = Math.floor(0.012 * rate); i < d.length; i++) {
      const x = i / d.length;
      lp += (Math.random() * 2 - 1 - lp) * (0.32 * (1 - x) + 0.04);
      d[i] += lp * 0.4 * Math.exp(-6.2 * x);
    }
  }
  return buf;
}

export function createDesk(ctx: BaseAudioContext, out: AudioNode) {
  const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };

  const volume = gain(1, out);
  // The limiter only touches peaks; the curve behind it catches what gets past its attack, so nothing clips.
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); });
  ceiling.connect(volume);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12; limiter.knee.value = 8; limiter.ratio.value = 12; limiter.attack.value = 0.002; limiter.release.value = 0.14;
  limiter.connect(gain(1 / MAKEUP, ceiling));
  const warmth = ctx.createBiquadFilter(); // takes the glare off and leaves the rest alone
  warmth.type = 'highshelf'; warmth.frequency.value = 5500; warmth.gain.value = -5;
  const rumble = ctx.createBiquadFilter();
  rumble.type = 'highpass'; rumble.frequency.value = 45;
  warmth.connect(rumble).connect(limiter);
  const room = ctx.createConvolver();
  room.buffer = roomImpulse(ctx.sampleRate);
  room.connect(gain(0.3, warmth));
  const mix = gain(1, warmth);
  mix.connect(room);
  const texture = gain(1, mix); // everything a busy wave repeats; ducks under the big moments

  interface Voice { end: number; peak: number; front: boolean; src: AudioBufferSourceNode; level: GainNode }
  let voices: Voice[] = [];
  const last = new Map<SfxName, { at: number; take: number }>();

  /** Returns false when the sound is dropped. With every voice taken, a front sound pushes the quietest texture voice out. */
  function play(name: SfxName, { gain: g = 1, pitch = 1, pan = 0, delay = 0, front = false }: PlayOpts = {}): boolean {
    const now = ctx.currentTime, prev = last.get(name);
    if (prev && now - prev.at < ONE_TAKE) return false;
    const { takes: n, loudness } = RECIPES[name];
    const peak = g * 10 ** (loudness / 20);
    voices = voices.filter((v) => v.end > now);
    if (voices.length >= MAX_VOICES) {
      const weakest = voices.reduce((a, b) => ((a.front === b.front ? b.peak < a.peak : a.front) ? b : a));
      if (!front && (weakest.front || weakest.peak >= peak)) return false;
      weakest.level.gain.setTargetAtTime(0, now, 0.008);
      weakest.src.stop(now + 0.05);
      voices.splice(voices.indexOf(weakest), 1);
    }
    const take = n < 2 ? 0 : prev ? (prev.take + 1 + Math.floor(Math.random() * (n - 1))) % n : Math.floor(Math.random() * n);
    last.set(name, { at: now, take });
    const tuned = n < 3; // melodies keep their pitch, everything else is never struck twice the same way
    const src = ctx.createBufferSource();
    src.buffer = takeBuffer(name, take);
    src.playbackRate.value = pitch * (tuned ? 1 : 0.955 + Math.random() * 0.09);
    const level = ctx.createGain();
    level.gain.value = g * (tuned ? 1 : 0.84 + Math.random() * 0.32);
    const side = ctx.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(level).connect(side).connect(front ? mix : texture);
    src.onended = () => side.disconnect();
    const at = Math.max(now, 0.1) + delay; // a fresh limiter swallows the first moments of a context
    src.start(at);
    voices.push({ end: at + src.buffer.duration / src.playbackRate.value, peak, front, src, level });
    return true;
  }

  // The creak of paper under tension, held as long as a flap is pulled: a hail of crackles on a loop, denser as it grows.
  let strain: { src: AudioBufferSourceNode; level: GainNode } | null = null;
  function tension(amount: number) {
    const now = ctx.currentTime, l = Math.max(0, Math.min(1, amount));
    if (l === 0) {
      strain?.level.gain.setTargetAtTime(0, now, 0.04);
      strain?.src.stop(now + 0.25);
      strain = null;
      return;
    }
    if (!strain) {
      const src = ctx.createBufferSource();
      src.buffer = takeBuffer('strain', 0);
      src.loop = true;
      const level = gain(0, mix);
      src.connect(level);
      src.onended = () => level.disconnect();
      src.start();
      strain = { src, level };
    }
    strain.src.playbackRate.setTargetAtTime(0.6 + 0.6 * l, now, 0.06);
    strain.level.gain.setTargetAtTime(l * l, now, 0.05);
  }

  return {
    play, tension, texture,
    now: () => ctx.currentTime,
    setVolume: (v: number) => void volume.gain.setTargetAtTime(v, ctx.currentTime, 0.015),
    liveVoices: () => voices.filter((v) => v.end > ctx.currentTime).length,
  };
}

/** Holds a gain down for a while, then lets it back up to 1. A second call replaces the first. */
export function duck(node: GainNode, to: number, secs: number) {
  const now = node.context.currentTime;
  node.gain.cancelScheduledValues(now);
  node.gain.setTargetAtTime(to, now, 0.05);
  node.gain.setTargetAtTime(1, now + secs, 0.35);
}
