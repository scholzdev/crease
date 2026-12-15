// ============================================================
// PROCEDURAL PAPER SOUND EFFECTS + PERSISTENT MUTE
// ============================================================
import { readStored, writeStored } from './storage.ts';

let audioCtx: AudioContext | null = null;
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

export function startBgm() {
  if (muted) return;
  const el = ensureBgm();
  if (el.paused) {
    el.play().catch(() => {});
  }
}

if (typeof window !== 'undefined') {
  const unlock = () => {
    startBgm();
    if (bgm && !bgm.paused) {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function isMuted() {
  return muted;
}

export function setMuted(val: unknown) {
  muted = !!val;
  writeStored('crease_muted', muted ? '1' : '0');
  if (bgm) {
    if (muted) bgm.pause();
    else bgm.play().catch(() => {});
  } else if (!muted) {
    startBgm();
  }
  return muted;
}

export function toggleMuted() {
  return setMuted(!muted);
}

function ensureAudio() {
  if (muted) return;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

export function playPaperFoldSound(heavy = false) {
  if (muted) return;
  ensureAudio();
  if (!audioCtx) return;
  const dur = heavy ? 0.28 : 0.2;
  const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * dur, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / data.length;
    const env = Math.sin(t * Math.PI) * Math.pow(1 - t, 0.7);
    data[i] = (Math.random() * 2 - 1) * env * (heavy ? 0.28 : 0.16) * sfxVolume;
  }
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(heavy ? 420 : 1200, audioCtx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 650, audioCtx.currentTime + dur);
  filter.Q.value = 1.4;
  src.connect(filter).connect(audioCtx.destination);
  src.start();
}

export function playShotSound(pitch = 620) {
  if (muted) return;
  ensureAudio();
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(pitch, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(pitch * 0.45, audioCtx.currentTime + 0.06);
  gain.gain.setValueAtTime(0.055 * sfxVolume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.065);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.07);
}
