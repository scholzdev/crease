// The creases a puzzle offers for the fold tool in hand: faint ink dashes on the sheet, so that nobody has to find them by sweeping
// the pointer over the paper. Ink, not vermilion or gold: they say where a fold may go, not what comes of it.
import * as THREE from 'three';
import type { FoldType } from '../foldEngine.ts';
import { candidateLines, evalFolds, isDuplicateFold } from '../sim/rules.ts';
import type { SimState } from '../sim/types.ts';

const DASH = 0.34;
const GAP = 0.3;
const DASH_GEO = new THREE.BoxGeometry(0.07, 0.01, DASH);
const Y = 0.085;

export function createOffered(scene: THREE.Object3D) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x242938, transparent: true, opacity: 0.42, depthWrite: false });
  const dashes: THREE.Mesh[] = [];
  let shown = '';

  return {
    /** `tool` is the fold tool in hand on a level that names its creases, otherwise null. */
    show(s: SimState, tool: FoldType | null) {
      const key = [s.level.id, tool, s.gameOver, ...s.folds.map((f) => `${f.id}:${f.progress.toFixed(2)}`)].join('|');
      if (key === shown) return;
      shown = key;
      let n = 0;
      for (const c of tool && !s.gameOver ? candidateLines(s, tool).filter((c) => !isDuplicateFold(s, c)) : []) {
        const length = c.a.distanceTo(c.b);
        const dir = c.b.clone().sub(c.a).normalize();
        for (let d = GAP / 2; d + DASH <= length; d += DASH + GAP) {
          let mesh = dashes[n];
          if (!mesh) {
            mesh = dashes[n] = new THREE.Mesh(DASH_GEO, mat);
            mesh.renderOrder = 3;
            scene.add(mesh);
          }
          n++;
          evalFolds(s, c.a.x + dir.x * (d + DASH / 2), Y, c.a.y + dir.y * (d + DASH / 2), mesh.position, mesh.quaternion);
          mesh.rotateY(Math.atan2(dir.x, dir.y));
          mesh.visible = true;
        }
      }
      for (let i = n; i < dashes.length; i++) dashes[i].visible = false;
    },
  };
}
