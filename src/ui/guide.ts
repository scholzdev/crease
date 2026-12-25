// A first hand on the paper: one line in the level slip that says which move comes next, only in the levels that bring a new one.
// It never holds the game up, and a level shows it once.
import { byId } from '../dom.ts';
import { t } from '../i18n.ts';
import { readStored, writeStored } from '../storage.ts';

type Move = 'foldAdded' | 'foldToggled' | 'waveStarted' | 'turned' | 'kirigamiCut' | 'towerPlaced' | 'towerRotated';
interface Step {
  text: string;
  until: Move;
  /** What to make glow. */
  at?: string;
}

export const GUIDES: Record<string, Step[]> = {
  klippe: [
    { text: 'Du hast eine Wand in der Hand. Fahr mit ihr über das Blatt und klicke eine Linie.', until: 'foldAdded', at: '.tool-btn.active' },
    { text: 'Wenn du so weit bist, starte die Welle. Verlieren kostet nichts.', until: 'waveStarted', at: '#btn-wave' },
  ],
  grat: [
    { text: 'Neu in der Mappe liegt der Pleat. Er staucht das Blatt zu einem Grat. Setz ihn auf eine Linie.', until: 'foldAdded', at: '.tool-btn.active' },
    { text: 'Ein Klick auf die Nummer klappt eine Falz auf und wieder zu. Auch mitten in der Welle.', until: 'foldToggled', at: '.crease-seal' },
  ],
  'zwei-seiten': [{ text: 'Dreh das Blatt um und sieh dir die Rückseite an. Taste F dreht es auch zurück.', until: 'turned', at: '#btn-flipview' }],
  froschteich: [{ text: 'Neu in der Mappe liegt die Schere. Ein Schnitt hebt ein einzelnes Feld samt Turm an, ohne eine Falz zu legen.', until: 'kirigamiCut', at: '.tool-btn[data-mode="kirigami"]' }],
  windmuehle: [
    { text: 'Neu in der Mappe liegt das Windrad. Stell es auf ein freies Feld.', until: 'towerPlaced', at: '.tool-btn[data-type="pinwheel"]' },
    { text: 'Es bläst dorthin, wohin es zeigt, und nimmt die Käfer mit. Zeig mit der Maus darauf und drück R, bis es richtig steht.', until: 'towerRotated' },
  ],
};

export function createGuide() {
  const line = byId('guide');
  const text = byId('guide-text');
  // '1' stands in saves that finished the old tutorial; those players know all of this.
  const stored = readStored('crease_tut_done') ?? '';
  const done = new Set(stored === '1' ? Object.keys(GUIDES) : stored.split(' ').filter(Boolean));
  let level = '';
  let steps: Step[] = [];

  function render() {
    document.querySelector('.guided')?.classList.remove('guided');
    line.hidden = !steps.length;
    if (!steps.length) return;
    text.textContent = t(steps[0].text);
    if (steps[0].at) document.querySelector(steps[0].at)?.classList.add('guided');
  }
  function remember(ids: string[]) {
    for (const id of ids) done.add(id);
    writeStored('crease_tut_done', [...done].join(' '));
  }
  byId('guide-skip').addEventListener('click', () => {
    remember(Object.keys(GUIDES));
    steps = [];
    render();
  });

  return {
    show(id: string) {
      level = id;
      steps = done.has(id) ? [] : [...(GUIDES[id] ?? [])];
      render();
    },
    saw(move: string) {
      const i = steps.findIndex((s) => s.until === move);
      if (i === -1) return;
      steps = steps.slice(i + 1); // a later move than the one asked for counts too
      if (!steps.length) remember([level]);
      render();
    },
    /** The level is won: whatever it wanted to show counts as seen. */
    finish() {
      remember([level]);
      steps = [];
      render();
    },
    reset() {
      done.clear();
      writeStored('crease_tut_done', '');
    },
  };
}
