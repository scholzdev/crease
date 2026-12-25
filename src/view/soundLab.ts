// The bench for the sound set: every sound alone, short scenes, a busy wave of the real simulation, all through the game's
// own output chain. Scenes render offline first, so what plays is what was measured.
import { LEVELS } from '../levels.ts';
import { createSim, STEP, ZERO_BONUSES } from '../sim/sim.ts';
import type { TowerKey } from '../gameDefs.ts';
import { createDesk, duck, SFX_NAMES, type Desk, type PlayOpts, type SfxName } from './sfx.ts';
import { loudness, RATE, RECIPES } from './sfxRecipes.ts';
import { createSounds } from './sounds.ts';

const SFX_VOLUME = 0.8; // the game's default, see audio.ts
const dB = (x: number) => 20 * Math.log10(x + 1e-9);

interface Take { buf: AudioBuffer; voices: number; log: NonNullable<Window['__sfxLog']> }

/** Runs `frame` 60 times a second of sound, with the clock where it would be in the game. */
async function render(secs: number, start: (desk: Desk) => (t: number) => void): Promise<Take> {
  const ctx = new OfflineAudioContext(2, secs * RATE, RATE);
  const desk = createDesk(ctx, ctx.destination);
  desk.setVolume(SFX_VOLUME);
  const frame = start(desk);
  let voices = 0;
  const log = (window.__sfxLog = []);
  for (let k = 0; k * STEP < secs; k++) {
    ctx.suspend(k * STEP).then(() => {
      frame(k * STEP);
      voices = Math.max(voices, desk.liveVoices());
      ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  window.__sfxLog = undefined;
  return { buf, voices, log };
}

type Score = [at: number, name: SfxName, opts?: PlayOpts][];
const row = (n: number, every: number, at: number, name: SfxName, opts?: PlayOpts): Score => Array.from({ length: n }, (_, i) => [at + i * every, name, opts]);
const SHOTS: TowerKey[] = ['watchtower', 'crane', 'mortar', 'prism', 'ink', 'ridge', 'snapper', 'stapler', 'pinwheel', 'lantern'];
const front = { front: true };

const SCENES: Record<string, [secs: number, score: Score]> = {
  '01-folds': [8, [[0.1, 'score'], [0.1, 'foldWall'], [1.2, 'score'], [1.2, 'foldPleat'], [2.3, 'score'], [2.3, 'foldFlip', { pitch: 1.1 }], [3.7, 'foldFlip', { pitch: 0.85, gain: 1.15 }], [5, 'foldOpen'], [6.2, 'foldTear']]],
  '02-flip-and-stamp': [6, [[0.1, 'foldFlip', { pitch: 1.12, gain: 0.85 }], [0.48, 'stamp', { pitch: 1.12, gain: 0.85 }], [2, 'foldFlip', { pitch: 0.95 }], [2.38, 'stamp', { pitch: 0.95 }], [2.4, 'squash'], [4, 'foldFlip', { pitch: 0.82, gain: 1.15 }], [4.38, 'stamp', { pitch: 0.82, gain: 1.15 }], [4.45, 'stampWet']]],
  '03-towers': [17, SHOTS.flatMap((s, i) => row(4, 0.45, 0.1 + i * 2.1, `shot-${s}`))],
  '04-kills': [6, row(12, 0.42, 0.1, 'kill')],
  '05-boss': [12, [[0.1, 'bossArrive'], [1.8, 'bossTell'], [4.4, 'bossCut'], [4.4, 'foldTear'], [6.4, 'bossTell'], [8.2, 'bossBreak'], [10.4, 'bossMiss']]],
  '06-wave-start-and-clear': [5, [[0.1, 'waveStart'], [2.4, 'waveClear']]],
  '07-win': [4.5, [[0.1, 'win']]],
  '08-lose': [5.5, [[0.1, 'lifeLost'], [0.5, 'lose']]],
  '09-desk': [8, [[0.1, 'tap'], [0.5, 'tap'], [0.9, 'tap'], [1.5, 'denied'], [2.2, 'card'], [2.8, 'card'], [3.4, 'page'], [4.2, 'place'], [5, 'rotate'], [5.6, 'upgrade'], [6.6, 'seal']]],
};
const playScore = (score: Score) => (desk: Desk) => {
  const todo = score.slice();
  return (t: number) => { while (todo.length && todo[0][0] <= t) { const [, name, opts] = todo.shift()!; desk.play(name, { ...front, ...opts }); } };
};

/** 8 towers, 20 beetles and Hasami at 2x speed, with folds in between: the loudest the game gets. */
function busyWave(desk: Desk) {
  const level = { ...LEVELS.find((l) => l.id === 'sandbox')!, lives: 99, waves: [{ count: 21, hp: 420, speed: 1.5, interval: 0.5, boss: true, bossFirst: true, hasamiBoss: true, undersideChance: 0.1, chewerChance: 0.1, gliderCount: 3 }] };
  const sim = createSim(level, { ...ZERO_BONUSES, dev: true }, 7);
  const { playSimEvent } = createSounds(() => desk, (secs) => duck(desk.texture, 0.45, secs));
  const line = (x: number) => ({ a: { x, y: -8, clone() { return this; } }, b: { x, y: 8, clone() { return this; } }, px: x, pz: 0, nx: Math.sign(x), nz: 0 }) as never;
  const want: TowerKey[] = ['mortar', 'watchtower', 'stapler', 'prism', 'ink', 'crane', 'watchtower', 'stapler'];
  const near = [[3, 1], [4, 1], [2, 1], [6, 1], [1, 3], [3, 3], [4, 3], [1, 2], [6, 2], [5, 3], [3, 4], [4, 4], [1, 4]];
  for (const type of want) for (const [c, r] of near) if (sim.placeTower(c, r, type).ok) break;
  sim.drain();
  sim.setSpeed(2);
  sim.startWave();
  let peakBeetles = 0;
  const moves = new Map<number, () => void>([[6, () => sim.addFold(line(6), 'flip')], [8.5, () => sim.addFold(line(-6), 'wall')], [12, () => sim.toggleFold(0)], [16, () => sim.toggleFold(0)]]);
  return (t: number) => {
    for (const [at, move] of moves) if (t >= at) { move(); moves.delete(at); }
    sim.step(STEP);
    peakBeetles = Math.max(peakBeetles, sim.state.enemies.length);
    for (const e of sim.drain()) playSimEvent(e);
    Object.assign(window, { __busy: { towers: sim.state.towers.map((x) => x.type), peakBeetles, folds: sim.state.folds.length } });
  };
}
const SCENE_NAMES = [...Object.keys(SCENES), '10-busy-wave'];
const renderScene = (name: string) => (SCENES[name] ? render(SCENES[name][0], playScore(SCENES[name][1])) : render(20, busyWave));

interface Row { name: string; peak: number; loud: number; tail: number; flags: string[] }
function measure(name: string, buf: AudioBuffer): Row {
  const [l, r] = [buf.getChannelData(0), buf.getChannelData(1)];
  let peak = 0, end = 0, bad = false;
  for (let i = 0; i < l.length; i++) {
    const a = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    if (Number.isNaN(a)) bad = true;
    if (a > peak) peak = a;
    if (a > 0.001) end = i;
  }
  const flags = [bad ? 'NaN' : '', peak >= 0.97 ? 'CLIP' : '', peak < 0.003 ? 'SILENT' : ''].filter(Boolean);
  return { name, peak, loud: loudness(l.map((x, i) => Math.hypot(x, r[i]) * Math.sign(x + r[i]))), tail: end / RATE - 0.1, flags };
}

async function runCheck() {
  const rows: Row[] = [];
  for (const n of SFX_NAMES) rows.push(measure(n, (await render(Math.ceil(RECIPES[n].secs + 1), playScore([[0.1, n]]))).buf));
  rows.push(measure('tension', (await render(2, (desk) => (t) => desk.tension(t < 1 ? t : 0))).buf));
  const busy = await renderScene('10-busy-wave');
  const wave = { ...measure('busy wave', busy.buf), voices: busy.voices, played: busy.log.filter((x) => x.played).length, dropped: busy.log.filter((x) => !x.played).length };
  const report = { rows, wave, flagged: [...rows, wave].filter((r) => r.flags.length).map((r) => r.name) };
  Object.assign(window, { __sfxReport: report });
  const line = (r: Row) => `${r.name.padEnd(18)}${dB(r.peak).toFixed(1).padStart(7)}${r.loud.toFixed(1).padStart(7)}${r.tail.toFixed(2).padStart(7)}s  ${r.flags.join(' ')}`;
  document.getElementById('report')!.textContent = `name              peak dB  loud   tail   (loudest 100 ms, through the desk at ${SFX_VOLUME * 100} %)\n${rows.map(line).join('\n')}\n\n${line(wave)}\nvoices ${wave.voices}, played ${wave.played}, thinned out ${wave.dropped}\nFLAGGED: ${report.flagged.join(', ') || 'none'}`;
}

let live: { ctx: AudioContext; desk: Desk } | null = null;
const bench = () => {
  if (!live) {
    const ctx = new AudioContext();
    live = { ctx, desk: createDesk(ctx, ctx.destination) };
    live.desk.setVolume(SFX_VOLUME);
  }
  return live;
};
function addButton(box: string, label: string, onclick: () => void) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onclick;
  document.getElementById(box)!.append(b);
}
for (const n of SFX_NAMES) addButton('buttons', n, () => bench().desk.play(n, front));
let scene: AudioBufferSourceNode | null = null;
for (const n of SCENE_NAMES) {
  addButton('scenes', n, async () => {
    const { ctx } = bench();
    const { buf } = await renderScene(n);
    scene?.stop();
    scene = ctx.createBufferSource();
    scene.buffer = buf;
    scene.connect(ctx.destination);
    scene.start();
  });
}
(document.getElementById('tension') as HTMLInputElement).oninput = (e) => bench().desk.tension(+(e.target as HTMLInputElement).value);

Object.assign(window, { __sfxLab: { SCENE_NAMES, renderScene, render, busyWave } });
runCheck().catch((e) => { document.getElementById('report')!.textContent = `ERROR ${e}`; });
