import { readStored, writeStored } from './storage.ts';
import { getMusicVolume, setMusicVolume, getSfxVolume, setSfxVolume } from './audio.ts';
import { byId, need } from './dom.ts';
import type { Level } from './levels.ts';
import { t } from './i18n.ts';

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
  const soundLabel = document.getElementById('menu-sound-label');
  const volMusicInput = document.getElementById('menu-vol-music') as HTMLInputElement | null;
  const volMusicVal = document.getElementById('menu-vol-music-val');
  const volSfxInput = document.getElementById('menu-vol-sfx') as HTMLInputElement | null;
  const volSfxVal = document.getElementById('menu-vol-sfx-val');
  const speedBtn = byId('menu-speed');
  const resetBtn = byId('menu-reset');
  const langBtn = document.getElementById('menu-lang');
  const shadowsBtn = document.getElementById('menu-shadows');
  const shadowsLabel = document.getElementById('menu-shadows-label');
  const qualityBtn = document.getElementById('menu-quality');
  const stabs = [...overlay.querySelectorAll<HTMLElement>('[data-stab]')];
  const spanes = [...overlay.querySelectorAll<HTMLElement>('[data-spane]')];
  let opened = false;
  let resetArmed = false;

  const showSettingsTab = (tab: string) => {
    stabs.forEach((b) => b.classList.toggle('is-active', b.dataset.stab === tab));
    spanes.forEach((p) => { p.hidden = p.dataset.spane !== tab; });
  };
  stabs.forEach((b) => b.addEventListener('click', () => showSettingsTab(b.dataset.stab || 'spiel')));

  const behind = () => ([...document.body.children] as HTMLElement[]).filter((el) => el !== overlay);

  function showPage(name: string) {
    for (const p of pages) p.hidden = p.dataset.page !== name;
    card.classList.toggle('is-settings', name === 'settings');
    resetArmed = false;
    if (name === 'main') {
      const saved = hasProgress();
      playBtn.textContent = saved ? t('Weiterspielen') : t('Neues Spiel');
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
      b.textContent = t(lvl.short);
      b.title = t(lvl.name);
      b.addEventListener('click', () => { close(); onLevel(idx); });
      levelGrid.appendChild(b);
    });
  }

  function updateSegment(btn: HTMLElement | null, labels: string[], activeIdx: number) {
    if (!btn) return;
    if (btn.children.length !== labels.length) {
      btn.innerHTML = labels.map((l) => `<span>${l}</span>`).join('');
    }
    [...btn.children].forEach((el, i) => {
      el.classList.toggle('seg-active', i === activeIdx);
    });
  }

  function renderSettings() {
    const muted = isMuted();
    soundBtn.classList.toggle('is-on', !muted);
    if (soundLabel) soundLabel.textContent = muted ? t('Aus') : t('An');
    if (volMusicInput) {
      const pct = Math.round(getMusicVolume() * 100);
      volMusicInput.value = String(pct);
      if (volMusicVal) volMusicVal.textContent = `${pct}%`;
    }
    if (volSfxInput) {
      const pct = Math.round(getSfxVolume() * 100);
      volSfxInput.value = String(pct);
      if (volSfxVal) volSfxVal.textContent = `${pct}%`;
    }

    const sp = readStored('crease_speed') || '1';
    updateSegment(speedBtn, ['0.5×', '1×', '2×'], sp === '0.5' ? 0 : sp === '2' ? 2 : 1);

    const lang = readStored('crease_lang') || 'de';
    updateSegment(langBtn, ['Deutsch', 'English'], lang === 'en' ? 1 : 0);

    const shadowsOn = readStored('crease_shadows') !== '0';
    if (shadowsBtn) shadowsBtn.classList.toggle('is-on', shadowsOn);
    if (shadowsLabel) shadowsLabel.textContent = shadowsOn ? t('An') : t('Aus');

    const qual = readStored('crease_quality') || 'high';
    updateSegment(qualityBtn, [t('Hoch'), t('Mittel')], qual === 'med' ? 1 : 0);

    resetBtn.textContent = resetArmed ? t('Wirklich zurücksetzen?') : t('Zurücksetzen');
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
  volMusicInput?.addEventListener('input', () => {
    const pct = Number(volMusicInput.value);
    setMusicVolume(pct / 100);
    if (volMusicVal) volMusicVal.textContent = `${pct}%`;
  });
  volSfxInput?.addEventListener('input', () => {
    const pct = Number(volSfxInput.value);
    setSfxVolume(pct / 100);
    if (volSfxVal) volSfxVal.textContent = `${pct}%`;
  });
  speedBtn.addEventListener('click', () => {
    const cur = readStored('crease_speed') || '1';
    const next = cur === '0.5' ? '1' : cur === '1' ? '2' : '0.5';
    writeStored('crease_speed', next);
    onSpeedChange(Number(next));
    renderSettings();
  });
  langBtn?.addEventListener('click', () => {
    const cur = readStored('crease_lang') || 'de';
    writeStored('crease_lang', cur === 'de' ? 'en' : 'de');
    location.reload();
  });
  shadowsBtn?.addEventListener('click', () => {
    const cur = readStored('crease_shadows') !== '0';
    writeStored('crease_shadows', cur ? '0' : '1');
    renderSettings();
  });
  qualityBtn?.addEventListener('click', () => {
    const cur = readStored('crease_quality') || 'high';
    writeStored('crease_quality', cur === 'high' ? 'med' : 'high');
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
