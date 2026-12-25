// The light of every lantern on the folded sheet: a warm pool with a gold rim, exactly as far as the sim counts a hidden walker as lit
// (TowerDef.glow.radius, measured from the lantern over the folded paper). It lies on both faces of the sheet, so it shows from
// whichever side the player looks at, and on the back of a flap that covers the lantern.
import * as THREE from 'three';
import { BOARD_SIZE, TOWER_DEFS } from '../gameDefs.ts';
import type { SimState, SimTower } from '../sim/types.ts';
import type { Paper } from './paper.ts';

/** A quarter of a unit each, so that creases fall on their edges. */
const CELLS = 64;
/** Above the road ribbon, under the reach picture. */
const LIFT = 0.092;

const VERTEX = /* glsl */ `
attribute float left;
varying float vLeft;
void main() {
  vLeft = left;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uRadius;
varying float vLeft;
void main() {
  float px = fwidth(vLeft) + 1e-4;
  float inside = smoothstep(0.0, px, vLeft);
  float rim = inside * (1.0 - smoothstep(0.07, 0.07 + px, vLeft));
  float near = clamp(vLeft / uRadius, 0.0, 1.0);
  // Where the lantern stands, or lies under a flap, the paper is brightest.
  float core = smoothstep(0.7, 0.96, near);
  float pool = inside * (0.2 + 0.3 * near * near);
  float alpha = max(max(rim * 0.85, pool), core * 0.9);
  if (alpha < 0.004) discard;
  vec3 warm = mix(vec3(0.88, 0.6, 0.14), vec3(1.0, 0.8, 0.38), near * (1.0 - rim));
  gl_FragColor = vec4(mix(warm, vec3(1.0, 0.95, 0.76), core), alpha);
  #include <colorspace_fragment>
}`;

/** The lanterns whose light the sim counts: awake ones. Paper over a lantern does not put it out. */
const shining = (s: SimState) => s.towers.filter((t) => TOWER_DEFS[t.type].glow && !t.dormant);

export function createGlow(scene: THREE.Object3D, paper: Paper) {
  const flat = Float32Array.from(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, CELLS, CELLS).rotateX(-Math.PI / 2).attributes.position.array);
  const left = new THREE.BufferAttribute(new Float32Array(flat.length / 3), 1);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uRadius: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
  });
  // One sheet of light over each face of the paper.
  const faces = [LIFT, -LIFT].map((lift) => {
    const geo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE, CELLS, CELLS).rotateX(-Math.PI / 2);
    geo.setAttribute('left', left);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.raycast = () => {};
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, lift, position: geo.attributes.position };
  });

  const _p = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  let shown = '';

  function lay(lanterns: SimTower[]) {
    // Where the paper is drawn right now, so that the light rides along while a fold moves; at rest that is where the sim has the lantern.
    const lights = lanterns.map((t) => ({ at: paper.evalAt(t.x, 0.03, t.z, new THREE.Vector3()), radius: TOWER_DEFS[t.type].glow!.radius }));
    for (let i = 0; i < left.count; i++) {
      paper.evalAt(flat[i * 3], 0, flat[i * 3 + 2], _p, _quat);
      left.setX(i, Math.max(...lights.map((l) => l.radius - l.at.distanceTo(_p))));
      _up.set(0, 1, 0).applyQuaternion(_quat);
      for (const { position, lift } of faces) position.setXYZ(i, _p.x + _up.x * lift, _p.y + _up.y * lift, _p.z + _up.z * lift);
    }
    left.needsUpdate = true;
    for (const { position } of faces) position.needsUpdate = true;
  }

  return {
    /** For units.warmUp. */
    sample() {
      const sample = faces[0].mesh.clone();
      sample.visible = true;
      return sample;
    },
    /** Call every frame after paper.update; it works only when a lantern or the paper has changed. */
    show(s: SimState) {
      const lanterns = shining(s);
      for (const { mesh } of faces) mesh.visible = lanterns.length > 0;
      if (!lanterns.length) return void (shown = '');
      material.uniforms.uRadius.value = TOWER_DEFS[lanterns[0].type].glow!.radius;
      const key = [paper.version(), ...lanterns.map((t) => `${t.id}:${t.col},${t.row}`), ...s.kirigami.keys()].join('|');
      if (key !== shown) lay(lanterns);
      shown = key;
    },
  };
}
