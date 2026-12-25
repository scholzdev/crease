// Fits the sheet, with everything the level lets it raise, into the part of the screen the HUD leaves free.
import * as THREE from 'three';
import { BOARD_SIZE, GRID_N } from '../gameDefs.ts';
import { evaluatePointThroughFolds, updateFoldFrames } from '../foldEngine.ts';
import type { FoldInput } from '../foldEngine.ts';
import { tileToCenter } from '../sim/rules.ts';

/** The default view: the sheet as a diamond, seen from above. */
export const REST = { azimuth: Math.PI / 4, polar: 0.86 };
export const CAMERA_TARGET = new THREE.Vector3(0, 0.4, 0.3);
/** A lifted tower on top of a platform. */
const PLATFORM_TOWER = 2.8;
const TOWER = 1.7;
/** Room for a tower on a paper tab past the edge, at either end of it. */
const TAB = { out: BOARD_SIZE / 2 + 1.2, along: BOARD_SIZE / 2 - 1 };
/** Past the two near edges lie the number seals of the creases. */
const SEAL_ROOM = BOARD_SIZE / 2 + 1.1;

/** Board units right of and above the camera target in the default view, and how far towards the eye. */
export function toRestView(p: THREE.Vector3) {
  const [sin, cos] = [Math.sin(REST.polar), Math.cos(REST.polar)];
  const depth = p.x * Math.sin(REST.azimuth) + p.z * Math.cos(REST.azimuth);
  return { right: p.x * Math.cos(REST.azimuth) - p.z * Math.sin(REST.azimuth), up: p.y * sin - depth * cos, near: p.y * cos + depth * sin };
}

export interface Outline {
  right: number;
  up: number;
}

/** Every place the paper and the towers on it can reach with one of these creases shut, seen from the default view. */
export function sheetOutline(creases: Omit<FoldInput, 'progress'>[], towers: { col: number; row: number }[] | null, tabs: boolean): Outline[] {
  const H = BOARD_SIZE / 2;
  const ends = [-H, H];
  const points: [number, number, number][] = ends.flatMap((x) => ends.map((z): [number, number, number] => [x, 0, z]));
  for (let along = -H + 2; along < H; along += 2) for (const edge of ends) points.push([edge, 0, along], [along, 0, edge]); // where a ridge can peak
  for (const along of [-H + 2, H - 2]) points.push([SEAL_ROOM, 0, along], [along, 0, SEAL_ROOM]);
  if (tabs) for (const out of [-TAB.out, TAB.out]) for (const along of [-TAB.along, TAB.along]) points.push([out, 0, along], [along, 0, out]);
  const all = Array.from({ length: GRID_N * GRID_N }, (_, i) => ({ col: i % GRID_N, row: Math.floor(i / GRID_N) }));
  for (const { col, row } of towers ?? all) {
    const { x, z } = tileToCenter(col, row);
    points.push([x, towers ? TOWER : PLATFORM_TOWER, z]);
  }
  const at = new THREE.Vector3();
  const shut = creases.map((c): FoldInput => ({ ...c, progress: 1 }));
  // A puzzle offers a handful, so two at a time count as well; flips never stack.
  const pairs = shut.length > 6 ? [] : shut.flatMap((a) => shut.filter((b) => a !== b && !(a.type === 'flip' && b.type === 'flip')).map((b) => [{ ...a }, { ...b }]));
  return [[], ...shut.map((c) => [c]), ...pairs].flatMap((folds) => {
    updateFoldFrames(folds);
    return points.map(([x, y, z]) => {
      evaluatePointThroughFolds(x, y, z, at, null, null, folds);
      at.y = Math.max(0, at.y); // a tower under a shut flap lies pressed flat
      const { right, up } = toRestView(at.sub(CAMERA_TARGET));
      return { right, up };
    });
  });
}

/** Screen position of the camera target and pixels per board unit. */
export interface Frame {
  x: number;
  y: number;
  scale: number;
}

const GAP = 10;
/** Directions that may part a panel from the sheet: all around, and square to the four edges of the diamond. */
const SLOPE = Math.atan2(1, Math.cos(REST.polar));
const DIRECTIONS = [...Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12), SLOPE, -SLOPE, Math.PI - SLOPE, Math.PI + SLOPE].map((a) => [Math.cos(a), Math.sin(a)]);

/** The largest frame in which the outline stays on the screen and clear of every panel. */
export function frameSheet(outline: Outline[], panels: DOMRect[], width: number, height: number): Frame {
  // How far the outline reaches in each screen direction (y down), and how far in each panel begins.
  const reach = DIRECTIONS.map(([dx, dy]) => Math.max(...outline.map((p) => p.right * dx - p.up * dy)));
  const starts = panels.map((r) => DIRECTIONS.map(([dx, dy]) => Math.min(r.left * dx, r.right * dx) + Math.min(r.top * dy, r.bottom * dy) - GAP));
  const side = (i: number) => reach[i * 6]; // right, down, left, up
  const fits = (x: number, y: number, s: number) =>
    x + side(0) * s <= width - GAP && y + side(1) * s <= height - GAP && x - side(2) * s >= GAP && y - side(3) * s >= GAP &&
    starts.every((start) => DIRECTIONS.some(([dx, dy], i) => x * dx + y * dy + reach[i] * s <= start[i]));

  const STEPS = 64;
  const places = Array.from({ length: (STEPS + 1) ** 2 }, (_, i) => ({ x: (width * (i % (STEPS + 1))) / STEPS, y: (height * Math.floor(i / (STEPS + 1))) / STEPS }));
  let scale = 0;
  for (const { x, y } of places) {
    if (!fits(x, y, scale + 0.05)) continue;
    let hi = 200;
    while (hi - scale > 0.05) {
      const mid = (scale + hi) / 2;
      if (fits(x, y, mid)) scale = mid;
      else hi = mid;
    }
  }
  // A touch smaller, the sheet can usually lie closer to the middle of the screen.
  scale *= 0.975;
  const off = (p: { x: number; y: number }) => Math.hypot(p.x - width / 2, (p.y - height / 2) / 2);
  const best = places.filter((p) => fits(p.x, p.y, scale)).sort((a, b) => off(a) - off(b))[0];
  return { ...(best ?? { x: width / 2, y: height / 2 }), scale: Math.max(scale, 4) };
}
