// The level editor's words: the labels of a level file's fields, and the door's problem lines (src/levelFile.ts) in short
// German sentences. A line no row knows stays as the door wrote it. npm test provokes every problem the editor can cause and
// checks that a row here takes it.
import { t } from '../i18n.ts';

/** The label of each field the editor lets the player set, by its key in the level file. */
export const FIELD_LABELS: Record<string, string> = {
  name: t('Name'),
  goal: t('Ziel'),
  startPaper: t('Startpapier'),
  lives: t('Leben'),
  par: t('Par'),
  maxTowers: t('Höchstens Türme'),
  count: t('Anzahl'),
  hp: t('Lebenspunkte'),
  speed: t('Tempo'),
  interval: t('Abstand (s)'),
  frogCount: t('davon Frösche'),
  snailCount: t('davon Schnecken'),
  chewerCount: t('davon Beißer'),
  gliderCount: t('Flieger dazu'),
  undersideChance: t('Unterseite (%)'),
  road: t('Tor'),
};

const nth = (index: string) => Number(index) + 1;
/** Wave i, or its stream also[j], which the editor calls Zug j + 2. */
const where = (i: string, j?: string) => (j === undefined ? t('Welle {n}', { n: nth(i) }) : t('Welle {n}, Zug {m}', { n: nth(i), m: nth(j) + 1 }));

/** Where in the sheet a problem path points: "waves[1].hp" is "Welle 2, Lebenspunkte", "waves[1].also[0].hp" is "Welle 2, Zug 2, Lebenspunkte". */
function place(path: string): string {
  const wave = /^waves\[(\d+)\](?:\.also\[(\d+)\])?\.(\w+)$/.exec(path);
  if (wave) return t('{where}, {field}', { where: where(wave[1], wave[2]), field: FIELD_LABELS[wave[3]] ?? wave[3] });
  const hint = /^hints\[(\d+)\]$/.exec(path);
  if (hint) return t('Hinweis {n}', { n: Number(hint[1]) + 1 });
  return FIELD_LABELS[path] ?? path;
}

/** First match wins, so a narrower row stands before a wider one. */
const PROBLEMS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^towers\[\d+\]: stands on the road at tile (\d+,\d+)$/, (m) => t('Auf der Straße steht kein Turm (Feld {tile}).', { tile: m[1] })],
  [/^towers\[\d+\]: stands on wet paper at tile (\d+,\d+)$/, (m) => t('Auf nassem Papier steht kein Turm (Feld {tile}).', { tile: m[1] })],
  [/^towers\[\d+\]: a second tower on tile (\d+,\d+)$/, (m) => t('Auf Feld {tile} steht schon ein Turm.', { tile: m[1] })],
  [/^roads?(?:\[\d+\])?\[\d+\]: this end barely enters tile (\d+,\d+);/, (m) => t('Ein Ende der Straße streift Feld {tile} nur. Es gehört auf eine Feldmitte oder Feldkante.', { tile: m[1] })],
  [/^detour (\d+) on "([^"]+)": the level does not offer this fold$/, (m) => t('Umleitung {n} braucht die Falz {fold} im Angebot.', { n: m[1], fold: m[2] })],
  [/^detour (\d+) on "[^"]+": /, (m) => t('Umleitung {n} passt nicht mehr zur Straße.', { n: m[1] })],
  [/^folds: "([^"]+)" would carry or cover the gate or the lotus$/, (m) => t('Die Falz {fold}, die schon liegt, nähme Tor oder Lotus mit.', { fold: m[1] })],
  [/^road(?:s\[\d+\])?: must be a list of \d+ to (\d+) entries$/, (m) => t('Die Straße hat höchstens {max} Punkte.', { max: m[1] })],
  [/^roads\[(\d+)\]: ends at .*, not at the lotus/, (m) => t('Straße {n} endet nicht am Lotus. Jede Straße endet dort, wo Straße 1 endet.', { n: nth(m[1]) })],
  [/^roads\[(\d+)\]: has no tile of its own before the lotus$/, (m) => t('Straße {n} hat kein eigenes Feld vor dem Lotus.', { n: nth(m[1]) })],
  [/^roads\[(\d+)\] and roads\[(\d+)\] share tile (.+): roads meet only at the lotus$/, (m) => t('Straße {a} und Straße {b} teilen sich Feld {tile}. Straßen treffen sich nur am Lotus.', { a: nth(m[1]), b: nth(m[2]), tile: m[3] })],
  [/^detours: not supported yet on a level with several roads$/, () => t('Umleitungen gibt es nur auf einem Blatt mit einer Straße.')],
  [/^waves\[(\d+)\](?:\.also\[(\d+)\])?: Kami-Oru is not supported yet on a level with several roads$/, (m) => t('{where}: Kami-Oru kommt nur auf einem Blatt mit einer Straße.', { where: where(m[1], m[2]) })],
  [/^waves\[(\d+)\]\.also\[(\d+)\]: (Kami-Oru|Hasami) walks only in the first stream of a wave$/, (m) => t('{where}: {boss} läuft nur in Zug 1.', { where: where(m[1], m[2]), boss: m[3] })],
  [/^waves: must be a list of (\d+) to (\d+) entries$/, (m) => t('Ein Blatt hat {min} bis {max} Wellen.', { min: m[1], max: m[2] })],
  [/^waves\[(\d+)\]: a wave needs at least one enemy/, (m) => t('Welle {n} braucht mindestens einen Gegner.', { n: nth(m[1]) })],
  [/^waves\[(\d+)\](?:\.also\[(\d+)\])?: a boss walks as one of count/, (m) => t('{where}: Der Boss läuft als einer der Anzahl mit, die Anzahl muss also mindestens 1 sein.', { where: where(m[1], m[2]) })],
  [/^waves\[(\d+)\](?:\.also\[(\d+)\])?: the boss, frogs, snails and chewers need (\d+) places, but count is (\d+)$/, (m) => t('{where}: Boss, Frösche, Schnecken und Beißer brauchen {need} Plätze, die Anzahl ist {count}.', { where: where(m[1], m[2]), need: m[3], count: m[4] })],
  [/^(waves\[\d+\](?:\.also\[\d+\])?\.\w+): more than count \((\d+)\)$/, (m) => t('{field}: höchstens so viele wie die Anzahl ({count}).', { field: place(m[1]), count: m[2] })],
  [/^(waves\[\d+\](?:\.also\[\d+\])?\.undersideChance): must be a number from/, (m) => t('{field}: von 0 bis 100.', { field: place(m[1]) })],
  [/^(.+): must be a whole number from (\S+) to (\S+)$/, (m) => t('{field}: eine ganze Zahl von {min} bis {max}.', { field: place(m[1]), min: m[2], max: m[3] })],
  [/^(.+): must be a number from (\S+) to (\S+)$/, (m) => t('{field}: eine Zahl von {min} bis {max}.', { field: place(m[1]), min: m[2], max: m[3] })],
  [/^hints: must be a list of/, () => t('Hinweise: keiner oder zwei bis drei.')],
  [/^(.+): must be a text of 1 to (\d+) characters$/, (m) => t('{field}: 1 bis {max} Zeichen.', { field: place(m[1]), max: m[2] })],
  [/^(.+): must not contain control characters/, (m) => t('{field}: ohne „<“ und „>“.', { field: place(m[1]) })],
  [/^the game cannot set this level up: /, () => t('So lässt sich das Blatt nicht aufbauen.')],
];

/** A problem line of the door as the editor says it; a line no row knows stays English. */
export function inGerman(line: string): string {
  for (const [pattern, say] of PROBLEMS) {
    const m = pattern.exec(line);
    if (m) return say(m);
  }
  return line;
}
