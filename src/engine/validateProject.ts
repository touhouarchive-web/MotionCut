/**
 * Reads a saved project. Unknown fields are dropped, missing or damaged ones
 * get their defaults, and layers that make no sense (no type, media that isn't
 * listed) are left out. null = this isn't a project we can open.
 */
import { stepCount } from './bezierMath';
import { EFFECTS } from './effectRegistry';
import {
  createAudioLayer,
  createEffect,
  createGroupLayer,
  createImageLayer,
  createMask,
  createProject,
  createShapeLayer,
  createSpecialLayer,
  createTextLayer,
  createVideoLayer,
} from './factories';
import { createId } from './ids';
import { repairProject } from './timelineOps';
import { retimedDuration } from './timeMap';
import type {
  Animatable,
  AudioLayer,
  BezierTuple,
  BlendMode,
  ClipAnimation,
  Composition,
  Easing,
  Effect,
  ID,
  ImageLayer,
  Keyframe,
  Layer,
  Mask,
  MediaAsset,
  Project,
  ShapeLayer,
  Speed,
  TextLayer,
  Track,
  TransformKey,
  Transition,
  VectorPath,
  VideoLayer,
} from './types';
import { SCHEMA_VERSION } from './types';

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const object = (v: unknown): Json => (isObject(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return isNumber(v) ? Math.min(max, Math.max(min, v)) : fallback;
}
const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return options.includes(v as T) ? (v as T) : fallback;
}
const COLOR = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && COLOR.test(v) ? v : fallback);
/** Ids are parts of dotted paths. */
const id = (v: unknown, prefix: string) => (typeof v === 'string' && v !== '' && !v.includes('.') ? v : createId(prefix));

const BLEND_MODES: readonly BlendMode[] = [
  'normal', 'multiply', 'screen', 'overlay', 'add', 'difference', 'darken', 'lighten', 'colorDodge', 'colorBurn',
  'hardLight', 'softLight', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
];
const TRANSITIONS: readonly Transition['type'][] = [
  'dissolve', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'wipeLeft', 'wipeRight',
  'zoomIn', 'zoomOut', 'spin', 'blur',
];
const EASE_MODES = ['in', 'out', 'inOut'] as const;

function readEasing(v: unknown): Easing {
  const e = object(v);
  if (e.type === 'hold') return { type: 'hold' };
  if (e.type === 'steps') return { type: 'steps', count: Math.round(num(e.count, 4, 2, 60)) };
  if (e.type === 'bezier') {
    const p = list(e.p);
    if (p.length === 4 && p.every(isNumber)) return { type: 'bezier', p: [...p] as BezierTuple };
  }
  if (e.type === 'elastic') {
    return {
      type: 'elastic',
      mode: oneOf(e.mode, EASE_MODES, 'out'),
      amplitude: num(e.amplitude, 1),
      period: num(e.period, 0.3, 0.01),
    };
  }
  if (e.type === 'bounce') {
    return {
      type: 'bounce',
      mode: oneOf(e.mode, EASE_MODES, 'out'),
      bounces: num(e.bounces, 3, 0, 20),
      decay: num(e.decay, 0.25, 0, 1),
    };
  }
  if (e.type === 'steps') return { type: 'steps', count: stepCount(num(e.count, 8)) };
  return { type: 'linear' };
}

/** `template` has the default and tells whether the property is a number or a colour. */
function readAnimatable<T extends number | string>(v: unknown, template: Animatable<T>): Animatable<T> {
  const read = (raw: unknown, fallback: T): T =>
    (typeof fallback === 'string' ? color(raw, fallback) : num(raw, fallback as number)) as T;
  if (!isObject(v)) return { value: read(v, template.value), keyframes: [] };
  const value = read(v.value, template.value);
  const seen = new Set<ID>();
  const keyframes: Keyframe<T>[] = [];
  for (const raw of list(v.keyframes)) {
    const k = object(raw);
    if (!isNumber(k.time) || (typeof template.value === 'string' ? typeof k.value !== 'string' : !isNumber(k.value))) {
      continue;
    }
    let kid = id(k.id, 'kf');
    if (seen.has(kid)) kid = createId('kf');
    seen.add(kid);
    keyframes.push({ id: kid, time: k.time, value: read(k.value, value), easing: readEasing(k.easing) });
  }
  keyframes.sort((a, b) => a.time - b.time);
  return { value, keyframes };
}

const isAnimatable = (v: unknown): v is Animatable<number | string> =>
  isObject(v) && 'keyframes' in v && 'value' in v;

/** Reads every animatable field that the template has. */
function readAnimatables<T extends object>(target: T, source: Json): void {
  const holder = target as Json;
  for (const [key, template] of Object.entries(target)) {
    if (isAnimatable(template) && key in source) holder[key] = readAnimatable(source[key], template);
  }
}

function readPath(v: unknown): VectorPath | null {
  if (!isObject(v)) return null;
  const nodes = list(v.nodes).flatMap((raw) => {
    const n = object(raw);
    if (!isNumber(n.x) || !isNumber(n.y)) return [];
    return [
      { x: n.x, y: n.y, inX: num(n.inX, 0), inY: num(n.inY, 0), outX: num(n.outX, 0), outY: num(n.outY, 0) },
    ];
  });
  return { nodes, closed: bool(v.closed, false) };
}

function readMask(v: unknown): Mask {
  const m = object(v);
  const kind = oneOf(
    m.kind,
    ['rectangle', 'ellipse', 'linear', 'mirror', 'star', 'heart', 'path'] as const,
    'rectangle',
  );
  const mask = createMask(kind, { width: 600, height: 600 }, readPath(m.path));
  readAnimatables(mask, m);
  mask.id = id(m.id, 'mask');
  mask.mode = oneOf(m.mode, ['add', 'subtract', 'intersect'] as const, 'add');
  mask.enabled = bool(m.enabled, true);
  mask.inverted = bool(m.inverted, false);
  return mask;
}

function readEffect(v: unknown): Effect | null {
  const e = object(v);
  const type = e.type as Effect['type'];
  if (typeof type !== 'string' || !Object.hasOwn(EFFECTS, type)) return null;
  const effect = createEffect(type, typeof e.preset === 'string' ? e.preset : null);
  readAnimatables(effect.params, object(e.params));
  effect.id = id(e.id, 'fx');
  effect.enabled = bool(e.enabled, true);
  return effect;
}

function uniqueIds<T extends { id: ID }>(items: T[], prefix: string): T[] {
  const seen = new Set<ID>();
  for (const item of items) {
    if (seen.has(item.id)) item.id = createId(prefix);
    seen.add(item.id);
  }
  return items;
}

function readClipAnimation(v: unknown): ClipAnimation | null {
  const a = object(v);
  return typeof a.preset === 'string' ? { preset: a.preset, duration: num(a.duration, 0.5, 0.01, 60) } : null;
}

function readSpeed(v: unknown): Speed {
  const s = object(v);
  if (s.mode !== 'curve') return { mode: 'constant', rate: num(s.rate, 1, 0.01, 100) };
  const points = list(s.points)
    .flatMap((raw) => {
      const pt = object(raw);
      return isNumber(pt.x) && isNumber(pt.rate) ? [{ x: num(pt.x, 0, 0, 1), rate: num(pt.rate, 1, 0.01, 100) }] : [];
    })
    .sort((a, b) => a.x - b.x)
    .filter((pt, i, all) => i === 0 || pt.x > (all[i - 1]?.x ?? 0));
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || first === last) return { mode: 'constant', rate: first?.rate ?? 1 };
  first.x = 0;
  last.x = 1;
  return { mode: 'curve', preset: typeof s.preset === 'string' ? s.preset : null, points };
}

function readAsset(v: unknown, key: ID): MediaAsset | null {
  const a = object(v);
  const kind = a.kind;
  if (typeof a.uri !== 'string' || (kind !== 'video' && kind !== 'image' && kind !== 'audio')) return null;
  const rotation = num(a.rotation, 0);
  return {
    id: key,
    kind,
    name: text(a.name, ''),
    uri: a.uri,
    width: num(a.width, 0, 0),
    height: num(a.height, 0, 0),
    duration: num(a.duration, 0, 0),
    hasAudio: bool(a.hasAudio, kind === 'audio'),
    rotation: rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0,
    beats: Array.isArray(a.beats) ? a.beats.filter(isNumber).sort((x, y) => x - y) : null,
  };
}

function readTimed(layer: VideoLayer | AudioLayer, v: Json, asset: MediaAsset): boolean {
  const length = asset.duration > 0 ? asset.duration : Infinity;
  layer.sourceIn = num(v.sourceIn, 0, 0);
  layer.sourceOut = num(v.sourceOut, layer.sourceOut, 0, Math.max(length, num(v.sourceOut, 0)));
  if (layer.sourceOut - layer.sourceIn < 1e-3) return false;
  layer.speed = readSpeed(v.speed);
  layer.reversed = bool(v.reversed, false);
  layer.preservePitch = bool(v.preservePitch, true);
  layer.muted = bool(v.muted, false);
  layer.fadeIn = num(v.fadeIn, 0, 0);
  layer.fadeOut = num(v.fadeOut, 0, 0);
  const exact = retimedDuration(layer.sourceOut - layer.sourceIn, layer.speed);
  layer.duration = isNumber(v.duration) && Math.abs(v.duration - exact) < 1e-6 ? v.duration : exact;
  return true;
}

function readFrame(layer: VideoLayer | ImageLayer, v: Json): void {
  layer.fit = oneOf(v.fit, ['contain', 'cover', 'fill'] as const, 'contain');
  const c = object(v.crop);
  const side = (raw: unknown) => num(raw, 0, 0, 0.99);
  layer.crop = { left: side(c.left), top: side(c.top), right: side(c.right), bottom: side(c.bottom) };
}

function readText(layer: TextLayer, v: Json): void {
  const t = object(v.text);
  const { text: style } = layer;
  readAnimatables(style, t);
  style.content = text(t.content, '');
  style.fontFamily = text(t.fontFamily, style.fontFamily);
  style.bold = bool(t.bold, false);
  style.italic = bool(t.italic, false);
  style.align = oneOf(t.align, ['left', 'center', 'right'] as const, 'center');
  style.lineHeight = num(t.lineHeight, style.lineHeight, 0.1, 10);
  style.boxWidth = isNumber(t.boxWidth) && t.boxWidth > 0 ? t.boxWidth : null;
  const b = object(t.background);
  style.background = {
    enabled: bool(b.enabled, false),
    color: color(b.color, style.background.color),
    radius: num(b.radius, style.background.radius, 0),
    padding: num(b.padding, style.background.padding, 0),
  };
}

function readShape(layer: ShapeLayer, v: Json): void {
  const s = object(v.shape);
  readAnimatables(layer.shape, s);
  layer.shape.path = readPath(s.path) ?? layer.shape.path;
  const f = object(v.fill);
  readAnimatables(layer.fill, f);
  layer.fill.type = oneOf(f.type, ['none', 'solid', 'linear', 'radial'] as const, 'solid');
  const k = object(v.stroke);
  readAnimatables(layer.stroke, k);
  layer.stroke.enabled = bool(k.enabled, false);
  layer.stroke.cap = oneOf(k.cap, ['butt', 'round', 'square'] as const, 'round');
  layer.stroke.join = oneOf(k.join, ['miter', 'round', 'bevel'] as const, 'round');
}

/** A default layer of the right type, to be filled in; null if it can't exist. */
function readContent(v: Json, assets: Record<ID, MediaAsset>): Layer | null {
  const asset = typeof v.assetId === 'string' ? assets[v.assetId] : undefined;
  switch (v.type) {
    case 'video': {
      if (!asset || asset.kind !== 'video') return null;
      const layer = createVideoLayer(asset);
      readFrame(layer, v);
      return readTimed(layer, v, asset) ? layer : null;
    }
    case 'audio': {
      if (!asset || asset.kind === 'image') return null;
      const layer = createAudioLayer(asset);
      return readTimed(layer, v, asset) ? layer : null;
    }
    case 'image': {
      if (!asset || asset.kind !== 'image') return null;
      const layer = createImageLayer(asset);
      readFrame(layer, v);
      return layer;
    }
    case 'text': {
      const layer = createTextLayer();
      readText(layer, v);
      return layer;
    }
    case 'shape': {
      const kinds = ['rectangle', 'ellipse', 'polygon', 'star', 'path'] as const;
      const layer = createShapeLayer(oneOf(object(v.shape).kind, kinds, 'rectangle'));
      readShape(layer, v);
      return layer;
    }
    case 'adjustment':
    case 'null':
    case 'camera':
      return createSpecialLayer(v.type);
    case 'group': {
      if (typeof v.compId !== 'string') return null;
      const layer = createGroupLayer(v.compId, 1);
      layer.compOffset = num(v.compOffset, 0, 0);
      return layer;
    }
    default:
      return null;
  }
}

function readLayer(raw: unknown, key: ID, assets: Record<ID, MediaAsset>): Layer | null {
  if (!isObject(raw)) return null;
  const layer = readContent(raw, assets);
  if (!layer) return null;
  // Volume, zoom and focal length sit on the layer itself.
  readAnimatables(layer, raw);
  layer.id = key;
  layer.name = text(raw.name, layer.name);
  layer.trackId = text(raw.trackId, '');
  layer.start = num(raw.start, 0, 0);
  if (layer.type !== 'video' && layer.type !== 'audio') layer.duration = num(raw.duration, layer.duration, 1e-3);
  layer.visible = bool(raw.visible, true);
  layer.locked = bool(raw.locked, false);
  layer.colorTag = color(raw.colorTag, layer.colorTag);
  const t = object(raw.transform);
  for (const k of Object.keys(layer.transform) as TransformKey[]) {
    layer.transform[k] = k in t ? readAnimatable(t[k], layer.transform[k]) : layer.transform[k];
  }
  layer.parentId = typeof raw.parentId === 'string' ? raw.parentId : null;
  layer.blendMode = oneOf(raw.blendMode, BLEND_MODES, 'normal');
  layer.masks = uniqueIds(list(raw.masks).filter(isObject).map(readMask), 'mask');
  const matte = object(raw.matte);
  layer.matte =
    typeof matte.layerId === 'string'
      ? {
          layerId: matte.layerId,
          mode: oneOf(matte.mode, ['alpha', 'alphaInverted', 'luma', 'lumaInverted'] as const, 'alpha'),
        }
      : null;
  layer.effects = uniqueIds(
    list(raw.effects).flatMap((e) => readEffect(e) ?? []),
    'fx',
  );
  const a = object(raw.animations);
  layer.animations = { in: readClipAnimation(a.in), out: readClipAnimation(a.out), combo: readClipAnimation(a.combo) };
  const tr = object(raw.transition);
  layer.transition = TRANSITIONS.includes(tr.type as Transition['type'])
    ? { type: tr.type as Transition['type'], duration: num(tr.duration, 0.5, 0) }
    : null;
  layer.markers = list(raw.markers).filter(isNumber);
  return layer;
}

/**
 * Reads a layer that stands alone, such as a saved preset, for its look. Media
 * and nested contents it may refer to are not looked for, and how it is placed
 * and timed doesn't matter. null = this isn't a layer.
 */
export function validateStyleSource(json: unknown): Layer | null {
  if (!isObject(json)) return null;
  const kind = json.type === 'video' || json.type === 'image' || json.type === 'audio' ? json.type : 'image';
  const assetId = text(json.assetId, 'none');
  const asset: MediaAsset = {
    id: assetId, kind, name: '', uri: '', width: 0, height: 0, duration: 0, hasAudio: false, rotation: 0, beats: null,
  };
  const raw = { ...json, assetId, compId: text(json.compId, 'none'), sourceIn: 0, sourceOut: 1, speed: null };
  return readLayer(raw, id(json.id, 'layer'), { [assetId]: asset });
}

function readTracks(v: unknown): Track[] {
  const tracks = list(v)
    .filter(isObject)
    .map((t): Track => ({
      id: id(t.id, 'track'),
      kind: oneOf(t.kind, ['primary', 'visual', 'audio'] as const, 'visual'),
      muted: bool(t.muted, false),
      locked: bool(t.locked, false),
      hidden: bool(t.hidden, false),
    }));
  return tracks.filter((t, i) => tracks.findIndex((x) => x.id === t.id) === i);
}

function readComp(raw: unknown, key: ID, assets: Record<ID, MediaAsset>): Composition | null {
  if (!isObject(raw) || !isNumber(raw.width) || !isNumber(raw.height) || raw.width < 1 || raw.height < 1) return null;
  const layers: Record<ID, Layer> = {};
  for (const [layerId, value] of Object.entries(object(raw.layers))) {
    const layer = readLayer(value, layerId, assets);
    if (layer) layers[layerId] = layer;
  }
  return {
    id: key,
    name: text(raw.name, 'Group'),
    width: raw.width,
    height: raw.height,
    background: raw.background === 'transparent' ? 'transparent' : color(raw.background, '#000000'),
    tracks: readTracks(raw.tracks),
    layers,
  };
}

export function validateProject(json: unknown): Project | null {
  if (!isObject(json) || !isNumber(json.schemaVersion) || json.schemaVersion > SCHEMA_VERSION) return null;
  if (typeof json.rootCompId !== 'string') return null;

  const assets: Record<ID, MediaAsset> = {};
  for (const [key, value] of Object.entries(object(json.assets))) {
    const asset = readAsset(value, key);
    if (asset) assets[key] = asset;
  }
  const comps: Record<ID, Composition> = {};
  for (const [key, value] of Object.entries(object(json.comps))) {
    const comp = readComp(value, key, assets);
    if (comp) comps[key] = comp;
  }
  if (!comps[json.rootCompId]) return null;

  const defaults = createProject();
  const createdAt = num(json.createdAt, defaults.createdAt, 0);
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: id(json.id, 'project'),
    name: text(json.name, defaults.name),
    createdAt,
    updatedAt: num(json.updatedAt, createdAt, 0),
    fps: num(json.fps, defaults.fps, 1, 120),
    rootCompId: json.rootCompId,
    comps,
    assets,
    magnetic: bool(json.magnetic, true),
    primaryMuted: bool(json.primaryMuted, false),
    coverTime: num(json.coverTime, 0, 0),
  };
  repairProject(project);
  return project;
}
