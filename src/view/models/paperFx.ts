// Hit flash, crumple and unfold for any piece, procedural or GLB. Works on cloned materials with per-object uniforms.
import * as THREE from 'three';
import { Fold, IVORY, paperAmbient, paperMaterials, rng } from './kit.ts';

export type PaperFx = {
  /** Hit flash, 0..1. Warm red light, because white vanishes against the washi. */
  flash(v: number): void;
  /** 0 intact, 1 a faceted paper ball on the ground. */
  crumple(v: number): void;
  /** 0 intact, 1 a flat sheet with its crease pattern. */
  unfold(v: number): void;
  /** 0 intact, 1 gone. Dithered, so it needs no sorting and takes the cast shadow along. */
  fade(v: number): void;
  /** Frees every material the effect created or replaced. Call it when the piece leaves the scene. */
  dispose(): void;
};

const CAGE = 22;
const CREASES = 5;
/** Fixed directions and distances, so every ball is the same good-looking polyhedron. */
const { cage, creases } = (() => {
  const r = rng(41);
  const f = (x: number) => x.toFixed(4);
  const cage = [...Array(CAGE).keys()].map((i) => {
    const y = 1 - (2 * (i + 0.5)) / CAGE;
    const a = i * 2.39996 + (r() - 0.5) * 0.7;
    const n = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y + (r() - 0.5) * 0.12, Math.sin(a) * Math.sqrt(1 - y * y)).normalize();
    return `vec4(${f(n.x)},${f(n.y)},${f(n.z)},${f(0.8 + r() * 0.2)})`;
  });
  const creases = [...Array(CREASES)].map(() => {
    const n = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    return `vec4(${f(n.x)},${f(n.y)},${f(n.z)},${f((r() - 0.5) * 0.7)})`;
  });
  return { cage: cage.join(','), creases: creases.join(',') };
})();

const UNIFORMS = /* glsl */ `
uniform float uFxCrumple;
uniform float uFxUnfold;
uniform mat4 uFxRoot;
uniform vec3 uFxCenter;
uniform vec3 uFxMass;
uniform float uFxRadius;
uniform vec3 uFxBoxCenter;
uniform vec3 uFxBoxHalf;
varying vec3 vFxPos;
const vec4 FX_CAGE[${CAGE}] = vec4[](${cage});
// Plane i of the cage: from the piece's own extent down to the ball.
float fxPlane(int i, float k) {
  vec3 n = FX_CAGE[i].xyz;
  float outside = dot(abs(n), uFxBoxHalf) + dot(n, uFxBoxCenter - uFxMass);
  return mix(outside * 1.02, uFxRadius * FX_CAGE[i].w, 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k));
}
`;

// Root space is the space of the group the effect is attached to, so all meshes of a piece deform as one.
const VERTEX = /* glsl */ `
vFxPos = vec3(0.0);
if (uFxCrumple > 0.0 || uFxUnfold > 0.0) {
  vec3 p = (inverse(uFxRoot) * modelMatrix * vec4(transformed, 1.0)).xyz;
  vec3 d = p - uFxMass;
  vec3 middle = uFxMass;
  if (uFxCrumple > 0.0) {
    float k = uFxCrumple;
    middle = mix(uFxMass, uFxCenter, smoothstep(0.0, 0.8, k));
    float reach = max(uFxBoxHalf.x, max(uFxBoxHalf.y, uFxBoxHalf.z));
    d *= mix(1.0, min(1.0, 1.7 * uFxRadius / reach), k);
    // Late in the crush the loose middle is blown out to the walls, which closes the ball.
    float len = max(length(d), 1e-4);
    d *= mix(1.0, max(len, uFxRadius * 1.25) / len, smoothstep(0.35, 0.9, k));
    for (int pass = 0; pass < 2; pass++) for (int i = 0; i < ${CAGE}; i++) {
      float over = dot(d, FX_CAGE[i].xyz) - fxPlane(i, k);
      if (over > 0.0) d -= FX_CAGE[i].xyz * over * 0.995;
    }
  }
  p = middle + d;
  if (uFxUnfold > 0.0) {
    float flat01 = smoothstep(0.0, 0.5, uFxUnfold);
    vec2 pulled = uFxBoxCenter.xz + (p.xz - uFxBoxCenter.xz) * mix(1.0, 0.55, flat01);
    p = vec3(pulled.x, mix(p.y, 0.004, flat01), pulled.y);
  }
  p.y = max(p.y, 0.004);
  vFxPos = p - middle;
  transformed = (inverse(modelMatrix) * uFxRoot * vec4(p, 1.0)).xyz;
}
`;

const NORMAL = /* glsl */ `
if (uFxCrumple > 0.0 || uFxUnfold > 0.0) {
  vec3 fxFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  normal = normalize(mix(normal, fxFace, min(1.0, 5.0 * max(uFxCrumple, uFxUnfold))));
  if (uFxCrumple > 0.0) {
    float first = -1e3;
    float second = -1e3;
    vec3 n = vec3(0.0, 1.0, 0.0);
    vec3 next = n;
    for (int i = 0; i < ${CAGE}; i++) {
      float over = dot(vFxPos, FX_CAGE[i].xyz) - fxPlane(i, uFxCrumple);
      if (over > first) { second = first; next = n; first = over; n = FX_CAGE[i].xyz; }
      else if (over > second) { second = over; next = FX_CAGE[i].xyz; }
    }
    // Hard switch: a soft blend between two facet normals reads as glass, not paper.
    float onWall = step(-0.3, first / uFxRadius) * step(0.6, uFxCrumple);
    float pressed = smoothstep(0.03, 0.3, uFxCrumple);
    vec3 face = mix(fxFace, normalize((viewMatrix * uFxRoot * vec4(n, 0.0)).xyz), onWall);
    // Straight creases cut every wall into smaller facets that lean in their own direction.
    float code = 0.0;
    float nearest = 1e3;
    for (int i = 0; i < ${CREASES}; i++) {
      float s = dot(vFxPos, FX_CREASE[i].xyz) - FX_CREASE[i].w * uFxRadius;
      code = code * 2.0 + step(0.0, s);
      nearest = min(nearest, abs(s));
    }
    vec3 seed = fract(sin(vec3(code + 1.0, code * 1.7 + 4.0, code * 2.3 + 9.0) + onWall * dot(n, vec3(3.0, 5.0, 7.0))) * 4375.85);
    vec3 lean = (viewMatrix * uFxRoot * vec4(seed - 0.5, 0.0)).xyz * 1.1;
    vec3 toward = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
    face = normalize(face + lean * pressed);
    normal = normalize(face + toward * max(0.0, 0.3 - dot(face, toward)));
    float px = fwidth(nearest) + 1e-5;
    float wall = (first - second) / max(length(n - next), 0.1);
    float width = uFxRadius * 0.014;
    fxEdge = pressed * max(1.0 - smoothstep(width, width + px * 1.5, nearest) , onWall * (1.0 - smoothstep(width * 1.3, width * 1.3 + fwidth(wall) * 1.5, wall)));
    fxDent = mix(1.0, 0.6 + 0.72 * seed.x, pressed);
  }
}
`;

const FLASH = /* glsl */ `
gl_FragColor.rgb *= fxDent * (1.0 + 0.55 * fxEdge);
gl_FragColor.rgb += fxEdge * 0.025;
gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 1.7 + vec3(0.42, 0.13, 0.03), uFxFlash);
`;

const FADE = /* glsl */ `#include <clipping_planes_fragment>
if (uFxFade > 0.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < uFxFade) discard;
`;

type Uniforms = Record<string, THREE.IUniform>;

function patch(shader: THREE.WebGLProgramParametersWithUniforms, u: Uniforms, lit: boolean) {
  Object.assign(shader.uniforms, u);
  shader.vertexShader = UNIFORMS + shader.vertexShader.replace('#include <project_vertex>', `${VERTEX}\n#include <project_vertex>`);
  shader.fragmentShader = `uniform float uFxFade;\n${shader.fragmentShader.replace('#include <clipping_planes_fragment>', FADE)}`;
  if (!lit) return;
  shader.fragmentShader = `${UNIFORMS}uniform float uFxFlash;\nfloat fxEdge = 0.0;\nfloat fxDent = 1.0;\nconst vec4 FX_CREASE[${CREASES}] = vec4[](${creases});\n${shader.fragmentShader
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${NORMAL}`)
    // Creased facets lean away from the viewer, where the GLB sheen would turn them milky.
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_SHEEN\nmaterial.sheenColor *= 1.0 - 0.45 * min(1.0, 2.5 * uFxCrumple);\n#endif')
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FLASH}`)}`;
}

function cloneMaterial(src: THREE.Material, u: Uniforms): THREE.Material {
  const m = src.clone();
  delete m.userData.shared;
  const key = src.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    src.onBeforeCompile(shader, renderer);
    patch(shader, u, true);
  };
  m.customProgramCacheKey = () => `paperfx|${key}`;
  // Triangles can turn over while the piece is crushed.
  if (src.side === THREE.FrontSide) {
    m.side = THREE.DoubleSide;
    m.shadowSide = THREE.BackSide;
  }
  return m;
}

let patternGeo: THREE.BufferGeometry | null = null;
/** Unit sheet with a windmill-base crease pattern in relief; scaling y flattens it. */
function creasePattern() {
  if (patternGeo) return patternGeo;
  const N = 4;
  const pts: [number, number, number][] = [];
  const faces: number[][] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pts.push([(i / N) * 2 - 1, i % 2 && j % 2 ? 0.3 : (i + j) % 4 === 0 ? 0.16 : 0, (j / N) * 2 - 1]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [j * (N + 1) + i, j * (N + 1) + i + 1, (j + 1) * (N + 1) + i + 1, (j + 1) * (N + 1) + i];
    if ((i + j) % 2) faces.push([a, b, d], [b, c, d]);
    else faces.push([a, b, c], [a, c, d]);
  }
  patternGeo = new Fold({ crease: 0.02 }).sheet(pts, faces, { ...IVORY, color: 0xffffff }, { t: 0.05, toward: [0, 1, 0] }).geometry(5);
  return patternGeo;
}

let coreGeo: THREE.BufferGeometry | null = null;
/** Small paper core that the crush blows out to the walls, so a piece with thin legs still closes to a ball. */
function ballCore() {
  if (coreGeo) return coreGeo;
  const p = new THREE.IcosahedronGeometry(1, 3).getAttribute('position');
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) seen.set([p.getX(i), p.getY(i), p.getZ(i)].map((x) => x.toFixed(3)).join(), [p.getX(i), p.getY(i), p.getZ(i)]);
  coreGeo = new Fold({ crease: 0.001 }).hull([...seen.values()], { ...IVORY, color: 0xffffff }).geometry(6);
  return coreGeo;
}

const averages = new WeakMap<object, THREE.Color>();
/** Mean colour of the lit half of a texture: atlas padding and baked shadow would pull a plain mean to black. */
function averageOf(tex: THREE.Texture): THREE.Color {
  const image = tex.image as CanvasImageSource & object;
  let c = averages.get(image);
  if (!c) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    c = new THREE.Color(1, 1, 1);
    if (ctx) {
      ctx.drawImage(image, 0, 0, 32, 32);
      const { data } = ctx.getImageData(0, 0, 32, 32);
      const texels = [...Array(1024).keys()].map((i) => new THREE.Color().setRGB(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255, THREE.SRGBColorSpace));
      const sum = (t: THREE.Color) => t.r + t.g + t.b;
      texels.sort((a, b) => sum(b) - sum(a));
      c.setRGB(0, 0, 0);
      for (const t of texels.slice(0, 512)) c.add(t);
      c.multiplyScalar(1 / 512);
    }
    averages.set(image, c);
  }
  return c;
}

function paperColor(mesh: THREE.Mesh): THREE.Color {
  const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const c = m.color.clone();
  const col = mesh.geometry.getAttribute('color');
  if (m.vertexColors && col) {
    // The hue that covers the most area wins; a mean over navy and gold would be brown.
    const bins = new Map<number, { n: number; sum: THREE.Color }>();
    const one = new THREE.Color();
    const pos = mesh.geometry.getAttribute('position');
    const tri = new THREE.Triangle();
    for (let i = 0; i < col.count; i += 3) {
      const area = tri.setFromAttributeAndIndices(pos, i, i + 1, i + 2).getArea();
      one.fromBufferAttribute(col, i);
      const top = Math.max(one.r, one.g, one.b, 1e-3);
      const key = Math.round((one.r / top) * 2) * 9 + Math.round((one.g / top) * 2) * 3 + Math.round((one.b / top) * 2);
      const bin = bins.get(key) ?? { n: 0, sum: new THREE.Color(0, 0, 0) };
      bins.set(key, bin);
      bin.n += area;
      bin.sum.add(one.multiplyScalar(area));
    }
    const best = [...bins.values()].reduce((a, b) => (b.n > a.n ? b : a));
    return c.multiply(best.sum.multiplyScalar(1.3 / best.n)); // lifted, because it includes baked occlusion
  }
  if (m.map?.image) c.multiply(averageOf(m.map));
  if (m instanceof THREE.MeshPhysicalMaterial) c.lerp(m.sheenColor, m.sheen * 0.12);
  // Foreign materials take the full ambient light (0.84 against a key of 0.5), the sheet only a part of it.
  return c.multiplyScalar(1.34 / (0.84 * paperAmbient.value + 0.5));
}

/**
 * Prepares every mesh under `group`. Materials are cloned once per object, and all objects share the compiled programs.
 * A GLB that arrives later is picked up by the next call. Contact shadows fade, the HP bar is left alone.
 */
export function attachPaperFx(group: THREE.Object3D): PaperFx {
  const u = {
    uFxFlash: { value: 0 },
    uFxFade: { value: 0 },
    uFxCrumple: { value: 0 },
    uFxUnfold: { value: 0 },
    uFxRoot: { value: group.matrixWorld }, // live reference, always this frame's matrix
    uFxCenter: { value: new THREE.Vector3() },
    uFxMass: { value: new THREE.Vector3() },
    uFxRadius: { value: 0.3 },
    uFxBoxCenter: { value: new THREE.Vector3() },
    uFxBoxHalf: { value: new THREE.Vector3(1, 1, 1) },
  };
  const clones = new Map<THREE.Material, THREE.Material>();
  const done = new WeakSet<THREE.Object3D>();
  const bodies: THREE.Mesh[] = [];
  const shadows: { o: THREE.Object3D; m: THREE.Material; opacity: number }[] = [];
  let depth: THREE.MeshDepthMaterial | null = null;
  let measured = false;
  let sheet: THREE.Mesh | null = null;
  let sheetHalf = 1;
  let core: THREE.Mesh | null = null;
  const coreRadius = { value: 0 };

  const isBar = (o: THREE.Object3D | null): boolean => !!o && o !== group && (o === group.userData.hpBg || isBar(o.parent));
  const cloned = (m: THREE.Material) => {
    if (!clones.has(m)) clones.set(m, cloneMaterial(m, u));
    return clones.get(m)!;
  };

  const scan = () =>
    group.traverse((o) => {
      if (done.has(o) || o === sheet || o === core || !(o instanceof THREE.Mesh || o instanceof THREE.LineSegments) || isBar(o)) return;
      done.add(o);
      if (o.userData.isContactShadow) {
        const original = o.material as THREE.Material;
        o.material = original.clone();
        if (!original.userData.shared) original.dispose(); // a light pool owns its material; a contact blot's is shared
        delete (o.material as THREE.Material).userData.shared;
        shadows.push({ o, m: o.material, opacity: (o.material as THREE.Material).opacity });
        return;
      }
      o.material = Array.isArray(o.material) ? o.material.map(cloned) : cloned(o.material);
      if (!(o instanceof THREE.Mesh)) return;
      bodies.push(o);
      measured = false;
      if (!o.castShadow) return;
      if (!depth) {
        depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        depth.onBeforeCompile = (shader) => patch(shader, u, false);
        depth.customProgramCacheKey = () => 'paperfx-depth';
      }
      o.customDepthMaterial = depth;
    });

  const isShown = (o: THREE.Object3D | null): boolean => !o || o === group || (o.visible && isShown(o.parent));
  const measure = () => {
    if (measured) return;
    measured = true;
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const points: THREE.Vector3[] = [];
    for (const o of bodies) {
      if (!isShown(o)) continue;
      const toRoot = inv.clone().multiply(o.matrixWorld);
      const pos = o.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 2) points.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toRoot));
    }
    box.setFromPoints(points);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    box.getCenter(u.uFxBoxCenter.value);
    u.uFxBoxHalf.value.copy(size).multiplyScalar(0.5);
    // Long thin legs must not inflate the ball, so the mean distance counts and not the box.
    const mass = u.uFxMass.value.set(0, 0, 0);
    for (const p of points) mass.addScaledVector(p, 1 / points.length);
    u.uFxRadius.value = 0.8 * (points.reduce((sum, p) => sum + p.distanceTo(mass), 0) / points.length);
    u.uFxCenter.value.set(u.uFxBoxCenter.value.x, u.uFxRadius.value * 0.86, u.uFxBoxCenter.value.z);
    sheetHalf = 0.5 * Math.max(size.x, size.z);
  };

  /** A mesh in the piece's own paper, for the parts the effect adds. */
  const extra = (geometry: THREE.BufferGeometry, uniforms: Uniforms) => {
    const spread = (m: THREE.Mesh) => {
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      return m.geometry.boundingSphere!.radius * m.matrixWorld.getMaxScaleOnAxis();
    };
    const largest = bodies.filter(isShown).reduce((a, b) => (spread(b) > spread(a) ? b : a));
    const material = cloneMaterial(paperMaterials()[0], uniforms) as THREE.MeshStandardMaterial;
    const { sheetColor } = group.userData;
    material.color.copy(sheetColor === undefined ? paperColor(largest) : new THREE.Color(sheetColor));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const closeBall = (k: number) => {
    if (!core) {
      core = extra(ballCore(), { ...u, uFxRadius: coreRadius });
      core.frustumCulled = false;
    }
    coreRadius.value = u.uFxRadius.value * 0.96; // stays under the piece's own layers
    core.visible = k > 0.35;
    core.position.copy(u.uFxMass.value);
    core.scale.setScalar(u.uFxRadius.value * 0.12);
  };

  const openSheet = (k: number) => {
    if (!sheet) {
      sheet = extra(creasePattern(), { ...u, uFxCrumple: { value: 0 }, uFxUnfold: { value: 0 } });
      sheet.castShadow = true;
    }
    const grow = THREE.MathUtils.smoothstep(k, 0.2, 0.85);
    const relief = 1 - THREE.MathUtils.smoothstep(k, 0.35, 1);
    sheet.visible = k > 0.2;
    sheet.position.set(u.uFxBoxCenter.value.x, 0.03, u.uFxBoxCenter.value.z);
    sheet.rotation.y = 0.35 * (1 - grow);
    sheet.scale.set(sheetHalf * (0.25 + 0.75 * grow), sheetHalf * (0.12 + 1.5 * relief), sheetHalf * (0.25 + 0.75 * grow));
  };

  scan();
  const set = (key: 'uFxFlash' | 'uFxFade' | 'uFxCrumple' | 'uFxUnfold', value: number) => {
    const x = THREE.MathUtils.clamp(value, 0, 1);
    if (x > 0) scan();
    if (x > 0 && (key === 'uFxCrumple' || key === 'uFxUnfold')) measure();
    u[key].value = x;
    if (key === 'uFxCrumple') {
      if (x > 0) closeBall(x);
      else if (core) core.visible = false;
    }
    if (key === 'uFxUnfold') {
      if (x > 0) openSheet(x);
      else if (sheet) sheet.visible = false;
    }
    for (const s of shadows) {
      // Blots under feet go, the one under the body stays below the ball.
      const under = Math.hypot(s.o.position.x - u.uFxCenter.value.x, s.o.position.z - u.uFxCenter.value.z) < u.uFxRadius.value;
      s.m.opacity = s.opacity * (1 - u.uFxFade.value) * Math.max(0, 1 - Math.max(u.uFxUnfold.value, u.uFxCrumple.value * (under ? 0.45 : 1 + u.uFxCrumple.value)));
    }
  };
  return {
    flash: (value) => set('uFxFlash', value),
    crumple: (value) => set('uFxCrumple', value),
    unfold: (value) => set('uFxUnfold', value),
    fade: (value) => set('uFxFade', value),
    dispose: () => {
      for (const src of clones.keys()) if (!src.userData.shared) src.dispose();
      for (const m of [...clones.values(), ...shadows.map((s) => s.m), depth, sheet?.material, core?.material].flat()) m?.dispose();
    },
  };
}
