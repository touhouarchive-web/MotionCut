/**
 * Default layers, tracks, compositions and projects. Everything returned here
 * is new plain JSON that shares nothing with other objects.
 */
import { EFFECTS } from './effectRegistry';
import { createId } from './ids';
import { DEFAULT_FOCAL_LENGTH } from './matrix';
import { forEachAnimatable } from './propertyPath';
import type {
  AdjustmentLayer,
  Animatable,
  AspectRatioId,
  AudioLayer,
  BezierTuple,
  CameraLayer,
  Composition,
  Effect,
  EffectType,
  Fill,
  GroupLayer,
  ID,
  ImageLayer,
  Layer,
  LayerType,
  Mask,
  MaskKind,
  MediaAsset,
  NullLayer,
  Project,
  ShapeKind,
  ShapeLayer,
  Stroke,
  TextLayer,
  TextStyle,
  Track,
  TrackKind,
  Transform,
  Vec2,
  VectorPath,
  VideoLayer,
} from './types';
import { SCHEMA_VERSION } from './types';

export const DEFAULT_FPS = 30;
export const DEFAULT_SHORT_SIDE = 1080;
/** Length of a new still, title, shape or effect layer, seconds. */
export const DEFAULT_STILL_DURATION = 3;

export const ASPECT_RATIOS: { id: AspectRatioId; label: string; w: number; h: number }[] = [
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
  { id: '1:1', label: '1:1', w: 1, h: 1 },
  { id: '4:5', label: '4:5', w: 4, h: 5 },
  { id: '4:3', label: '4:3', w: 4, h: 3 },
  { id: '3:4', label: '3:4', w: 3, h: 4 },
  { id: '21:9', label: '21:9', w: 21, h: 9 },
];

export const LAYER_COLORS: Record<LayerType, string> = {
  video: '#3E7BFA',
  image: '#1FA2D6',
  audio: '#1FAE7A',
  text: '#E39A2D',
  shape: '#E0569B',
  adjustment: '#8C62F0',
  null: '#8A94A6',
  camera: '#EF5B5B',
  group: '#17A99B',
};

const LAYER_NAMES: Record<LayerType, string> = {
  video: 'Video',
  image: 'Image',
  audio: 'Audio',
  text: 'Text',
  shape: 'Shape',
  adjustment: 'Adjustment',
  null: 'Null',
  camera: 'Camera',
  group: 'Group',
};
const SHAPE_NAMES: Record<ShapeKind, string> = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  star: 'Star',
  path: 'Drawing',
};

/** Encoders need even sides. */
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** Canvas size for a ratio, with `shortSide` as the smaller of the two. */
export function aspectSize(aspect: AspectRatioId, shortSide = DEFAULT_SHORT_SIDE): { width: number; height: number } {
  const ratio = ASPECT_RATIOS.find((r) => r.id === aspect) ?? { w: 9, h: 16 };
  const unit = shortSide / Math.min(ratio.w, ratio.h);
  return { width: even(ratio.w * unit), height: even(ratio.h * unit) };
}

/** The named ratio of a size, or null for a custom one. */
export function aspectOf(width: number, height: number): AspectRatioId | null {
  const found = ASPECT_RATIOS.find((r) => Math.abs(width / height - r.w / r.h) < 0.01);
  return found?.id ?? null;
}

export function anim(value: number): Animatable;
export function anim(value: string): Animatable<string>;
export function anim(value: number | string): Animatable | Animatable<string> {
  return { value, keyframes: [] } as Animatable | Animatable<string>;
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createTransform(): Transform {
  return {
    x: anim(0),
    y: anim(0),
    z: anim(0),
    scaleX: anim(1),
    scaleY: anim(1),
    rotation: anim(0),
    rotationX: anim(0),
    rotationY: anim(0),
    anchorX: anim(0),
    anchorY: anim(0),
    skewX: anim(0),
    skewY: anim(0),
    opacity: anim(1),
  };
}

export function createTrack(kind: TrackKind): Track {
  return { id: createId('track'), kind, muted: false, locked: false, hidden: false };
}

export function createComposition(opts: {
  name: string;
  width: number;
  height: number;
  background?: string;
  tracks?: Track[];
}): Composition {
  return {
    id: createId('comp'),
    name: opts.name,
    width: opts.width,
    height: opts.height,
    background: opts.background ?? 'transparent',
    tracks: opts.tracks ?? [],
    layers: {},
  };
}

export function createProject(opts: { name?: string; aspect?: AspectRatioId; fps?: number } = {}): Project {
  const size = aspectSize(opts.aspect ?? '9:16');
  const root = createComposition({
    name: 'Main',
    ...size,
    background: '#000000',
    tracks: [createTrack('primary')],
  });
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId('project'),
    name: opts.name?.trim() || 'Untitled project',
    createdAt: now,
    updatedAt: now,
    fps: opts.fps ?? DEFAULT_FPS,
    rootCompId: root.id,
    comps: { [root.id]: root },
    assets: {},
    magnetic: true,
    primaryMuted: false,
    coverTime: 0,
  };
}

/** Fields every layer starts with. `trackId` is set when the layer is placed. */
function base<T extends LayerType>(type: T, duration: number, name = LAYER_NAMES[type]) {
  return {
    id: createId('layer'),
    type,
    name,
    trackId: '',
    start: 0,
    duration,
    visible: true,
    locked: false,
    colorTag: LAYER_COLORS[type],
    transform: createTransform(),
    parentId: null,
    blendMode: 'normal' as const,
    masks: [],
    matte: null,
    effects: [],
    animations: { in: null, out: null, combo: null },
    transition: null,
    markers: [],
  };
}

/** Whole frames of a source, so that a new clip starts and ends on the project's frame grid. */
function wholeFrames(asset: MediaAsset, fps: number): number {
  const seconds = asset.duration > 0 ? asset.duration : DEFAULT_STILL_DURATION;
  const frames = Math.floor(seconds * fps + 1e-6);
  return frames >= 1 ? frames / fps : seconds;
}

function timed(asset: MediaAsset, fps: number) {
  return {
    assetId: asset.id,
    sourceIn: 0,
    sourceOut: wholeFrames(asset, fps),
    speed: { mode: 'constant' as const, rate: 1 },
    reversed: false,
    preservePitch: true,
    volume: anim(1),
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  };
}
const noCrop = () => ({ left: 0, top: 0, right: 0, bottom: 0 });

export function createVideoLayer(asset: MediaAsset, fps = DEFAULT_FPS): VideoLayer {
  const source = timed(asset, fps);
  return { ...base('video', source.sourceOut, asset.name || undefined), ...source, fit: 'contain', crop: noCrop() };
}

export function createAudioLayer(asset: MediaAsset, fps = DEFAULT_FPS): AudioLayer {
  const source = timed(asset, fps);
  return { ...base('audio', source.sourceOut, asset.name || undefined), ...source };
}

export function createImageLayer(asset: MediaAsset, duration = DEFAULT_STILL_DURATION): ImageLayer {
  return { ...base('image', duration, asset.name || undefined), assetId: asset.id, fit: 'contain', crop: noCrop() };
}

export function createTextStyle(shortSide = DEFAULT_SHORT_SIDE): TextStyle {
  return {
    content: 'Your text',
    fontFamily: DEFAULT_FONT_FAMILY,
    fontSize: anim(Math.round(shortSide * 0.09)),
    bold: false,
    italic: false,
    color: anim('#FFFFFF'),
    align: 'center',
    letterSpacing: anim(0),
    lineHeight: 1.2,
    strokeColor: anim('#000000'),
    strokeWidth: anim(0),
    background: { enabled: false, color: '#000000', radius: 16, padding: 24 },
    boxWidth: null,
  };
}
export const DEFAULT_FONT_FAMILY = 'Inter';

export function createTextLayer(
  style: Partial<TextStyle> = {},
  duration = DEFAULT_STILL_DURATION,
  shortSide = DEFAULT_SHORT_SIDE,
): TextLayer {
  return { ...base('text', duration), text: { ...createTextStyle(shortSide), ...cloneJson(style) } };
}

export function createFill(color = '#FFFFFF'): Fill {
  return { type: 'solid', color: anim(color), color2: anim('#4C7DFF'), angle: anim(90) };
}
export function createStroke(color = '#FFFFFF', width = 8): Stroke {
  return {
    enabled: false,
    color: anim(color),
    width: anim(width),
    cap: 'round',
    join: 'round',
    trimStart: anim(0),
    trimEnd: anim(1),
  };
}

/** Box around a path, curves included, in the path's own coordinates. */
export function pathBounds(path: VectorPath): { center: Vec2; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  const count = path.nodes.length;
  path.nodes.forEach((a, i) => {
    add(a.x, a.y);
    const b = path.nodes[(i + 1) % count];
    if (!b || (i === count - 1 && !path.closed)) return;
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const u = 1 - t;
      const mix = (p0: number, p1: number, p2: number, p3: number) =>
        u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      add(mix(a.x, a.x + a.outX, b.x + b.inX, b.x), mix(a.y, a.y + a.outY, b.y + b.inY, b.y));
    }
  });
  if (count === 0) return { center: { x: 0, y: 0 }, width: 0, height: 0 };
  return { center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, width: maxX - minX, height: maxY - minY };
}

/**
 * A path's nodes are taken as relative to the canvas centre. The layer is put
 * at the middle of the drawing and the nodes are made relative to that, so it
 * looks the same but turns and scales around its own centre.
 */
export function createShapeLayer(
  kind: ShapeKind,
  path: VectorPath | null = null,
  duration = DEFAULT_STILL_DURATION,
  shortSide = DEFAULT_SHORT_SIDE,
): ShapeLayer {
  const size = Math.round(shortSide * 0.4);
  const layer: ShapeLayer = {
    ...base('shape', duration, SHAPE_NAMES[kind]),
    shape: {
      kind,
      width: anim(size),
      height: anim(size),
      cornerRadius: anim(0),
      points: anim(kind === 'star' ? 5 : 6),
      innerRadius: anim(0.5),
      path: null,
    },
    fill: createFill(),
    stroke: createStroke('#FFFFFF', Math.max(2, Math.round(shortSide * 0.012))),
  };
  if (kind === 'path') {
    const drawn: VectorPath = path ? cloneJson(path) : { nodes: [], closed: false };
    if (drawn.nodes.length > 1) {
      const box = pathBounds(drawn);
      for (const node of drawn.nodes) {
        node.x -= box.center.x;
        node.y -= box.center.y;
      }
      layer.transform.x.value = box.center.x;
      layer.transform.y.value = box.center.y;
      layer.shape.width.value = Math.max(1, box.width);
      layer.shape.height.value = Math.max(1, box.height);
    }
    layer.shape.path = drawn;
    if (!drawn.closed) {
      layer.fill.type = 'none';
      layer.stroke.enabled = true;
    }
  }
  return layer;
}

export function createSpecialLayer(
  type: 'adjustment' | 'null' | 'camera',
  duration = DEFAULT_STILL_DURATION,
): AdjustmentLayer | NullLayer | CameraLayer {
  if (type === 'camera') {
    return { ...base('camera', duration), zoom: anim(1), focalLength: anim(DEFAULT_FOCAL_LENGTH) };
  }
  if (type === 'null') return base('null', duration);
  return base('adjustment', duration);
}

export function createGroupLayer(compId: ID, duration: number, name?: string): GroupLayer {
  return { ...base('group', duration, name), compId, compOffset: 0 };
}

/** `size` is the layer's own size in px; the mask starts out as a centred part of it. */
export function createMask(
  kind: MaskKind,
  size: { width: number; height: number },
  path: VectorPath | null = null,
): Mask {
  const short = Math.min(size.width, size.height);
  let width = size.width * 0.6;
  let height = size.height * 0.6;
  if (kind === 'ellipse' || kind === 'star' || kind === 'heart') width = height = short * 0.7;
  if (kind === 'linear') width = size.width;
  if (kind === 'mirror') {
    width = size.width;
    height = size.height * 0.4;
  }
  if (kind === 'path' && path && path.nodes.length > 1) {
    const box = pathBounds(path);
    width = box.width;
    height = box.height;
  }
  return {
    id: createId('mask'),
    kind,
    mode: 'add',
    enabled: true,
    inverted: false,
    x: anim(0),
    y: anim(0),
    width: anim(Math.max(1, Math.round(width))),
    height: anim(Math.max(1, Math.round(height))),
    rotation: anim(0),
    cornerRadius: anim(0),
    feather: anim(0),
    opacity: anim(1),
    path: kind === 'path' ? (path ? cloneJson(path) : { nodes: [], closed: true }) : null,
  };
}

export function createEffect(type: EffectType, preset: string | null = null): Effect {
  const definition = EFFECTS[type];
  const params: Effect['params'] = {};
  for (const p of definition.params) {
    params[p.key] = p.kind === 'color' ? anim(p.default) : anim(p.default);
  }
  const known = definition.presets?.some((p) => p.id === preset) ? preset : (definition.presets?.[0]?.id ?? null);
  return { id: createId('fx'), type, enabled: true, params, preset: known };
}

/**
 * Deep copy with new ids for the layer, its effects, masks and keyframes.
 * Property paths are built from those ids, so nothing in the copy can point at
 * the original. `parentId`, `matte` and `compId` still do; callers remap them.
 */
export function cloneLayer<T extends Layer>(layer: T): T {
  const copy = cloneJson(layer);
  copy.id = createId('layer');
  for (const effect of copy.effects) effect.id = createId('fx');
  for (const mask of copy.masks) mask.id = createId('mask');
  forEachAnimatable(copy, (a) => {
    for (const k of a.keyframes) k.id = createId('kf');
  });
  return copy;
}

// ───────────────────────────── Demo project ─────────────────────────────

type Key<T extends number | string> = [time: number, value: T, easing?: BezierTuple | 'hold'];

const EASE: BezierTuple = [0.45, 0, 0.25, 1];
const EASE_OUT: BezierTuple = [0.16, 1, 0.3, 1];
const DRIFT: BezierTuple = [0.37, 0, 0.63, 1];

function animate<T extends number | string>(a: Animatable<T>, ...keys: Key<T>[]): void {
  a.keyframes = keys.map(([time, value, easing]) => ({
    id: createId('kf'),
    time,
    value,
    easing: easing === 'hold' ? { type: 'hold' } : easing ? { type: 'bezier', p: [...easing] } : { type: 'linear' },
  }));
  const first = keys[0];
  if (first) a.value = first[1];
}

/** Smooth curve through points. A `floor` closes it into a filled landscape. */
function smoothPath(points: [x: number, y: number][], floor?: number): VectorPath {
  const nodes = points.map(([x, y], i) => {
    const [px, py] = points[i - 1] ?? [x, y];
    const [nx, ny] = points[i + 1] ?? [x, y];
    const [dx, dy] = [(nx - px) / 6, (ny - py) / 6];
    return { x, y, inX: -dx, inY: -dy, outX: dx, outY: dy };
  });
  const corner = (x: number, y: number) => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (floor === undefined || !first || !last) return { nodes, closed: false };
  first.inX = first.inY = 0;
  last.outX = last.outY = 0;
  return { nodes: [...nodes, corner(last.x, floor), corner(first.x, floor)], closed: true };
}

/**
 * "Golden hour": the sun sets behind hills, the moon comes up. Eight seconds,
 * made of shapes and text only, so it opens on any phone. It touches most of
 * the engine: a storyline with a transition, depth and a camera, groups,
 * parenting, masks, blend modes, trim paths, effects and an adjustment layer.
 */
export function createDemoProject(): Project {
  const project = createProject({ name: 'Golden hour' });
  const root = project.comps[project.rootCompId] as Composition;
  project.coverTime = 2.4;

  const put = <T extends Layer>(comp: Composition, layer: T, name: string, start: number, track?: Track): T => {
    const row = track ?? createTrack('visual');
    if (!comp.tracks.includes(row)) comp.tracks.push(row);
    layer.name = name;
    layer.trackId = row.id;
    layer.start = start;
    comp.layers[layer.id] = layer;
    return layer;
  };
  /** Sizes and positions are given as seen on screen; `z` layers are enlarged to match. */
  const depth = (z: number) => 1 - z / DEFAULT_FOCAL_LENGTH;
  const shape = (kind: ShapeKind, width: number, height: number, color: string, duration: number, z = 0) => {
    const layer = createShapeLayer(kind, null, duration);
    layer.shape.width.value = width * depth(z);
    layer.shape.height.value = height * depth(z);
    layer.fill.color.value = color;
    layer.transform.z.value = z;
    return layer;
  };

  // The storyline: two skies that dissolve into each other.
  const storyline = root.tracks[0] as Track;
  const SKY = -900;
  const dusk = put(root, shape('rectangle', 1500, 2000, '#4A2C9A', 4, SKY), 'Evening sky', 0, storyline);
  dusk.fill.type = 'linear';
  animate(dusk.fill.color, [0, '#4B2F9C', DRIFT], [4, '#24124F']);
  animate(dusk.fill.color2, [0, '#FF9A6B', DRIFT], [4, '#F0507E']);
  dusk.transition = { type: 'dissolve', duration: 2.2 };
  const night = put(root, shape('rectangle', 1500, 2000, '#060A26', 4, SKY), 'Night sky', 4, storyline);
  night.fill.type = 'linear';
  night.fill.color2.value = '#6A45B4';
  // The horizon is above the middle of the hills, so the skies sit a little high.
  dusk.transform.y.value = night.transform.y.value = -200 * depth(SKY);

  // Stars, twinkling out of step, in a group that fades in as one.
  const sky = createComposition({ name: 'Stars', width: root.width, height: root.height });
  const starTrack = 5.2;
  const starfield: [x: number, y: number, size: number][] = [
    [-430, -820, 16], [-250, -640, 10], [-90, -860, 12], [120, -720, 9], [310, -850, 18], [450, -610, 11],
    [-470, -440, 12], [-300, -330, 8], [-30, -520, 10], [230, -430, 14], [400, -300, 9], [-160, -180, 11],
    [60, -250, 8], [330, -90, 12], [-420, -80, 9], [-220, 60, 8],
  ];
  starfield.forEach(([x, y, size], i) => {
    const star = put(sky, shape(size > 13 ? 'star' : 'ellipse', size, size, '#FFFFFF', starTrack), `Star ${i + 1}`, 0);
    if (size > 13) {
      star.shape.points.value = 4;
      star.shape.innerRadius.value = 0.28;
      star.shape.width.value = star.shape.height.value = size * 2.4;
    }
    star.transform.x.value = x;
    star.transform.y.value = y;
    const beat = 0.35 + (i % 5) * 0.22;
    animate(star.transform.opacity, [beat, 0.95, DRIFT], [beat + 1.1, 0.25, DRIFT], [beat + 2.2, 1, DRIFT], [beat + 3.3, 0.4]);
  });
  project.comps[sky.id] = sky;
  const stars = put(root, createGroupLayer(sky.id, starTrack), 'Stars', 2.8);
  stars.blendMode = 'screen';
  stars.transform.z.value = -760;
  stars.transform.scaleX.value = stars.transform.scaleY.value = depth(-760) * 1.05;
  animate(stars.transform.opacity, [0, 0, DRIFT], [2, 1]);
  animate(stars.transform.rotation, [0, -2], [5.2, 3]);

  // The sun and its rays: the rays only turn, their parent does the travelling.
  const SUN = -600;
  const rays = put(root, shape('star', 1250, 1250, '#FFE3A3', 5.2, SUN), 'Sun rays', 0);
  rays.shape.points.value = 22;
  rays.shape.innerRadius.value = 0.62;
  rays.blendMode = 'overlay';
  rays.fill.type = 'radial';
  rays.fill.color2.value = '#FFE3A300';
  rays.transform.z.value = 0;
  animate(rays.transform.rotation, [0, 0], [5.2, 46]);
  animate(rays.transform.opacity, [0, 0, EASE], [1.2, 0.75, DRIFT], [3.2, 0.6, DRIFT], [4.8, 0]);
  const sun = put(root, shape('ellipse', 430, 430, '#FFF7DC', 5.2, SUN), 'Sun', 0);
  sun.fill.type = 'radial';
  animate(sun.fill.color2, [0, '#FFCB6B', DRIFT], [4, '#FF6A5B']);
  animate(sun.transform.y, [0, -70 * depth(SUN), [0.5, 0, 0.75, 0.55]], [5, 700 * depth(SUN)]);
  animate(sun.transform.scaleX, [0, 0.6, EASE_OUT], [1.1, 1, DRIFT], [4.6, 1.16]);
  animate(sun.transform.scaleY, [0, 0.6, EASE_OUT], [1.1, 1, DRIFT], [4.6, 1.16]);
  rays.parentId = sun.id;
  const heat = createEffect('glow');
  heat.params.radius = anim(110);
  heat.params.intensity = anim(130);
  heat.params.threshold = anim(0);
  heat.params.color = anim('#FFB063');
  sun.effects.push(heat);

  // The moon: a mask cuts the crescent and slides away as it waxes.
  const moon = put(root, shape('ellipse', 300, 300, '#FFFFFF', 4.1, SUN), 'Moon', 3.9);
  moon.fill.type = 'radial';
  moon.fill.color2.value = '#CFC8FF';
  animate(moon.transform.y, [0, 560 * depth(SUN), [0.2, 0.7, 0.3, 1]], [2.4, -40 * depth(SUN), DRIFT], [4.1, -80 * depth(SUN)]);
  moon.transform.x.value = 130 * depth(SUN);
  moon.transform.rotation.value = -28;
  const shadow = createMask('ellipse', { width: 420, height: 420 });
  shadow.mode = 'subtract';
  shadow.width.value = shadow.height.value = 372;
  shadow.feather.value = 10;
  animate(shadow.x, [0.4, 60, DRIFT], [4, 168]);
  moon.masks.push(shadow);
  const shine = createEffect('glow');
  shine.params.radius = anim(90);
  shine.params.intensity = anim(110);
  shine.params.threshold = anim(0);
  shine.params.color = anim('#A9A0FF');
  moon.effects.push(shine);
  const orbit = put(root, createSpecialLayer('null', 4.1), 'Orbit', 3.9);
  orbit.parentId = moon.id;
  animate(orbit.transform.rotation, [0, -140, [0.3, 0.2, 0.4, 1]], [4.1, 150]);
  const spark = put(root, shape('star', 62, 62, '#FFE6A0', 4.1, SUN), 'Evening star', 3.9);
  spark.parentId = orbit.id;
  spark.transform.z.value = 0;
  spark.transform.x.value = 300 * depth(SUN);
  spark.shape.points.value = 4;
  spark.shape.innerRadius.value = 0.3;
  spark.animations.combo = { preset: 'pulseLoop', duration: 1.4 };

  // Birds cross the sun: three open strokes that flap, in a group that flies.
  const flock = createComposition({ name: 'Birds', width: root.width, height: root.height });
  const wings: [x: number, y: number, scale: number][] = [[-170, 0, 1.7], [30, -90, 1.3], [190, 40, 1]];
  wings.forEach(([x, y, scale], i) => {
    // Two arcs that meet in a point: a gull seen from afar.
    const outline: VectorPath = {
      closed: false,
      nodes: [
        { x: -66, y: 0, inX: 0, inY: 0, outX: 14, outY: -30 },
        { x: 0, y: 10, inX: -16, inY: -40, outX: 16, outY: -40 },
        { x: 66, y: 0, inX: -14, inY: -30, outX: 0, outY: 0 },
      ],
    };
    const bird = put(flock, createShapeLayer('path', outline, 3.6), `Bird ${i + 1}`, 0);
    bird.stroke.color.value = '#2A1147';
    bird.stroke.width.value = 8;
    bird.transform.x.value = x;
    bird.transform.y.value = y;
    bird.transform.scaleX.value = scale;
    const flaps: Key<number>[] = [];
    for (let k = 0; k * 0.3 + i * 0.1 <= 3.6; k++) flaps.push([k * 0.3 + i * 0.1, (k % 2 === 0 ? 1.15 : 0.3) * scale, DRIFT]);
    animate(bird.transform.scaleY, ...flaps);
  });
  project.comps[flock.id] = flock;
  const birds = put(root, createGroupLayer(flock.id, 3.6), 'Birds', 0.4);
  birds.transform.z.value = -420;
  birds.transform.scaleX.value = birds.transform.scaleY.value = depth(-420);
  animate(birds.transform.x, [0, -760 * depth(-420), [0.3, 0.1, 0.7, 0.9]], [3.6, 780 * depth(-420)]);
  animate(birds.transform.y, [0, 60 * depth(-420), DRIFT], [3.6, -230 * depth(-420)]);

  // Three ranges of hills. The camera moves past them, the nearest one fastest.
  const hills: { name: string; z: number; day: string; night: string; line: [number, number][] }[] = [
    {
      name: 'Far hills', z: -430, day: '#A8457F', night: '#2C2168',
      line: [[-1000, 330], [-760, 250], [-560, 340], [-330, 170], [-120, 290], [110, 210], [330, 330], [560, 190], [800, 310], [1000, 260]],
    },
    {
      name: 'Middle hills', z: -200, day: '#6B2A74', night: '#1A1450',
      line: [[-900, 470], [-640, 520], [-400, 400], [-170, 500], [90, 430], [340, 540], [600, 410], [900, 500]],
    },
    {
      name: 'Near hills', z: 0, day: '#32124F', night: '#0B0929',
      line: [[-820, 640], [-520, 580], [-240, 690], [40, 640], [300, 730], [560, 620], [820, 680]],
    },
  ];
  for (const hill of hills) {
    const scale = depth(hill.z);
    const outline = smoothPath(hill.line.map(([x, y]) => [x * scale, y * scale]), 1500 * scale);
    const layer = put(root, createShapeLayer('path', outline, 8), hill.name, 0);
    layer.transform.z.value = hill.z;
    animate(layer.fill.color, [1.2, hill.day, DRIFT], [5.2, hill.night]);
  }

  // Fireflies add light where they overlap.
  const flies: [x: number, y: number, from: number][] = [[-300, 700, 4.9], [150, 610, 5.2], [360, 780, 5.5]];
  for (const [x, y, from] of flies) {
    const fly = put(root, shape('ellipse', 20, 20, '#FFE58A', 8 - from), 'Firefly', from);
    fly.blendMode = 'add';
    animate(fly.transform.x, [0, x, DRIFT], [1.2, x + 70, DRIFT], [2.5, x + 10]);
    animate(fly.transform.y, [0, y, DRIFT], [1, y - 80, DRIFT], [2.5, y - 30]);
    fly.animations.in = { preset: 'fadeIn', duration: 0.5 };
    fly.animations.combo = { preset: 'flickerLoop', duration: 1.7 };
    const light = createEffect('glow');
    light.params.radius = anim(36);
    light.params.intensity = anim(180);
    light.params.threshold = anim(0);
    light.params.color = anim('#FFD24A');
    fly.effects.push(light);
  }

  // Titles, one after the other on one track.
  const titles = createTrack('visual');
  const hello = put(root, createTextLayer({ content: 'Golden\nhour', fontFamily: 'Playfair Display', bold: true }, 3.4), 'Golden hour', 0.5, titles);
  hello.text.fontSize.value = 210;
  hello.text.lineHeight = 0.98;
  hello.text.color.value = '#FFF4DF';
  hello.transform.y.value = -600;
  animate(hello.text.letterSpacing, [0, 46, EASE_OUT], [1.4, 0]);
  animate(hello.transform.opacity, [0, 0, EASE], [0.7, 1]);
  hello.animations.out = { preset: 'blurOut', duration: 0.6 };
  const goodbye = put(root, createTextLayer({ content: 'Good\nnight', fontFamily: 'Playfair Display', bold: true }, 3.3), 'Good night', 4.7, titles);
  goodbye.text.fontSize.value = 210;
  goodbye.text.lineHeight = 0.98;
  goodbye.text.color.value = '#EFEBFF';
  goodbye.transform.y.value = -600;
  const wipe = createMask('rectangle', { width: 1000, height: 800 });
  wipe.height.value = 760;
  wipe.feather.value = 60;
  animate(wipe.width, [0, 0, EASE], [1.3, 1200]);
  animate(wipe.x, [0, -560, EASE], [1.3, 40]);
  goodbye.masks.push(wipe);

  // A line that draws itself under each title.
  const lines = createTrack('visual');
  for (const [name, start, length, color] of [['Underline', 1.2, 2.7, '#FFD79A'], ['Underline 2', 5.7, 2.3, '#A9A0FF']] as const) {
    const outline = smoothPath([[-190, 8], [-90, -10], [10, 9], [110, -8], [190, 4]]);
    const line = put(root, createShapeLayer('path', outline, length), name, start, lines);
    line.stroke.color.value = color;
    line.stroke.width.value = 9;
    line.transform.y.value = start < 4 ? -345 : -318;
    animate(line.stroke.trimEnd, [0, 0, EASE], [0.9, 1]);
    line.animations.out = start < 4 ? { preset: 'fadeOut', duration: 0.4 } : null;
  }

  const hint = put(root, createTextLayer({ content: 'TAP ANY LAYER TO CHANGE IT', fontFamily: 'Inter', bold: true }, 1.9), 'Hint', 6.1);
  hint.text.fontSize.value = 34;
  hint.text.letterSpacing.value = 7;
  hint.text.color.value = '#D9D3FF';
  hint.transform.y.value = 800;
  hint.animations.in = { preset: 'riseIn', duration: 0.6 };

  // One adjustment layer finishes the picture below it.
  const finish = put(root, createSpecialLayer('adjustment', 8), 'Finish', 0);
  const vignette = createEffect('vignette');
  vignette.params.amount = anim(42);
  vignette.params.size = anim(58);
  vignette.params.feather = anim(80);
  const grain = createEffect('grain');
  grain.params.amount = anim(9);
  finish.effects.push(vignette, grain);

  const camera = put(root, createSpecialLayer('camera', 8), 'Camera', 0);
  animate(camera.transform.x, [0, -70, DRIFT], [8, 70]);
  animate(camera.transform.y, [0, 30, DRIFT], [8, -20]);
  animate(camera.transform.z, [0, 0, DRIFT], [8, -150]);
  animate(camera.transform.rotation, [0, -1.2, DRIFT], [8, 1.2]);
  // What hangs from the camera stays put on screen while the world moves.
  for (const layer of Object.values(root.layers)) {
    if (layer.trackId === titles.id || layer.trackId === lines.id || layer === hint) layer.parentId = camera.id;
  }
  return project;
}
