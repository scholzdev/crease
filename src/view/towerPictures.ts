// Pictures of the tower models, taken with the game's own renderer and light: small ones of all for the tool folder, a large crane for the ending.
import * as THREE from 'three';
import type { TowerKey } from '../gameDefs.ts';
import type { PaperMats } from '../origamiModels.ts';
import { REST } from './framing.ts';
import { TOWER_MESH_FACTORIES } from './units.ts';

const SIZE = 144;
/** Every tower sits on its 2x2 tile, so one frame fits them all. */
const VIEW = { half: 0.98, centre: 0.56 };

/** `hidden` is what stands on the stage already. White paper, so that the page can multiply the picture onto its own. */
export function takeTowerPictures(renderer: THREE.WebGLRenderer, stage: THREE.Scene, mats: PaperMats, hidden: THREE.Object3D[], size = SIZE, types = Object.keys(TOWER_MESH_FACTORIES) as TowerKey[]): Record<TowerKey, string> {
  const camera = new THREE.OrthographicCamera(-VIEW.half, VIEW.half, VIEW.half, -VIEW.half, 0.1, 50);
  const target = new THREE.Vector3(0, VIEW.centre, 0);
  camera.position.setFromSphericalCoords(20, 1.08, REST.azimuth - 0.3).add(target);
  camera.lookAt(target);
  const was = { background: stage.background, size: renderer.getSize(new THREE.Vector2()), ratio: renderer.getPixelRatio(), seen: hidden.map((o) => o.visible) };
  stage.background = new THREE.Color(0xffffff);
  for (const o of hidden) o.visible = false;
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  const pictures = types.map((type) => {
    const model = TOWER_MESH_FACTORIES[type](mats);
    stage.add(model);
    renderer.render(stage, camera);
    const url = renderer.domElement.toDataURL('image/webp', 0.92);
    stage.remove(model);
    return [type, url];
  });
  stage.background = was.background;
  hidden.forEach((o, i) => (o.visible = was.seen[i]));
  renderer.setPixelRatio(was.ratio);
  renderer.setSize(was.size.x, was.size.y);
  return Object.fromEntries(pictures);
}
