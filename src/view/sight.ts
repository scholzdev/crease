// How far a tower reaches on the folded sheet, filled only where it sees; what a ridge hides stays an empty, dashed outline.
// The disc is where it hits. The striped gold fan on top is only its strong side, so it must never look like the reach itself.
import * as THREE from 'three';
import { BOARD_SIZE } from '../gameDefs.ts';
import { canSee } from '../sim/towers.ts';
import type { Gun } from '../sim/towers.ts';
import type { SimState } from '../sim/types.ts';
import type { Paper } from './paper.ts';

export interface Reach {
  gun: Gun & { facing: number };
  /** gun: hits all around, stronger in front. cone: acts only in front (pinwheel). burst: all around, through anything (snapper). glow: the light of a lantern, which hits nobody and goes through anything. */
  shape: 'gun' | 'cone' | 'burst' | 'glow';
  range: number;
  boosted: boolean;
}

/** A quarter of a unit each, so that creases fall on their edges. */
const CELLS = 64;
/** Above the road ribbon. */
const LIFT = 0.1;
/** The front cone as sim/towers.ts aims: its half angle, and how much further it reaches. */
const FRONT_COS = Math.cos((56 * Math.PI) / 180);
const FRONT_REACH = 1.2;

const VERTEX = /* glsl */ `
attribute float left;
attribute float seen;
attribute float ahead;
varying float vLeft;
varying float vSeen;
varying float vAhead;
varying vec2 vFlat;
void main() {
  vLeft = left;
  vSeen = seen;
  vAhead = ahead;
  vFlat = uv * ${BOARD_SIZE.toFixed(1)};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uFill;
uniform float uBonus;
uniform float uFaint;
varying float vLeft;
varying float vSeen;
varying float vAhead;
varying vec2 vFlat;
void main() {
  float px = fwidth(vLeft) + 1e-4;
  float inside = smoothstep(0.0, px, vLeft);
  float ring = inside * (1.0 - smoothstep(0.1, 0.1 + px, vLeft));
  float sees = smoothstep(0.5 - fwidth(vSeen), 0.5 + fwidth(vSeen), vSeen);
  float dash = step(0.5, fract((vFlat.x - vFlat.y) * 1.6));
  float alpha = mix(ring * dash * 0.4, max(ring * 0.62, inside * uFill), sees) * (1.0 - 0.45 * uFaint);
  // In front it reaches a little further and hits harder: fine stripes, so it reads as an extra on the disc and not as the reach.
  float stripe = 0.35 + 0.65 * step(0.5, fract((vFlat.x + vFlat.y) * 2.6));
  float front = smoothstep(0.0, px, vLeft + uBonus) * smoothstep(0.0, fwidth(vAhead), vAhead) * sees * 0.22 * stripe * (1.0 - ring) * (1.0 - uFaint);
  float both = front + alpha * (1.0 - front);
  if (both < 0.004) discard;
  gl_FragColor = vec4(mix(uColor, vec3(0.79, 0.59, 0.29), front / both), both);
  #include <colorspace_fragment>
}`;

export function createSight(scene: THREE.Object3D, paper: Paper) {
  const geo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, CELLS, CELLS).rotateX(-Math.PI / 2);
  const flat = Float32Array.from(geo.attributes.position.array);
  const { position } = geo.attributes;
  const left = new THREE.BufferAttribute(new Float32Array(position.count), 1);
  const seen = new THREE.BufferAttribute(new Float32Array(position.count), 1);
  const ahead = new THREE.BufferAttribute(new Float32Array(position.count), 1);
  geo.setAttribute('ahead', ahead);
  geo.setAttribute('left', left);
  geo.setAttribute('seen', seen);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uColor: { value: new THREE.Color() }, uFill: { value: 0 }, uBonus: { value: 0 }, uFaint: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.raycast = () => {};
  mesh.visible = false;
  scene.add(mesh);

  const _p = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  let shown = '';

  function lay(s: SimState, { gun, range, shape }: Reach) {
    _fwd.set(0, 0, 1).applyAxisAngle(_up.set(0, 1, 0), gun.facing * (Math.PI / 2)).applyQuaternion(gun.quat);
    for (let i = 0; i < position.count; i++) {
      paper.evalAt(flat[i * 3], 0, flat[i * 3 + 2], _p, _quat);
      const far = _p.distanceTo(gun.worldPos);
      const rest = range - far;
      const inFront = _up.subVectors(_p, gun.worldPos).normalize().dot(_fwd) - FRONT_COS;
      // A cone has no disc at all: its sides are its rim.
      left.setX(i, shape === 'cone' ? Math.min(rest, inFront * Math.max(far, 0.6) * 1.3) : rest);
      // One cell past the rim too, so the fill runs up to it. A burst asks for no line of sight.
      seen.setX(i, rest > range * (1 - FRONT_REACH) - 0.5 && (shape === 'burst' || shape === 'glow' || canSee(s, gun, _p)) ? 1 : 0);
      ahead.setX(i, shape === 'gun' ? inFront : -1);
      _up.set(0, 1, 0).applyQuaternion(_quat);
      _p.addScaledVector(_up, _up.y < -0.3 ? -LIFT : LIFT); // on a shut flap its back looks up
      position.setXYZ(i, _p.x, _p.y, _p.z);
    }
    for (const a of [position, left, seen, ahead]) a.needsUpdate = true;
  }

  return {
    /** For units.warmUp. */
    sample() {
      const sample = mesh.clone();
      sample.visible = true;
      return sample;
    },
    /** Call every frame after paper.update; it works only when the tower, its place or a fold has changed. */
    /** `faint`: the quiet ring every tower shows before the first wave, without its strong side. It follows a fold in coarser steps. */
    show(s: SimState, reach: Reach | null, faint = false) {
      mesh.visible = !!reach;
      if (!reach) return;
      const { gun, range, boosted, shape } = reach;
      const key = [shape, gun.type, gun.level, gun.facing, range, ...gun.worldPos.toArray().map((v) => v.toFixed(faint ? 1 : 3)), paper.version(), ...s.folds.map((f) => f.progress.toFixed(faint ? 1 : 3))].join('|');
      if (key !== shown) lay(s, reach);
      shown = key;
      // Gold, not vermilion: red already means "no tower here", and a reach raised by a wall is good news.
      mesh.material.uniforms.uColor.value.setHex(boosted || shape === 'glow' ? 0xc99649 : 0x242938);
      mesh.material.uniforms.uBonus.value = shape === 'gun' ? range * (FRONT_REACH - 1) : 0;
      mesh.material.uniforms.uFill.value = faint ? 0.05 : boosted ? 0.2 : 0.16;
      mesh.material.uniforms.uFaint.value = faint ? 1 : 0;
    },
  };
}
