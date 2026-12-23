/**
 * Everything the timeline keeps on the UI thread.
 *
 * `TimelineRefs` is passed to worklets as one object. Never close over it in
 * useAnimatedStyle / useDerivedValue / useAnimatedReaction: Reanimated
 * subscribes to every shared value it finds in a closure. Pick single values
 * there instead.
 */
import { useRef } from 'react';
import { Platform } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { isRNRuntime } from 'react-native-worklets';

import type { ID, LayerType } from '@/engine/types';

import type { MagneticTrack } from './layout';
import type { DragMode, RowLayout, TimelineDrag } from './types';

/** [start, duration] in seconds. The UI thread's copy of where clips are. */
export type Geometry = Record<ID, [number, number]>;

/** Fixed facts about the drag in progress. */
export type DragSpec = {
  mode: Exclude<DragMode, 'none' | 'keyframe'>;
  layerId: ID;
  layerType: LayerType;
  start: number;
  duration: number;
  /** Row index and where the bar's top edge was, content px. */
  row: number;
  barTop: number;
  /** Finger position inside the bar when it was picked up, px. For trims: distance from the edge. */
  grabX: number;
  grabY: number;
  vertical: boolean;
  /** Composition times the dragged edge may reach (trims only). */
  min: number;
  max: number;
  snap: boolean;
};

export type TimelineRefs = {
  time: SharedValue<number>;
  isScrubbing: SharedValue<boolean>;

  pps: SharedValue<number>;
  /** Zoom that React was last asked to lay out for. */
  requestedPps: SharedValue<number>;
  scrollY: SharedValue<number>;
  /** Extra scroll past the end, px, while a clip is dragged or stretched beyond it. */
  overscroll: SharedValue<number>;
  /** Timeline area (right of the left column) and scrolling rows area. */
  viewportWidth: SharedValue<number>;
  viewportHeight: SharedValue<number>;
  maxScrollY: SharedValue<number>;
  /** One row is shown alone; it can't be scrolled away. */
  focused: SharedValue<boolean>;
  duration: SharedValue<number>;
  fps: SharedValue<number>;

  rows: SharedValue<readonly RowLayout[]>;
  geometry: SharedValue<Geometry>;
  magnetic: SharedValue<MagneticTrack | null>;
  /** Bumped together with `geometry`: clips glide from where they were. */
  version: SharedValue<number>;

  drag: TimelineDrag;
  spec: SharedValue<DragSpec | null>;
  /** Which mounted ClipBar is being dragged; a layer that changes rows gets a new one. */
  instance: SharedValue<number>;
  /** Sorted snap targets in seconds, sent from JS when a drag starts. */
  targets: SharedValue<readonly number[]>;
  /** Finger in the rows viewport, px; and where it was when the drag began. */
  fingerX: SharedValue<number>;
  fingerY: SharedValue<number>;
  firstFingerX: SharedValue<number>;
  firstFingerY: SharedValue<number>;
  /** Left edge of the lifted clip, content px: at full width, and shrunk to MAGNETIC_GAP. */
  liftX: SharedValue<number>;
  ghostX: SharedValue<number>;
  /** 0 = full width, 1 = shrunk. Belongs to `ghostId`, also while it grows back after the drop. */
  compact: SharedValue<number>;
  compactTarget: SharedValue<number>;
  ghostId: SharedValue<ID | null>;
  grabX: SharedValue<number>;
  /** Row the default drop would use. */
  acceptedRow: SharedValue<number>;
  /** Shift of the magnetic row, px. See `magneticOffset`. */
  anchor: SharedValue<number>;

  fling: SharedValue<'none' | 'x' | 'y'>;
  velocity: SharedValue<number>;
  ticking: SharedValue<boolean>;
  tickTime: SharedValue<number>;
  /** The touch that just began stopped a fling, so it must not count as a tap. */
  swallowTap: SharedValue<boolean>;
};

export type RefsInit = {
  time: SharedValue<number>;
  isScrubbing: SharedValue<boolean>;
  pps: number;
  viewportWidth: number;
  viewportHeight: number;
  duration: number;
  fps: number;
  rows: readonly RowLayout[];
  geometry: Geometry;
  magnetic: MagneticTrack | null;
};

/** `init` is read on the first render only. The returned object never changes. */
export function useTimelineRefs(init: RefsInit): TimelineRefs {
  const refs: TimelineRefs = {
    time: init.time,
    isScrubbing: init.isScrubbing,
    pps: useSharedValue(init.pps),
    requestedPps: useSharedValue(init.pps),
    scrollY: useSharedValue(0),
    overscroll: useSharedValue(0),
    viewportWidth: useSharedValue(init.viewportWidth),
    viewportHeight: useSharedValue(init.viewportHeight),
    maxScrollY: useSharedValue(0),
    focused: useSharedValue(false),
    duration: useSharedValue(init.duration),
    fps: useSharedValue(init.fps),
    rows: useSharedValue(init.rows),
    geometry: useSharedValue(init.geometry),
    magnetic: useSharedValue(init.magnetic),
    version: useSharedValue(0),
    drag: {
      mode: useSharedValue<DragMode>('none'),
      layerId: useSharedValue<ID | null>(null),
      start: useSharedValue(0),
      duration: useSharedValue(0),
      sourceRow: useSharedValue(-1),
      targetRow: useSharedValue(-1),
      offsetY: useSharedValue(0),
      insertIndex: useSharedValue(-1),
      snapTime: useSharedValue(-1),
    },
    spec: useSharedValue<DragSpec | null>(null),
    instance: useSharedValue(-1),
    targets: useSharedValue<readonly number[]>([]),
    fingerX: useSharedValue(0),
    fingerY: useSharedValue(0),
    firstFingerX: useSharedValue(0),
    firstFingerY: useSharedValue(0),
    liftX: useSharedValue(0),
    ghostX: useSharedValue(0),
    compact: useSharedValue(0),
    compactTarget: useSharedValue(0),
    ghostId: useSharedValue<ID | null>(null),
    grabX: useSharedValue(0),
    acceptedRow: useSharedValue(-1),
    anchor: useSharedValue(0),
    fling: useSharedValue<'none' | 'x' | 'y'>('none'),
    velocity: useSharedValue(0),
    ticking: useSharedValue(false),
    tickTime: useSharedValue(-1),
    swallowTap: useSharedValue(false),
  };
  return useRef(refs).current;
}

const NATIVE = Platform.OS !== 'web';

/**
 * True while Reanimated computes a hook's initial value on the JS thread.
 * Every shared value read there blocks on the UI thread, which adds up when a
 * fling mounts clips; such hooks return a value from props instead. On the web
 * both runs share one thread and reads are free, so it is always false.
 */
export function isInitialRun(): boolean {
  'worklet';
  return NATIVE && isRNRuntime();
}
