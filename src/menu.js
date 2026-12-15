import { readStored, writeStored } from './storage.js';

// Hauptmenü: Spielen, Level wählen, Tutorial, Laden, Sammlung, Einstellungen.
export function createMenu({
  levels, isSolved, hasProgress, onPlay, onLevel, onTutorial, onCollection, onShop,
  isMuted, onToggleMute, onSpeedChange, onResetProgress, onOpen, onClose,
}) {
  const overlay = document.getElementById('main-menu');
  const card = overlay.querySelector('.menu-card');
  const pages = [...overlay.querySelectorAll('.menu-page')];
  const playBtn = overlay.querySelector('[data-act="play"]');
  const levelGrid = document.getElementById('menu-levels');
  const soundBtn = document.getElementById('menu-sound');
  const speedBtn = document.getElementById('menu-speed');
  const resetBtn = document.getElementById('menu-reset');
  let opened = false;
  let resetArmed = false;

  const behind = () => [...document.body.children].filter((el) => el !== overlay);

  function showPage(name) {
    for (const p of pages) p.hidden = p.dataset.page !== name;
    resetArmed = false;
    if (name === 'main') playBtn.textContent = hasProgress() ? 'Weiterspielen' : 'Spielen';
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
    soundBtn.textContent = `Ton: ${isMuted() ? 'aus' : 'an'}`;
    speedBtn.textContent = `Standard-Tempo: ${readStored('crease_speed') === '2' ? 2 : 1}×`;
    resetBtn.textContent = resetArmed ? 'Wirklich zurücksetzen? Nochmal klicken' : 'Fortschritt zurücksetzen';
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
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play') { close(); onPlay(); }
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
