/**
 * Scene + time → what to draw. Runs once per frame on the UI thread and in the
 * export runtime, and gives the same answer on the JS thread and in tests.
 *
 * Most layers rest most of the time, and phones interpret this code. So each
 * runtime remembers, per layer and per composition OBJECT, what doesn't change
 * (scenes are immutable: an edit makes new objects), and whatever is at rest
 * comes back as the same object as in the frame before. The compositor relies on
 * that to see which layers it can draw again without looking at them. Results
 * must not be written to.
 *
 * All worklets; helpers come before callers.
 */
import { clipAnimationDelta } from './animationPresets';
import { averageUntil, makeCurves, makeTravel, RATES, sampleCurves, sampleNumber } from './interpolation';
import type { Curves, CurveValues, Travel } from './interpolation';
import {
  focalLengthFor,
  cameraView,
  cameraWorld,
  composeTransform,
  isInFront,
  matrixScale,
  multiply4,
  positionForAnchor,
  translate4,
  unprojectPoint,
} from './matrix';
import type { TransformValues } from './matrix';
import type { ClipDelta } from './animationPresets';
import { clampedSourceTime } from './timeMap';
import type {
  Animatable,
  CameraLayer,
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
  TransformKey,
  Vec2,
  VectorPath,
} from './types';

/** Slack for comparing times: far below one frame, far above rounding errors. */
const TIME_EPS = 1e-4;

type Size = { width: number; height: number };
type Delta = ClipDelta;

type EffectMemo = {
  id: ID;
  type: ResolvedEffect['type'];
  preset: string | null;
  params: Curves;
  /** Speeds with keyframes. The effect gets their average so far: see RATES. */
  travels: Travel[];
  seen: CurveValues | null;
  value: ResolvedEffect | null;
};
type MaskMemo = { mask: Layer['masks'][number]; shape: Curves; seen: CurveValues | null; value: ResolvedMask | null };

/** What is known about one layer object, and its results of the last frame. */
type LayerMemo = {
  transform: Curves;
  /** Text and shape values by property path, with 'anim.wipe' at rest. */
  content: Curves;
  contentSeen: CurveValues | null;
  effects: EffectMemo[];
  fx: ResolvedEffect[];
  /** `fx` holds effects of a clip animation, which are new in every frame. */
  fxMoving: boolean;
  masks: MaskMemo[];
  resolvedMasks: ResolvedMask[];
  /** Own transform as a matrix. */
  own: { values: CurveValues; matrix: Matrix4 } | null;
  /** Product of the matrices of all ancestors. */
  chain: { links: Matrix4[]; product: Matrix4 } | null;
  /** Layer space → composition px. */
  placed: { own: Matrix4; ancestors: Matrix4 | null; view: Matrix4; matrix: Matrix4 } | null;
  size: { asset: MediaAsset | undefined; width: number; height: number; size: Size } | null;
};

/**
 * A layer of one composition. `last` is its result of the last frame. While the
 * time stays within restFrom..restUntil (and the view is the same) that is the
 * answer again, with only its `localTime` moved on.
 */
type Item = {
  layer: Layer;
  seen: boolean;
  from: number;
  until: number;
  last: DrawLayer | null;
  view: Matrix4 | null;
  assets: Scene['assets'] | null;
  restFrom: number;
  restUntil: number;
};

type CompMemo = {
  /** Layers with something to draw, bottom → top. */
  items: Item[];
  /** Topmost first. */
  cameras: CameraLayer[];
  /** The view without a camera. */
  flat: Matrix4;
  view: { camera: CurveValues; ancestors: Matrix4 | null; zoom: number; focal: number; matrix: Matrix4 } | null;
};

function contentOf(layer: Layer): Record<string, Animatable<number> | Animatable<string>> {
  'worklet';
  if (layer.type === 'text') {
    const text = layer.text;
    return {
      'text.fontSize': text.fontSize,
      'text.color': text.color,
      'text.letterSpacing': text.letterSpacing,
      'text.strokeColor': text.strokeColor,
      'text.strokeWidth': text.strokeWidth,
    };
  }
  if (layer.type === 'shape') {
    const { shape, fill, stroke } = layer;
    return {
      'shape.width': shape.width,
      'shape.height': shape.height,
      'shape.cornerRadius': shape.cornerRadius,
      'shape.points': shape.points,
      'shape.innerRadius': shape.innerRadius,
      'fill.color': fill.color,
      'fill.color2': fill.color2,
      'fill.angle': fill.angle,
      'stroke.color': stroke.color,
      'stroke.width': stroke.width,
      'stroke.trimStart': stroke.trimStart,
      'stroke.trimEnd': stroke.trimEnd,
    };
  }
  return {};
}

/** Only for layers of a scene or of the store, which never change in place. */
function layerMemo(layer: Layer): LayerMemo {
  'worklet';
  const store = globalThis as unknown as { __motioncutLayers?: WeakMap<Layer, LayerMemo> };
  let memos = store.__motioncutLayers;
  if (!memos) {
    memos = new WeakMap();
    store.__motioncutLayers = memos;
  }
  let memo = memos.get(layer);
  if (memo) return memo;
  const effects: EffectMemo[] = [];
  for (let i = 0; i < layer.effects.length; i++) {
    const e = layer.effects[i]!;
    if (!e.enabled) continue;
    const params = makeCurves(e.params);
    const travels: Travel[] = [];
    for (let k = 0; k < params.keys.length; k++) {
      const key = params.keys[k]!;
      if (RATES[key]) travels.push(makeTravel(key, params.moving[k] as Animatable<number>, RATES[key] === -1));
    }
    effects.push({ id: e.id, type: e.type, preset: e.preset, params, travels, seen: null, value: null });
  }
  const masks: MaskMemo[] = [];
  for (let i = 0; i < layer.masks.length; i++) {
    const m = layer.masks[i]!;
    if (!m.enabled) continue;
    const shape = makeCurves({
      x: m.x, y: m.y, width: m.width, height: m.height, rotation: m.rotation,
      cornerRadius: m.cornerRadius, feather: m.feather, opacity: m.opacity,
    });
    masks.push({ mask: m, shape, seen: null, value: null });
  }
  const content = makeCurves(contentOf(layer));
  content.fixed['anim.wipe'] = 1;
  memo = {
    transform: makeCurves(layer.transform),
    content,
    contentSeen: null,
    effects,
    fx: [],
    fxMoving: false,
    masks,
    resolvedMasks: [],
    own: null,
    chain: null,
    placed: null,
    size: null,
  };
  memos.set(layer, memo);
  return memo;
}

/** Transform values at a layer-local time, with any live gesture values on top. The caller may change them. */
export function transformAt(layer: Layer, localTime: number, overrides: LiveOverrides | null): TransformValues {
  'worklet';
  const values = { ...sampleCurves(layerMemo(layer).transform, localTime) } as TransformValues;
  const o = overrides ? overrides[layer.id] : undefined;
  if (o) {
    for (const key in o) {
      const live = o[key as TransformKey];
      if (live !== undefined && live !== null) values[key as TransformKey] = live;
    }
  }
  return values;
}

/** A layer's own transform as a matrix; the same array as long as nothing moves. */
function ownMatrix(layer: Layer, localTime: number, overrides: LiveOverrides | null): Matrix4 {
  'worklet';
  if (overrides && overrides[layer.id]) return composeTransform(transformAt(layer, localTime, overrides));
  const memo = layerMemo(layer);
  const values = sampleCurves(memo.transform, localTime);
  const last = memo.own;
  if (last !== null && last.values === values) return last.matrix;
  const matrix = composeTransform(values as TransformValues);
  memo.own = { values, matrix };
  return matrix;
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
  const links: Matrix4[] = [];
  while (parentId && seen.indexOf(parentId) < 0) {
    const parent: Layer | undefined = comp.parents[parentId];
    if (!parent) break;
    seen.push(parentId);
    links.push(ownMatrix(parent, time - parent.start, overrides));
    parentId = parent.parentId;
  }
  const n = links.length;
  if (n === 0) return null;
  if (n === 1) return links[0]!;
  const memo = layerMemo(layer);
  const last = memo.chain;
  let same = last !== null && last.links.length === n;
  for (let i = 0; same && i < n; i++) same = last!.links[i] === links[i];
  if (same) return last!.product;
  let product = links[0]!;
  for (let i = 1; i < n; i++) product = multiply4(links[i]!, product);
  memo.chain = { links, product };
  return product;
}

function isActive(comp: SceneComp, id: ID, time: number): boolean {
  'worklet';
  const range = comp.ranges[id];
  return range !== undefined && time >= range.start - TIME_EPS && time < range.end - TIME_EPS;
}

function seenByCamera(layer: Layer): boolean {
  'worklet';
  return layer.type !== 'audio' && layer.type !== 'null' && layer.type !== 'camera' && layer.type !== 'adjustment';
}

function compMemo(comp: SceneComp): CompMemo {
  'worklet';
  const store = globalThis as unknown as { __motioncutComps?: WeakMap<SceneComp, CompMemo> };
  let memos = store.__motioncutComps;
  if (!memos) {
    memos = new WeakMap();
    store.__motioncutComps = memos;
  }
  let memo = memos.get(comp);
  if (memo) return memo;
  const flat = multiply4(
    translate4(comp.width / 2, comp.height / 2, 0),
    cameraView(null, 1, focalLengthFor(comp.width, comp.height)),
  );
  memo = { items: [], cameras: [], flat, view: null };
  for (let i = 0; i < comp.order.length; i++) {
    const layer = comp.layers[comp.order[i]!];
    if (!layer) continue;
    if (layer.type === 'camera') memo.cameras.unshift(layer);
    const range = comp.ranges[layer.id];
    if (!range || layer.type === 'camera' || layer.type === 'audio' || layer.type === 'null') continue;
    memo.items.push({
      layer, seen: seenByCamera(layer), from: range.start - TIME_EPS, until: range.end - TIME_EPS,
      last: null, view: null, assets: null, restFrom: 0, restUntil: 0,
    });
  }
  memos.set(comp, memo);
  return memo;
}

/**
 * Centre-origin composition space → composition px, as seen by the topmost
 * active camera (or, with `useCamera` false or no camera, straight on).
 */
function viewMatrix(comp: SceneComp, time: number, overrides: LiveOverrides | null, useCamera: boolean): Matrix4 {
  'worklet';
  const memo = compMemo(comp);
  if (!useCamera) return memo.flat;
  for (let i = 0; i < memo.cameras.length; i++) {
    const camera = memo.cameras[i]!;
    if (!isActive(comp, camera.id, time)) continue;
    const local = time - camera.start;
    const live = overrides !== null && overrides[camera.id] !== undefined;
    const values = live
      ? transformAt(camera, local, overrides)
      : (sampleCurves(layerMemo(camera).transform, local) as TransformValues);
    const ancestors = ancestorMatrix(comp, camera, time, overrides);
    const zoom = sampleNumber(camera.zoom, local);
    const focal = sampleNumber(camera.focalLength, local);
    const last = memo.view;
    if (last !== null && last.camera === values && last.ancestors === ancestors && last.zoom === zoom && last.focal === focal) {
      return last.matrix;
    }
    const own = cameraWorld(values, focal);
    const world = ancestors === null ? own : multiply4(ancestors, own);
    const matrix = multiply4(translate4(comp.width / 2, comp.height / 2, 0), cameraView(world, zoom, focal));
    memo.view = { camera: values, ancestors, zoom, focal, matrix };
    return matrix;
  }
  return memo.flat;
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

/** `layerSize` for a frame, from values that have been sampled already. */
function drawnSize(scene: Scene, comp: SceneComp, layer: Layer, memo: LayerMemo, values: CurveValues, localTime: number): Size {
  'worklet';
  if (layer.type === 'video' || layer.type === 'image') {
    const asset = scene.assets[layer.assetId];
    const last = memo.size;
    if (last !== null && last.asset === asset && last.width === comp.width && last.height === comp.height) return last.size;
    const size = mediaSize(asset, layer.fit, layer.crop, comp.width, comp.height);
    memo.size = { asset, width: comp.width, height: comp.height, size };
    return size;
  }
  if (layer.type === 'shape' && !(layer.shape.kind === 'path' && layer.shape.path)) {
    return { width: values['shape.width'] as number, height: values['shape.height'] as number };
  }
  return layerSize(scene, comp, layer, localTime);
}

/** What a clip animation adds to the effects of its layer. `unit` is 1 px of a 1080 px frame. */
function pushAnimEffects(out: ResolvedEffect[], d: Delta, unit: number): void {
  'worklet';
  if (d.pixels > 1) out.push({ id: 'anim.pixels', type: 'pixelate', preset: null, params: { size: d.pixels } });
  if (d.wave > 0.1) {
    out.push({ id: 'anim.wave', type: 'wave', preset: null, params: { amplitude: d.wave, wavelength: 300 * unit, speed: 1.6, angle: 90 } });
  }
  if (d.glitch > 0.5) {
    out.push({ id: 'anim.glitch', type: 'glitch', preset: null, params: { amount: Math.min(100, d.glitch), blockSize: 46 * unit, speed: 18 } });
  }
  if (d.split > 0.1) out.push({ id: 'anim.split', type: 'chromaticAberration', preset: null, params: { amount: d.split, angle: 0, radial: 0 } });
  if (d.blur > 0.05) out.push({ id: 'anim.blur', type: 'gaussianBlur', preset: null, params: { radius: d.blur } });
  if (d.smear > 0.5) out.push({ id: 'anim.smear', type: 'directionalBlur', preset: null, params: { distance: d.smear, angle: d.smearAngle } });
  if (d.glow > 0.5) {
    out.push({ id: 'anim.glow', type: 'glow', preset: null, params: { radius: 60 * unit, intensity: d.glow, threshold: 45, color: '#FFFFFF' } });
  }
}

function resolveEffects(memo: LayerMemo, localTime: number, delta: Delta | null, comp: SceneComp): ResolvedEffect[] {
  'worklet';
  const list = memo.effects;
  let changed = false;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    let params = sampleCurves(e.params, localTime);
    if (e.travels.length > 0) {
      params = { ...params };
      for (let k = 0; k < e.travels.length; k++) params[e.travels[k]!.key] = averageUntil(e.travels[k]!, localTime);
    } else if (params === e.seen) continue;
    e.seen = params;
    e.value = { id: e.id, type: e.type, preset: e.preset, params };
    changed = true;
  }
  if (!changed && !memo.fxMoving && delta === null) return memo.fx;
  const out: ResolvedEffect[] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]!.value!);
  if (delta !== null) pushAnimEffects(out, delta, Math.min(comp.width, comp.height) / 1080);
  // Most moves add nothing: then the list from before is still right.
  if (!memo.fxMoving && out.length === list.length && !changed) return memo.fx;
  memo.fx = out;
  memo.fxMoving = out.length > list.length;
  return out;
}

function resolveMasks(memo: LayerMemo, localTime: number): ResolvedMask[] {
  'worklet';
  const list = memo.masks;
  let same = true;
  for (let i = 0; i < list.length; i++) {
    const m = list[i]!;
    const v = sampleCurves(m.shape, localTime) as Record<string, number>;
    if (v === m.seen) continue;
    m.seen = v;
    const mask = m.mask;
    m.value = {
      id: mask.id,
      kind: mask.kind,
      mode: mask.mode,
      inverted: mask.inverted,
      x: v.x!,
      y: v.y!,
      width: Math.max(0, v.width!),
      height: Math.max(0, v.height!),
      rotation: v.rotation!,
      cornerRadius: Math.max(0, v.cornerRadius!),
      feather: Math.max(0, v.feather!),
      opacity: Math.min(1, Math.max(0, v.opacity!)),
      path: mask.path,
    };
    same = false;
  }
  if (same) return memo.resolvedMasks;
  const out: ResolvedMask[] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]!.value!);
  memo.resolvedMasks = out;
  return out;
}

function resolveValues(layer: Layer, memo: LayerMemo, localTime: number, delta: Delta | null): CurveValues {
  'worklet';
  const v = sampleCurves(memo.content, localTime);
  if (v !== memo.contentSeen) {
    // First time this object is handed out. Overshooting curves can leave the allowed range.
    memo.contentSeen = v;
    if (layer.type === 'shape') {
      v['shape.width'] = Math.max(0, v['shape.width'] as number);
      v['shape.height'] = Math.max(0, v['shape.height'] as number);
      v['shape.cornerRadius'] = Math.max(0, v['shape.cornerRadius'] as number);
      v['stroke.width'] = Math.max(0, v['stroke.width'] as number);
    }
  }
  return delta === null || delta.wipe === 1 ? v : { ...v, 'anim.wipe': delta.wipe, 'anim.wipeFrom': delta.wipeFrom };
}

/** The transition running on a layer at `time`, if any. Ranges tell where; compileScene widened them. */
function transitionAt(comp: SceneComp, layer: Layer, time: number): DrawLayer['transition'] {
  'worklet';
  const range = comp.ranges[layer.id];
  if (!range || (range.start === layer.start && !layer.transition)) return null;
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
  if (a.in === null && a.out === null && a.combo === null) return null;
  const range = comp.ranges[layer.id];
  if (!range) return null;
  // Between entrance and exit the layer is untouched.
  if (
    a.combo === null &&
    localTime >= (a.in === null ? 0 : a.in.duration) &&
    localTime <= layer.duration - (a.out === null ? 0 : a.out.duration)
  ) {
    return null;
  }
  const skipIn = range.start < layer.start - 1e-9;
  const skipOut = range.end > layer.start + layer.duration + 1e-9;
  return clipAnimationDelta(layer, localTime, comp, skipIn, skipOut);
}

/** Layer space → composition px, given the view this layer is seen through. */
function placeLayer(
  comp: SceneComp,
  layer: Layer,
  time: number,
  view: Matrix4,
  delta: ClipDelta | null,
  size: Size,
  overrides: LiveOverrides | null,
): Matrix4 {
  'worklet';
  const local = time - layer.start;
  const ancestors = ancestorMatrix(comp, layer, time, overrides);
  if (delta === null) {
    const own = ownMatrix(layer, local, overrides);
    const memo = layerMemo(layer);
    const last = memo.placed;
    if (last !== null && last.own === own && last.ancestors === ancestors && last.view === view) return last.matrix;
    const matrix = multiply4(view, ancestors === null ? own : multiply4(ancestors, own));
    memo.placed = { own, ancestors, view, matrix };
    return matrix;
  }
  const values = transformAt(layer, local, overrides);
  const hinged = delta.pivotX !== 0 || delta.pivotY !== 0;
  const px = (delta.pivotX * size.width) / 2;
  const py = (delta.pivotY * size.height) / 2;
  const before = hinged ? positionForAnchor(values, px, py) : null;
  values.scaleX *= delta.scaleX;
  values.scaleY *= delta.scaleY;
  values.rotation += delta.rotation;
  values.rotationX += delta.turnX;
  values.rotationY += delta.turnY;
  values.skewX += delta.skewX;
  let m = composeTransform(values);
  if (before !== null) {
    // Where the pivot was, it stays.
    m = multiply4(
      translate4(
        before.x - (m[0]! * px + m[1]! * py + m[3]!), before.y - (m[4]! * px + m[5]! * py + m[7]!), before.z - (m[8]! * px + m[9]! * py + m[11]!),
      ),
      m,
    );
  }
  if (ancestors !== null) m = multiply4(ancestors, m);
  // The offset is applied outside the parents, so a slide always clears the frame.
  if (delta.x !== 0 || delta.y !== 0) m = multiply4(translate4(delta.x, delta.y, 0), m);
  return multiply4(view, m);
}

/** Roughly how large a text is, for animations that turn about its edge. The compositor measures it exactly, but later. */
function textSize(layer: Extract<Layer, { type: 'text' }>, values: CurveValues): Size {
  'worklet';
  const { text } = layer;
  const font = values['text.fontSize'] as number;
  const letter = font * 0.56 + (values['text.letterSpacing'] as number);
  const lines = text.content.split('\n');
  let width = 0;
  let rows = 0;
  for (let i = 0; i < lines.length; i++) {
    const full = lines[i]!.length * letter;
    const box = text.boxWidth;
    rows += box && box > 0 ? Math.max(1, Math.ceil(full / box)) : 1;
    width = Math.max(width, box && box > 0 ? Math.min(full, box) : full);
  }
  return { width, height: rows * font * text.lineHeight };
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
  const memo = layerMemo(layer);
  const delta = deltaAt(comp, layer, localTime);
  const live = overrides ? overrides[layer.id] : undefined;
  const alpha = live?.opacity ?? (sampleCurves(memo.transform, localTime).opacity as number);
  const opacity = Math.min(1, Math.max(0, alpha)) * (delta ? Math.min(1, Math.max(0, delta.opacity)) : 1);
  const values = resolveValues(layer, memo, localTime, delta);
  const size = drawnSize(scene, comp, layer, memo, values, localTime);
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
    matrix: placeLayer(comp, layer, time, view, delta, layer.type === 'text' && delta !== null ? textSize(layer, values) : size, overrides),
    width: size.width,
    height: size.height,
    opacity,
    effects: resolveEffects(memo, localTime, delta, comp),
    masks: resolveMasks(memo, localTime),
    matte: layer.matte,
    values,
    transition: transitionAt(comp, layer, time),
  };
}

/**
 * Notes how long the result of this frame will hold. Only called for a layer
 * that gave the same twice, so what moves pays nothing for it.
 */
function noteRest(item: Item, comp: SceneComp, localTime: number): void {
  'worklet';
  const { layer } = item;
  const a = layer.animations;
  item.restFrom = 0;
  item.restUntil = -1;
  // Videos and groups have a time of their own inside, and parents move by themselves.
  if (layer.parentId || layer.type === 'video' || layer.type === 'group' || a.combo !== null) return;
  let from = a.in === null ? -Infinity : a.in.duration;
  let until = a.out === null ? Infinity : layer.duration - a.out.duration;
  const range = comp.ranges[layer.id]!;
  if (range.start !== layer.start) from = Math.max(from, layer.start - range.start);
  if (layer.transition) until = Math.min(until, 2 * layer.duration + layer.start - range.end);
  const memo = layerMemo(layer);
  const curves: Curves[] = [memo.transform, memo.content];
  for (let i = 0; i < memo.effects.length; i++) {
    // An average goes on changing after the last keyframe.
    if (memo.effects[i]!.travels.length > 0) return;
    curves.push(memo.effects[i]!.params);
  }
  for (let i = 0; i < memo.masks.length; i++) curves.push(memo.masks[i]!.shape);
  for (let i = 0; i < curves.length; i++) {
    const c = curves[i]!;
    if (c.keys.length === 0) continue;
    if (localTime >= c.until) from = Math.max(from, c.until);
    else if (localTime <= c.from) until = Math.min(until, c.from);
    else return;
  }
  // The edges themselves are left to the full evaluation.
  item.restFrom = layer.start + from + TIME_EPS;
  item.restUntil = layer.start + until - TIME_EPS;
}

/** Layers to draw at `time`, bottom → top. Cameras are applied, not returned. Valid until the next call. */
export function evaluateScene(scene: Scene, compId: ID, time: number, overrides: LiveOverrides | null): DrawLayer[] {
  'worklet';
  const comp = scene.comps[compId];
  const out: DrawLayer[] = [];
  if (!comp) return out;
  const t = frameTime(scene, comp, time);
  const { items, flat } = compMemo(comp);
  const cameraSpace = viewMatrix(comp, t, overrides, true);
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (!(t >= item.from && t < item.until)) continue;
    const { layer, last } = item;
    const view = item.seen ? cameraSpace : flat;
    if (
      last !== null && t > item.restFrom && t < item.restUntil && item.view === view && item.assets === scene.assets &&
      !(overrides && overrides[layer.id])
    ) {
      last.localTime = t - layer.start;
      out.push(last);
      continue;
    }
    const draw = drawLayer(scene, comp, layer, t, view, overrides);
    if (
      last !== null && last.matrix === draw.matrix && last.values === draw.values && last.effects === draw.effects &&
      last.masks === draw.masks && last.opacity === draw.opacity && draw.transition === null &&
      isInFront(draw.matrix, draw.width, draw.height) && !(overrides && overrides[layer.id])
    ) {
      noteRest(item, comp, draw.localTime);
    } else {
      item.restUntil = -1;
      item.restFrom = 0;
    }
    item.last = draw;
    item.view = view;
    item.assets = scene.assets;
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
  const size =
    layer.type === 'text' && delta !== null
      ? textSize(layer, sampleCurves(layerMemo(layer).content, local))
      : layerSize(scene, comp, layer, local);
  return placeLayer(comp, layer, t, view, delta, size, overrides);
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
