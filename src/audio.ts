// ============================================================
// AUDIO OUTPUT: context, volumes, mute, music. Which sound answers what is decided in view/sounds.ts.
// ============================================================
import { readStored, writeStored } from './storage.ts';
import { createDesk, duck, warmSfx, type Desk } from './view/sfx.ts';
import { createSounds, listenForClicks } from './view/sounds.ts';

let out: { ctx: AudioContext; desk: Desk; music: GainNode } | null = null;
let muted = readStored('crease_muted') === '1';
let musicVolume = Math.max(0, Math.min(1, Number(readStored('crease_vol_music') ?? '0.35')));
let sfxVolume = Math.max(0, Math.min(1, Number(readStored('crease_vol_sfx') ?? '0.8')));

export function getMusicVolume() { return musicVolume; }
export function setMusicVolume(v: number) {
  musicVolume = Math.max(0, Math.min(1, v));
  writeStored('crease_vol_music', String(musicVolume));
  if (bgm) bgm.volume = musicVolume;
  return musicVolume;
}

export function getSfxVolume() { return sfxVolume; }
export function setSfxVolume(v: number) {
  sfxVolume = Math.max(0, Math.min(1, v));
  writeStored('crease_vol_sfx', String(sfxVolume));
  out?.desk.setVolume(sfxVolume);
  return sfxVolume;
}

// Main background music loop (starts on first user interaction, respects mute)
const BGM_URL = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}audio/main_loop.m4a`;
let bgm: HTMLAudioElement | null = null;

function ensureBgm() {
  if (!bgm) {
    bgm = new Audio(BGM_URL);
    bgm.loop = true;
    bgm.volume = musicVolume;
    bgm.preload = 'auto';
  }
  return bgm;
}

function startBgm() {
  if (muted) return;
  const el = ensureBgm();
  if (el.paused) {
    el.play().catch(() => {});
  }
}

/** The sound desk, or null while nothing can sound: before the first gesture, muted, or not running yet. */
function soundDesk(): Desk | null {
  return !muted && out?.ctx.state === 'running' ? out.desk : null;
}

/** Holds music and busy-wave texture back for a moment, so one big sound stands free. */
function duckFor(secs: number) {
  if (!out) return;
  duck(out.music, 0.5, secs);
  duck(out.desk.texture, 0.45, secs);
}

// Browsers only let audio start from a real gesture, and a context made earlier logs a warning. A touch counts on
// release, Escape never does, so every event asks again until the context runs. It stays listening because iOS
// suspends the context behind a phone call or a locked screen.
function unlock() {
  if (muted || navigator.userActivation?.hasBeenActive === false) return;
  if (!out) {
    const ctx = new AudioContext();
    const music = ctx.createGain();
    music.connect(ctx.destination);
    ctx.createMediaElementSource(ensureBgm()).connect(music);
    out = { ctx, music, desk: createDesk(ctx, ctx.destination) };
    out.desk.setVolume(sfxVolume);
  }
  if (out.ctx.state !== 'running') out.ctx.resume().catch(() => {});
  startBgm();
}
if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, unlock, { passive: true, capture: true });
  if (!muted) setTimeout(warmSfx, 1500); // after the level has loaded, while the menu is up
}

export function isMuted() {
  return muted;
}

export function setMuted(val: unknown) {
  muted = !!val;
  writeStored('crease_muted', muted ? '1' : '0');
  out?.desk.setVolume(muted ? 0 : sfxVolume);
  if (muted) {
    bgm?.pause();
  } else {
    unlock();
    warmSfx();
  }
  return muted;
}

export function toggleMuted() {
  return setMuted(!muted);
}

/** The creak of a flap under the hand, 0..1; 0 ends it. */
export const creakPaper = (strain: number) => soundDesk()?.tension(strain);
export const { playSimEvent, playUi } = createSounds(soundDesk, duckFor);
if (typeof document !== 'undefined') listenForClicks(playUi);
