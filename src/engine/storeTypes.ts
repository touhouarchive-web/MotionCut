/**
 * Public API of the headless engine stores. Layouts, canvas and media code
 * depend on these interfaces only.
 */
import type { EffectStep } from './effects/looks';
import type {
  AspectRatioId,
  BlendMode,
  ClipAnimation,
  ClipAnimationSlot,
  Composition,
  Crop,
  Easing,
  EffectType,
  ID,
  Layer,
  LayerType,
  Mask,
  MaskKind,
  Matte,
  MediaAsset,
  Project,
  PropertyPath,
  ShapeKind,
  Speed,
  TextStyle,
  TrackKind,
  Transition,
  VectorPath,
} from './types';

export type AddLayerOptions = {
  /** Composition time. Defaults to the end of the primary track for primary clips, else 0. */
  start?: number;
  duration?: number;
  /** Put it on this track if free there; otherwise a new track is made on top. */
  trackId?: ID;
  /** 'primary' appends/inserts into the main storyline. Default: new visual track on top. */
  target?: TrackKind;
  name?: string;
};

/** Parts of a layer's look that can be copied to another layer or saved as a preset. */
export type StylePart = 'fill' | 'stroke' | 'text' | 'effects' | 'blending' | 'transform' | 'animations' | 'masks';

export type ProjectActions = {
  // Project lifecycle (these reset history)
  newProject: (opts?: { name?: string; aspect?: AspectRatioId; fps?: number }) => void;
  loadProject: (project: Project) => void;
  closeProject: () => void;

  // Project settings
  renameProject: (name: string) => void;
  setAspectRatio: (aspect: AspectRatioId) => void;
  setCanvasSize: (width: number, height: number) => void;
  setFps: (fps: number) => void;
  setBackground: (color: string) => void;
  setMagnetic: (on: boolean) => void;
  setPrimaryMuted: (muted: boolean) => void;
  setCoverTime: (time: number) => void;

  // Assets
  addAsset: (asset: MediaAsset) => void;
  updateAsset: (id: ID, patch: Partial<MediaAsset>) => void;

  // Creating layers. All return the new layer's id and select it.
  addMediaLayer: (assetId: ID, opts?: AddLayerOptions) => ID;
  addTextLayer: (style?: Partial<TextStyle>, opts?: AddLayerOptions) => ID;
  addShapeLayer: (kind: ShapeKind, path?: VectorPath | null, opts?: AddLayerOptions) => ID;
  addSpecialLayer: (type: Extract<LayerType, 'adjustment' | 'null' | 'camera'>, opts?: AddLayerOptions) => ID;

  // Layer list
  removeLayers: (ids: ID[], opts?: { ripple?: boolean }) => void;
  duplicateLayers: (ids: ID[]) => ID[];
  /**
   * Layers whose media isn't in this project are left out; `pasteClipboard` in '@/media/paste' brings it along.
   * `assetIds`: ids of the source project's assets that this project has under another id.
   */
  pasteLayers: (layers: Layer[], at: number, assetIds?: Record<ID, ID>) => ID[];
  /** Shallow patch of non-animatable fields (name, visible, locked, fit, muted, reversed...). */
  updateLayer: <T extends Layer = Layer>(id: ID, patch: Partial<T>) => void;
  updateTextStyle: (id: ID, patch: Partial<TextStyle>) => void;
  updateShapePath: (id: ID, path: VectorPath) => void;
  setCrop: (id: ID, crop: Crop) => void;
  replaceMedia: (id: ID, assetId: ID) => void;

  // Timeline editing. Times are snapped to whole frames.
  /** Move in time and/or to another track. On a magnetic primary track this reorders clips. */
  moveLayer: (id: ID, start: number, trackId?: ID) => void;
  /** Trim. `time` is the new composition time of that edge. Respects source length. */
  trimLayer: (id: ID, edge: 'start' | 'end', time: number) => void;
  /** Splits at composition time; returns the right part's id, or null if out of range. */
  splitLayer: (id: ID, time: number) => ID | null;
  /** Reorder the layer stack (Alight view): put `id` directly above/below `targetId`. */
  reorderLayer: (id: ID, targetId: ID, side: 'above' | 'below') => void;
  /** Move one step in z-order. */
  nudgeLayer: (id: ID, direction: 'up' | 'down') => void;
  updateTrack: (trackId: ID, patch: Partial<{ muted: boolean; locked: boolean; hidden: boolean }>) => void;
  setSpeed: (id: ID, speed: Speed) => void;
  setReversed: (id: ID, reversed: boolean) => void;
  /** Splits at `time` and inserts a still of `assetId` (a frame grab) for `duration`. */
  insertFreezeFrame: (id: ID, time: number, assetId: ID, duration: number) => ID | null;
  /** Detach a video clip's audio to its own audio layer; mutes the clip. */
  extractAudio: (id: ID) => ID | null;
  setTransition: (id: ID, transition: Transition | null) => void;
  setClipAnimation: (id: ID, slot: ClipAnimationSlot, animation: ClipAnimation | null) => void;

  // Markers
  toggleMarker: (id: ID, time: number) => void;
  /** Writes beats (source seconds) of the layer's asset into layer markers. */
  applyBeatMarkers: (id: ID, density: 'all' | 'half') => void;
  clearMarkers: (id: ID) => void;

  // Animatable properties. `time` is COMPOSITION time.
  /**
   * The one write path for sliders and gizmos: if the property has keyframes,
   * writes or updates one at `time`; otherwise sets the static value.
   */
  setProperty: (id: ID, path: PropertyPath, value: number | string, time: number) => void;
  /** Several properties at once, as one undo step. */
  setProperties: (id: ID, values: Record<PropertyPath, number | string>, time: number) => void;
  /** Adds a keyframe at `time` with the current value, or removes the one there. */
  toggleKeyframe: (id: ID, paths: PropertyPath[], time: number) => void;
  removeKeyframe: (id: ID, path: PropertyPath, keyframeId: ID) => void;
  moveKeyframe: (id: ID, path: PropertyPath, keyframeId: ID, localTime: number) => void;
  /** Moves every keyframe of the layer at `fromLocal` to `toLocal`. */
  moveKeyframesAt: (id: ID, fromLocal: number, toLocal: number) => void;
  setKeyframeEasing: (id: ID, path: PropertyPath, keyframeId: ID, easing: Easing) => void;
  /** Applies an easing to the segment around `time` on every given path. */
  setSegmentEasing: (id: ID, paths: PropertyPath[], time: number, easing: Easing) => void;
  clearKeyframes: (id: ID, paths: PropertyPath[]) => void;

  // Compositing
  setBlendMode: (id: ID, mode: BlendMode) => void;
  setParent: (id: ID, parentId: ID | null) => void;
  setMatte: (id: ID, matte: Matte | null) => void;
  addMask: (id: ID, kind: MaskKind, path?: VectorPath | null) => ID;
  updateMask: (id: ID, maskId: ID, patch: Partial<Pick<Mask, 'mode' | 'enabled' | 'inverted' | 'path' | 'kind'>>) => void;
  removeMask: (id: ID, maskId: ID) => void;

  // Effects
  addEffect: (id: ID, type: EffectType, preset?: string | null) => ID;
  updateEffect: (id: ID, effectId: ID, patch: Partial<{ enabled: boolean; preset: string | null }>) => void;
  removeEffect: (id: ID, effectId: ID) => void;
  moveEffect: (id: ID, effectId: ID, toIndex: number) => void;
  /** Adds several effects with their settings as one undo step, in the place of those in `replace`. Returns their ids. */
  applyEffects: (id: ID, steps: readonly EffectStep[], replace?: readonly ID[]) => ID[];

  /**
   * Copies parts of `from` (a layer, or one saved as a preset) onto layers, with
   * their keyframes. Parts a target can't have are skipped. One undo step.
   */
  pasteStyle: (ids: ID[], from: Layer, parts: StylePart[]) => void;

  // Grouping
  /** Pre-composes layers into a new composition; returns the group layer's id. */
  groupLayers: (ids: ID[], opts?: { mask?: boolean; name?: string }) => ID | null;
  ungroupLayer: (id: ID) => ID[];
};

export type ProjectState = {
  /** null while on the home screen. */
  project: Project | null;
  /** The composition being edited: the root, or a group that was opened. */
  activeCompId: ID | null;
  /** Bumped on every committed change; cheap dependency for memos and autosave. */
  revision: number;
};

/**
 * `useProjectStore` from './useProjectStore'. Undo/redo covers `project` only.
 *
 * Gestures: call `beginGesture()` first and `endGesture()` last, and everything
 * between collapses into ONE undo step.
 */
export type ProjectStore = ProjectState &
  ProjectActions & {
    openComp: (compId: ID) => void;
    closeComp: () => void;
    beginGesture: () => void;
    endGesture: () => void;
  };

/** `useHistoryStore` from './historyStore'. */
export type HistoryStore = {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** Makes one step of everything since the project was `before` (an object the store has held). */
  join: (before: Project) => void;
  clear: () => void;
};

/**
 * `useEditorStore` from './useEditorStore': shared, non-undoable editing state.
 * It survives a layout switch, which is why neither layout keeps its own copy.
 */
export type EditorStore = {
  selectedLayerIds: ID[];
  selectedKeyframe: { layerId: ID; path: PropertyPath; keyframeId: ID } | null;
  /** Mask whose handles show on the canvas. */
  activeMaskId: ID | null;
  /** Timeline zoom, pixels per second. Shared, so both timelines open at the same zoom. */
  pxPerSecond: number;
  snapping: boolean;
  showGrid: boolean;
  showSafeMargins: boolean;
  fullscreen: boolean;
  clipboard: Layer[];
  easingClipboard: Easing | null;
  /** Freehand / pen drawing state for the canvas. */
  drawMode: null | 'freehand' | 'pen' | 'editPath' | 'maskPath';
  /** Points placed with the pen so far, for the canvas of the other layout. Gone when `drawMode` changes. */
  unfinishedPath: { maskLayerId: ID | null; maskId: ID | null; path: VectorPath } | null;

  select: (id: ID | null, additive?: boolean) => void;
  selectMany: (ids: ID[]) => void;
  selectKeyframe: (kf: EditorStore['selectedKeyframe']) => void;
  setActiveMask: (maskId: ID | null) => void;
  setPxPerSecond: (v: number) => void;
  toggle: (key: 'snapping' | 'showGrid' | 'showSafeMargins' | 'fullscreen') => void;
  setDrawMode: (mode: EditorStore['drawMode']) => void;
  keepUnfinishedPath: (drawing: EditorStore['unfinishedPath']) => void;
  copyLayers: (layers: Layer[]) => void;
  copyEasing: (easing: Easing) => void;
  resetForProject: () => void;
};

/** `selectors.ts`: pure helpers over a project. */
export type LayerRow = { layer: Layer; trackIndex: number };
export type Selectors = {
  activeComp: (s: ProjectState) => Composition | null;
  /** End of the last layer in a composition, seconds. */
  compDuration: (comp: Composition) => number;
  /** Clips of one track, sorted by start. */
  layersOnTrack: (comp: Composition, trackId: ID) => Layer[];
  /** Alight view: one row per layer, TOP row first. */
  layerStack: (comp: Composition) => LayerRow[];
  layerAt: (comp: Composition, trackId: ID, time: number) => Layer | null;
};
