# Entwurf: Origami-Laden nach jedem Level

Stand: 15.12.2026. Erste Version gebaut (Tinten, Falten, Werkstatt) in `src/shop.js`. Papiersorten fehlen noch.

## Entschieden

- Der Laden **ersetzt** die Tinten-Freischaltung per Puzzle. Das Puzzle gibt nur das Recht zum Kaufen.
- Jede Tinte wird **einmal** gekauft und ist dann für immer bei jedem Pinsel wählbar. Im Level kostet nur das Hochfalten Papier, wie bisher.
- **Papiersorten kommen später**, die erste Version hat Tinten, Werkstatt und Falten.
- **Falt-Käufe gelten immer**, auch in den Puzzles. Werkstatt-Boni nur im freien Spiel.
- **Nach jedem gewonnenen Level** kommt kein Laden mehr, sondern ein Popup „Level geschafft – Wähle 1 von 3 Karten“. Die Karten sind zufällige, noch nicht besessene Laden-Waren, gratis. „Überspringen“ gibt +25 Papier im nächsten Level. Siegel gibt es weiter, der Laden ist über das Hauptmenü erreichbar.

## Wann

- Nach jedem **gelösten** Puzzle ersetzt der Laden den heutigen Sieg-Bildschirm. Unten stehen „Nochmal“ und „Weiter zu P4“.
- Nach einer Niederlage gibt es keinen Laden, nur „Nochmal“ wie heute.
- **Freies Spiel:** Der Laden kommt am Ende eines Laufs, gewonnen oder verloren. Zwischen den Wellen bleibt die Relikt-Wahl.
- Zusätzlich ist der Laden über das Hauptmenü erreichbar, ohne dass man etwas verdient.

## Währung: Siegel

Papier gilt nur im Level und taugt deshalb nicht als Ladenwährung. Neu ist eine dauerhafte Währung, gespeichert in `crease_seals`.

| Quelle | Siegel |
| --- | --- |
| Puzzle gelöst | +10 |
| je übrigem Leben | +2 |
| erstes Lösen dieses Puzzles | +6 |
| Wiederholung | nur 30 % davon, damit sich Farmen nicht lohnt |
| freies Spiel | +3 je überstandener Welle |

Ein voller Durchlauf P1–P8 bringt grob 200–250 Siegel. Das reicht für etwa die Hälfte des Ladens. Den Rest gibt es durch bessere Läufe und das freie Spiel.

## Regale

1. **Tinten** (Vorschlag: statt der heutigen Freischaltung per Puzzle)
   - Das Puzzle gibt nur das **Recht zum Kaufen** (Glut „ab P8“). Gekauft wird mit Siegeln: Rot 25, Türkis 40, Gold 50, Glut 60.
2. **Werkstatt:** dauerhafte kleine Boni, **nur im freien Spiel**, damit die Puzzle-Lösungen exakt bleiben.
   - Dickeres Papier: +15 Start-Papier (30)
   - Sauberes Auffalten: 90 % statt 75 % Erstattung (45)
   - Vierte Relikt-Karte: Wahl aus 4 statt 3 (60)
3. **Falten** (neu, 15.12.): Mehr Spielraum beim Falten, einmal gekauft und dann dauerhaft. **Gilt immer, auch in den Puzzles** (entschieden).
   - In den Puzzles wirken davon heute nur „Größeres Blatt“ und „Geübte Hand“. Knick-Grenze und Preisanstieg gibt es dort nicht.
   - Der Balance-Test prüft das Flip-Spammen mit „Geübte Hand“ (2,4 s): in P6, dem einzigen Puzzle mit Flip, und im freien Spiel. Beides muss weiter verloren gehen.
   - Zähes Papier: 4 statt 3 Knicke pro Falz, bevor sie reißt (35)
   - Größeres Blatt: 6 statt 5 eigene Falzlinien (50)
   - Weiche Faser: jede weitere Falz kostet nur +15 % statt +25 % mehr (40)
   - Geübte Hand: kürzere Wartezeit nach dem Umklappen, 0,8 s statt 1,1 s und beim Flip 2,4 s statt 3,2 s (45)
   - Neue Falz-Art freischalten (z. B. Gratwächter-Wand, Doppel-Pleat), wenn es später neue Falten gibt
4. **Papiersorten fürs Brett** (später): nur Optik.
   - Kraftpapier (25), Shibori-Indigo (50)
   - Später auch Turm-Skins.

## Umbau (grob)

- `src/shop.js` mit den Waren, Preisen, `buy(id)` und `owns(id)`. Gespeichert über `readStoredList` / `writeStored`.
- Ein Laden-Overlay in `index.html`, aufgebaut wie das Hauptmenü (`menu.js`).
- `showEndScreen(true)` öffnet den Laden mit der Siegel-Abrechnung statt des Sieg-Overlays.
- `inkUnlocked()` prüft zusätzlich `owns('ink-red')` usw.
- Die Werkstatt-Boni greifen in `loadLevel` (Start-Papier), `refundFor` und der Relikt-Wahl, jeweils nur bei `currentLevel.short === 'Frei'`.
- Papiersorten brauchen neue Brett-Texturen (`paperMaterials.js`). Das ist der größte Einzelposten.

## Fragen zum Besprechen

1. Ersetzt der Laden die Tinten-Freischaltung per Puzzle, oder kommen Tinten weiter gratis und der Laden verkauft nur anderes?
2. Werkstatt-Boni nur im freien Spiel, oder auch in Puzzles? Dann müssten die Puzzles neu ausbalanciert werden.
3. Name der Währung: Siegel, Tusche, Kraniche …?
4. Fester Katalog oder wechselnde Angebote (z. B. 3 zufällige Waren pro Besuch)?
5. Gehören Papiersorten und Turm-Skins in die erste Version, oder erst Tinten und Werkstatt?
