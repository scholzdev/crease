# Pinsel und Tintenfass

In `parts/` liegen die gemeinsame Basis, fünf Pinselspitzen und fünf Tintenfüllungen. Die Dateien in der gleichen Gruppe laden und die lokalen Transformationen der importierten Meshes beibehalten. Die Gruppe steht bei Y = 0. Die Spitze enthält bereits die Neigung des Pinsels.

## Three.js

`brush.js` und den Unterordner `parts/` gemeinsam in ein Projekt mit Three.js kopieren. Das Beispiel setzt eine vorhandene Szene voraus.

```js
import { createBrush } from './brush.js';

const brush = await createBrush('indigo');
scene.add(brush.group);
await brush.setColors('red');                // Spitze und Tinte in Siegellack-Rot
await brush.setColors('gold', 'turquoise');  // Goldspitze und türkise Tinte
```

| Schlüssel | Farbe |
| --- | --- |
| `indigo` | Tiefes Indigo |
| `red` | Kräftiges Siegellack-Rot |
| `gold` | Flüssiges Blattgold |
| `turquoise` | Transparentes Türkis |
| `ember` | Schwarz mit Glut-Rand |

Die Funktion lädt die GLBs bei Bedarf und teilt Geometrien und Materialien zwischen Instanzen. Für Bewegungen und Skalierung die gesamte Gruppe verwenden. Materialien und Texturen erst freigeben, wenn keine Instanz sie mehr verwendet. Bei schnellen Wechseln gilt die zuletzt angeforderte Kombination.

Bei manueller Montage beispielsweise `base.glb`, `tip-gold.glb` und `ink-turquoise.glb` zusammen importieren. Für Gold und Türkis eine beleuchtete Umgebung verwenden. Die Transparenz nutzt die glTF-Erweiterung KHR_materials_transmission, der Glut-Rand KHR_materials_emissive_strength.
