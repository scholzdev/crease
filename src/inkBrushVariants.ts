import { Group, Mesh } from 'three';
import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const INK_COLORS = Object.freeze(['indigo', 'red', 'gold', 'turquoise', 'ember'] as const);
export type InkColor = (typeof INK_COLORS)[number];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // models are meshopt-compressed (gltf-transform)
const cache = new Map<string, Promise<Group>>();
const PARTS_BASE = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}models/towers/ink-parts/`;

function load(part: string): Promise<Group> {
  let pending = cache.get(part);
  if (!pending) {
    const url = `${PARTS_BASE}${part}.glb`;
    pending = loader
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.traverse((child) => {
          if (child instanceof Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.geometry) child.geometry.userData.shared = true;
            child.material.userData.shared = true; // clones of a part use its material
            for (const tex of [child.material.map, child.material.normalMap]) if (tex) tex.anisotropy = 16;
          }
        });
        return gltf.scene;
      })
      .catch((error) => {
        cache.delete(part);
        throw error;
      });
    cache.set(part, pending);
  }
  return pending;
}

/**
 * Modular Origami Ink Brush with live-swappable tip & ink pool colors:
 * 'indigo' | 'red' | 'gold' | 'turquoise' | 'ember'
 *
 * Usage:
 *   const brush = await createInkBrushVariant('indigo');
 *   await brush.setColors('red');
 *   await brush.setColors('gold', 'turquoise'); // mixed tip + ink!
 */
export async function createInkBrushVariant(tip: InkColor = 'indigo', ink: InkColor = tip) {
  const group = new Group();
  group.name = 'Brush and inkwell';
  let request = 0;
  let currentTip: Object3D | null = null;
  let currentInk: Object3D | null = null;

  async function setColors(nextTipKey: InkColor, nextInkKey: InkColor = nextTipKey): Promise<void> {
    if (!INK_COLORS.includes(nextTipKey) || !INK_COLORS.includes(nextInkKey)) {
      throw new RangeError(`Expected one of: ${INK_COLORS.join(', ')}`);
    }
    const id = ++request;
    const [nextTip, nextInk] = await Promise.all([
      load('tip-' + nextTipKey),
      load('ink-' + nextInkKey),
    ]);
    if (id !== request) return;
    if (currentTip && currentInk) group.remove(currentTip, currentInk);
    currentTip = nextTip.clone();
    currentInk = nextInk.clone();
    group.add(currentTip, currentInk);
  }

  const [base] = await Promise.all([load('base'), setColors(tip, ink)]);
  group.add(base.clone());
  return { group, setColors };
}
