# Entwurf: Pinsel-Farben freischalten

Stand: 15.12.2026. Nur ein Entwurf, noch nichts gebaut.

## Was schon da ist

Der Tinte-Turm (Kalligrafie-Pinsel, 75 Papier) kann als Baukasten-Modell geladen werden: `src/inkBrushVariants.js` mit den Modellen in `public/models/towers/ink-parts/`. Er besteht aus drei Teilen:

- **Basis:** Pinselhalter und Tintenfass, immer gleich.
- **Spitze:** 5 Farben.
- **Tinte im Fass:** 5 Farben, frei kombinierbar mit der Spitze (5 × 5 = 25 Looks).

| Schlüssel | Farbe | Besonderheit |
| --- | --- | --- |
| `indigo` | Tiefes Indigo | Standard, passt zur heutigen Tinte |
| `red` | Siegellack-Rot | |
| `gold` | Blattgold | glänzt (braucht das Umgebungslicht, Fix 3) |
| `turquoise` | Transparentes Türkis | durchscheinend |
| `ember` | Schwarz mit Glut-Rand | leuchtet |

Heute ist das Modul nirgends eingebunden. Das Spiel nutzt `createInkTowerMesh` aus `origamiModels.js`.

## Das eigentliche Problem

**Papier** (das Gold im Spiel) gilt nur für ein Level. Es wird bei jedem Levelstart zurückgesetzt. Damit kann man keinen Shop bezahlen, der über Levels hinweg gilt. Für Farben brauchen wir also eine von zwei Lösungen:

1. Etwas Dauerhaftes, das man über Levels hinweg sammelt (eine **zweite Währung**), oder
2. Freischaltung **ohne Währung**: Man bekommt eine Farbe für ein Ziel.

Dazu gibt es eine zweite Frage: **Ist die Farbe nur Optik, oder ändert sie das Spiel?**

## Drei Varianten

### A: Farben als Belohnung, kein Shop (kleinste Lösung)

- Jedes gelöste Puzzle schaltet eine Farbe frei (z. B. P2 → Rot, P4 → Türkis, P6 → Gold, P8 → Glut).
- In der Sammlung (oder im neuen Hauptmenü) wählt man Spitze und Tinte für den Tinte-Turm.
- Nur Optik, keine Werte ändern sich.
- **Aufwand:** klein. Es gibt keine neue Währung und nur einen gespeicherten Wert (`crease_ink_colors`). `solvedLevels` haben wir schon.
- **Gut:** kein Balancing-Risiko, und Puzzles bekommen einen Grund zum Lösen.
- **Schwach:** Nach P8 gibt es nichts mehr zu holen.

### B: Dauerhafte Währung und Shop

- Neue Währung, zum Beispiel **„Siegel“** (wie ein Hanko-Stempel) oder **„Tusche“**.
- Verdient wird sie beim Lösen eines Puzzles (erstes Mal mehr, Wiederholung weniger), mit Bonus für übrige Leben, plus pro Welle im freien Spiel.
- Ein Shop im Hauptmenü verkauft Spitzen und Tinten einzeln (z. B. 30–80 Siegel).
- Später lassen sich weitere Dinge verkaufen: Papiersorten fürs Brett, Skins für andere Türme.
- **Aufwand:** mittel. Gebraucht werden ein Währungsstand, ein Shop-Bildschirm, Preise und ein Kontostand im Menü.
- **Gut:** wächst mit, und das freie Spiel bekommt einen Dauerzweck.
- **Schwach:** Preise müssen ausbalanciert werden. Ohne genug Shop-Inhalt fühlt sich der Shop leer an.

### C: Farben mit Spielwirkung

Jede Farbe gibt dem Tinte-Turm einen Effekt, zum Beispiel:

| Farbe | Effekt |
| --- | --- |
| Rot | Säure: mehr Schaden über Zeit |
| Türkis | stärkere Verlangsamung |
| Gold | +Papier pro Treffer |
| Glut | Brand an der Spiegelstelle |

- Freischaltung über A oder B. Die Wahl erfolgt vor dem Level oder **im Level als Upgrade-Zweig** (bezahlt mit Papier, also ohne neue Währung).
- **Aufwand:** groß. Neue Effekte müssen gebaut werden, und alle 8 Puzzles brauchen neues Balancing (`verify_balance.mjs` erweitern).
- **Gut:** echte taktische Entscheidung, passt zum Puzzle-Charakter.
- **Schwach:** Die Puzzles sind auf genaue Lösungen abgestimmt. Neue Effekte können Lösungen brechen oder Abkürzungen schaffen.

## Meine Empfehlung

**A jetzt, B später, wenn es mehr zu kaufen gibt.**

- A kostet wenig, macht die 25 Looks sofort nutzbar und braucht keine Entscheidung über eine Währung.
- Die Wahl der Farbe kommt in die Sammlung (dort gibt es schon eine 3D-Vorschau mit Drehteller) oder unter „Einstellungen → Aussehen“ im Hauptmenü.
- Wenn später Brett-Papiersorten oder Turm-Skins dazukommen, lohnt sich eine Währung (B). Die schon freigeschalteten Farben bleiben dann einfach freigeschaltet.
- C nur, falls der Tinte-Turm spielerisch zu schwach oder zu eintönig ist. Das ist eine Balancing-Frage, keine Frage der Farben.

## Offene Fragen an dich

1. Nur Optik (A/B) oder Spielwirkung (C)?
2. Falls Währung: Name „Siegel“, „Tusche“ oder etwas anderes?
3. Sollen nur der Tinte-Turm Farben bekommen, oder später alle Türme?
4. Spitze und Tinte getrennt wählbar (25 Kombinationen) oder nur fertige Paare (5)?
