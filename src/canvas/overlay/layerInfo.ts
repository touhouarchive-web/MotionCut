/** What the overlay needs to know about layers at one instant. Runs on the UI thread. */
import { evaluateScene, layerMatrix, layerSize, positionMatrix, transformAt } from '@/engine/evaluate';
import { sampleNumber } from '@/engine/interpolation';
import {
  cameraView,
  cameraWorld,
  focalLengthFor,
  invert4,
  matrixScale,
  multiply4,
  translate4,
  unprojectPoint,
  type TransformValues,
} from '@/engine/matrix';
import type {
  CameraLayer,
  ID,
  Layer,
  LiveOverrides,
  Matrix4,
  Scene,
  SceneComp,
  TextLayer,
  Vec2,
} from '@/engine/types';

import { quadBounds, rectOfSize, rectQuad, type Rect } from './gizmoMath';
import { planeOf, type Mat3 } from './homography';
import { pathBounds } from './pathEdit';
import type { Size } from './viewportMath';

/** Text is measured by the compositor's font code, which plain tests can't load. */
export type TextMeasure = (layer: TextLayer, localTime: number) => Size;

/** What a one-finger drag on the layer does. */
export type GizmoKind = 'transform' | 'camera' | 'none';

export type LayerInfo = {
  id: ID;
  layer: Layer;
  kind: GizmoKind;
  localTime: number;
  values: TransformValues;
  matrix: Matrix4;
  /** Layer space → composition px. */
  plane: Mat3;
  /** Content bounds in layer space. */
  rect: Rect;
  locked: boolean;
};

const EPS = 1e-4;

/**
 * The instant the preview shows: whole project frames, as in the export, and the
 * last frame when the playhead rests on the end. Edits are written at this time
 * too, so what you drag is what gets the keyframe.
 */
export function previewTime(scene: Scene, compId: ID, time: number): number {
  'worklet';
  const comp = scene.comps[compId];
  const fps = scene.fps > 0 ? scene.fps : 30;
  const t = Math.floor(Math.max(0, time) * fps + 1e-3) / fps;
  if (comp !== undefined && t >= comp.duration - EPS && t < comp.duration + 1 / fps) {
    return Math.max(0, (Math.ceil(comp.duration * fps - 1e-3) - 1) / fps);
  }
  return t;
}

export function isOnScreen(comp: SceneComp, id: ID, time: number): boolean {
  'worklet';
  const range = comp.ranges[id];
  // `layers` leaves out hidden layers and hidden tracks.
  return comp.layers[id] !== undefined && range !== undefined && time >= range.start - EPS && time < range.end - EPS;
}

function gizmoKind(layer: Layer): GizmoKind {
  'worklet';
  if (layer.type === 'camera') return 'camera';
  if (layer.type === 'audio' || layer.type === 'adjustment') return 'none';
  return 'transform';
}

/** Content bounds in layer space. A null layer gets a small box to hold on to. */
export function contentRect(scene: Scene, comp: SceneComp, layer: Layer, localTime: number, measure: TextMeasure): Rect {
  'worklet';
  if (layer.type === 'null') {
    const side = Math.min(comp.width, comp.height) * 0.14;
    return rectOfSize(side, side);
  }
  if (layer.type === 'text') {
    const size = measure(layer, localTime);
    return rectOfSize(Math.max(1, size.width), Math.max(1, size.height));
  }
  if (layer.type === 'shape' && layer.shape.kind === 'path' && layer.shape.path !== null) {
    const bounds = pathBounds(layer.shape.path);
    if (bounds !== null) return bounds;
  }
  const size = layerSize(scene, comp, layer, localTime);
  return rectOfSize(Math.max(1, size.width), Math.max(1, size.height));
}

/** null while the layer isn't on screen: hidden, or the playhead is outside it. `time` is a previewTime. */
export function layerInfo(
  scene: Scene,
  compId: ID,
  id: ID,
  time: number,
  overrides: LiveOverrides | null,
  measure: TextMeasure,
): LayerInfo | null {
  'worklet';
  const comp = scene.comps[compId];
  const layer = comp?.layers[id];
  if (comp === undefined || layer === undefined || !isOnScreen(comp, id, time)) return null;
  const localTime = time - layer.start;
  const matrix = layerMatrix(scene, compId, id, time, overrides);
  return {
    id,
    layer,
    kind: gizmoKind(layer),
    localTime,
    values: transformAt(layer, localTime, overrides),
    matrix,
    plane: planeOf(matrix),
    rect: contentRect(scene, comp, layer, localTime, measure),
    locked: layer.locked,
  };
}

/** Layers under a point, top first: what repeated taps cycle through. Same rules as the engine's hitTest. */
export function layersAt(scene: Scene, compId: ID, time: number, p: Vec2, measure: TextMeasure): ID[] {
  'worklet';
  const comp = scene.comps[compId];
  const out: ID[] = [];
  if (comp === undefined) return out;
  const drawn = evaluateScene(scene, compId, time, null);
  const minHalf = Math.min(comp.width, comp.height) * 0.02;
  for (let i = drawn.length - 1; i >= 0; i--) {
    const d = drawn[i]!;
    if (d.layer.locked || d.layer.type === 'adjustment' || d.opacity <= 0.001) continue;
    const at = unprojectPoint(d.matrix, p.x, p.y);
    const scale = matrixScale(d.matrix);
    if (at === null || !(scale > 0)) continue;
    const r = contentRect(scene, comp, d.layer, d.localTime, measure);
    const stroke = d.layer.type === 'shape' && d.layer.stroke.enabled ? Number(d.values['stroke.width'] ?? 0) / 2 : 0;
    const pad = minHalf / scale;
    const halfW = Math.max((r.right - r.left) / 2 + stroke, pad);
    const halfH = Math.max((r.bottom - r.top) / 2 + stroke, pad);
    if (Math.abs(at.x - (r.left + r.right) / 2) <= halfW && Math.abs(at.y - (r.top + r.bottom) / 2) <= halfH) out.push(d.id);
  }
  return out;
}

/** True when `id` is `ancestor` or is parented to it, directly or not. */
export function followsLayer(comp: SceneComp, id: ID, ancestor: ID): boolean {
  'worklet';
  let at: ID | null = id;
  for (let guard = 0; at !== null && guard < 64; guard++) {
    if (at === ancestor) return true;
    at = comp.parents[at]?.parentId ?? null;
  }
  return false;
}

/** Bounds, in composition px, of everything a moving layer can align with. Its own children move along, so they don't count. */
export function snapNeighbours(scene: Scene, compId: ID, time: number, moving: ID[], measure: TextMeasure): Rect[] {
  'worklet';
  const comp = scene.comps[compId];
  const out: Rect[] = [];
  if (comp === undefined) return out;
  for (const d of evaluateScene(scene, compId, time, null)) {
    if (d.layer.type === 'adjustment' || d.opacity <= 0.001) continue;
    if (moving.some((id) => followsLayer(comp, d.id, id))) continue;
    out.push(quadBounds(rectQuad(planeOf(d.matrix), contentRect(scene, comp, d.layer, d.localTime, measure))));
  }
  return out;
}

// ───────────────────────────── Camera ─────────────────────────────

/** Transforms of the camera's parents, in centre-origin space. */
function cameraParents(scene: Scene, comp: SceneComp, camera: CameraLayer, time: number, overrides: LiveOverrides | null): Matrix4 | null {
  'worklet';
  if (camera.parentId === null) return null;
  // positionMatrix = (plain view) · parents · T(0, 0, z)
  const plain = multiply4(translate4(comp.width / 2, comp.height / 2, 0), cameraView(null, 1, focalLengthFor(comp.width, comp.height)));
  const back = invert4(plain);
  if (back === null) return null;
  const z = transformAt(camera, time - camera.start, overrides).z;
  return multiply4(multiply4(back, positionMatrix(scene, comp.id, camera.id, time, overrides)), translate4(0, 0, -z));
}

/** The z = 0 plane (centre-origin) → composition px through a camera with the given values. */
export function cameraPlane(
  scene: Scene,
  compId: ID,
  camera: CameraLayer,
  time: number,
  overrides: LiveOverrides | null,
  values: TransformValues,
  zoom: number,
): Mat3 {
  'worklet';
  const comp = scene.comps[compId]!;
  const focal = sampleNumber(camera.focalLength, time - camera.start);
  const own = cameraWorld(values, focal);
  const parents = cameraParents(scene, comp, camera, time, overrides);
  const view = cameraView(parents === null ? own : multiply4(parents, own), zoom, focal);
  return planeOf(multiply4(translate4(comp.width / 2, comp.height / 2, 0), view));
}

export function activeCamera(comp: SceneComp, time: number): CameraLayer | null {
  'worklet';
  for (let i = comp.order.length - 1; i >= 0; i--) {
    const id = comp.order[i]!;
    const layer = comp.layers[id];
    if (layer !== undefined && layer.type === 'camera' && isOnScreen(comp, id, time)) return layer;
  }
  return null;
}

/** Where a new, untransformed layer would be drawn: the plane freehand and pen strokes live in. */
export function worldPlane(scene: Scene, compId: ID, time: number, overrides: LiveOverrides | null): Mat3 {
  'worklet';
  const comp = scene.comps[compId];
  if (comp === undefined) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const camera = activeCamera(comp, time);
  if (camera === null) return [1, 0, comp.width / 2, 0, 1, comp.height / 2, 0, 0, 1];
  const local = time - camera.start;
  return cameraPlane(scene, compId, camera, time, overrides, transformAt(camera, local, overrides), sampleNumber(camera.zoom, local));
}

/**
 * Camera position (transform.x / y) that shows the world point `world` at
 * `target`. The image of a fixed point is linear in the camera's position, in
 * homogeneous terms, so three samples define the mapping exactly.
 */
export function cameraPositionPlane(sample: (x: number, y: number) => Mat3, world: Vec2, step = 100): Mat3 {
  'worklet';
  const image = (m: Mat3) => [
    m[0]! * world.x + m[1]! * world.y + m[2]!,
    m[3]! * world.x + m[4]! * world.y + m[5]!,
    m[6]! * world.x + m[7]! * world.y + m[8]!,
  ];
  const o = image(sample(0, 0));
  const u = image(sample(step, 0));
  const v = image(sample(0, step));
  const out: number[] = [];
  for (let i = 0; i < 3; i++) out.push((u[i]! - o[i]!) / step, (v[i]! - o[i]!) / step, o[i]!);
  return out;
}
