/** State of the canvas overlay. Everything here lives on the UI thread; React only mirrors editor settings into it. */
import type { SharedValue } from 'react-native-reanimated';

import type { EditorStore } from '@/engine/storeTypes';
import type { ID, LiveOverrides, PropertyPath, Scene, TransformKey, Vec2, VectorPath } from '@/engine/types';

import type { FontMap } from '../fonts';
import type { BoxButtonId } from './gizmoMath';
import type { MaskValues } from './maskMath';
import type { Guide } from './snapMath';
import type { Size, WorkspaceView } from './viewportMath';

export type DrawMode = EditorStore['drawMode'];

/**
 * 'full' (Alight Motion mode): a white frame with eight handles and the pivot.
 * 'simple' (CapCut mode): a cyan frame around main clips, a white box with corner
 * buttons around the rest.
 */
export type GizmoLook = 'full' | 'simple';

/** How much of the transform gizmo shows. The layer can be dragged with any of them. */
export type GizmoMode = 'full' | 'pivot' | 'none';

/** A stroke or pen path that isn't in the project yet, in the coordinates it will be stored in. */
export type Draft = {
  /** Changes with every new drawing, so a late "it's in the scene now" can't wipe the next one. */
  token: number;
  /** null: a new shape layer, in centre-origin canvas px. Otherwise a mask, in that layer's space. */
  maskLayerId: ID | null;
  /** The path mask being redrawn; null draws a new one. */
  maskId: ID | null;
  tool: 'pen' | 'freehand';
  points: Vec2[];
  path: VectorPath;
  /** The finger is on the first node: lifting closes the path. */
  closing: boolean;
  /** Handed over to the store; shown until the scene has it. */
  sent: boolean;
};

/** Mask values and paths under the finger, ahead of the scene. Transforms use `playback.overrides`. */
export type LiveEdit = {
  layerId: ID;
  maskId: ID | null;
  values: Partial<MaskValues> | null;
  path: VectorPath | null;
};

/** A committed edit whose live copy is dropped once the scene shows it. */
export type PendingEdit = {
  token: number;
  compId: ID;
  layerId: ID;
  /** Time the edit was written at. */
  time: number;
  transform: Partial<Record<TransformKey, number>> | null;
  live: LiveEdit | null;
  draftToken: number | null;
};

export type OverlayModel = {
  // From playback
  time: SharedValue<number>;
  isPlaying: SharedValue<boolean>;
  scene: SharedValue<Scene | null>;
  compId: SharedValue<ID | null>;
  overrides: SharedValue<LiveOverrides>;
  // Mirrored from React
  fonts: SharedValue<FontMap | null>;
  view: SharedValue<Size>;
  selection: SharedValue<ID[]>;
  maskId: SharedValue<ID | null>;
  snapping: SharedValue<boolean>;
  mode: SharedValue<DrawMode>;
  /** In mask drawing: freehand instead of pen. */
  lasso: SharedValue<boolean>;
  look: SharedValue<GizmoLook>;
  gizmo: SharedValue<GizmoMode>;
  /** The main storyline's track, whose clips get the plain frame. null inside a group. */
  mainTrack: SharedValue<ID | null>;
  /** The layout can open a text editor, so text gets an edit button. */
  editsText: SharedValue<boolean>;
  // Owned by the overlay
  workspace: SharedValue<WorkspaceView>;
  /** Handle under the finger. */
  hot: SharedValue<string | null>;
  guides: SharedValue<Guide[]>;
  /** What is snapped right now, '' for nothing. A change gives a haptic tick. */
  snapKey: SharedValue<string>;
  /** Selected path node, -1 for none. */
  node: SharedValue<number>;
  draft: SharedValue<Draft | null>;
  live: SharedValue<LiveEdit | null>;
  pending: SharedValue<PendingEdit[]>;
  /** Layers a running gesture is changing: their live values must stay. */
  busy: SharedValue<ID[]>;
};

/** One write to the store. `final` ones close the gesture. */
export type StoreEdit = {
  compId: ID;
  /** Composition time, on a frame. */
  time: number;
  props: { layerId: ID; values: Record<PropertyPath, number> }[];
  path: { layerId: ID; maskId: ID | null; path: VectorPath } | null;
};

/** JS-thread side of the overlay. Call from worklets with `scheduleOnRN`. */
export type Bridge = {
  select: (id: ID | null) => void;
  leaveMask: () => void;
  /** A corner button of the simple look. */
  press: (button: BoxButtonId, layerId: ID) => void;
  pause: () => void;
  tick: () => void;
  /** Says why a touch did nothing. */
  hint: (reason: 'locked' | 'offscreen') => void;
  beginEdit: () => void;
  /** Live write; only the newest one per frame reaches the store. */
  liveEdit: (edit: StoreEdit) => void;
  finishEdit: (edit: StoreEdit | null) => void;
  finishStroke: (draft: Draft, compId: ID, time: number, tolerance: number, closeDistance: number) => void;
  finishPen: (draft: Draft, compId: ID, time: number) => void;
  /** After every change to the pen path in progress: another canvas may have to go on with it. */
  keepPath: (draft: Draft | null) => void;
  /** Mirrors what the drawing toolbar shows. */
  nodeInfo: (selected: number, count: number, smooth: boolean) => void;
};

export function emptyDraft(token: number, tool: Draft['tool'], maskLayerId: ID | null, maskId: ID | null): Draft {
  'worklet';
  return {
    token,
    maskLayerId,
    maskId,
    tool,
    points: [],
    path: { nodes: [], closed: false },
    closing: false,
    sent: false,
  };
}
