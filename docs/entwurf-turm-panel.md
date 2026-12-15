# Entwurf: Turm-Panel per Klick

Stand: 15.12.2026. Nur ein Entwurf, noch nichts gebaut.

## Ablauf

- **Klick auf einen eigenen Turm** öffnet ein kleines Panel direkt neben dem Turm. Es folgt dem Turm, wenn die Kamera sich dreht oder das Blatt umgedreht wird.
- Das Panel schließt sich mit Esc, mit ✕, mit einem Klick ins Leere oder mit einem Klick auf einen anderen Turm (dann wechselt es zu diesem Turm).
- Das Spiel läuft weiter. Zum Nachdenken gibt es die Taktik-Pause (P).
- Auf Touch-Geräten öffnet ein Tipp auf den Turm das Panel. Damit funktioniert Hochfalten zum ersten Mal auch ohne Tastatur.

**Konflikt:** Heute **dreht** ein Klick auf den Turm ihn um 90°. Das Drehen wandert in einen Knopf im Panel, die Taste R bleibt.

## Inhalt

1. **Kopf:** Name, Rolle, Stufen-Anzeige (●○○ Lv 1 von 3), beim Pinsel die gewählte Tinte.
2. **Tags** für alles, was den Turm gerade stärkt oder schwächt: 90°-Wand-Boost, Goldsiegel ★, Kirigami, Pergament, Blickrichtung, „ruht“.
3. **Werte mit Vorschau:** Schaden, Tempo, DPS, Reichweite, Splash. Daneben grün der Wert nach dem Hochfalten (→ 22). Auf Lv 3 entfällt die Vorschau.
4. **Kills:** ein kleiner neuer Zähler pro Turm, damit man sieht, welcher Turm wirklich arbeitet.
5. **Besonderheit** des Turms in einem Satz (der heutige `wallNote`).
6. **Knöpfe:**
   - **Hochfalten · 55**: Hauptknopf. Bei zu wenig Papier bleibt er klickbar, zeigt den Preis rot und meldet „Es fehlen 12 Papier“.
   - **Drehen**
   - **Auffalten +45**: zeigt die Erstattung. Bei Gratis-Türmen steht „+0“ da.
7. **Pinsel auf Lv 1:** Über dem Hochfalten-Knopf liegt die Tinten-Wahl. Gesperrte Tinten zeigen ein Schloss und das Puzzle, das sie freischaltet. Ein Satz erklärt die gewählte Tinte.
8. **Puzzles mit festen Türmen:** keine Knöpfe, nur Werte und der Hinweis „fest verankert“.

Die Tastenkürzel U, R und Rechtsklick bleiben und stehen klein unten im Panel.

## Umbau

- Die Rechnung aus `showTowerHoverInfo` (`main.js`) wird zu einer Funktion `towerStats(tower, level)`, die Panel und Hover-Info teilen. Die Vorschau ruft sie mit `level + 1` auf.
- Neues Element `#tower-panel` in `index.html`. Es wird jeden Frame über `worldPos` und die Kamera auf den Bildschirm projiziert und neu positioniert.
- Klick-Logik im Pointer-Handler: Klick auf einen Turm öffnet das Panel statt zu drehen. `isModalOpen()` bleibt unberührt, weil das Panel nicht modal ist.
- Werte werden nur neu gezeichnet, wenn sich etwas ändert (Papier, Stufe, Kills, Tags), nicht jeden Frame.
- Die Tinten-Wahl kommt erst mit dem Tinten-Umbau (`entwurf-pinselfarben.md`). Das Panel funktioniert auch ohne sie.
