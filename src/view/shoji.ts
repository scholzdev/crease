// Raised paper that stands between the eye and the sheet becomes backlit washi. It is drawn last of all opaque things, over a
// blurred copy of the picture behind it, so whatever stands close to the paper is a sharp shape and what is far off a soft one.
import * as THREE from 'three';
import type { FoldInput } from '../foldEngine.ts';

const MOST_FOLDS = 12;
/** Under this share of its way a fold still lies. */
const LIES = 0.01;

const HEAD = /* glsl */ `
uniform sampler2D uBehind;
uniform vec3 uLook;
uniform vec4 uCreases[${MOST_FOLDS}];
uniform float uFoot[${MOST_FOLDS}]; // half the footprint of a pleat, 0 for a flap
uniform int uCount;
uniform bool uGlow;
uniform bool uStands;
varying vec3 vBoard;
/** x: 0 plain paper, 1 lit from behind, because the eye looks through this point onto the sheet. y: the way from here to there. */
vec2 shoji() {
  float down = max(-uLook.y, 0.02);
  float way = vBoard.y / down;
  vec2 hit = vBoard.xz + uLook.xz * way;
  float k = smoothstep(0.02, 0.3, -uLook.y) * smoothstep(0.17, 0.45, vBoard.y);
  for (int i = 0; i < uCount; i++) {
    float past = dot(hit - uCreases[i].xy, uCreases[i].zw);
    if (uFoot[i] == 0.0) k *= 1.0 - smoothstep(-0.25, 0.05, past); // there is no sheet where a flap has been lifted off
    else if (abs(dot(vBoard.xz - uCreases[i].xy, uCreases[i].zw)) < uFoot[i] + 0.05) { // nor under a pleat, only beyond it
      float along = dot(uLook.xz, uCreases[i].zw);
      float beyond = smoothstep(uFoot[i] - 0.1, uFoot[i] + 0.4, past * sign(along));
      // A ridge about as steep as the look, or steeper, hides its far slope with the road and walkers on it: then both slopes let the light through.
      float lean = uFoot[i] / 1.5;
      k *= max(beyond, smoothstep(-0.2, -0.02, abs(along) * sqrt(1.0 - lean * lean) - down * lean));
    }
  }
  return vec2(k, way);
}`;
const BASE = /* glsl */ `
vec2 glow = shoji();
if (uGlow ? glow.x < 0.004 : uStands && glow.x >= 0.004) discard;`;
const TAIL = /* glsl */ `
if (uGlow) {
  vec2 size = vec2(textureSize(uBehind, 0));
  vec2 at = gl_FragCoord.xy / size;
  float lod = clamp(0.5 + glow.y * 0.24, 0.5, 2.6);
  vec2 r = exp2(lod) * 0.75 / size;
  vec3 behind = 0.28 * textureLod(uBehind, at, lod).rgb
    + 0.18 * (textureLod(uBehind, at + vec2(r.x, 0.4 * r.y), lod).rgb + textureLod(uBehind, at + vec2(-0.4 * r.x, r.y), lod).rgb
    + textureLod(uBehind, at - vec2(r.x, 0.4 * r.y), lod).rgb + textureLod(uBehind, at + vec2(0.4 * r.x, -r.y), lod).rgb);
  // The light that comes through takes the colour of the sheet: warm through the pale face, dusky blue through the dark one.
  float pale = smoothstep(0.35, 0.6, dot(diffuseColor.rgb, vec3(0.333)));
  vec3 fibre = gl_FragColor.rgb;
  float thin = 1.0;
  #ifdef USE_BUMPMAP
    thin += 1.1 * (texture2D(bumpMap, vBumpMapUv * 1.7).r - texture2D(bumpMap, vBumpMapUv * 1.7, 5.0).r); // long fibres hold the light back
  #endif
  vec3 lit = mix(behind * vec3(0.56, 0.60, 0.76), behind * vec3(0.72, 0.68, 0.60), pale) * thin + fibre * 0.28;
  gl_FragColor.rgb = mix(fibre, lit, glow.x);
}`;

export function createShoji(scene: THREE.Object3D, faces: { geo: THREE.BufferGeometry; mat: THREE.MeshPhysicalMaterial }[]) {
  const behind = { value: new THREE.FramebufferTexture(1, 1) };
  const shared = {
    uBehind: behind,
    uLook: { value: new THREE.Vector3(0, -1, 0) },
    uCreases: { value: Array.from({ length: MOST_FOLDS }, () => new THREE.Vector4()) },
    uStands: { value: false },
    uFoot: { value: new Array<number>(MOST_FOLDS).fill(0) },
    uCount: { value: 0 },
  };
  const _m = new THREE.Matrix4();
  const _size = new THREE.Vector2();
  let standing: FoldInput[] = [];

  function patch(mat: THREE.Material, glow: boolean) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, { uGlow: { value: glow } });
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vBoard;\nvoid main() {\n  vBoard = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${HEAD}\nvoid main() {${BASE}`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>${TAIL}`);
    };
    mat.customProgramCacheKey = () => 'shoji';
  }

  /** Whether the eye sees any standing paper from behind; only then the picture behind it is needed. */
  const seen = (look: THREE.Vector3) => look.y < -0.02 && standing.some((f) => f.type === 'pleat' || f.nx * look.x + f.nz * look.z < 0.05);

  function copyPicture(renderer: THREE.WebGLRenderer) {
    renderer.getDrawingBufferSize(_size);
    if (behind.value.image.width !== _size.x || behind.value.image.height !== _size.y) {
      behind.value.dispose();
      behind.value = new THREE.FramebufferTexture(_size.x, _size.y);
      behind.value.minFilter = THREE.LinearMipmapLinearFilter;
      behind.value.magFilter = THREE.LinearFilter;
    }
    renderer.copyFramebufferToTexture(behind.value);
    const gl = renderer.getContext() as WebGL2RenderingContext;
    renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(behind.value) as { __webglTexture: WebGLTexture }).__webglTexture);
    gl.generateMipmap(gl.TEXTURE_2D);
    renderer.state.unbindTexture();
  }

  const glows = faces.map(({ geo, mat }, i) => {
    const glow = mat.clone();
    patch(mat, false);
    patch(glow, true);
    const mesh = new THREE.Mesh(geo, glow);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 5; // after every other opaque thing
    mesh.visible = false;
    mesh.raycast = () => {};
    if (i === 0) mesh.onBeforeRender = (renderer) => void (seen(shared.uLook.value) && copyPicture(renderer));
    scene.add(mesh);
    return mesh;
  });

  return {
    /** The glowing twin of each face: give it the same textures. */
    materials: glows.map((m) => m.material),
    /** For units.warmUp. */
    meshes: glows,
    raise(folds: FoldInput[]) {
      const lifted = folds.filter((f) => f.progress > LIES).slice(0, MOST_FOLDS);
      standing = lifted.filter((f) => f.type !== 'flip' || f.progress < 1 - LIES);
      shared.uStands.value = standing.length > 0;
      for (const mesh of glows) mesh.visible = shared.uStands.value;
      shared.uCount.value = lifted.length;
      lifted.forEach((f, i) => {
        shared.uCreases.value[i].set(f.px, f.pz, f.nx, f.nz);
        shared.uFoot.value[i] = f.type === 'pleat' ? 1.5 * Math.cos(0.92 * f.progress) : 0;
      });
    },
    /** Call before the first face is drawn. */
    look(camera: THREE.Camera) {
      camera.getWorldDirection(shared.uLook.value).transformDirection(_m.copy(scene.matrixWorld).invert());
    },
  };
}
