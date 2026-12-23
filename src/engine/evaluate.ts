/**
 * Scene + time → what to draw. Runs once per frame on the UI thread and in the
 * export runtime, and gives the same answer on the JS thread and in tests.
 *
 * All worklets; helpers come before callers.
 */
import { clipAnimationDelta, neutralDelta } from './animationPresets';
import { sampleAny, sampleColor, sampleNumber } from './interpolation';
import {
  focalLengthFor,
  cameraView,
  cameraWorld,
  composeTransform,
  isInFront,
  matrixScale,
  multiply4,
  translate4,
  unprojectPoint,
} from './matrix';
import type { TransformValues } from './matrix';
import { clampedSourceTime } from './timeMap';
import type {
  Animatable,
  Crop,
  DrawLayer,
  ID,
  Layer,
  LiveOverrides,
  Matrix4,
  MediaAsset,
  MediaFit,
  ResolvedEffect,
  ResolvedMask,
  Scene,
  SceneComp,
  TimedSource,
  Vec2,
  VectorPath,
} from './types';

/** Slack for comparing times: far below one frame, far above rounding errors. */
const TIME_EPS = 1e-4;

/** Transform values at a layer-local time, with any live gesture values on top. */
export function transformAt(layer: Layer, localTime: number, overrides: LiveOverrides | null): TransformValues {
  'worklet';
  const t = layer.transform;
  const o = overrides ? overrides[layer.id] : undefined;
  return {
    x: o?.x ?? sampleNumber(t.x, localTime),
    y: o?.y ?? sampleNumber(t.y, localTime),
    z: o?.z ?? sampleNumber(t.z, localTime),
    scaleX: o?.scaleX ?? sampleNumber(t.scaleX, localTime),
    scaleY: o?.scaleY ?? sampleNumber(t.scaleY, localTime),
    rotation: o?.rotation ?? sampleNumber(t.rotation, localTime),
    rotationX: o?.rotationX ?? sampleNumber(t.rotationX, localTime),
    rotationY: o?.rotationY ?? sampleNumber(t.rotationY, localTime),
    anchorX: o?.anchorX ?? sampleNumber(t.anchorX, localTime),
    anchorY: o?.anchorY ?? sampleNumber(t.anchorY, localTime),
    skewX: o?.skewX ?? sampleNumber(t.skewX, localTime),
    skewY: o?.skewY ?? sampleNumber(t.skewY, localTime),
    opacity: o?.opacity ?? sampleNumber(t.opacity, localTime),
  };
}

/**
 * Product of all ancestors' transforms (centre-origin composition space), or
 * null without a parent. Parents pass on their transform only: not opacity, and
 * not their clip animations, whose hidden first frame would hide the children.
 * A loop in the chain stops at the first repeat.
 */
function ancestorMatrix(comp: SceneComp, layer: Layer, time: number, overrides: LiveOverrides | null): Matrix4 | null {
  'worklet';
  let parentId = layer.parentId;
  if (!parentId) return null;
  const seen: ID[] = [layer.id];
  let m: Matrix4 | null = null;
  while (parentId && seen.indexOf(parentId) < 0) {
    const parent: Layer | undefined = comp.parents[parentId];
    if (!parent) break;
    seen.push(parentId);
    const own = composeTransform(transformAt(parent, time - parent.start, overrides));
    m = m === null ? own : multiply4(own, m);
    parentId = parent.parentId;
  }
  return m;
}

function isActive(comp: SceneComp, id: ID, time: number): boolean {
  'worklet';
  const range = comp.ranges[id];
  return range !== undefined && time >= range.start - TIME_EPS && time < range.end - TIME_EPS;
}

/**
 * Centre-origin composition space → composition px, as seen by the topmost
 * active camera (or, with `useCamera` false or no camera, straight on).
 */
function viewMatrix(comp: SceneComp, time: number, overrides: LiveOverrides | null, useCamera: boolean): Matrix4 {
  'worklet';
  const toPixels = translate4(comp.width / 2, comp.height / 2, 0);
  if (useCamera) {
    for (let i = comp.order.length - 1; i >= 0; i--) {
      const layer = comp.layers[comp.order[i]!];
      if (!layer || layer.type !== 'camera' || !isActive(comp, layer.id, time)) continue;
      const local = time - layer.start;
      const focal = sampleNumber(layer.focalLength, local);
      const own = cameraWorld(transformAt(layer, local, overrides), focal);
      const ancestors = ancestorMatrix(comp, layer, time, overrides);
      const world = ancestors === null ? own : multiply4(ancestors, own);
      return multiply4(toPixels, cameraView(world, sampleNumber(layer.zoom, local), focal));
    }
  }
  return multiply4(toPixels, cameraView(null, 1, focalLengthFor(comp.width, comp.height)));
}

function seenByCamera(layer: Layer): boolean {
  'worklet';
  return layer.type !== 'audio' && layer.type !== 'null' && layer.type !== 'camera' && layer.type !== 'adjustment';
}

/**
 * The playhead may rest exactly on the end of a composition, where nothing is
 * active any more. Show the last frame there instead of an empty canvas.
 */
function frameTime(scene: Scene, comp: SceneComp, time: number): number {
  'worklet';
  const frame = 1 / scene.fps;
  if (time >= comp.duration - TIME_EPS && time < comp.duration + frame) return Math.max(0, comp.duration - frame / 2);
  return time;
}

/** Size of a media frame in the composition at scale 1, after cropping. */
export function mediaSize(
  asset: MediaAsset | undefined,
  fit: MediaFit,
  crop: Crop,
  compWidth: number,
  compHeight: number,
): { width: number; height: number } {
  'worklet';
  const w = asset ? asset.width * Math.max(0.001, 1 - crop.left - crop.right) : 0;
  const h = asset ? asset.height * Math.max(0.001, 1 - crop.top - crop.bottom) : 0;
  if (fit === 'fill' || !(w > 0) || !(h > 0)) return { width: compWidth, height: compHeight };
  const sx = compWidth / w;
  const sy = compHeight / h;
  const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  return { width: w * s, height: h * s };
}

/** Size of the smallest box centred on the layer that contains the whole curve. */
export function pathSize(path: VectorPath): { width: number; height: number } {
  'worklet';
  const nodes = path.nodes;
  const n = nodes.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    const a = nodes[i]!;
    mx = Math.max(mx, Math.abs(a.x));
    my = Math.max(my, Math.abs(a.y));
    if (i === n - 1 && !path.closed) break;
    const b = nodes[(i + 1) % n]!;
    if (a.outX === 0 && a.outY === 0 && b.inX === 0 && b.inY === 0) continue;
    const x1 = a.x + a.outX;
    const y1 = a.y + a.outY;
    const x2 = b.x + b.inX;
    const y2 = b.y + b.inY;
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      const u = 1 - t;
      const c0 = u * u * u;
      const c1 = 3 * u * u * t;
      const c2 = 3 * u * t * t;
      const c3 = t * t * t;
      mx = Math.max(mx, Math.abs(c0 * a.x + c1 * x1 + c2 * x2 + c3 * b.x));
      my = Math.max(my, Math.abs(c0 * a.y + c1 * y1 + c2 * y2 + c3 * b.y));
    }
  }
  return { width: mx * 2, height: my * 2 };
}

/**
 * `pathSize`, remembered per path object: a freehand drawing has hundreds of
 * nodes and this runs every frame. Each runtime keeps its own table. Only for
 * paths inside a Scene, which never change in place.
 */
function scenePathSize(path: VectorPath): { width: number; height: number } {
  'worklet';
  const store = globalThis as unknown as {
    __motioncutPathSizes?: WeakMap<VectorPath, { width: number; height: number }>;
  };
  let sizes = store.__motioncutPathSizes;
  if (!sizes) {
    sizes = new WeakMap();
    store.__motioncutPathSizes = sizes;
  }
  let size = sizes.get(path);
  if (!size) {
    size = pathSize(path);
    sizes.set(path, size);
  }
  return size;
}

/** Natural content size of a layer. Text is measured by the compositor, so it is 0 x 0 here. */
export function layerSize(scene: Scene, comp: SceneComp, layer: Layer, localTime: number): { width: number; height: number } {
  'worklet';
  switch (layer.type) {
    case 'video':
    case 'image':
      return mediaSize(scene.assets[layer.assetId], layer.fit, layer.crop, comp.width, comp.height);
    case 'shape':
      if (layer.shape.kind === 'path' && layer.shape.path) return scenePathSize(layer.shape.path);
      return {
        width: Math.max(0, sampleNumber(layer.shape.width, localTime)),
        height: Math.max(0, sampleNumber(layer.shape.height, localTime)),
      };
    case 'group': {
      const inner = scene.comps[layer.compId];
      return inner ? { width: inner.width, height: inner.height } : { width: comp.width, height: comp.height };
    }
    case 'adjustment':
      return { width: comp.width, height: comp.height };
    default:
      return { width: 0, height: 0 };
  }
}

function resolveEffects(layer: Layer, localTime: number, blur: number): ResolvedEffect[] {
  'worklet';
  const out: ResolvedEffect[] = [];
  for (let i = 0; i < layer.effects.length; i++) {
    const effect = layer.effects[i]!;
    if (!effect.enabled) continue;
    const params: Record<string, number | string> = {};
    for (const key in effect.params) {
      params[key] = sampleAny(effect.params[key] as Animatable<number> | Animatable<string>, localTime);
    }
    out.push({ id: effect.id, type: effect.type, preset: effect.preset, params });
  }
  if (blur > 0.05) out.push({ id: 'anim.blur', type: 'gaussianBlur', preset: null, params: { radius: blur } });
  return out;
}

function resolveMasks(layer: Layer, localTime: number): ResolvedMask[] {
  'worklet';
  const out: ResolvedMask[] = [];
  for (let i = 0; i < layer.masks.length; i++) {
    const mask = layer.masks[i]!;
    if (!mask.enabled) continue;
    out.push({
      id: mask.id,
      kind: mask.kind,
      mode: mask.mode,
      inverted: mask.inverted,
      x: sampleNumber(mask.x, localTime),
      y: sampleNumber(mask.y, localTime),
      width: Math.max(0, sampleNumber(mask.width, localTime)),
      height: Math.max(0, sampleNumber(mask.height, localTime)),
      rotation: sampleNumber(mask.rotation, localTime),
      cornerRadius: Math.max(0, sampleNumber(mask.cornerRadius, localTime)),
      feather: Math.max(0, sampleNumber(mask.feather, localTime)),
      opacity: Math.min(1, Math.max(0, sampleNumber(mask.opacity, localTime))),
      path: mask.path,
    });
  }
  return out;
}

function resolveValues(layer: Layer, localTime: number, wipe: number): Record<string, number | string> {
  'worklet';
  if (layer.type === 'text') {
    const text = layer.text;
    return {
      'anim.wipe': wipe,
      'text.fontSize': sampleNumber(text.fontSize, localTime),
      'text.color': sampleColor(text.color, localTime),
      'text.letterSpacing': sampleNumber(text.letterSpacing, localTime),
      'text.strokeColor': sampleColor(text.strokeColor, localTime),
      'text.strokeWidth': sampleNumber(text.strokeWidth, localTime),
    };
  }
  if (layer.type === 'shape') {
    const shape = layer.shape;
    const fill = layer.fill;
    const stroke = layer.stroke;
    return {
      'anim.wipe': wipe,
      'shape.width': Math.max(0, sampleNumber(shape.width, localTime)),
      'shape.height': Math.max(0, sampleNumber(shape.height, localTime)),
      'shape.cornerRadius': Math.max(0, sampleNumber(shape.cornerRadius, localTime)),
      'shape.points': sampleNumber(shape.points, localTime),
      'shape.innerRadius': sampleNumber(shape.innerRadius, localTime),
      'fill.color': sampleColor(fill.color, localTime),
      'fill.color2': sampleColor(fill.color2, localTime),
      'fill.angle': sampleNumber(fill.angle, localTime),
      'stroke.color': sampleColor(stroke.color, localTime),
      'stroke.width': Math.max(0, sampleNumber(stroke.width, localTime)),
      'stroke.trimStart': sampleNumber(stroke.trimStart, localTime),
      'stroke.trimEnd': sampleNumber(stroke.trimEnd, localTime),
    };
  }
  return { 'anim.wipe': wipe };
}

/** The transition running on a layer at `time`, if any. Ranges tell where; compileScene widened them. */
function transitionAt(comp: SceneComp, layer: Layer, time: number): DrawLayer['transition'] {
  'worklet';
  const range = comp.ranges[layer.id];
  if (!range) return null;
  const layerEnd = layer.start + layer.duration;
  const after = range.end - layerEnd;
  if (after > 1e-9 && layer.transition && time >= layerEnd - after - TIME_EPS) {
    const progress = (time - (layerEnd - after)) / (2 * after);
    return { type: layer.transition.type, role: 'out', progress: Math.min(1, Math.max(0, progress)) };
  }
  const before = layer.start - range.start;
  if (before > 1e-9 && time < layer.start + before - TIME_EPS) {
    // The type is stored on the outgoing clip: the one before this on its track.
    for (let i = comp.order.indexOf(layer.id) - 1; i >= 0; i--) {
      const from = comp.layers[comp.order[i]!];
      if (!from || from.trackId !== layer.trackId) break;
      if (!seenByCamera(from)) continue;
      if (!from.transition) break;
      const progress = (time - range.start) / (2 * before);
      return { type: from.transition.type, role: 'in', progress: Math.min(1, Math.max(0, progress)) };
    }
  }
  return null;
}

/** Clip-animation changes of a layer; a transition on one side replaces the animation there. */
function deltaAt(comp: SceneComp, layer: Layer, localTime: number) {
  'worklet';
  const a = layer.animations;
  const range = comp.ranges[layer.id];
  if (!range || (a.in === null && a.out === null && a.combo === null)) return null;
  const skipIn = range.start < layer.start - 1e-9;
  const skipOut = range.end > layer.start + layer.duration + 1e-9;
  return clipAnimationDelta(layer, localTime, comp, skipIn, skipOut);
}

/** Layer space → composition px, given the view this layer is seen through. Mutates `values`. */
function placeLayer(
  comp: SceneComp,
  layer: Layer,
  time: number,
  view: Matrix4,
  values: TransformValues,
  delta: ReturnType<typeof neutralDelta> | null,
  overrides: LiveOverrides | null,
): Matrix4 {
  'worklet';
  if (delta) {
    values.scaleX *= delta.scaleX;
    values.scaleY *= delta.scaleY;
    values.rotation += delta.rotation;
  }
  let m = composeTransform(values);
  const ancestors = ancestorMatrix(comp, layer, time, overrides);
  if (ancestors !== null) m = multiply4(ancestors, m);
  // The offset is applied outside the parents, so a slide always clears the frame.
  if (delta && (delta.x !== 0 || delta.y !== 0)) m = multiply4(translate4(delta.x, delta.y, 0), m);
  return multiply4(view, m);
}

function drawLayer(
  scene: Scene,
  comp: SceneComp,
  layer: Layer,
  time: number,
  view: Matrix4,
  overrides: LiveOverrides | null,
): DrawLayer {
  'worklet';
  const localTime = time - layer.start;
  const values = transformAt(layer, localTime, overrides);
  const delta = deltaAt(comp, layer, localTime);
  const opacity = Math.min(1, Math.max(0, values.opacity)) * (delta ? Math.min(1, Math.max(0, delta.opacity)) : 1);
  const size = layerSize(scene, comp, layer, localTime);
  let sourceTime = 0;
  if (layer.type === 'video') {
    sourceTime = clampedSourceTime(layer, localTime);
  } else if (layer.type === 'group') {
    const lastFrame = Math.max(0, layer.duration - 0.5 / scene.fps);
    sourceTime = layer.compOffset + Math.min(lastFrame, Math.max(0, localTime));
  }
  return {
    id: layer.id,
    layer,
    localTime,
    sourceTime,
    matrix: placeLayer(comp, layer, time, view, values, delta, overrides),
    width: size.width,
    height: size.height,
    opacity,
    effects: resolveEffects(layer, localTime, delta ? delta.blur : 0),
    masks: resolveMasks(layer, localTime),
    matte: layer.matte,
    values: resolveValues(layer, localTime, delta ? delta.wipe : 1),
    transition: transitionAt(comp, layer, time),
  };
}

/** Layers to draw at `time`, bottom → top. Cameras are applied, not returned. */
export function evaluateScene(scene: Scene, compId: ID, time: number, overrides: LiveOverrides | null): DrawLayer[] {
  'worklet';
  const comp = scene.comps[compId];
  const out: DrawLayer[] = [];
  if (!comp) return out;
  const t = frameTime(scene, comp, time);
  const cameraSpace = viewMatrix(comp, t, overrides, true);
  const flat = viewMatrix(comp, t, overrides, false);
  for (let i = 0; i < comp.order.length; i++) {
    const id = comp.order[i]!;
    if (!isActive(comp, id, t)) continue;
    const layer = comp.layers[id];
    if (!layer || layer.type === 'camera' || layer.type === 'audio' || layer.type === 'null') continue;
    const draw = drawLayer(scene, comp, layer, t, seenByCamera(layer) ? cameraSpace : flat, overrides);
    if (isInFront(draw.matrix, draw.width, draw.height)) out.push(draw);
  }
  return out;
}

/**
 * One layer on its own, HIDDEN ONES INCLUDED: for a matte source, which is
 * usually hidden and so not part of `evaluateScene`. null when it isn't active.
 */
export function evaluateLayer(
  scene: Scene,
  compId: ID,
  layerId: ID,
  time: number,
  overrides: LiveOverrides | null,
): DrawLayer | null {
  'worklet';
  const comp = scene.comps[compId];
  const layer = comp ? (comp.layers[layerId] ?? comp.parents[layerId]) : undefined;
  if (!comp || !layer) return null;
  const t = frameTime(scene, comp, time);
  if (!isActive(comp, layerId, t)) return null;
  return drawLayer(scene, comp, layer, t, viewMatrix(comp, t, overrides, seenByCamera(layer)), overrides);
}

/**
 * Layer space → composition px, exactly as drawn. For gizmos. Works for every
 * layer, also hidden, null and camera layers and outside a layer's time range.
 */
export function layerMatrix(
  scene: Scene,
  compId: ID,
  layerId: ID,
  time: number,
  overrides: LiveOverrides | null,
): Matrix4 {
  'worklet';
  const comp = scene.comps[compId];
  if (!comp) return translate4(0, 0, 0);
  const layer = comp.parents[layerId];
  if (!layer) return translate4(comp.width / 2, comp.height / 2, 0);
  const t = frameTime(scene, comp, time);
  const local = t - layer.start;
  const delta = isActive(comp, layerId, t) ? deltaAt(comp, layer, local) : null;
  const view = viewMatrix(comp, t, overrides, seenByCamera(layer));
  return placeLayer(comp, layer, t, view, transformAt(layer, local, overrides), delta, overrides);
}

/**
 * Space of a layer's own transform.x / transform.y (parents and camera applied)
 * → composition px. `unprojectPoint(positionMatrix(...), px, py)` turns a finger
 * position into values for transform.x / y.
 */
export function positionMatrix(
  scene: Scene,
  compId: ID,
  layerId: ID,
  time: number,
  overrides: LiveOverrides | null,
): Matrix4 {
  'worklet';
  const comp = scene.comps[compId];
  if (!comp) return translate4(0, 0, 0);
  const layer = comp.parents[layerId];
  if (!layer) return translate4(comp.width / 2, comp.height / 2, 0);
  const t = frameTime(scene, comp, time);
  const ancestors = ancestorMatrix(comp, layer, t, overrides);
  const view = viewMatrix(comp, t, overrides, seenByCamera(layer));
  const plane = translate4(0, 0, transformAt(layer, t - layer.start, overrides).z);
  return multiply4(view, ancestors === null ? plane : multiply4(ancestors, plane));
}

/**
 * Topmost layer under a point, or null. Skips locked layers and ones without a
 * picture of their own. `sizeOf` supplies measured text sizes.
 */
export function hitTest(
  scene: Scene,
  compId: ID,
  time: number,
  pointCompPx: Vec2,
  sizeOf: (id: ID) => { width: number; height: number } | null,
): ID | null {
  'worklet';
  const comp = scene.comps[compId];
  if (!comp) return null;
  const drawn = evaluateScene(scene, compId, time, null);
  // Hairlines and tiny layers still get a finger-sized target.
  const minHalf = Math.min(comp.width, comp.height) * 0.02;
  for (let i = drawn.length - 1; i >= 0; i--) {
    const d = drawn[i]!;
    if (d.layer.locked || d.layer.type === 'adjustment' || d.opacity <= 0.001) continue;
    const measured = d.width > 0 || d.height > 0 ? null : sizeOf(d.id);
    const width = measured ? measured.width : d.width;
    const height = measured ? measured.height : d.height;
    if (!(width > 0) && !(height > 0)) continue;
    const p = unprojectPoint(d.matrix, pointCompPx.x, pointCompPx.y);
    const scale = matrixScale(d.matrix);
    if (!p || !(scale > 0)) continue;
    const stroke = d.layer.type === 'shape' && d.layer.stroke.enabled ? Number(d.values['stroke.width'] ?? 0) / 2 : 0;
    const pad = minHalf / scale;
    const halfW = Math.max(width / 2 + stroke, pad);
    const halfH = Math.max(height / 2 + stroke, pad);
    if (Math.abs(p.x) <= halfW && Math.abs(p.y) <= halfH) return d.id;
  }
  return null;
}

// ───────────────────────────── Audio gain ─────────────────────────────

export type GainLayer = Pick<TimedSource, 'volume' | 'muted' | 'fadeIn' | 'fadeOut'> & { duration: number };

/** Fade lengths, shortened together when they don't both fit. */
function fadeLengths(layer: GainLayer): [number, number] {
  'worklet';
  const fadeIn = Math.max(0, layer.fadeIn);
  const fadeOut = Math.max(0, layer.fadeOut);
  const fit = fadeIn + fadeOut > layer.duration ? layer.duration / (fadeIn + fadeOut) : 1;
  return [fadeIn * fit, fadeOut * fit];
}

/**
 * Loudness factor at a layer-local time: volume keyframes x fades, 0 when
 * muted or outside the clip. Track and project mutes are the caller's job.
 */
export function audioGainAt(layer: GainLayer, localTime: number): number {
  'worklet';
  if (layer.muted || localTime < 0 || localTime > layer.duration) return 0;
  const fades = fadeLengths(layer);
  let gain = Math.max(0, sampleNumber(layer.volume, localTime));
  if (fades[0] > 0 && localTime < fades[0]) gain *= localTime / fades[0];
  if (fades[1] > 0 && localTime > layer.duration - fades[1]) gain *= (layer.duration - localTime) / fades[1];
  return gain;
}

/** Adds points between two known ones until straight lines follow the gain within `tolerance`. */
function refineGain(
  layer: GainLayer,
  t0: number,
  g0: number,
  t1: number,
  g1: number,
  tolerance: number,
  depth: number,
  out: { time: number; gain: number }[],
): void {
  'worklet';
  const span = t1 - t0;
  if (depth <= 0 || span < 0.004) return;
  let worst = 0;
  for (let k = 1; k < 8; k++) {
    const u = k / 8;
    worst = Math.max(worst, Math.abs(audioGainAt(layer, t0 + span * u) - (g0 + (g1 - g0) * u)));
  }
  if (worst <= tolerance) return;
  const mid = (t0 + t1) / 2;
  const gm = audioGainAt(layer, mid);
  refineGain(layer, t0, g0, mid, gm, tolerance, depth - 1, out);
  out.push({ time: mid, gain: gm });
  refineGain(layer, mid, gm, t1, g1, tolerance, depth - 1, out);
}

/**
 * The whole gain curve as points to connect with straight lines (for
 * linearRampToValueAtTime or for baking). Sorted; two points at the same time
 * are a jump. A constant volume gives just two points.
 */
export function audioGainRamp(layer: GainLayer, tolerance = 0.01): { time: number; gain: number }[] {
  'worklet';
  const end = layer.duration;
  if (layer.muted || !(end > 0)) return [{ time: 0, gain: 0 }, { time: Math.max(0, end), gain: 0 }];
  const fades = fadeLengths(layer);
  const stops: number[] = [0, end];
  if (fades[0] > 0) stops.push(fades[0]);
  if (fades[1] > 0) stops.push(end - fades[1]);
  for (let i = 0; i < layer.volume.keyframes.length; i++) {
    const t = layer.volume.keyframes[i]!.time;
    if (t > 0 && t < end) stops.push(t);
  }
  stops.sort((a, b) => {
    'worklet';
    return a - b;
  });
  const out = [{ time: 0, gain: audioGainAt(layer, 0) }];
  let from = 0;
  for (let i = 1; i < stops.length; i++) {
    const to = stops[i]!;
    if (to - from < 1e-6) continue;
    const g0 = out[out.length - 1]!.gain;
    const g1 = audioGainAt(layer, to);
    // A 'hold' keyframe jumps exactly at the next one: look just before it.
    const before = audioGainAt(layer, to - Math.min(1e-6, (to - from) / 2));
    const jumps = Math.abs(before - g1) > 1e-3;
    refineGain(layer, from, g0, to, jumps ? before : g1, tolerance, 10, out);
    if (jumps) out.push({ time: to, gain: before });
    out.push({ time: to, gain: g1 });
    from = to;
  }
  return out;
}
