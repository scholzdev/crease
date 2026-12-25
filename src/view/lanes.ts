// The flight lanes of the gliders of the wave at hand: dashed vermilion lines on the sheet, from where they take off to where they get.
// A lane ends with a bar at the wall that stops it. The sim says how far (laneReach), so line and flight cannot differ.
// Arrowheads along it point the way the gliders fly.
import * as THREE from 'three';
import { BOARD_SIZE } from '../gameDefs.ts';
import { KAMIORU, gliderLane, laneReach } from '../sim/enemies.ts';
import type { Crease } from '../sim/enemies.ts';
import { evalFolds, foldLineKey, onFlap } from '../sim/rules.ts';
import type { SimState } from '../sim/types.ts';

const DASH_GEO = new THREE.BoxGeometry(0.13, 0.012, 1);
const VERMILION = 0xb85346; // the house vermilion of every enemy tell
const DASH = 0.5;
const GAP = 0.34;
const ARROW = 0.62;
const ARROW_SPREAD = 0.6;
const ARROW_FIRST = 1.5;
const ARROW_EVERY = 3.36; // four dashes and their gaps, so that every tip lies on the end of a dash
const ARROW_LAST = 2.4; // none where the lanes run together at the lotus
const Y = 0.1;
const _flat = new THREE.Quaternion();

export function createLanes(scene: THREE.Object3D) {
  const dashes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  let shown = '';

  function lay(s: SimState, lanes: number, inHand: Crease | null) {
    let n = 0;
    const put = (x: number, z: number, angle: number, length: number) => {
      let mesh = dashes[n];
      if (!mesh) {
        mesh = dashes[n] = new THREE.Mesh(DASH_GEO, new THREE.MeshBasicMaterial({ color: VERMILION, transparent: true, opacity: 0.9, depthWrite: false }));
        mesh.renderOrder = 3; // after the desk, which is see-through and would paint over the part beyond the sheet
        scene.add(mesh);
      }
      n++;
      // On the sheet the line lies on the paper, over ridges too. Beyond the edge, and where a wall has lifted the paper away, it lies where the gliders pass.
      const onPaper = Math.max(Math.abs(x), Math.abs(z)) <= BOARD_SIZE / 2 && !s.folds.some((f) => f.type === 'wall' && f.progress > 0.02 && onFlap(f, x, z));
      if (onPaper) evalFolds(s, x, Y, z, mesh.position, mesh.quaternion);
      else {
        mesh.quaternion.copy(_flat);
        mesh.position.set(x, Y, z);
      }
      mesh.rotateY(angle);
      mesh.scale.z = length;
      mesh.visible = true;
    };
    for (let slot = 0; slot < lanes; slot++) {
      const { from, to } = gliderLane(s.level, slot);
      const reach = laneReach(s, slot, inHand);
      const length = from.distanceTo(to) * reach;
      const dir = to.clone().sub(from).normalize();
      const angle = Math.atan2(dir.x, dir.y);
      for (let d = 0; d + DASH <= length; d += DASH + GAP) put(from.x + dir.x * (d + DASH / 2), from.y + dir.y * (d + DASH / 2), angle, DASH);
      // Arrowheads say which way they fly: in from outside, towards the lotus. The first lies beyond the sheet, where the lanes are still apart.
      for (let d = ARROW_FIRST; d <= length - ARROW_LAST; d += ARROW_EVERY)
        for (const side of [-1, 1]) {
          const back = angle + side * ARROW_SPREAD;
          put(from.x + dir.x * d - (Math.sin(back) * ARROW) / 2, from.y + dir.y * d - (Math.cos(back) * ARROW) / 2, back, ARROW);
        }
      if (reach < 1) put(from.x + dir.x * length, from.y + dir.y * length, angle + Math.PI / 2, 0.8);
    }
    for (let i = n; i < dashes.length; i++) dashes[i].visible = false;
  }

  return {
    /** A crease in hand is counted as raised, as in Kami-Oru's plan: the lane ends at the wall before paper is spent. */
    show(s: SimState, inHand: Crease | null = null) {
      const wave = s.level.waves[s.waveIndex];
      // Kami-Oru's skins fly the lanes too: they show until he has shed them all, or is gone.
      const skins = wave?.kamioruBoss ? KAMIORU.sheds.length * KAMIORU.skin : 0;
      const wearing = skins > 0 && (!s.spawns[0]?.bossSpawned || s.enemies.some((e) => e.kind === 'kamioru' && !e.dead && e.skins < KAMIORU.sheds.length));
      const coming = !!wave && !s.gameOver && (!s.waveActive || s.glidersRemaining > 0 || wearing || s.enemies.some((e) => e.isFlying));
      const lanes = coming ? Math.min((wave.gliderCount ?? 0) + skins, s.level.gliderFrom?.length ?? 4) : 0;
      const key = [s.level.id, lanes, inHand && foldLineKey(inHand.type, inHand), ...s.folds.map((f) => `${f.id}:${f.progress.toFixed(2)}`)].join('|');
      if (key === shown) return;
      shown = key;
      lay(s, lanes, inHand);
    },
  };
}
