// The browser can take the graphics away at any time. Then the game waits, says so, and goes on only when the player says so.
import * as THREE from 'three';
import { t } from '../i18n.ts';

const GIVE_UP_MS = 5000;

/** A dialog in the browser's top layer, so it also covers the menu and the collection. Built when needed, because those make everything in the body inert. */
function createNotice() {
  const box = document.createElement('dialog');
  box.className = 'overlay-card gpu-notice';
  box.addEventListener('cancel', (e) => e.preventDefault());
  box.addEventListener('keydown', (e) => e.stopPropagation()); // no game keys from in here
  return {
    say(title: string, text: string, button?: { label: string; onClick: () => void }) {
      const h2 = document.createElement('h2');
      const p = document.createElement('p');
      h2.textContent = title;
      p.textContent = text;
      box.setAttribute('aria-label', title);
      box.replaceChildren(h2, p);
      if (!box.isConnected) document.body.append(box);
      if (!box.open) box.showModal();
      if (!button) return;
      const b = document.createElement('button');
      b.className = 'btn-primary';
      b.textContent = button.label;
      b.addEventListener('click', button.onClick);
      box.append(b);
      b.focus();
    },
    close() {
      box.close(); // before it goes, or it would count as open next time and not cover the page
      box.remove();
    },
  };
}
const reload = () => ({ label: t('Neu laden'), onClick: () => location.reload() });

/** The game's renderer, or a message in place of an empty page. */
export function createRendererOrSay(parameters: THREE.WebGLRendererParameters) {
  try {
    return new THREE.WebGLRenderer(parameters);
  } catch (error) {
    createNotice().say(
      t('CREASE kann hier nicht zeichnen'),
      t('Dein Browser gibt dem Spiel keine 3D-Grafik (WebGL 2). Schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser.'),
      reload()
    );
    throw error;
  }
}

/** `rebuild` draws again what lived only on the graphics card; three uploads the rest by itself. */
export function createGpuGuard(renderer: THREE.WebGLRenderer, rebuild: () => void) {
  const notice = createNotice();
  let holds = false;
  let giveUp: number | undefined;

  // Added after three's own listeners, so three is ready again when `rebuild` runs.
  renderer.domElement.addEventListener('webglcontextlost', () => {
    holds = true;
    clearTimeout(giveUp);
    notice.say(t('Kurze Pause'), t('Die Grafik ist gerade weg. Dein Spiel steht still, bis sie wieder da ist.'));
    giveUp = window.setTimeout(() => {
      notice.say(t('Die Grafik kommt nicht zurück'), t('Lade die Seite neu. Gelöste Puzzles sind gespeichert, dieses Level beginnt von vorn.'), reload());
    }, GIVE_UP_MS);
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    clearTimeout(giveUp);
    rebuild();
    notice.say(t('Alles wieder da'), t('Das Spiel wartet auf dich.'), {
      label: t('Weiter'),
      onClick() {
        holds = false;
        notice.close();
      },
    });
  });

  return {
    /** True from the loss until the player goes on: no time passes and the board takes no input. */
    holds: () => holds,
  };
}
