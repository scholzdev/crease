// The light a prism throws straight ahead: a thin trace on the paper, turned by each mirror, that ends where the light ends.
// It is the sim's own path (prismLight), so the trace and the flash that follows it cannot differ.
import * as THREE from 'three';
import { BEAM_HALF, prismLight } from '../sim/towers.ts';
import type { SimState } from '../sim/types.ts';

const LEG_GEO = new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2);
/** Teal as it leaves the crystal, gold once a mirror has turned it; the flash uses the same two. */
export const LIGHT_COLORS = [0x3b8ea5, 0xd4ad5a, 0xd4ad5a];
/** The trace is darker gold, to stand out on washi. */
const TRACE_COLORS = [0x3b8ea5, 0xb8842a, 0xb8842a];
/** The light of a prism on flat paper skims at its crystal's height. Drawn there, the camera's slant shifts it off the road it runs along, so it is drawn down here. */
const TRACE_Y = 0.11;
export const FLASH_Y = 0.42;
/** A prism on a wall or a pedestal shines from higher up; its light is drawn where it is. */
export const lowered = (p: THREE.Vector3, y: number, out = new THREE.Vector3()) => out.set(p.x, p.y < 1.4 ? y : p.y, p.z);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export function createLight(scene: THREE.Object3D) {
  const legs: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  let n = 0;
  function put(from: THREE.Vector3, to: THREE.Vector3, color: number, radius: number, opacity = 0.6, flat = radius) {
    let mesh = legs[n];
    if (!mesh) {
      mesh = legs[n] = new THREE.Mesh(LEG_GEO, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }));
      scene.add(mesh);
    }
    n++;
    mesh.material.color.setHex(color);
    mesh.material.opacity = opacity;
    mesh.scale.set(radius, flat, from.distanceTo(to));
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to);
    mesh.visible = true;
  }
  return {
    show(s: SimState) {
      n = 0;
      for (const t of s.towers) {
        if (t.type !== 'prism' || t.dormant) continue;
        for (const { a, b, bounce } of prismLight(s, t, t.facing)) {
          put(lowered(a, TRACE_Y, _a), lowered(b, TRACE_Y, _b), TRACE_COLORS[bounce], 0.05);
          // The light is as wide as the sim counts it: whoever stands on this band is in it.
          put(_a, _b, TRACE_COLORS[bounce], BEAM_HALF, 0.13, 0.004);
          // Where a wall turns the light, a streak runs up the paper to the height the light meets it: seen head-on, a standing wall looks much like the flat sheet.
          if (bounce > 0) put(_a, _b.set(a.x, a.y, a.z), TRACE_COLORS[bounce], 0.06);
        }
      }
      for (let i = n; i < legs.length; i++) legs[i].visible = false;
    },
  };
}
