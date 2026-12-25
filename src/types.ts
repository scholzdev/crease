// Shapes shared by the UI and the view. The game's own objects are in sim/types.ts.
import type * as THREE from 'three';

export type ToolMode = 'tower' | 'fold' | 'kirigami';

export interface HoveredTile {
  col: number;
  row: number;
  valid: boolean;
  /** Toast text, set when only the ground is wrong. */
  siteReason: string | null | undefined;
}

// What traverse callbacks read off any object: three's isMesh / isLineSegments flags tell the shapes apart.
export type PreviewMat = THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number };
type MeshLike = THREE.Object3D & { isMesh: true; geometry?: THREE.BufferGeometry; material?: PreviewMat | PreviewMat[] };
type LineLike = THREE.Object3D & {
  isMesh?: false;
  isLineSegments?: boolean;
  geometry?: THREE.BufferGeometry;
  material?: PreviewMat;
};
export type MaterialHolder = MeshLike | LineLike;
