# CREASE: Audit

Stand: 25.12.2026, Arbeitsstand auf Basis von Commit `183e1f2` mit 49 nicht committeten Einträgen. Zeilenangaben beziehen sich auf diesen Stand.

**Maßstab:** Kann ein Streamer das Spiel zwei Stunden spielen und dabei Spaß haben?

## Kurzfassung

Die Faltmechanik ist das Beste am Spiel, und sie funktioniert. Das Spiel verlangt sie aber zu selten. Im Freien Spiel gewinnt man alle acht Wellen, ohne in einer Welle eine Falz umzuklappen. Die 180°-Klappe ist dort zu fast drei Vierteln verboten. In der Kampagne ist jedes Blatt nach dem Lösen vorbei.

Das ist ein Problem des Spieldesigns. TypeScript und Three.js bleiben.

| # | Befund | Schwere |
|---|---|---|
| 1 | Falten entscheidet das Freie Spiel nicht | hoch |
| 2 | 180°-Klappen sind meist verboten | hoch |
| 3 | 180° zeigt nicht, was es tut oder warum es nicht geht | hoch |
| 4 | Kein Lauf ist wirklich neu | hoch |
| 5 | Der größte Teil des Codes ist nicht gesichert | hoch |
| 6 | Treffer und Verluste spürt man kaum | mittel |
| 7 | Türme spielen in der Kampagne fast keine Rolle | mittel |
| 8 | Türme werden unbemerkt stärker, auch in Rätseln | mittel |
| 9 | Meldungen, Steuerung und Lesbarkeit | mittel |
| 10 | Kleinere Fehler und Ballast | niedrig |
| 11 | Herkunft von Musik, Bildern und Modellen ist offen | vor Release klären |

## Was gut ist

- **Das Falten.** Vorschau, Bewegung und Ergebnis der 90°-Wand sind sofort verständlich. In Level 1 sieht man direkt, dass die Mörser von der Wand aus weiter reichen.
- **Der Look.** Papier, Licht und Menüs wirken wie aus einem Guss.
- **Die Grundlage im Code.** Die Spielregeln laufen getrennt von der Grafik in festen Schritten von 1/60 Sekunde (`src/sim/sim.ts:21`). Neue Regeln lassen sich deshalb automatisch testen.
- **Ideen, die schon gebaut sind.** Zehn Türme, 17 Karten, drei besondere Bosse, fünf Tinten, ein Level-Editor und Unterstützung für mehrere Straßen.

## Befunde

### 1. Falten entscheidet das Freie Spiel nicht

Zwei Läufe mit einer Helferroutine, die baut und Wellen startet:

| Lauf | Aufbau | Ergebnis |
|---|---|---|
| A | Türme, eine Wand, eine Klappe, beide in den Wellen umgelegt, keine Laterne | Verloren in Welle 4. Alle 10 Leben gingen an Käfer unter dem Blatt. |
| B | Türme, zwei Laternen, eine Wand, die nie bewegt wurde | Gewonnen mit 10 von 10 Leben und 1692 Papier übrig. |

In Lauf B haben die Laternen gereicht, um die Käfer unter dem Blatt zu treffen. Gegen Ende waren alle anderen Türme voll ausgebaut, und das Papier stapelte sich: 332 vor Welle 7, 947 vor Welle 8, 1692 am Schluss.

**Ziel für den Umbau:** Ein Lauf ohne Umklappen muss verloren gehen. Das lässt sich mit derselben Routine automatisch prüfen.

### 2. 180°-Klappen sind meist verboten

Gezählt auf dem Blatt des Freien Spiels vor der ersten Welle, mit genug Papier:

| Falz | Linien | erlaubt | verboten |
|---|---|---|---|
| 180°-Klappe | 40 | 11 | 27 wegen Tor oder Lotus, 2 wegen eines Turms |
| 90°-Wand | 40 | 38 | 2 wegen eines Turms |
| Pleat | 24 | 23 | 1 wegen eines Turms |

Von den 11 erlaubten Klappen dreht nur eine (`flip d=4,-4`) ein Stück Straße um, und zwar 13 % davon. Die anderen zehn klappen leeres Papier um.

Der Grund ist eine einzige Regel: Eine Klappe darf Tor und Lotus weder mitnehmen noch zudecken (`src/sim/rules.ts:226-227`).

**Vorschlag:** Tor und Lotus bekommen einen Ausschnitt in der Klappe. Damit fällt der häufigste Grund für ein Verbot weg.

### 3. 180° zeigt nicht, was es tut oder warum es nicht geht

- **Verboten sieht aus wie erlaubt.** Die Vorschau prüft nur Türme und doppelte Falzen (`src/main.ts:1065`). Bei Tor und Lotus kommt die Absage erst nach dem Klick.
- **Die Straße fehlt in der Vorschau.** Goldene Umleitungen werden gezeigt (`src/view/paper.ts:592-596`), das ist in Level 6 sehr gut gelungen. Bei normalen Straßen ist die Klappe nur eine leere dunkle Fläche, zum Beispiel in Level 5.
- **Zu frühes Drücken bleibt ohne Erklärung.** Nach dem Umlegen ist eine Klappe 3,8 Sekunden gesperrt, eine Wand 1,1 Sekunden (`src/sim/sim.ts:269`). Es gibt nur einen Ton und ein Zucken in der Leiste, keinen Text (`src/main.ts:568-580`). In Level 6 hat mich das ein Leben gekostet.
- **Die beste Wirkung geht unter.** Eine zuklappende Klappe macht 30 Schaden und betäubt 0,85 Sekunden (`src/sim/sim.ts:357-362`). Dazu gibt es einen Ring, einen Ton und eine kurze Meldung. Das passiert aber höchstens alle 6 Sekunden, dazwischen klappt sie ohne Schaden zu.
- **Der Lohn fehlt im Bild.** Eine Wand ragt auf und gibt sichtbar Reichweite. Eine Klappe macht das Blatt kleiner und dunkler.

Der letzte Punkt ist meine Einschätzung, die anderen sind im Code belegt. Welcher davon dein Gefühl trifft, zeigt erst das Spielen mit einer geänderten Fassung.

### 4. Kein Lauf ist wirklich neu

- Das Freie Spiel hat eine feste Straße und acht feste Wellen (`src/levels.ts:668-707`). Zufällig sind die Karten, die neuen Blattstücke und die Art mancher Käfer.
- Lauf B dauerte rund 2,5 Minuten Spielzeit bei normalem Tempo, ohne Bedenkzeit.
- Die Kampagne hat 16 Blätter mit zusammen 28 Wellen. Die reine Wellenzeit liegt geschätzt bei 10 Minuten, berechnet aus Weglänge, Tempo und Abstand der Käfer. Das Knobeln kommt dazu.
- Es gibt keinen Endlosmodus, keine Punkte, keine Tagesaufgabe und keine Bestenliste.
- Das Freie Spiel öffnet sich erst nach Blatt II.

### 5. Der größte Teil des Codes ist nicht gesichert

- Von 103 Skriptdateien in `src` und `scripts` sind 24 in Git. Ganze Ordner fehlen dort, etwa `src/sim`, `src/ui` und `src/view`.
- Der letzte Commit ist vom 16.12.2026. Ein GitHub-Repo oder eine andere Kopie ist nicht eingetragen.
- Ohne Commit und GitHub-Repo kann auch keine Cloud-Session mit dem Projekt arbeiten.

**Vorschlag:** Vor jeder weiteren Änderung committen und in ein privates Repo hochladen.

### 6. Treffer und Verluste spürt man kaum

Erreicht ein Käfer den Lotus, gibt es einen Ton, der Lotus zittert etwa eine Sekunde, und der Zähler sinkt (`src/main.ts:687-691`). Es gibt kein Wackeln, keine Partikel und keine Meldung. Gerade diese Momente braucht ein Stream.

### 7. Türme spielen in der Kampagne fast keine Rolle

- In 14 von 16 Leveln sind Türme gesperrt. Bauen darf man nur in „Sichtlinie“ und „Windmühle“.
- Gratwächter und Klappmaul kommen in keinem Level vor, der Tacker nur in „Sichtlinie“.
- Deine eigene Notiz markiert „Zwei Seiten“ und „Rorschach“ zur Überarbeitung, und bei Kami-Oru war Welle 2 nicht verständlich (`docs/campaign-plan.md`).

### 8. Türme werden unbemerkt stärker, auch in Rätseln

Abschüsse geben dauerhaft bis zu 12 % Schaden, dazu bis zu 36 % bis zum Neuladen (`src/sim/progression.ts:7-28`). Beides zählt auch in den Rätseln der Kampagne (`src/main.ts:592-603`). Ein knapp berechnetes Rätsel kann dadurch leichter werden als geplant.

**Vorschlag:** Diese Boni nur im Freien Spiel gelten lassen.

### 9. Meldungen, Steuerung und Lesbarkeit

- **Meldungen überschreiben sich.** Es gibt nur einen Platz für 2,4 Sekunden (`src/main.ts:1747-1752`).
- **Die Hilfe ist unvollständig.** Der Reiter „Steuerung“ nennt vier Eingaben. Es fehlen Leertaste, 1 bis 9, F, P, U, C, M, Esc und Strg/Cmd+Z.
- **Schrift bis hinunter zu 9 px** (`src/hud.css:415`, `src/style.css:1250`). In einem Stream ist das nicht lesbar.
- **„Bewegung reduzieren“ gilt nicht für Partikel.** `src/view/fx.ts` prüft die Einstellung nicht.
- **„Weiche Faser“ verspricht zu viel.** Der Kauf steht im Regal für jedes Blatt, wirkt aber nur im Freien Spiel (`src/shop.ts:23`, `src/sim/rules.ts:262-265`).

### 10. Kleinere Fehler und Ballast

| Stelle | Problem |
|---|---|
| `src/shop.ts:68-74` | Gold wird vor dem Kauf gespeichert, und Speicherfehler werden verschluckt. Ist der Speicher voll, kann das Gold weg sein und der Kauf fehlen. |
| `src/mastery.ts:12-19` | Gespeicherte Werte werden nicht geprüft. Ein beschädigter Spielstand kann falsche Zahlen liefern. |
| `src/view/units.ts:619` | Tintenpfützen wachsen auf schnellen Monitoren schneller. Nur sichtbar, ohne Wirkung auf die Regeln. |
| `public/models` | 19 MB Modelle landen in jedem Build. Das Spiel lädt keines davon, nur das Modell-Labor. |
| `public/textures`, `public/ui/cards/icons` | Drei Texturen (2,1 MB) und sechs JPG-Icons (2,2 MB) werden nirgends benutzt. |
| `src/main.ts` | 2.323 Zeilen mit 42 veränderlichen Variablen auf oberster Ebene. Nur dort aufteilen, wo ein Umbau es braucht. |

### 11. Herkunft von Musik, Bildern und Modellen ist offen

- Für die Musik (`public/audio/main_loop.m4a`) steht nirgends eine Quelle oder Lizenz.
- Texturen und Konzeptbilder sind laut Notizen mit „Nano Banana 3“ erzeugt.
- Ein Notebook erzeugt Modelle mit Hunyuan3D-2. Ob die Modelle im Repo daraus stammen, ist nicht belegt. Lizenz und erlaubte Länder vor dem Release prüfen.
- Es gibt keine Datei mit Lizenzen oder Quellen.

## Technischer Zustand

| Prüfung | Ergebnis |
|---|---|
| Typecheck | bestanden |
| Build | bestanden, 1,04 MB JavaScript (331 kB komprimiert), 43 MB gesamt |
| Tests | vollständiger Lauf noch nicht abgeschlossen. Nach 10 Minuten: 307 bestanden, 0 fehlgeschlagen |
| Automatische Prüfung auf GitHub (CI) | nicht vorhanden |
| README, `CLAUDE.md`, festgelegte Node-Version | nicht vorhanden |

## Empfehlung

**Erst sichern, dann einen Lauf-Modus als Prototyp bauen.** Er baut auf dem Freien Spiel auf:

1. **Drei Blätter pro Lauf** mit wechselnden Straßen, je einem Boss und Karten, die das Falten verstärken. Ziel: 20 bis 30 Minuten.
2. **180° reparieren:** Ausschnitt für Tor und Lotus, Rückseite immer in der Vorschau, Verbotenes vor dem Klick klar erkennbar, deutliche Sperrzeit.
3. **Drei Twists:**
   - **Klatsche:** Die Klappe zerquetscht alles darunter. Mehr Käfer auf einmal geben mehr Papier.
   - **Murmel:** Eine Kugel rollt dorthin, wohin das Blatt gefaltet wird, und überrollt Käfer.
   - **Locher:** Durch Löcher fallen Käfer auf die andere Blattseite.
4. **Wucht:** deutliche Reaktion bei Verlust, Bosstod und großen Klatschern.

**Der Prototyp ist gelungen, wenn** ein Lauf ohne Umklappen verloren geht und du nach einem Lauf sofort noch einen willst.

### Offene Entscheidung

Der Kampagnenplan sieht 36 Level vor. Beides gleichzeitig ist zu viel.

| Weg | Dafür | Dagegen |
|---|---|---|
| **Prototyp zuerst** (Empfehlung) | Zeigt früh, ob das Spiel zwei Stunden trägt. Twists sind später in Leveln nutzbar. | Die Kampagne wartet. |
| **36 Level zuerst** | Mehr Inhalt, der Plan steht schon. | Wenig Grund, nochmal zu spielen. Ob das Falten trägt, bleibt offen. |

### Danach: Cloud

1. Privates GitHub-Repo.
2. Cloud-Umgebung mit Node 24. Typecheck, Tests und Build brauchen laut Code kein macOS, ausprobiert ist das noch nicht. Nur `scripts/generate_puzzles.ts` erwartet Chrome am Mac-Pfad, das lässt sich über `CHROME` ändern.
3. `CLAUDE.md` und ein `verify`-Skill, der auch prüft, dass man ohne Falten verliert.
4. Wochenroutinen, sobald 1 bis 3 einmal sauber gelaufen sind.

## Methode und Grenzen

- **Gespielt:** Level 1, 5 und Welle 1 von Level 6 sowie zwei Läufe im Freien Spiel. Drei weitere Level nur angesehen.
- **Nicht geprüft:** Touch, Ton, Bildrate, andere Browser und die englische Übersetzung.
- **Lauf A und B** sind je ein einzelner Versuch mit zufälligen Karten. In Lauf B können kleine Boni aus vorherigen Abschüssen mitgezählt haben (Befund 8).
- **Codestellen** wurden für dieses Dokument einzeln nachgeprüft. Die Wellenzeiten der Kampagne sind berechnet, nicht gestoppt.
