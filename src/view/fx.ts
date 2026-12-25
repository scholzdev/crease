// Short-lived effects on the board: shock rings, laser beams, paper confetti. Shared geometries, per-instance materials.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const LONG = new THREE.Vector3(1, 0, 0);
const sharedGeo = <T extends THREE.BufferGeometry>(g: T) => {
  g.userData.shared = true;
  return g;
};
const CONFETTI_GEO = sharedGeo(new THREE.ConeGeometry(0.11, 0.18, 3));
/** A loose fibre of washi. */
const FIBRE_GEO = sharedGeo(new THREE.BoxGeometry(0.3, 0.015, 0.05));
const LASER_GEO = sharedGeo(new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2));
const RING_GEO = sharedGeo(new THREE.RingGeometry(0.15, 0.28, 32));
export const DART_GEO = sharedGeo(new THREE.ConeGeometry(0.08, 0.34, 4));
export const ORB_GEO = sharedGeo(new THREE.OctahedronGeometry(0.18, 0));
export const PIERCE_ORB_GEO = sharedGeo(new THREE.OctahedronGeometry(0.22, 0));

type Fading<M extends THREE.Material, G extends THREE.BufferGeometry = THREE.BufferGeometry> = { mesh: THREE.Mesh<G, M>; age: number; dur: number };

export function createFx(scene: THREE.Object3D) {
  const rings: (Fading<THREE.MeshBasicMaterial> & { maxRadius: number })[] = [];
  const beams: Fading<THREE.MeshBasicMaterial>[] = [];
  const confetti: (Fading<THREE.MeshStandardMaterial> & { vel: THREE.Vector3; rot: THREE.Vector3; weight: number })[] = [];

  function spawnConfetti(pos: THREE.Vector3, color = 0x26282e, count = 7) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: i % 3 === 0 ? 0xfaf6ec : color, roughness: 0.9, flatShading: true });
      const m = new THREE.Mesh(CONFETTI_GEO, mat);
      m.position.copy(pos);
      m.position.y += 0.15;
      scene.add(m);
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.4;
      confetti.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.random() * 2.5, Math.sin(ang) * spd),
        rot: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9),
        weight: 9.5,
        age: 0,
        dur: 0.75 + Math.random() * 0.35,
      });
    }
  }

  /** One drop falls off a soaked crease. */
  function spawnDrip(pos: THREE.Vector3) {
    const m = new THREE.Mesh(CONFETTI_GEO, new THREE.MeshStandardMaterial({ color: 0x6fa3c2, roughness: 0.4, flatShading: true }));
    m.position.copy(pos);
    scene.add(m);
    confetti.push({ mesh: m, vel: new THREE.Vector3(Math.random() - 0.5, 0.9, Math.random() - 0.5), rot: new THREE.Vector3(0, 0, 3), weight: 9.5, age: 0, dur: 0.55 });
  }

  /** A body lands on the sheet after `delay`: fibres fly up low all round and float down. */
  function spawnDust(pos: THREE.Vector3, delay: number, count = 26) {
    spawnShockRing(pos, 0x8f7d5c, 1.5, delay);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(FIBRE_GEO, new THREE.MeshStandardMaterial({ color: [0xfaf6ec, 0xb8a37c, 0x6f6a5c][i % 3], roughness: 0.95 }));
      const ang = ((i + Math.random()) / count) * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2;
      mesh.position.set(pos.x + Math.cos(ang) * 0.25, pos.y + 0.08, pos.z + Math.sin(ang) * 0.25);
      mesh.visible = false;
      scene.add(mesh);
      confetti.push({
        mesh, age: -delay, dur: 0.7 + Math.random() * 0.4, weight: 3.4,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 0.9 + Math.random() * 1.3, Math.sin(ang) * spd),
        rot: new THREE.Vector3(Math.random() * 5, Math.random() * 7, Math.random() * 5),
      });
    }
  }

  /** A pinwheel's breath: pale streaks thrown from `from` along `dir`, fanned over its cone and gone at `reach`. */
  /** Wind fans out over the paper the pinwheel stands on: `up` is that paper's normal, so on a wall the fan lies on the wall. */
  function spawnGust(from: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, reach: number, count = 60) {
    const SECONDS = 0.5;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(FIBRE_GEO, new THREE.MeshStandardMaterial({ color: i % 3 ? 0x7f97b3 : 0xfaf6ec, roughness: 0.95 }));
      const way = dir.clone().applyAxisAngle(up, (Math.random() - 0.5) * 1.8);
      mesh.position.copy(from).addScaledVector(way, 0.5).addScaledVector(up, 0.25 + Math.random() * 0.9);
      mesh.quaternion.setFromUnitVectors(LONG, way); // the fibre is long in x
      mesh.scale.set(4, 3, 1.2);
      mesh.visible = false;
      scene.add(mesh);
      confetti.push({ mesh, age: -Math.random() * 0.18, dur: SECONDS, weight: 0.6, vel: way.multiplyScalar(((reach - 0.5) / SECONDS) * (0.7 + 0.3 * Math.random())), rot: new THREE.Vector3(3 * (Math.random() - 0.5), 0, 0) });
    }
  }

  /** Loose fibres jump up from these points and settle close by. */
  function spawnFibres(at: THREE.Vector3[]) {
    for (const pos of at) {
      const mesh = new THREE.Mesh(FIBRE_GEO, new THREE.MeshStandardMaterial({ color: 0xfaf6ec, roughness: 0.95 }));
      mesh.position.copy(pos);
      mesh.rotation.y = Math.random() * Math.PI;
      scene.add(mesh);
      const side = () => (Math.random() - 0.5) * 1.6;
      confetti.push({ mesh, age: 0, dur: 0.45 + Math.random() * 0.35, weight: 2.6, vel: new THREE.Vector3(side(), 0.7 + Math.random(), side()), rot: new THREE.Vector3(side() * 4, side() * 4, side() * 4) });
    }
  }

  function spawnShockRing(pos: THREE.Vector3, color = 0xb85346, maxRadius = 2.4, delay = 0) {
    const ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.2, pos.z); // clear of the sheet, which hops when a flap lands
    scene.add(ring);
    ring.visible = !delay;
    rings.push({ mesh: ring, age: -delay, dur: 0.42, maxRadius });
  }

  function spawnLaserSegment(a: THREE.Vector3, b: THREE.Vector3, color = 0x3b8ea5, radius = 0.07) {
    const dist = a.distanceTo(b);
    if (dist < 0.05) return;
    const mesh = new THREE.Mesh(LASER_GEO, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 }));
    mesh.scale.set(radius, radius, dist);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.lookAt(b); // not parented yet, so both points are still board-local
    scene.add(mesh);
    beams.push({ mesh, age: 0, dur: 0.24 });
  }

  const drop = (list: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> }[], i: number) => {
    scene.remove(list[i].mesh);
    list[i].mesh.material.dispose();
    list.splice(i, 1);
  };

  /** fxDt stops in pause but keeps running behind the end screen. */
  function update(fxDt: number) {
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += fxDt;
      const t = r.age / r.dur;
      r.mesh.visible = t >= 0;
      if (t >= 1) drop(rings, i);
      else {
        r.mesh.scale.setScalar(1 + Math.max(0, t) * r.maxRadius * 3.5);
        r.mesh.material.opacity = 0.72 * (1 - t);
      }
    }
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.age += fxDt;
      const t = b.age / b.dur;
      if (t >= 1) drop(beams, i);
      else b.mesh.material.opacity = 0.92 * (1 - t);
    }
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.age += fxDt;
      if (c.age >= c.dur) {
        drop(confetti, i);
        continue;
      }
      c.mesh.visible = c.age >= 0;
      if (c.age < 0) continue;
      c.vel.y -= c.weight * fxDt;
      c.mesh.position.addScaledVector(c.vel, fxDt);
      c.mesh.rotation.x += c.rot.x * fxDt;
      c.mesh.rotation.y += c.rot.y * fxDt;
      c.mesh.rotation.z += c.rot.z * fxDt;
      c.mesh.scale.setScalar(Math.max(0.01, 1 - c.age / c.dur));
    }
  }

  function clear() {
    for (const list of [rings, beams, confetti]) while (list.length) drop(list, list.length - 1);
  }

  return { spawnConfetti, spawnDrip, spawnDust, spawnFibres, spawnGust, spawnShockRing, spawnLaserSegment, update, clear };
}
