// Thin layers on the drawn sheet that know the flat place of every pixel: the shadow under a closing flap, and what a fold
// in hand would move, where that would land and what it would cover.
import * as THREE from 'three';
import type { FoldInput, FoldType } from '../foldEngine.ts';
import { BOARD_SIZE } from '../gameDefs.ts';
import type { CreaseLine } from '../sim/types.ts';

const HALF = (BOARD_SIZE / 2).toFixed(1);
const MOST_FLIPS = 4;

const vertex = (lift: number) => /* glsl */ `
varying vec2 vFlat;
void main() {
  vFlat = vec2(uv.x - 0.5, 0.5 - uv.y) * ${BOARD_SIZE.toFixed(1)};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * ${lift.toFixed(3)}, 1.0);
}`;

const SHADOW = /* glsl */ `
uniform vec4 uCreases[${MOST_FLIPS}];
uniform float uAngles[${MOST_FLIPS}]; // 0 shut, PI/2 upright
uniform int uCount;
varying vec2 vFlat;
void main() {
  float dark = 0.0;
  for (int i = 0; i < uCount; i++) {
    vec4 c = uCreases[i];
    float s = -dot(vFlat - c.xy, c.zw);
    if (s <= 0.0) continue;
    float slope = uAngles[i];
    vec2 above = vFlat + c.zw * (s + s / max(cos(slope), 0.05)); // the spot of the flap over this one
    float out_ = max(abs(above.x), abs(above.y)) - ${HALF};
    float height = s * tan(min(slope, 1.5));
    float soft = 0.22 + 0.45 * height;
    float shade = 0.5 * exp(-0.75 * height) * (1.0 - smoothstep(-0.4 * soft, soft, out_)) * smoothstep(0.0, 0.5, s + 0.2) * smoothstep(1.5, 1.1, slope);
    shade *= max(smoothstep(0.14, 0.4, height), smoothstep(-0.2, 0.0, out_)); // a flap that lies hides its own shadow, all but the rim
    dark = max(dark, shade);
  }
  if (dark < 0.004) discard;
  gl_FragColor = vec4(0.10, 0.085, 0.07, dark);
}`;

/** What every layer of the preview shares: which side of the crease a pixel is on and how far from the rim of the moving part. */
const REGION = /* glsl */ `
uniform vec4 uCrease;
uniform int uKind; // 0 wall, 1 pleat, 2 flip
varying vec2 vFlat;
float sheetRim(vec2 p) { return ${HALF} - max(abs(p.x), abs(p.y)); }
float across(vec2 p) { return dot(p - uCrease.xy, uCrease.zw); }
/** Distance inside the part that moves, negative outside. */
float moving(vec2 p) { float d = across(p); return min(sheetRim(p), uKind == 1 ? 1.5 - abs(d) : d); }
float line(float dist, float width) { float px = fwidth(dist) + 1e-4; return 1.0 - smoothstep(width - px, width + px, abs(dist)); }
float hatch(vec2 p, float step_, float width) { float v = (p.x + p.y) / step_; float px = fwidth(v); return 1.0 - smoothstep(width, width + px, abs(fract(v) - 0.5)); }`;

const MARKS = /* glsl */ `${REGION}
void main() {
  vec4 c = vec4(0.0);
  float m = moving(vFlat);
  if (m > 0.0) c = vec4(0.48, 0.09, 0.06, max(0.10 + 0.16 * hatch(vFlat, 0.7, 0.07), 0.7 * line(m, 0.05)));
  else if (uKind == 2) {
    vec2 there = vFlat - 2.0 * across(vFlat) * uCrease.zw;
    float under = sheetRim(there);
    if (under > -0.06) {
      float dash = step(0.35, fract((vFlat.x - vFlat.y) * 1.1));
      c = vec4(0.020, 0.035, 0.085, max(0.16 + 0.34 * hatch(vFlat, 0.5, 0.10), 0.85 * line(under, 0.06) * dash));
    }
  }
  if (c.a < 0.01) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}`;

const GHOST = /* glsl */ `${REGION}
void main() {
  float m = moving(vFlat);
  if (m < 0.0) discard;
  bool back = uKind == 2;
  vec3 paper = back ? vec3(0.035, 0.055, 0.12) : vec3(0.93, 0.86, 0.74);
  float rim = line(m, 0.07);
  if (uKind == 1) rim = max(rim, line(across(vFlat), 0.05));
  gl_FragColor = vec4(mix(paper, back ? vec3(0.80, 0.58, 0.22) : vec3(0.48, 0.09, 0.06), rim), mix(back ? 0.42 : 0.50, 0.95, rim));
  #include <colorspace_fragment>
}`;

const layer = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });

export function createVeils(scene: THREE.Object3D, sheet: THREE.BufferGeometry, ghost: THREE.BufferGeometry) {
  const add = (geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, order: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.visible = false;
    mesh.raycast = () => {};
    scene.add(mesh);
    return mesh;
  };
  const creases = Array.from({ length: MOST_FLIPS }, () => new THREE.Vector4());
  const angles = new Array<number>(MOST_FLIPS).fill(0);
  const count = { value: 0 };
  // Above the road ribbons, which lie on the sheet.
  const shadow = add(sheet, layer(vertex(0.09), SHADOW, { uCreases: { value: creases }, uAngles: { value: angles }, uCount: count }), 0);
  const region = { uCrease: { value: new THREE.Vector4() }, uKind: { value: 0 } };
  const marks = add(sheet, layer(vertex(0.095), MARKS, region), 1);
  const there = add(ghost, layer(vertex(0), GHOST, region), 4);

  return {
    meshes: [shadow, marks, there],
    /** The shadow of every flap that has passed upright runs ahead of it and stays as a soft rim once it lies. */
    shade(folds: FoldInput[]) {
      const flips = folds.filter((f) => f.type === 'flip' && f.progress > 0.5).slice(0, MOST_FLIPS);
      shadow.visible = flips.length > 0;
      count.value = flips.length;
      flips.forEach((f, i) => {
        creases[i].set(f.px, f.pz, f.nx, f.nz);
        angles[i] = Math.PI * (1 - Math.min(1, f.progress)) + Math.max(0, f.curl ?? 0) * 2;
      });
    },
    mark({ px, pz, nx, nz }: CreaseLine, type: FoldType) {
      region.uCrease.value.set(px, pz, nx, nz);
      region.uKind.value = { wall: 0, pleat: 1, flip: 2 }[type];
      marks.visible = there.visible = true;
    },
    clear() {
      marks.visible = there.visible = false;
    },
  };
}
