// Hasami's cut as the player sees it: the line he is about to cut, what comes of it, his entrance and his end.
// The line follows enemy.tell every frame; events only decide how it ends.
import * as THREE from 'three';
import { TILE_SIZE } from '../gameDefs.ts';
import type { CutTarget, SimEnemy, SimState, SimTower } from '../sim/types.ts';
import type { createFx } from './fx.ts';
import { createScissorBlade } from './models/hasami.ts';
import type { CutTile, Paper } from './paper.ts';
import { canvasTexture, createRibbon } from './ribbon.ts';
import type { Ribbon } from './ribbon.ts';
import { drawScissorHalf } from './scissors.ts';

const VERMILION = 0xd93a1e;
const LINE_WIDTH = 0.46;
/** The line lies on the folded part, where the eye meets it whether that part is flat, upright or turned over. */
const LINE_INSET = 0.25;
const LINE_LIFT = 0.1;
/** Share of the tell in which the scissors fly from him to the start of the line. */
const FLY = 0.13;
const SCISSORS_SIZE = 1.5;
const SCAR_SECONDS = 2.6;
const FADE_SECONDS = 0.6;
const OFFCUT_SECONDS = 1.7;
const NUDGE_SECONDS = 0.22;
/** Seconds before waking in which a cut tile settles back. */
const SETTLE_SECONDS = 0.5;

type Ending = 'cut' | 'broken' | 'missed' | 'gone';
interface CutLine {
  enemy: SimEnemy;
  target: CutTarget;
  ribbon: Ribbon;
  meshes: THREE.Mesh[];
  uniforms: LineUniforms;
  length: number;
  /** Flat sheet point and direction at a distance along the line. */
  at(distance: number): { x: number; z: number; dx: number; dz: number };
  scissors: THREE.Sprite[];
  /** Where the scissors hang now, on the board. */
  grip: THREE.Vector3;
  ending: Ending | null;
  age: number;
}
type LineUniforms = { uDrawn: { value: number }; uCut: { value: number }; uFade: { value: number }; uScar: { value: number }; uPale: { value: number } };
/** Something thrown: `move` gets its age and returns false when it is over. */
interface Prop {
  mesh: THREE.Object3D;
  age: number;
  move(age: number): boolean;
  dispose(): void;
}

const easeOut = (k: number) => 1 - (1 - k) ** 3;
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));

const LINE_VERTEX = /* glsl */ `
attribute float along;
varying vec2 vAt;
void main() {
  vAt = vec2(along, (uv.y - 0.5) * ${LINE_WIDTH.toFixed(3)});
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// Dashes with a cream border; what he has already cut is one solid line with a dark slit in it.
const LINE_FRAGMENT = /* glsl */ `
uniform float uDrawn, uCut, uFade, uScar, uPale, uAlpha;
varying vec2 vAt;
void main() {
  if (vAt.x > uDrawn) discard;
  float across = abs(vAt.y);
  bool isCut = vAt.x < uCut;
  float dash = abs(mod(vAt.x, 0.72) - 0.36) - 0.22;
  float core = isCut ? across - 0.1 : max(dash, across - 0.058);
  core = mix(core, across - 0.05, uScar);
  float px = fwidth(across) + 1e-4;
  float ink = 1.0 - smoothstep(-px, px, core);
  float border = 1.0 - smoothstep(-px, px, core - 0.06);
  float slit = isCut ? 1.0 - smoothstep(-px, px, across - mix(0.028, 0.034, uScar)) : 0.0;
  vec3 red = mix(vec3(${new THREE.Color(VERMILION).toArray().map((c) => c.toFixed(4)).join(',')}), vec3(0.25, 0.24, 0.23), uPale);
  vec3 color = mix(vec3(1.0, 0.92, 0.77), red, ink);
  color = mix(color, vec3(0.018, 0.02, 0.035), slit);
  gl_FragColor = vec4(color, max(border, slit) * uFade * uAlpha);
  #include <colorspace_fragment>
}`;

function lineMaterial(uniforms: LineUniforms, alpha: number, through: boolean) {
  return new THREE.ShaderMaterial({
    vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms: { ...uniforms, uAlpha: { value: alpha } },
    transparent: true, depthWrite: false, depthTest: !through, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4,
  });
}

/** A cream paper strip with half of the cut line still on its edge. `curl` 0 is flat along x, 1 a loose curl. */
function createOffcut(length: number, map: THREE.Texture) {
  const segs = Math.ceil(length * 10);
  const geo = new THREE.PlaneGeometry(length, 0.46, segs, 1).rotateX(-Math.PI / 2);
  const { position, uv } = geo.attributes;
  const flat = Float32Array.from(position.array);
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * length) / 0.72);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  const radius = 1.15; // loose waves; tighter ones look like a steel spring
  return {
    mesh,
    curl(c: number) {
      for (let i = 0; i < position.count; i++) {
        const x = flat[i * 3];
        const turn = (x * c) / radius;
        position.setXYZ(i, x * (1 - 0.45 * c) + radius * 0.5 * c * Math.sin(turn), radius * 0.45 * c * (1 - Math.cos(turn)), flat[i * 3 + 2] * (1 - 0.3 * c) + 0.12 * c * Math.sin(turn * 0.5));
      }
      position.needsUpdate = true;
      geo.computeVertexNormals();
    },
    dispose() {
      geo.dispose();
      mesh.material.dispose();
    },
  };
}

export function createCutShow(scene: THREE.Object3D, paper: Paper, fx: ReturnType<typeof createFx>, camera: THREE.Camera) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // shortcut: one open line, as a level has one Hasami at a time; make `open` a map when two can tell at once.
  let open: CutLine | null = null;
  const lines = new Set<CutLine>();
  const props = new Set<Prop>();
  const cutTowers = new Map<SimTower, CutTile & { sleep: THREE.Sprite }>();
  let nudgeAge = NUDGE_SECONDS;

  const halfMaps = [true, false].map((upper) => canvasTexture(256, 256, (ctx) => drawScissorHalf(ctx, 128, 128, 1, 0, upper)));
  const stripMap = canvasTexture(128, 64, (ctx) => {
    ctx.fillStyle = '#fbf3e2';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#d93a1e';
    ctx.fillRect(26, 0, 76, 11);
  });
  stripMap.wrapS = THREE.RepeatWrapping;
  /** Over a tower that sleeps on its cut tile: it will wake again. */
  const sleepMap = canvasTexture(128, 128, (ctx) => {
    ctx.lineJoin = 'round';
    for (const [size, x, y] of [[74, 14, 112], [50, 66, 64], [34, 98, 32]]) {
      ctx.font = `italic 800 ${size}px Inter, system-ui, sans-serif`;
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#fff6e4';
      ctx.strokeText('z', x, y);
      ctx.fillStyle = '#242938';
      ctx.fillText('z', x, y);
    }
  });
  const curtainMap = canvasTexture(256, 192, (ctx) => {
    ctx.fillStyle = '#d93a1e';
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = '#fff6e4';
    ctx.beginPath();
    ctx.arc(128, 96, 74, 0, Math.PI * 2);
    ctx.fill();
    for (const upper of [false, true]) drawScissorHalf(ctx, 136, 96, 0.52, 0.4, upper);
  });

  const _eye = new THREE.Vector3();
  const _normal = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _tip = new THREE.Vector3();
  const _toBoard = new THREE.Matrix4();

  /** Flat path of the cut: the whole crease, or three sides of the tower's tile with the far side left as its hinge. */
  function pathOf({ fold, tower }: CutTarget, from: THREE.Vector3) {
    if (tower) {
      const h = TILE_SIZE / 2 + 0.06; // just outside, so the line stays on the sheet when the tile sinks
      return [[-h, -h], [-h, h], [h, h], [h, -h]].map(([x, z]) => new THREE.Vector2(tower.x + x, tower.z + z));
    }
    const ends = [fold.a.clone(), fold.b.clone()];
    const [a, b] = ends.map((p) => paper.evalAt(p.x, 0, p.y, new THREE.Vector3()).distanceTo(from));
    return a <= b ? ends : ends.reverse();
  }

  function putToSleep(tower: SimTower) {
    wake(tower);
    const sleep = new THREE.Sprite(new THREE.SpriteMaterial({ map: sleepMap, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    sleep.renderOrder = 19;
    sleep.raycast = () => {};
    scene.add(sleep);
    cutTowers.set(tower, { x: tower.x, z: tower.z, sag: 0, sleep });
  }
  function wake(tower: SimTower) {
    const tile = cutTowers.get(tower);
    if (!tile) return;
    scene.remove(tile.sleep);
    tile.sleep.material.dispose();
    cutTowers.delete(tower);
  }

  function createScissors() {
    return halfMaps.map((map, i) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      sprite.scale.setScalar(SCISSORS_SIZE);
      sprite.renderOrder = 21 - i;
      sprite.raycast = () => {};
      scene.add(sprite);
      return sprite;
    });
  }

  function createLine(enemy: SimEnemy, target: CutTarget): CutLine {
    const points = pathOf(target, enemy.worldPos);
    const ribbon = createRibbon(points, LINE_WIDTH, stripMap); // only its band; the dashes are a shader's
    const starts = points.map((_, i) => points.slice(1, i + 1).reduce((sum, p, k) => sum + p.distanceTo(points[k]), 0));
    const length = starts[starts.length - 1];
    const geo = ribbon.mesh.geometry;
    const uv = geo.getAttribute('uv');
    geo.setAttribute('along', new THREE.BufferAttribute(Float32Array.from({ length: uv.count }, (_, i) => uv.getX(i) * length), 1));
    const uniforms = { uDrawn: { value: 0 }, uCut: { value: 0 }, uFade: { value: 1 }, uScar: { value: 0 }, uPale: { value: 0 } };
    const meshes = [false, true].map((through) => {
      const mesh = new THREE.Mesh(geo, lineMaterial(uniforms, through ? 0.3 : 1, through));
      mesh.frustumCulled = false;
      mesh.renderOrder = through ? 8 : 7;
      mesh.raycast = () => {};
      scene.add(mesh);
      return mesh;
    });
    return {
      enemy, target, ribbon, meshes, uniforms, length,
      at(distance) {
        let i = 0;
        while (i + 2 < points.length && distance > starts[i + 1]) i++;
        const d = points[i + 1].clone().sub(points[i]).normalize();
        const k = distance - starts[i];
        return { x: points[i].x + d.x * k, z: points[i].y + d.y * k, dx: d.x, dz: d.y };
      },
      scissors: createScissors(), grip: enemy.worldPos.clone(), ending: null, age: 0,
    };
  }

  function dropScissors(line: CutLine) {
    for (const s of line.scissors) {
      scene.remove(s);
      s.material.dispose();
    }
    line.scissors = [];
  }
  function dropLine(line: CutLine) {
    dropScissors(line);
    scene.remove(...line.meshes);
    for (const m of line.meshes) (m.material as THREE.Material).dispose();
    line.ribbon.dispose();
    lines.delete(line);
    if (open === line) open = null;
  }

  /** A point of the line on whichever face of the paper looks at the camera. */
  function placeOn(line: CutLine, x: number, z: number, lift: number, out: THREE.Vector3) {
    const { fold } = line.target;
    if (fold) {
      // Over a pleat's ridge the nearer slope counts; a fold that has just been cut springs flat, and the scar moves onto the crease.
      const side = fold.type === 'pleat' ? Math.sign(_eye.x * fold.nx + _eye.z * fold.nz) || 1 : 1;
      const inset = LINE_INSET * side * clamp01(fold.progress * 4) * (line.ending ? Math.max(0, 1 - line.age * 4) : 1);
      x += fold.nx * inset;
      z += fold.nz * inset;
    }
    paper.evalAt(x, 0, z, out, _quat);
    _normal.set(0, 1, 0).applyQuaternion(_quat);
    if (_normal.dot(_eye) < 0) _normal.negate();
    return out.addScaledVector(_normal, lift);
  }

  /** Turns both halves along the line as the screen shows it. `angle` is how far each blade is open. */
  function poseScissors(line: CutLine, distance: number, angle: number) {
    const { x, z, dx, dz } = line.at(distance);
    placeOn(line, x, z, LINE_LIFT, _p);
    placeOn(line, x + dx * 0.2, z + dz * 0.2, LINE_LIFT, _tip).sub(_p).transformDirection(scene.matrixWorld);
    const right = _normal.setFromMatrixColumn(camera.matrixWorld, 0).dot(_tip);
    const up = _normal.setFromMatrixColumn(camera.matrixWorld, 1).dot(_tip);
    const heading = Math.atan2(up, right);
    line.scissors.forEach((s, i) => {
      s.position.copy(_p);
      s.material.rotation = heading + (i ? -angle : angle);
    });
    line.grip.copy(_p);
  }

  function syncTell(line: CutLine, phase: number) {
    const { uniforms, length, enemy, scissors } = line;
    const run = clamp01((phase - FLY) / (1 - FLY));
    uniforms.uDrawn.value = length * easeOut(clamp01(phase / FLY)) + 0.01;
    uniforms.uCut.value = length * run;
    const snips = 9;
    poseScissors(line, length * run, 0.08 + 0.4 * Math.abs(Math.cos(run * snips * Math.PI)));
    if (phase >= FLY || reducedMotion.matches) return;
    const k = easeOut(phase / FLY);
    for (const s of scissors) {
      s.position.lerpVectors(_tip.copy(enemy.worldPos).setY(enemy.worldPos.y + 1.4), line.grip, k);
      s.position.y += Math.sin(k * Math.PI) * 1.1;
      s.scale.setScalar(SCISSORS_SIZE * (0.35 + 0.65 * k));
    }
  }

  function syncEnding(line: CutLine) {
    const { uniforms, length, age, scissors } = line;
    const calm = reducedMotion.matches;
    if (line.ending === 'cut') {
      uniforms.uDrawn.value = uniforms.uCut.value = length;
      uniforms.uScar.value = line.target.tower ? 0 : clamp01(age / 0.5);
      const hanging = line.target.tower && cutTowers.get(line.target.tower);
      uniforms.uFade.value = hanging ? Math.max(hanging.sag, 1 - age) : 1 - clamp01((age - SCAR_SECONDS + 0.6) / 0.6);
      if (scissors.length) poseScissors(line, length, 0);
      for (const s of scissors) {
        s.scale.setScalar(SCISSORS_SIZE * (1 + 0.5 * Math.sin(Math.PI * clamp01(age / 0.18))));
        s.material.opacity = 1 - clamp01((age - 0.25) / 0.25);
      }
      return hanging || age < SCAR_SECONDS;
    }
    const k = clamp01(age / FADE_SECONDS);
    uniforms.uFade.value = 1 - k;
    if (line.ending === 'missed') {
      uniforms.uPale.value = clamp01(age / 0.15);
      // Two empty snips, then he has nothing in his hand.
      if (scissors.length) poseScissors(line, uniforms.uCut.value, 0.5 * Math.abs(Math.cos(Math.min(1, age / 0.36) * 2 * Math.PI)) * (age < 0.36 ? 1 : 0));
      for (const s of scissors) s.material.opacity = 1 - clamp01((age - 0.36) / 0.24);
    } else if (line.ending === 'broken') {
      scissors.forEach((s, i) => {
        const side = i ? 1 : -1;
        s.material.opacity = 1 - clamp01((age - 0.3) / 0.3);
        if (calm) return;
        s.position.copy(line.grip).addScaledVector(_normal.setFromMatrixColumn(camera.matrixWorld, 0), side * 1.7 * k);
        s.position.y = line.grip.y + 3.4 * k - 5 * k * k;
        s.material.rotation += side * -0.22;
      });
    } else {
      for (const s of scissors) s.material.opacity = 1 - k;
    }
    return age < FADE_SECONDS;
  }

  const throwProp = (prop: Omit<Prop, 'age'>) => {
    scene.add(prop.mesh);
    props.add({ ...prop, age: 0 });
    prop.move(0);
  };

  /** The strip he has cut off: it curls up, jumps over the nearer edge and comes to rest on the desk. */
  function throwOffcut(from: THREE.Vector3, to: THREE.Vector3, length: number, yaw: number) {
    const strip = createOffcut(length, stripMap);
    const holder = new THREE.Group();
    holder.rotation.y = yaw;
    holder.add(strip.mesh);
    throwProp({
      mesh: holder,
      move(age) {
        const k = clamp01((age - 0.08) / 0.85);
        strip.curl(easeOut(clamp01(age / 0.5)));
        holder.position.lerpVectors(from, to, k);
        holder.position.y += 7 * k * (1 - k);
        strip.mesh.rotation.x = 2.2 * Math.PI * k * k;
        holder.scale.setScalar(1 - clamp01((age - OFFCUT_SECONDS + 0.35) / 0.35) || 0.001);
        return age < OFFCUT_SECONDS;
      },
      dispose: strip.dispose,
    });
  }

  /** His two blades spin out of the crumpling body, stick in the sheet and fold away. */
  function throwBlades(at: THREE.Vector3) {
    for (const side of [1, -1]) {
      const blade = createScissorBlade();
      blade.scale.setScalar(1.25);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
      const land = at.clone().addScaledVector(right, side * 1.35);
      const start = at.clone().setY(at.y + 1.1);
      throwProp({
        mesh: blade,
        move(age) {
          const k = clamp01(age / 0.62);
          blade.position.lerpVectors(start, land, k);
          blade.position.y += 8.5 * k * (1 - k) + 0.62;
          const quiver = k < 1 ? 0 : Math.sin((age - 0.62) * 42) * 0.2 * Math.exp(-(age - 0.62) * 7);
          blade.rotation.set(Math.PI / 2 + (1 - k) * side * 11 + quiver, 0, side * 0.3);
          blade.scale.setScalar(1.25 * (1 - clamp01((age - 1.75) / 0.3)) || 0.001);
          return age < 2.05;
        },
        dispose() {}, // geometry and paper are shared with every Hasami
      });
    }
  }

  /** A red curtain with his sign drops in the gate, he cuts it in two and steps through. */
  function hangCurtain(gate: THREE.Vector3, way: THREE.Vector2) {
    const holder = new THREE.Group();
    holder.position.copy(gate);
    holder.rotation.y = Math.atan2(way.x, way.y);
    const mat = new THREE.MeshStandardMaterial({ map: curtainMap, roughness: 0.9, side: THREE.DoubleSide, transparent: true });
    const halves = [-1, 1].map((side) => {
      const geo = new THREE.PlaneGeometry(0.75, 1.1).translate(0, -0.55, 0);
      const uv = geo.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 2 + (side > 0 ? 0.5 : 0));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      holder.add(mesh);
      return { side, mesh };
    });
    throwProp({
      mesh: holder,
      move(age) {
        const down = easeOut(clamp01(age / 0.22));
        const k = clamp01((age - 0.4) / 0.5);
        for (const { side, mesh } of halves) {
          mesh.scale.y = Math.max(0.01, down);
          mesh.position.set(side * (0.375 + 0.9 * k), 1.3 + 0.5 * k - 1.9 * k * k, 0.12 + 0.5 * k);
          mesh.rotation.set(-0.9 * k, 0, side * 1.5 * k);
        }
        mat.opacity = 1 - clamp01((k - 0.7) / 0.3);
        return k < 1;
      },
      dispose() {
        for (const { mesh } of halves) mesh.geometry.dispose();
        mat.dispose();
      },
    });
  }

  function end(enemy: SimEnemy, ending: Ending) {
    if (!open || open.enemy !== enemy) return null;
    const line = open;
    open = null;
    line.ending = ending;
    line.age = 0;
    return line;
  }

  const snips = (line: CutLine, count: number) => {
    for (let i = 0; i < count; i++) {
      const { x, z } = line.at(((i + 0.5) / count) * line.length);
      fx.spawnConfetti(placeOn(line, x, z, 0, new THREE.Vector3()), i % 2 ? VERMILION : 0xfff6e4, 2);
    }
  };

  return {
    enter(enemy: SimEnemy, road: THREE.Vector2[]) {
      const [gate, next] = road;
      const way = next.clone().sub(gate).normalize();
      if (!reducedMotion.matches) hangCurtain(paper.evalAt(gate.x, 0.02, gate.y, new THREE.Vector3()), way);
      fx.spawnShockRing(enemy.worldPos, 0xc99649, 1.6);
    },
    cut(enemy: SimEnemy) {
      const line = end(enemy, 'cut');
      if (!line) return;
      const { fold, tower } = line.target;
      snips(line, tower ? 5 : 9);
      if (!reducedMotion.matches) nudgeAge = 0;
      if (tower) return putToSleep(tower);
      if (reducedMotion.matches) return;
      // Off over the nearer edge, or towards the viewer from the middle.
      const mid = fold.a.clone().add(fold.b).multiplyScalar(0.5);
      const along = fold.b.clone().sub(fold.a);
      const out = new THREE.Vector2(-along.y, along.x).normalize();
      const reach = (d: number) => Math.min(...[[out.x * d, mid.x], [out.y * d, mid.y]].map(([s, at]) => (Math.abs(s) < 1e-3 ? Infinity : (8 - Math.sign(s) * at) / Math.abs(s))));
      const facing = Math.sign(out.x * _eye.x + out.y * _eye.z) || 1;
      const side = reach(-facing) < reach(facing) - 1 ? -facing : facing;
      out.multiplyScalar(side * (reach(side) + 1.1));
      throwOffcut(new THREE.Vector3(mid.x, 0.12, mid.y), new THREE.Vector3(mid.x + out.x, -0.1, mid.y + out.y), along.length(), Math.atan2(-along.y, along.x));
    },
    breakCut(enemy: SimEnemy) {
      const line = end(enemy, 'broken');
      const at = enemy.worldPos.clone().setY(enemy.worldPos.y + 0.9);
      fx.spawnConfetti(at, 0xe9a52a, 10);
      fx.spawnConfetti(at, 0x667799, 8);
      fx.spawnShockRing(enemy.worldPos, 0xe9a52a, 1.9);
      if (line) fx.spawnConfetti(line.grip, VERMILION, 5);
    },
    miss(enemy: SimEnemy) {
      const line = end(enemy, 'missed');
      if (line) fx.spawnShockRing(line.grip, 0x8a857b, 0.7);
    },
    /** On top of what every boss gets. */
    die(enemy: SimEnemy) {
      const at = enemy.worldPos;
      fx.spawnShockRing(at, VERMILION, 3);
      fx.spawnConfetti(at.clone().setY(at.y + 0.7), 0x667799, 22);
      fx.spawnConfetti(at.clone().setY(at.y + 0.7), 0xe9a52a, 14);
      if (reducedMotion.matches) return;
      nudgeAge = 0;
      throwBlades(at);
    },

    /** Call after paper.update and before units.sync, so towers hang with their tiles. */
    sync(s: SimState, rawDt: number) {
      const dt = s.paused ? 0 : rawDt;
      camera.getWorldDirection(_eye).negate().applyQuaternion(_quat.setFromRotationMatrix(scene.matrixWorld).invert());

      const teller = s.enemies.find((e) => e.kind === 'hasami' && e.tell && !e.dead);
      if (open && open.enemy !== teller) end(open.enemy, 'gone'); // he died or got through in the middle of it
      if (teller && !open) lines.add((open = createLine(teller, teller.tell!)));
      for (const line of lines) {
        line.age += dt;
        if (line === open) syncTell(line, teller!.tell!.phase);
        else if (!syncEnding(line)) {
          dropLine(line);
          continue;
        }
        line.ribbon.place((x, _, z, out) => void placeOn(line, x, z, LINE_LIFT, out), 0);
      }

      for (const [tower, tile] of cutTowers) {
        const hangs = tower.cutTimer > SETTLE_SECONDS && s.towers.includes(tower);
        tile.sag += ((hangs ? 1 : 0) - tile.sag) * Math.min(1, dt * (hangs ? 11 : 9));
        if (!hangs && tile.sag < 0.02) {
          wake(tower);
          continue;
        }
        const breath = reducedMotion.matches ? 0 : Math.sin(tower.cutTimer * 2.6);
        _normal.setFromMatrixColumn(camera.matrixWorld, 1).transformDirection(_toBoard.copy(scene.matrixWorld).invert());
        tile.sleep.position.copy(tower.worldPos).addScaledVector(_normal, 1.95 + 0.1 * breath);
        tile.sleep.position.add(_p.setFromMatrixColumn(camera.matrixWorld, 0).transformDirection(_toBoard).multiplyScalar(0.55));
        tile.sleep.scale.setScalar(1.15 + 0.06 * breath);
        tile.sleep.material.opacity = tile.sag;
      }
      paper.showCutTiles([...cutTowers.values()]);

      for (const p of props) {
        p.age += dt;
        if (p.move(p.age)) continue;
        scene.remove(p.mesh);
        p.dispose();
        props.delete(p);
      }
      nudgeAge = Math.min(NUDGE_SECONDS, nudgeAge + dt);
    },
    /** How far the picture jolts right now, in board units up the screen. */
    nudge: () => (nudgeAge < NUDGE_SECONDS ? 0.14 * Math.sin((nudgeAge / NUDGE_SECONDS) * 2 * Math.PI) * (1 - nudgeAge / NUDGE_SECONDS) : 0),

    /** One of each new material, for units.warmUp. */
    samples(): THREE.Object3D[] {
      const uniforms = { uDrawn: { value: 9 }, uCut: { value: 4 }, uFade: { value: 1 }, uScar: { value: 0 }, uPale: { value: 0 } };
      const ribbon = createRibbon([new THREE.Vector2(0, 0), new THREE.Vector2(0, 1)], LINE_WIDTH, stripMap);
      ribbon.mesh.geometry.setAttribute('along', new THREE.BufferAttribute(new Float32Array(ribbon.mesh.geometry.getAttribute('uv').count), 1));
      return [...[false, true].map((through) => new THREE.Mesh(ribbon.mesh.geometry, lineMaterial(uniforms, 1, through))), createOffcut(1, stripMap).mesh];
    },

    clear() {
      for (const line of lines) dropLine(line);
      for (const p of props) {
        scene.remove(p.mesh);
        p.dispose();
      }
      props.clear();
      for (const tower of cutTowers.keys()) wake(tower);
      nudgeAge = NUDGE_SECONDS;
    },
  };
}
