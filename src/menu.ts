// The title: play, folding book, collection, settings, and a new game that says what it costs.
import { readStored, writeStored } from './storage.ts';
import { getMusicVolume, setMusicVolume, getSfxVolume, setSfxVolume } from './audio.ts';
import { byId, need } from './dom.ts';
import { t } from './i18n.ts';
import { closeLayer, openLayer } from './ui/layers.ts';

export type MenuOptions = {
  /** A level is being played behind the title. */
  canResume: () => boolean;
  playLabel: () => string;
  onPlay: () => void;
  hasProgress: () => boolean;
  /** What a new game throws away, in one line. */
  lossText: () => string;
  onNewGame: () => void;
  onMap: () => void;
  onCollection: () => void;
  /** The page of custom levels opens. */
  onCustom: () => void;
  isMuted: () => boolean;
  onToggleMute: () => void;
  onSpeedChange: (mult: number) => void;
  /** Shadows or quality changed. */
  onGraphics: () => void;
};

export function createMenu({
  canResume, playLabel, onPlay, hasProgress, lossText, onNewGame, onMap, onCollection, onCustom, isMuted, onToggleMute, onSpeedChange, onGraphics,
}: MenuOptions) {
  const overlay = byId('main-menu');
  const card = need(overlay.querySelector<HTMLElement>('.menu-card'), '.menu-card missing from index.html');
  const pages = [...overlay.querySelectorAll<HTMLElement>('.menu-page')];
  const playBtn = need(overlay.querySelector<HTMLElement>('[data-act="play"]'), 'menu play button missing from index.html');
  const newGameBtn = need(overlay.querySelector<HTMLElement>('[data-act="new-game"]'), 'new-game button missing from index.html');
  const soundBtn = byId('menu-sound');
  const soundLabel = byId('menu-sound-label');
  const volMusicInput = byId<HTMLInputElement>('menu-vol-music');
  const volMusicVal = byId('menu-vol-music-val');
  const volSfxInput = byId<HTMLInputElement>('menu-vol-sfx');
  const volSfxVal = byId('menu-vol-sfx-val');
  const speedBtn = byId('menu-speed');
  const langBtn = byId('menu-lang');
  const shadowsBtn = byId('menu-shadows');
  const shadowsLabel = byId('menu-shadows-label');
  const qualityBtn = byId('menu-quality');
  const postBtn = byId('menu-post');
  const postLabel = byId('menu-post-label');
  const stabs = [...overlay.querySelectorAll<HTMLElement>('[data-stab]')];
  const spanes = [...overlay.querySelectorAll<HTMLElement>('[data-spane]')];
  let page = 'main';

  const showSettingsTab = (tab: string) => {
    stabs.forEach((b) => b.classList.toggle('is-active', b.dataset.stab === tab));
    spanes.forEach((p) => { p.hidden = p.dataset.spane !== tab; });
  };
  stabs.forEach((b) => b.addEventListener('click', () => showSettingsTab(b.dataset.stab || 'spiel')));

  function showPage(name: string) {
    page = name;
    for (const p of pages) p.hidden = p.dataset.page !== name;
    card.classList.toggle('is-settings', name === 'settings' || name === 'custom');
    if (name === 'main') {
      playBtn.textContent = playLabel();
      newGameBtn.hidden = !hasProgress();
    }
    if (name === 'new-game') byId('menu-loss').textContent = lossText();
    if (name === 'settings') renderSettings();
    if (name === 'custom') onCustom();
    (name === 'main' ? playBtn : card).focus({ preventScroll: true });
  }

  function updateSegment(btn: HTMLElement, labels: string[], activeIdx: number) {
    if (btn.children.length !== labels.length) btn.innerHTML = labels.map((l) => `<span>${l}</span>`).join('');
    [...btn.children].forEach((el, i) => el.classList.toggle('seg-active', i === activeIdx));
  }

  function renderSettings() {
    const muted = isMuted();
    soundBtn.classList.toggle('is-on', !muted);
    soundLabel.textContent = muted ? t('Aus') : t('An');
    for (const [input, val, volume] of [[volMusicInput, volMusicVal, getMusicVolume()], [volSfxInput, volSfxVal, getSfxVolume()]] as const) {
      const pct = Math.round(volume * 100);
      input.value = String(pct);
      val.textContent = `${pct}%`;
    }
    updateSegment(speedBtn, ['1×', '2×'], readStored('crease_speed') === '2' ? 1 : 0);
    updateSegment(langBtn, ['Deutsch', 'English'], readStored('crease_lang') === 'en' ? 1 : 0);
    const shadowsOn = readStored('crease_shadows') !== '0';
    shadowsBtn.classList.toggle('is-on', shadowsOn);
    shadowsLabel.textContent = shadowsOn ? t('An') : t('Aus');
    updateSegment(qualityBtn, [t('Hoch'), t('Mittel')], readStored('crease_quality') === 'med' ? 1 : 0);
    const postOn = readStored('crease_post') !== '0';
    postBtn.classList.toggle('is-on', postOn);
    postLabel.textContent = postOn ? t('An') : t('Aus');
  }

  const close = () => closeLayer(overlay);
  /** Escape: out of a page first, then back to the level if there is one. */
  const back = () => (page !== 'main' ? showPage('main') : canResume() && close());

  overlay.addEventListener('click', (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'play') canResume() ? close() : onPlay();
    else if (act === 'wipe') onNewGame();
    else if (act === 'map') onMap();
    else if (act === 'collection') onCollection();
    else if (act) showPage(act);
  });
  soundBtn.addEventListener('click', () => { onToggleMute(); renderSettings(); });
  volMusicInput.addEventListener('input', () => {
    setMusicVolume(Number(volMusicInput.value) / 100);
    volMusicVal.textContent = `${volMusicInput.value}%`;
  });
  volSfxInput.addEventListener('input', () => {
    setSfxVolume(Number(volSfxInput.value) / 100);
    volSfxVal.textContent = `${volSfxInput.value}%`;
  });
  speedBtn.addEventListener('click', () => {
    const next = readStored('crease_speed') === '2' ? '1' : '2';
    writeStored('crease_speed', next);
    onSpeedChange(Number(next));
    renderSettings();
  });
  langBtn.addEventListener('click', () => {
    writeStored('crease_lang', readStored('crease_lang') === 'en' ? 'de' : 'en');
    location.reload();
  });
  shadowsBtn.addEventListener('click', () => {
    writeStored('crease_shadows', readStored('crease_shadows') === '0' ? '1' : '0');
    onGraphics();
    renderSettings();
  });
  qualityBtn.addEventListener('click', () => {
    writeStored('crease_quality', readStored('crease_quality') === 'med' ? 'high' : 'med');
    onGraphics();
    renderSettings();
  });
  postBtn.addEventListener('click', () => {
    writeStored('crease_post', readStored('crease_post') === '0' ? '1' : '0');
    onGraphics();
    renderSettings();
  });

  return {
    open(page = 'main') {
      openLayer(overlay, back);
      showPage(page);
    },
  };
}
