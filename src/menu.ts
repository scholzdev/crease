import { readStored, writeStored } from './storage.ts';
import { byId, need } from './dom.ts';
import type { Level } from './levels.ts';

export type MenuOptions = {
  levels: Level[];
  isSolved: (id: string) => boolean;
  hasProgress: () => boolean;
  onPlay: () => void;
  onNewGame: () => void;
  onLevel: (idx: number) => void;
  onTutorial: () => void;
  onCollection: () => void;
  onShop: () => void;
  isMuted: () => boolean;
  onToggleMute: () => void;
  onSpeedChange: (mult: number) => void;
  onResetProgress: () => void;
  onOpen: () => void;
  onClose: () => void;
};


// Hauptmenü: Spielen, Level wählen, Tutorial, Laden, Sammlung, Einstellungen.
export function createMenu({
  levels, isSolved, hasProgress, onPlay, onNewGame, onLevel, onTutorial, onCollection, onShop,
  isMuted, onToggleMute, onSpeedChange, onResetProgress, onOpen, onClose,
}: MenuOptions) {
  const overlay = byId('main-menu');
  const card = need(overlay.querySelector<HTMLElement>('.menu-card'), '.menu-card missing from index.html');
  const pages = [...overlay.querySelectorAll<HTMLElement>('.menu-page')];
  const playBtn = need(overlay.querySelector<HTMLElement>('[data-act="play"]'), 'menu play button missing from index.html');
  const newGameBtn = overlay.querySelector<HTMLElement>('[data-act="new-game"]');
  const levelGrid = byId('menu-levels');
  const soundBtn = byId('menu-sound');
  const speedBtn = byId('menu-speed');
  const resetBtn = byId('menu-reset');
  let opened = false;
  let resetArmed = false;

  const behind = () => ([...document.body.children] as HTMLElement[]).filter((el) => el !== overlay);

  function showPage(name: string) {
    for (const p of pages) p.hidden = p.dataset.page !== name;
    card.classList.toggle('is-settings', name === 'settings');
    resetArmed = false;
    if (name === 'main') {
      const saved = hasProgress();
      playBtn.textContent = saved ? 'Weiterspielen' : 'Neues Spiel';
      if (newGameBtn) newGameBtn.hidden = !saved;
    }
    if (name === 'levels') renderLevels();
    if (name === 'settings') renderSettings();
  }

  function renderLevels() {
    levelGrid.innerHTML = '';
    levels.forEach((lvl, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `level-pill ${isSolved(lvl.id) ? 'solved' : ''}`;
      b.textContent = lvl.short;
      b.title = lvl.name;
      b.addEventListener('click', () => { close(); onLevel(idx); });
      levelGrid.appendChild(b);
    });
  }

  function renderSettings() {
    const muted = isMuted();
    soundBtn.textContent = muted ? 'Aus' : 'An';
    soundBtn.classList.toggle('is-on', !muted);
    const is2x = readStored('crease_speed') === '2';
    speedBtn.innerHTML = `<span class="${!is2x ? 'seg-active' : ''}">1×</span><span class="${is2x ? 'seg-active' : ''}">2×</span>`;
    resetBtn.textContent = resetArmed ? 'Wirklich zurücksetzen?' : 'Zurücksetzen';
  }

  // Also called while already open: the collection's close() clears inert on every body child, so the menu re-applies it.
  function open() {
    overlay.classList.remove('hidden');
    for (const el of behind()) el.inert = true;
    if (opened) return;
    opened = true;
    onOpen();
    showPage('main');
    card.focus({ preventScroll: true });
  }

  function close() {
    if (!opened) return;
    opened = false;
    overlay.classList.add('hidden');
    for (const el of behind()) el.inert = false;
    onClose();
  }

  overlay.addEventListener('click', (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'play') { close(); onPlay(); }
    else if (act === 'new-game') { close(); onNewGame(); }
    else if (act === 'tutorial') { close(); onTutorial(); }
    else if (act === 'collection') onCollection();
    else if (act === 'shop') onShop();
    else if (act === 'close') close();
    else if (act) showPage(act);
  });
  soundBtn.addEventListener('click', () => { onToggleMute(); renderSettings(); });
  speedBtn.addEventListener('click', () => {
    const mult = readStored('crease_speed') === '2' ? 1 : 2;
    writeStored('crease_speed', String(mult));
    onSpeedChange(mult);
    renderSettings();
  });
  resetBtn.addEventListener('click', () => {
    if (resetArmed) {
      onResetProgress();
      showPage('main');
      return;
    }
    resetArmed = true;
    renderSettings();
  });

  return { open, close, isOpen: () => opened };
}
