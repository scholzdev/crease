// The finish of the picture, laid over the scene after it is drawn as it always was: the canvas is copied and drawn once more with a
// washi grade, a soft vignette, a fine paper grain and indigo in the shadows. It works on the finished picture, so no colour the scene
// drew on the board (vermilion tells, gold holds) is tone-mapped a second time, and every edge stays as sharp as the scene drew it.
// A desk out of focus (tilt-shift) was tried and dropped: around the sheet lies only even linen, so it cost a pass and showed nothing.
import * as THREE from 'three';

const VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */ `
  uniform sampler2D tPicture;
  uniform vec2 res;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 uv = gl_FragCoord.xy / res;
    vec3 c = texture2D(tPicture, uv).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Sumi indigo in the shadows, a warm breath in the lights; both too faint to move a tell's colour.
    c += (1.0 - smoothstep(0.0, 0.55, l)) * vec3(-0.010, -0.002, 0.016) + smoothstep(0.6, 1.0, l) * vec3(0.008, 0.004, -0.008);
    vec2 d = (uv - 0.5) * vec2(res.x / res.y, 1.0);
    c *= 1.0 - 0.16 * smoothstep(0.45, 1.05, length(d) / length(vec2(res.x / res.y, 1.0) * 0.5));
    // The grain holds still: moving, it would crawl over a sheet that does not.
    c += (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.024;
    gl_FragColor = vec4(c, 1.0);
  }`;

export interface Finish {
  /** Draw the finish over what the renderer just put on the canvas. */
  draw(): void;
  /** Gives the copy back; the next draw makes it again. */
  dispose(): void;
}

export function createFinish(renderer: THREE.WebGLRenderer): Finish {
  const size = new THREE.Vector2();
  const uniforms = { tPicture: { value: null as THREE.Texture | null }, res: { value: size } };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false }),
  );
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.OrthographicCamera();
  let picture: THREE.FramebufferTexture | null = null;
  let broken = false;
  let checked = false;

  function dispose() {
    picture?.dispose();
    picture = null;
  }

  return {
    dispose,
    draw() {
      if (broken) return;
      renderer.getDrawingBufferSize(size);
      if (!picture || picture.image.width !== size.x || picture.image.height !== size.y) {
        dispose();
        picture = new THREE.FramebufferTexture(size.x, size.y);
        uniforms.tPicture.value = picture;
      }
      renderer.copyFramebufferToTexture(picture);
      // A driver that refuses to copy an antialiased canvas keeps the plain picture, as with the finish switched off.
      if (!checked) {
        checked = true;
        const gl = renderer.getContext();
        if (gl.getError() !== gl.NO_ERROR) {
          broken = true;
          dispose();
          return;
        }
      }
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
    },
  };
}
