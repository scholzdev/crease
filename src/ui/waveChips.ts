// What a wave brings, as the chips on the wave slip say it: "8× Käfer (100 HP)". The editor's wave list reads the same words.
import { t } from '../i18n.ts';
import { streamsOf } from '../levels.ts';
import type { Wave, WaveStream } from '../levels.ts';
import { ENEMIES, KAMIORU, lineup } from '../sim/enemies.ts';

export interface WaveChip {
  cls: string;
  text: string;
  title: string;
}

/** Every stream's chips in turn, the wave's gliders with the first. With several gates each walker chip names the gate it comes through. */
export function waveChips(w: Wave, gates = 1): WaveChip[] {
  return streamsOf(w).flatMap((st, i) => streamChips(st, i ? 0 : (w.gliderCount ?? 0)).map((c) =>
    gates > 1 && c.cls !== 'dot-glider' ? { ...c, text: t('Tor {n}: {what}', { n: (st.road ?? 0) + 1, what: c.text }) } : c));
}

function streamChips(w: WaveStream, gliders: number): WaveChip[] {
  const chips: WaveChip[] = [];
  const row = lineup(w);
  const [frogs, snails, sure] = (['frog', 'snail', 'chewer'] as const).map((kind) => row.filter((p) => p === kind).length);
  const totalNonBoss = Math.max(0, (w.boss ? Math.max(0, w.count - 1) : w.count) - frogs - snails);
  const uChance = w.undersideChance || 0;
  const cChance = w.chewerChance || 0;

  // The sure chewers walk on top whatever the rolls; only the others may turn out underside or chewers by chance.
  const walkers = totalNonBoss - sure;
  const sureChip = { cls: 'dot-chewer', text: `${sure}× ${t('Beißer')} (${w.hp} HP)`, title: t('Gräbt unterwegs ein Loch und wechselt auf die Unterseite!') };
  if (uChance >= 0.99) {
    if (walkers > 0) chips.push({ cls: 'dot-underside', text: t('{n}× Unterseite', { n: walkers }), title: t('Laufen unter dem Papier (180°-Flip nötig!)') });
    if (sure > 0) chips.push(sureChip);
  } else {
    const estUnder = Math.round(walkers * uChance);
    const estChew = Math.round((walkers - estUnder) * cChance);
    const estNorm = Math.max(0, walkers - estUnder - estChew);
    if (estNorm > 0) {
      const label = t(w.speed >= 2.2 ? 'Sprinter' : 'Käfer');
      chips.push({ cls: 'dot-normal', text: `${estNorm}× ${label} (${w.hp} HP)`, title: t('Normale Oberseiten-Käfer') });
    }
    if (sure > 0) chips.push(sureChip);
    if (estChew > 0) {
      chips.push({ cls: 'dot-chewer', text: `~${estChew}× ${t('Beißer')}`, title: t('Gräbt unterwegs ein Loch und wechselt auf die Unterseite!') });
    }
    if (estUnder > 0) {
      chips.push({ cls: 'dot-underside', text: `~${t('{n}× Unterseite', { n: estUnder })}`, title: t('Laufen unter dem Papier (180°-Flip nötig!)') });
    }
  }
  if (frogs) chips.push({ cls: 'dot-frog', text: `${frogs}× ${t('Frosch')} (${Math.round(w.hp * ENEMIES.frog.hp)} HP)`, title: t('Springt über jede Wand und jeden Grat auf seinem Weg. Am Boden trifft ihn alles, in der Luft kein Mörser.') });
  if (snails) chips.push({ cls: 'dot-snail', text: `${snails}× ${t('Schnecke')} (${Math.round(w.hp * ENEMIES.snail.hp)} HP)`, title: t('Langsam und zäh. Jede Wand und jeder Grat, den sie kreuzt, weicht durch und klappt auf.') });
  if (gliders > 0) {
    chips.push({ cls: 'dot-glider', text: `${gliders}× ${t('Flieger')}`, title: t('Fliegt geradeaus zum Lotus, über Straße und Grat hinweg. Die gestrichelte Linie zeigt, wo.') });
  }
  if (w.boss) {
    const kind = w.scorpionBoss ? 'scorpion' : w.hasamiBoss ? 'hasami' : w.kamioruBoss ? 'kamioru' : 'boss';
    const { hp, lives } = ENEMIES[kind];
    const [cls, name, title] = {
      boss: ['dot-boss', 'Boss', 'Gepanzerter Boss'],
      scorpion: ['dot-scorpion', t('Skorpion'), 'Langsam und schwer. Eine Wand, die allein steht, drückt er flach.'],
      hasami: ['dot-hasami', 'Hasami', 'Hasami, die Schere! Alle 9 s schneidet er die nächste Falz ab. Genug Treffer brechen den Schnitt.'],
      kamioru: ['dot-kamioru', 'Kami-Oru', 'Kami-Oru, der Faltdrache! An jeder Biegung der Straße bricht er die Falz auf, die ihm am nächsten liegt. Bei zwei Dritteln und bei einem Drittel seiner Kraft wirft er eine Haut ab: je drei Flieger.'],
    }[kind];
    chips.push({ cls, text: `1× ${name} (${Math.round(w.hp * hp)} HP)`, title: `${t(title)} · ${t('−{n} Leben', { n: lives })}` });
  }
  if (w.kamioruBoss) chips.push({ cls: 'dot-glider', text: `${KAMIORU.sheds.length}× ${t('Haut')} (${t('je {n} Flieger', { n: KAMIORU.skin })})`, title: t('Fliegt geradeaus zum Lotus, über Straße und Grat hinweg. Die gestrichelte Linie zeigt, wo.') });
  return chips;
}
