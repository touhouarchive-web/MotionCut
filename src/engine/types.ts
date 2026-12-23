/**
 * Chameleon Engine: the universal project schema.
 *
 * One graph, two skins. CapCut mode and Alight Motion mode read and write
 * exactly these types; neither layout may keep project data of its own.
 *
 * Conventions
 * - Every value is plain JSON: no class instances, functions, Dates or Maps.
 *   Projects are persisted with JSON.stringify and copied to the UI runtime.
 * - Time is in SECONDS. `Layer.start` is composition time. Keyframe times are
 *   LAYER-LOCAL (0 = the layer's start), so moving a clip keeps its animation.
 * - Position is in composition pixels, measured from the composition CENTRE,
 *   +x right, +y down. (0, 0) is centred at any aspect ratio.
 * - Scale 1 = 100%. Angles are in degrees, clockwise. Opacity is 0..1.
 */

import type { PackEffectType } from './effects';

export const SCHEMA_VERSION = 1;

export type ID = string;
export type Vec2 = { x: number; y: number };

// ───────────────────────────── Easing & keyframes ─────────────────────────────

/** [x1, y1, x2, y2]. x is clamped to 0..1; y may leave 0..1 to overshoot. */
export type BezierTuple = [number, number, number, number];
export type EaseMode = 'in' | 'out' | 'inOut';

export type Easing =
  | { type: 'linear' }
  | { type: 'hold' }
  /** Jumps to the next value in `count` equal steps, 2..60. */
  | { type: 'steps'; count: number }
  | { type: 'bezier'; p: BezierTuple }
  | { type: 'elastic'; mode: EaseMode; amplitude: number; period: number }
  | { type: 'bounce'; mode: EaseMode; bounces: number; decay: number };

/** `easing` shapes the segment from this keyframe to the NEXT one. */
export type Keyframe<T extends number | string = number> = {
  id: ID;
  time: number;
  value: T;
  easing: Easing;
};

/**
 * `value` is used while `keyframes` is empty. Keyframes are always sorted by
 * time, with no two at the same frame. Strings are #RRGGBB or #RRGGBBAA colours.
 */
export type Animatable<T extends number | string = number> = {
  value: T;
  keyframes: Keyframe<T>[];
};

/**
 * Dotted path of an animatable property inside a layer, for example
 *   'transform.x'
 *   'effects.<effectId>.radius'
 *   'masks.<maskId>.feather'
 *   'text.fontSize', 'shape.width', 'fill.color', 'stroke.width', 'volume'
 * Build and read paths only with the helpers in `propertyPath.ts`.
 */
export type PropertyPath = string;

// ───────────────────────────── Transform ─────────────────────────────

export type Transform = {
  x: Animatable;
  y: Animatable;
  /** Depth, in px, towards the viewer when positive. Seen through a camera. */
  z: Animatable;
  scaleX: Animatable;
  scaleY: Animatable;
  rotation: Animatable;
  /** 3D tilt about the horizontal / vertical axis. */
  rotationX: Animatable;
  rotationY: Animatable;
  /** Pivot, in px from the layer's own centre. */
  anchorX: Animatable;
  anchorY: Animatable;
  skewX: Animatable;
  skewY: Animatable;
  opacity: Animatable;
};
export type TransformKey = keyof Transform;

// ───────────────────────────── Compositing ─────────────────────────────

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'difference'
  | 'darken'
  | 'lighten'
  | 'colorDodge'
  | 'colorBurn'
  | 'hardLight'
  | 'softLight'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type PathNode = {
  x: number;
  y: number;
  /** Handles, relative to the node. */
  inX: number;
  inY: number;
  outX: number;
  outY: number;
};
export type VectorPath = { nodes: PathNode[]; closed: boolean };

export type MaskKind = 'rectangle' | 'ellipse' | 'linear' | 'mirror' | 'star' | 'heart' | 'path';
export type MaskMode = 'add' | 'subtract' | 'intersect';

/** Mask geometry is in layer-local px, measured from the layer's centre. */
export type Mask = {
  id: ID;
  kind: MaskKind;
  mode: MaskMode;
  enabled: boolean;
  inverted: boolean;
  x: Animatable;
  y: Animatable;
  width: Animatable;
  height: Animatable;
  rotation: Animatable;
  cornerRadius: Animatable;
  /** Soft edge radius in px. */
  feather: Animatable;
  opacity: Animatable;
  /** Only for kind 'path'. */
  path: VectorPath | null;
};

export type MatteMode = 'alpha' | 'alphaInverted' | 'luma' | 'lumaInverted';
/** Clips this layer by another layer in the same composition (Group & Mask). */
export type Matte = { layerId: ID; mode: MatteMode };

// ───────────────────────────── Effects ─────────────────────────────

export type CoreEffectType =
  | 'gaussianBlur'
  | 'directionalBlur'
  | 'zoomBlur'
  | 'chromaticAberration'
  | 'glow'
  | 'vignette'
  | 'dropShadow'
  | 'border'
  | 'chromaKey'
  | 'colorAdjust'
  | 'filter'
  | 'grain'
  | 'pixelate'
  | 'wave'
  | 'glitch'
  | 'mosaicTile';
/** The packs in `effects/` add many more. */
export type EffectType = CoreEffectType | PackEffectType;

/**
 * Parameter keys, ranges and defaults live in `effectRegistry.ts`. `preset` is
 * a non-animatable option (used by 'filter').
 */
export type Effect = {
  id: ID;
  type: EffectType;
  enabled: boolean;
  params: Record<string, Animatable<number> | Animatable<string>>;
  preset: string | null;
};

// ───────────────────────────── Clip animations & transitions ─────────────────────────────

export type ClipAnimationSlot = 'in' | 'out' | 'combo';
/** `preset` is an id from `animationPresets.ts`. `duration` is seconds; for a
 *  combo it is the length of one loop. */
export type ClipAnimation = { preset: string; duration: number };
export type ClipAnimations = {
  in: ClipAnimation | null;
  out: ClipAnimation | null;
  combo: ClipAnimation | null;
};

export type TransitionType =
  | 'dissolve'
  | 'fadeBlack'
  | 'fadeWhite'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'wipeLeft'
  | 'wipeRight'
  | 'zoomIn'
  | 'zoomOut'
  | 'spin'
  | 'blur'
  // The rest combine both pictures in a shader. Labels and groups: transitionList.ts.
  | 'lumaFade' | 'ink' | 'wipeUp' | 'wipeDown'
  | 'whipLeft' | 'whipRight' | 'whipUp' | 'whipDown' | 'pushBounce' | 'stackSlide' | 'splitDoors' | 'slices' | 'jellySlide' | 'frameRoll'
  | 'pullIn' | 'pullOut' | 'zoomThrough' | 'punchZoom'
  | 'whirlRight' | 'whirlLeft' | 'cubeTurn' | 'cardFlip' | 'fold'
  | 'smear' | 'radialBlur' | 'lensBlur'
  | 'flash' | 'lightLeak' | 'filmBurn' | 'burnAway' | 'lightSweep'
  | 'glitchCut' | 'rgbSplit' | 'pixelate' | 'shakeCut' | 'tvStatic'
  | 'iris' | 'diamond' | 'heart' | 'star' | 'clock' | 'blinds' | 'stripes' | 'checker' | 'honeycomb'
  | 'ripple' | 'twirl' | 'liquid' | 'drip' | 'pageTurn' | 'stretch' | 'glassBars' | 'shatter';
/** Belongs to the outgoing clip, centred on the cut to the next clip on the same track. */
export type Transition = { type: TransitionType; duration: number };

// ───────────────────────────── Media ─────────────────────────────

export type AssetKind = 'video' | 'image' | 'audio';

export type MediaAsset = {
  id: ID;
  kind: AssetKind;
  name: string;
  /** file:// URI inside the project's own media folder. */
  uri: string;
  width: number;
  height: number;
  /** Seconds; 0 for images. */
  duration: number;
  hasAudio: boolean;
  /** Display rotation is already applied to width/height. */
  rotation: 0 | 90 | 180 | 270;
  /** Beat positions in source seconds; null until detected. */
  beats: number[] | null;
};

export type SpeedPoint = {
  /** Normalised position in the used source range, 0..1. */
  x: number;
  /** Playback rate there, 0.1..10. */
  rate: number;
};
export type Speed =
  | { mode: 'constant'; rate: number }
  /** `points` are sorted, the first at x=0 and the last at x=1, smoothly interpolated. */
  | { mode: 'curve'; preset: string | null; points: SpeedPoint[] };

/** Fields shared by layers that play a time-based source. */
export type TimedSource = {
  assetId: ID;
  /** Used range of the source, in source seconds (`out` > `in`). */
  sourceIn: number;
  sourceOut: number;
  /** `Layer.duration` always equals the retimed length of [sourceIn, sourceOut]. */
  speed: Speed;
  reversed: boolean;
  preservePitch: boolean;
  volume: Animatable;
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
};

/** Insets as fractions (0..1) of the source frame. */
export type Crop = { left: number; top: number; right: number; bottom: number };
/** How a media frame maps to the composition at scale 1. */
export type MediaFit = 'contain' | 'cover' | 'fill';

// ───────────────────────────── Layers ─────────────────────────────

export type LayerType =
  | 'video'
  | 'image'
  | 'audio'
  | 'text'
  | 'shape'
  | 'adjustment'
  | 'null'
  | 'camera'
  | 'group';

type LayerBase<T extends LayerType> = {
  id: ID;
  type: T;
  name: string;
  /** The track (z-order row) this layer sits on. See `Track`. */
  trackId: ID;
  /** Composition time of the first frame. */
  start: number;
  duration: number;
  visible: boolean;
  locked: boolean;
  /** Row colour in the layer stack. */
  colorTag: string;
  transform: Transform;
  /** Transforms are inherited from this layer (not its opacity). */
  parentId: ID | null;
  blendMode: BlendMode;
  masks: Mask[];
  matte: Matte | null;
  effects: Effect[];
  animations: ClipAnimations;
  transition: Transition | null;
  /** User markers and applied beat markers, layer-local seconds, sorted. */
  markers: number[];
};

export type VideoLayer = LayerBase<'video'> & TimedSource & { fit: MediaFit; crop: Crop };
export type ImageLayer = LayerBase<'image'> & { assetId: ID; fit: MediaFit; crop: Crop };
export type AudioLayer = LayerBase<'audio'> & TimedSource;

export type TextAlign = 'left' | 'center' | 'right';
export type TextStyle = {
  content: string;
  /** A family name from `fonts.ts`. */
  fontFamily: string;
  fontSize: Animatable;
  bold: boolean;
  italic: boolean;
  color: Animatable<string>;
  align: TextAlign;
  letterSpacing: Animatable;
  /** Multiple of the font size. */
  lineHeight: number;
  strokeColor: Animatable<string>;
  strokeWidth: Animatable;
  background: { enabled: boolean; color: string; radius: number; padding: number };
  /** Wrap width in px; null = no wrapping. */
  boxWidth: number | null;
};
export type TextLayer = LayerBase<'text'> & { text: TextStyle };

export type ShapeKind = 'rectangle' | 'ellipse' | 'polygon' | 'star' | 'path';
export type ShapeGeometry = {
  kind: ShapeKind;
  width: Animatable;
  height: Animatable;
  cornerRadius: Animatable;
  /** Polygon sides / star points, rounded when drawn. */
  points: Animatable;
  /** Star inner radius as a fraction of the outer, 0..1. */
  innerRadius: Animatable;
  /** Only for kind 'path'; nodes are px from the layer centre. */
  path: VectorPath | null;
};
export type Fill = {
  type: 'none' | 'solid' | 'linear' | 'radial';
  color: Animatable<string>;
  /** Second gradient stop. */
  color2: Animatable<string>;
  /** Linear gradient angle. */
  angle: Animatable;
};
export type Stroke = {
  enabled: boolean;
  color: Animatable<string>;
  width: Animatable;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
  /** Trim paths, 0..1. */
  trimStart: Animatable;
  trimEnd: Animatable;
};
export type ShapeLayer = LayerBase<'shape'> & { shape: ShapeGeometry; fill: Fill; stroke: Stroke };

/** Its effects apply to everything composited below it while it is active. */
export type AdjustmentLayer = LayerBase<'adjustment'>;
/** Invisible; exists to be a parent. */
export type NullLayer = LayerBase<'null'>;
/**
 * The topmost active camera views every layer in its composition. Its own
 * transform.x/y pan, z dollies, rotation rolls, rotationX/Y tilt and pan.
 */
export type CameraLayer = LayerBase<'camera'> & {
  /** 1 = a z=0 layer is seen at its natural size. */
  zoom: Animatable;
  /** Perspective strength: camera distance in px. */
  focalLength: Animatable;
};
/** A pre-composed group: renders another composition as one layer. */
export type GroupLayer = LayerBase<'group'> & {
  compId: ID;
  /** Offset into the nested composition, seconds. */
  compOffset: number;
};

export type Layer =
  | VideoLayer
  | ImageLayer
  | AudioLayer
  | TextLayer
  | ShapeLayer
  | AdjustmentLayer
  | NullLayer
  | CameraLayer
  | GroupLayer;

export type LayerOf<T extends LayerType> = Extract<Layer, { type: T }>;

// ───────────────────────────── Compositions & project ─────────────────────────────

/**
 * Z-order row. `Composition.tracks` is ordered BOTTOM → TOP. Layers on one
 * track never overlap in time (transitions extend them only when rendering).
 *
 * CapCut mode shows each track as a lane with several clips. Alight Motion mode
 * shows one row per layer, ordered by track and then by start. Dragging a layer
 * to a new row there moves it to its own track. So both views edit one model.
 */
export type TrackKind = 'primary' | 'visual' | 'audio';
export type Track = {
  id: ID;
  kind: TrackKind;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
};

export type Composition = {
  id: ID;
  name: string;
  width: number;
  height: number;
  /** #RRGGBB, or 'transparent' for groups. */
  background: string;
  /** Exactly one track of kind 'primary' in the root composition, at index 0. */
  tracks: Track[];
  layers: Record<ID, Layer>;
};

export type Project = {
  schemaVersion: number;
  id: ID;
  name: string;
  createdAt: number;
  updatedAt: number;
  fps: number;
  rootCompId: ID;
  comps: Record<ID, Composition>;
  assets: Record<ID, MediaAsset>;
  /** Magnetic main storyline: clips on the primary track close up gaps. */
  magnetic: boolean;
  /** CapCut "Mute clip audio": silences every clip on the primary track. */
  primaryMuted: boolean;
  /** Composition time of the cover frame. */
  coverTime: number;
};

export type AspectRatioId = '9:16' | '16:9' | '1:1' | '4:5' | '4:3' | '3:4' | '21:9';

// ───────────────────────────── Evaluation output (engine → canvas) ─────────────────────────────

/** Row-major 4x4, as used by Skia's M44. */
export type Matrix4 = number[];

export type ResolvedEffect = {
  id: ID;
  type: EffectType;
  preset: string | null;
  params: Record<string, number | string>;
};

export type ResolvedMask = {
  id: ID;
  kind: MaskKind;
  mode: MaskMode;
  inverted: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  cornerRadius: number;
  feather: number;
  opacity: number;
  path: VectorPath | null;
};

/** Everything the compositor needs to draw one layer at one instant. */
export type DrawLayer = {
  id: ID;
  /** Static data (content, asset ids, shape kind...). Animated values are below. */
  layer: Layer;
  /** Layer-local time, seconds. */
  localTime: number;
  /** Time in the source media (video) or nested comp (group); else 0. */
  sourceTime: number;
  /** Layer space (origin at the layer's centre) → composition px (origin top-left). */
  matrix: Matrix4;
  /** Natural content size in layer space, px. Text: measured by the compositor, so 0. */
  width: number;
  height: number;
  opacity: number;
  effects: ResolvedEffect[];
  masks: ResolvedMask[];
  matte: Matte | null;
  /** Resolved content values keyed by property path, e.g. 'fill.color', 'text.fontSize'. */
  values: Record<string, number | string>;
  /** Set while a transition is running on this layer. */
  transition: { type: TransitionType; role: 'out' | 'in'; progress: number } | null;
};

/** Precomputed, serialisable form of a project for the UI/export runtime. */
export type SceneComp = {
  id: ID;
  width: number;
  height: number;
  background: string;
  duration: number;
  /** Drawable layers bottom → top; hidden layers and tracks removed. */
  order: ID[];
  layers: Record<ID, Layer>;
  /** All layers by id, hidden ones too, for parenting and mattes. */
  parents: Record<ID, Layer>;
  /** Render-time range per layer, widened by transitions. */
  ranges: Record<ID, { start: number; end: number }>;
};
export type Scene = {
  rootCompId: ID;
  fps: number;
  duration: number;
  comps: Record<ID, SceneComp>;
  assets: Record<ID, MediaAsset>;
};

/** Live values during a gesture, applied on the UI thread before the store commits. */
export type LiveOverrides = Record<ID, Partial<Record<TransformKey, number>>>;
