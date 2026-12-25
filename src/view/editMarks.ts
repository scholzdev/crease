// The level editor's marks on the sheet: the tiles of a road being drawn and the tile under the pointer.
import * as THREE from 'three';
import { TILE_SIZE } from '../gameDefs.ts';
import { tileToCenter } from '../sim/rules.ts';

export type MarkLook = 'road' | 'next' | 'refused' | 'tile';
const LOOKS: Record<MarkLook, { color: number; opacity: number }> = {
  road: { color: 0xb85346, opacity: 0.34 },
  next: { color: 0xb85346, opacity: 0.16 },
  refused: { color: 0x6b1414, opacity: 0.3 },
  tile: { color: 0x242938, opacity: 0.2 },
};
const GEO = new THREE.PlaneGeometry(TILE_SIZE * 0.92, TILE_SIZE * 0.92);

type EvalAt = (x: number, y: number, z: number, out: THREE.Vector3, quat: THREE.Quaternion) => unknown;

export function createEditMarks(scene: THREE.Object3D, evalAt: EvalAt) {
  const mats = Object.fromEntries(Object.entries(LOOKS).map(([k, { color, opacity }]) => [k, new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false })])) as Record<MarkLook, THREE.MeshBasicMaterial>;
  const marks: THREE.Mesh[] = [];
  return {
    /** Keys are "col,row"; a later look for the same tile wins. An empty map clears the sheet. */
    show(tiles: Map<string, MarkLook>) {
      let n = 0;
      for (const [key, look] of tiles) {
        const [col, row] = key.split(',').map(Number);
        let mark = marks[n];
        if (!mark) {
          mark = marks[n] = new THREE.Mesh(GEO);
          mark.renderOrder = 3;
          scene.add(mark);
        }
        n++;
        const { x, z } = tileToCenter(col, row);
        evalAt(x, 0.06, z, mark.position, mark.quaternion);
        mark.rotateX(-Math.PI / 2);
        mark.material = mats[look];
        mark.visible = true;
      }
      for (let i = n; i < marks.length; i++) marks[i].visible = false;
    },
  };
}

export type EditMarks = ReturnType<typeof createEditMarks>;
