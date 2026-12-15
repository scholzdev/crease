import { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const INK_COLORS = Object.freeze(['indigo', 'red', 'gold', 'turquoise', 'ember']);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // models are meshopt-compressed (gltf-transform)
const cache = new Map();
const PARTS_BASE = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}models/towers/ink-parts/`;

function load(part) {
  if (!cache.has(part)) {
    const url = `${PARTS_BASE}${part}.glb`;
    const pending = loader
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.geometry) child.geometry.userData.shared = true;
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
  return cache.get(part);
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
export async function createInkBrushVariant(tip = 'indigo', ink = tip) {
  const group = new Group();
  group.name = 'Brush and inkwell';
  let request = 0;
  let currentTip = null;
  let currentInk = null;

  async function setColors(nextTipKey, nextInkKey = nextTipKey) {
    if (!INK_COLORS.includes(nextTipKey) || !INK_COLORS.includes(nextInkKey)) {
      throw new RangeError(`Expected one of: ${INK_COLORS.join(', ')}`);
    }
    const id = ++request;
    const [nextTip, nextInk] = await Promise.all([
      load('tip-' + nextTipKey),
      load('ink-' + nextInkKey),
    ]);
    if (id !== request) return;
    if (currentTip) group.remove(currentTip, currentInk);
    currentTip = nextTip.clone();
    currentInk = nextInk.clone();
    group.add(currentTip, currentInk);
  }

  const [base] = await Promise.all([load('base'), setColors(tip, ink)]);
  group.add(base.clone());
  return { group, setColors };
}
