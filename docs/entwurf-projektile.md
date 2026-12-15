# Entwurf: Projektile und Tinte

Stand: 15.12.2026. Nur ein Entwurf, noch nichts gebaut. Vorlage ist das Konzeptbild mit den sechs Kacheln.

## Heute

Alle Türme verschießen dieselben zwei Formen, nur in der Turmfarbe eingefärbt:

- eine **vierkantige Spitze** (Wachturm, Kranich, Tinte, Tacker)
- ein **Achtflächner** (Mörser; Gratwächter als durchschlagende Linie)

Prisma (Laser) und Klappmaul (Schnappen) schießen nichts, sie wirken direkt.

Man erkennt also nicht, welcher Turm gerade schießt. Die Tinte sieht im Flug aus wie ein Pfeil.

## Brauchen wir 3D-Modelle dafür?

**Nein. Ich würde die Projektile im Code falten, aus wenigen Dreiecken.**

- Projektile sind auf dem Bildschirm winzig (etwa 10–20 Pixel) und fliegen 0,2–1 Sekunde. Details aus einem Modell sieht man nicht.
- Es fliegen oft 30–60 gleichzeitig. Selbst gefaltete Formen aus 4–20 Dreiecken kosten fast nichts, ein GLB-Turm hat 10 000–80 000 Vertices.
- Papierflieger, Pfeil und Kusudama sind echte Faltformen aus geraden Flächen. Genau das lässt sich im Code sauber und scharf bauen, im Stil des Bretts.
- Keine Ladezeit, keine zusätzlichen Megabytes.

**Wo dein Bild trotzdem hilft:** Die sechs Kacheln sind genau richtig als **Icons** für die Sammlung, das Turm-Panel und die Turm-Leiste unten. Dort sind sie groß genug, dass man die Details sieht. Dafür lohnt es sich, sie freizustellen (einzelne PNGs, quadratisch, 256 px).

## Die Projektile

| Turm | Projektil | Form im Code | Flug | Treffer |
| --- | --- | --- | --- | --- |
| Wachturm | Papierflieger, weiß | 6 Dreiecke, zwei Flügel mit Knick | gerade, leichtes Schaukeln um die Längsachse | kleiner weißer Papierfetzen |
| Kranich | Langer Pfeil, schieferblau | schlanker Rhombus mit Leitwerk, 8 Dreiecke | sehr schnell, kurze Wind-Linie dahinter | sauberer Knick-Funke |
| Mörser | Kusudama, gold | Ikosaeder mit Sternspitzen (20 Pyramiden) | hoher Bogen, dreht sich | platzt in bunte Konfetti-Dreiecke (gibt es schon als Konfetti-Effekt) |
| Prisma | Strahl, türkis | bleibt der Laser, bekommt einen hellen Kern und Glanz | sofort | Lichtfleck |
| Tinte | **Tintentropfen** in der gewählten Tintenfarbe | Tropfenform (gedrehte Kurve, 24 Dreiecke), glänzend | Bogen, streckt sich im Fall | Krone aus Spritzern, dann Pfütze (siehe unten) |
| Tacker | Gefalteter Pfeil mit Klammer, terrakotta | Pfeil + silberner Klammer-Quader | flach und schnell | Klammer bleibt kurz im Papier stecken |
| Gratwächter | Gefaltete Klinge | schmale Raute, längs gefaltet | durchschlägt in gerader Linie | Schnittlinie im Papier, verblasst |

## Tinte im Detail

Die Tinte ist der Turm, bei dem das Projektil am meisten zählt, weil es die Pfütze ankündigt.

1. **Abschuss:** Aus der Pinselspitze löst sich ein Tropfen in der Farbe der gewählten Tinte (Indigo, Rot, Türkis, Gold, Glut). Vor Lv 2 immer Indigo.
2. **Flug:** Im Bogen. Der Tropfen streckt sich in Flugrichtung, je schneller, desto länger. Glanz wie nasse Tusche. Glut-Tropfen glühen orange im Kern und ziehen eine kurze Rauchspur.
3. **Aufprall:** 6–8 kleine Spritzer fliegen als Krone hoch und fallen zurück (0,3 s). Darunter breitet sich die Pfütze in 0,2 s von klein auf volle Größe aus, statt wie heute sofort da zu sein.
4. **Pfütze:** wie heute, mit Farbe und Wirkung der Tinte. Neu: Der Rand ist ausgefranst wie Tusche auf Washi (unregelmäßiger Kreis statt glattem Kreis).
5. **Rorschach-Kopie** beim 180°-Flip: bekommt denselben Aufbau-Effekt, gespiegelt.
6. **Gold-Tinte:** Pfütze glitzert leicht. **Türkis:** Pfütze schimmert auch auf der Unterseite durch.

## Umbau (grob)

- `src/projectiles.js`: eine Funktion pro Form, die eine geteilte Geometrie liefert (einmal erzeugt, für alle Schüsse wiederverwendet).
- `fireProjectile` in `main.js` wählt die Form nach `tower.type` statt nach „Mörser oder nicht“.
- Flugverhalten (Schaukeln, Drehen, Strecken) im bestehenden Projektil-Update, abhängig vom Typ.
- Tinte: Spritzer-Krone als kurzer Effekt wie das Konfetti, Pfütze bekommt eine Wachstums-Animation.
- Keine Änderung an Schaden, Reichweite oder Treffern. Der Balance-Test bleibt gleich.

## Fragen

1. Sollen die Projektile gleich alle kommen, oder zuerst nur die Tinte (Tropfen, Krone, wachsende Pfütze)?
2. Willst du die sechs Bilder als Icons in Sammlung und Turm-Panel? Dann bräuchte ich sie als einzelne Dateien.
3. Sollen Projektile später auch Skins im Laden bekommen (z. B. Kraniche statt Papierflieger)?
