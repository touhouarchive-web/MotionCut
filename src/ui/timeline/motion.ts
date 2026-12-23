/**
 * The drag and scroll logic of the timeline, as worklets over TimelineRefs.
 *
 * The clip that starts a drag fills in a DragSpec and reports finger positions.
 * Everything else (snapping, limits, target row, making room, auto-scroll)
 * happens here, because the content also moves under a finger that rests near
 * an edge.
 *
 * Order matters in this file: the worklets plugin captures what a worklet uses
 * at the moment it is defined, so everything must stand above its callers.
 */
import { Easing, withTiming } from 'react-native-reanimated';

import { snapRange, snapTime } from '@/engine/snapping';

import {
  autoScrollSpeed,
  clamp,
  closedStart,
  decayStep,
  FLING_STOP_VELOCITY,
  MAGNETIC_GAP,
  magneticSlot,
  type MagneticTrack,
  nearestAcceptingRow,
  rowAt,
  rowFraction,
  SNAP_DISTANCE,
  snapToFrame,
} from './layout';
import type { DragSpec, Geometry, TimelineRefs } from './refs';
import type { ClipDragInfo } from './types';

export const GLIDE_MS = 180;

export function glide(to: number): number {
  'worklet';
  return withTiming(to, { duration: GLIDE_MS, easing: Easing.out(Easing.cubic) });
}

// ───────────────────────────── Drag updates ─────────────────────────────

/** Content-space x under the finger. */
function fingerContentX(refs: TimelineRefs): number {
  'worklet';
  return (
    refs.fingerX.value - refs.viewportWidth.value / 2 + refs.time.value * refs.pps.value + refs.overscroll.value
  );
}

/** The playhead is added here because auto-scroll moves it during the drag. */
function snapTargets(refs: TimelineRefs): number[] {
  'worklet';
  return [...refs.targets.value, refs.time.value];
}

function setCompact(refs: TimelineRefs, to: 0 | 1): void {
  'worklet';
  if (refs.compactTarget.value === to) return;
  refs.compactTarget.value = to;
  refs.compact.value = glide(to);
}

function updateMove(refs: TimelineRefs, spec: DragSpec): void {
  'worklet';
  const { drag } = refs;
  const pps = refs.pps.value;
  const rows = refs.rows.value;
  const x = fingerContentX(refs);
  const y = refs.fingerY.value + refs.scrollY.value;

  let row = spec.row;
  if (spec.vertical) {
    // A small dead zone keeps the clip in its row while it is moved in time only.
    const dy = y - (spec.barTop + spec.grabY);
    const slack = 10;
    drag.offsetY.value = Math.abs(dy) <= slack ? 0 : dy - (dy > 0 ? slack : -slack);
    row = rowAt(rows, y);
  }
  drag.targetRow.value = row;
  const accepted = nearestAcceptingRow(rows, row, spec.layerType, spec.row);
  refs.acceptedRow.value = accepted;

  refs.ghostX.value = x - MAGNETIC_GAP / 2;
  const track = refs.magnetic.value;
  if (track && accepted === track.row) {
    const lifted = track.ids.indexOf(spec.layerId);
    const slot = magneticSlot(track, lifted, pps, refs.ghostX.value - refs.anchor.value);
    drag.insertIndex.value = slot;
    drag.start.value = closedStart(track, lifted, slot);
    drag.snapTime.value = -1;
    refs.liftX.value = x - spec.grabX;
    setCompact(refs, 1);
    return;
  }

  drag.insertIndex.value = -1;
  setCompact(refs, 0);
  let start = Math.max(0, (x - spec.grabX) / pps);
  let target: number | null = null;
  if (spec.snap) {
    const hit = snapRange(start, spec.duration, snapTargets(refs), SNAP_DISTANCE / pps);
    if (hit.time >= 0) {
      start = hit.time;
      target = hit.target;
    }
  }
  start = snapToFrame(start, refs.fps.value);
  drag.start.value = start;
  drag.snapTime.value = target ?? -1;
  refs.liftX.value = start * pps;
}

function updateTrim(refs: TimelineRefs, spec: DragSpec): void {
  'worklet';
  const { drag } = refs;
  const pps = refs.pps.value;
  let edge = (fingerContentX(refs) - spec.grabX) / pps;
  let target: number | null = null;
  if (spec.snap) {
    const hit = snapTime(edge, snapTargets(refs), SNAP_DISTANCE / pps);
    if (hit.time >= spec.min && hit.time <= spec.max) {
      edge = hit.time;
      target = hit.target;
    }
  }
  edge = clamp(snapToFrame(edge, refs.fps.value), spec.min, spec.max);
  if (spec.mode === 'trimStart') {
    drag.start.value = edge;
    drag.duration.value = spec.start + spec.duration - edge;
  } else {
    drag.duration.value = edge - spec.start;
  }
  drag.snapTime.value = target ?? -1;
}

export function updateDrag(refs: TimelineRefs): void {
  'worklet';
  const spec = refs.spec.value;
  if (!spec) return;
  if (spec.mode === 'move') updateMove(refs, spec);
  else updateTrim(refs, spec);
}

// ───────────────────────────── Scrolling ─────────────────────────────

export function endScrub(refs: TimelineRefs): void {
  'worklet';
  refs.time.value = clamp(snapToFrame(refs.time.value, refs.fps.value), 0, refs.duration.value);
  refs.isScrubbing.value = false;
}

export function stopFling(refs: TimelineRefs): boolean {
  'worklet';
  const axis = refs.fling.value;
  if (axis === 'none') return false;
  refs.fling.value = 'none';
  if (axis === 'x') endScrub(refs);
  return true;
}

function tickFling(refs: TimelineRefs, dt: number): void {
  'worklet';
  const axis = refs.fling.value;
  const step = decayStep(refs.velocity.value, dt);
  refs.velocity.value = step.velocity;
  const slow = Math.abs(step.velocity) < FLING_STOP_VELOCITY;
  if (axis === 'x') {
    const next = refs.time.value + step.distance / refs.pps.value;
    const time = clamp(next, 0, refs.duration.value);
    refs.time.value = time;
    if (slow || time !== next) stopFling(refs);
  } else if (axis === 'y') {
    const next = refs.scrollY.value + step.distance;
    const y = clamp(next, 0, refs.maxScrollY.value);
    refs.scrollY.value = y;
    if (slow || y !== next) stopFling(refs);
  }
}

/** A clip picked up near an edge must not run off: the finger has to move that way first. */
function towardsEdge(speed: number, moved: number): number {
  'worklet';
  return speed * moved > 0 && Math.abs(moved) > 8 ? speed : 0;
}

function tickDrag(refs: TimelineRefs, spec: DragSpec, dt: number): void {
  'worklet';
  const vx = towardsEdge(
    autoScrollSpeed(refs.fingerX.value, refs.viewportWidth.value),
    refs.fingerX.value - refs.firstFingerX.value,
  );
  const vy =
    spec.mode === 'move' && spec.vertical && !refs.focused.value
      ? towardsEdge(
          autoScrollSpeed(refs.fingerY.value, refs.viewportHeight.value),
          refs.fingerY.value - refs.firstFingerY.value,
        )
      : 0;
  let moved = false;
  if (vx !== 0) {
    const px = (vx * dt) / 1000;
    const time = clamp(refs.time.value + px / refs.pps.value, 0, refs.duration.value);
    if (refs.overscroll.value > 0 || (vx > 0 && time === refs.time.value)) {
      refs.overscroll.value = Math.max(0, refs.overscroll.value + px);
      moved = true;
    } else if (time !== refs.time.value) {
      refs.isScrubbing.value = true;
      refs.time.value = time;
      moved = true;
    }
  }
  if (vy !== 0) {
    const y = clamp(refs.scrollY.value + (vy * dt) / 1000, 0, refs.maxScrollY.value);
    if (y !== refs.scrollY.value) {
      refs.scrollY.value = y;
      moved = true;
    }
  }
  if (moved) updateDrag(refs);
  else if (refs.isScrubbing.value) endScrub(refs);
}

/** Runs once per frame while a fling or a drag needs it, and stops by itself. */
export function startTicker(refs: TimelineRefs): void {
  'worklet';
  if (refs.ticking.value) return;
  refs.ticking.value = true;
  refs.tickTime.value = -1;
  const step = (now: number) => {
    const last = refs.tickTime.value;
    // After a stall, carry on instead of jumping.
    const dt = last < 0 ? 16 : clamp(now - last, 0, 48);
    refs.tickTime.value = now;
    if (refs.fling.value !== 'none') tickFling(refs, dt);
    const spec = refs.spec.value;
    if (spec) tickDrag(refs, spec, dt);
    if (refs.fling.value !== 'none' || refs.spec.value) requestAnimationFrame(step);
    else refs.ticking.value = false;
  };
  requestAnimationFrame(step);
}

/** `velocity` in px/s; positive moves forward in time, or down the rows. */
export function startFling(refs: TimelineRefs, axis: 'x' | 'y', velocity: number): void {
  'worklet';
  refs.velocity.value = velocity;
  refs.fling.value = axis;
  startTicker(refs);
}

// ───────────────────────────── Start and end of a drag ─────────────────────────────

export function beginDrag(refs: TimelineRefs, spec: DragSpec, instance: number, fingerX: number, fingerY: number): void {
  'worklet';
  const { drag } = refs;
  stopFling(refs);
  refs.instance.value = instance;
  refs.targets.value = [];
  refs.fingerX.value = fingerX;
  refs.fingerY.value = fingerY;
  refs.firstFingerX.value = fingerX;
  refs.firstFingerY.value = fingerY;
  refs.grabX.value = spec.grabX;
  refs.compact.value = 0;
  refs.compactTarget.value = 0;
  refs.ghostId.value = spec.mode === 'move' ? spec.layerId : null;
  refs.anchor.value = 0;
  const track = refs.magnetic.value;
  if (spec.mode === 'move' && track && track.ids.indexOf(spec.layerId) >= 0) {
    // Open the hole right under the finger, however long the lifted clip was.
    refs.anchor.value = fingerContentX(refs) - MAGNETIC_GAP / 2 - spec.start * refs.pps.value;
  }
  drag.start.value = spec.start;
  drag.duration.value = spec.duration;
  drag.sourceRow.value = spec.row;
  drag.targetRow.value = spec.row;
  refs.acceptedRow.value = spec.row;
  drag.offsetY.value = 0;
  drag.insertIndex.value = -1;
  drag.snapTime.value = -1;
  drag.layerId.value = spec.layerId;
  drag.mode.value = spec.mode;
  refs.spec.value = spec;
  updateDrag(refs);
  startTicker(refs);
}

export function dragInfo(refs: TimelineRefs, layerId: string): ClipDragInfo {
  'worklet';
  const { drag } = refs;
  const row = drag.targetRow.value;
  return {
    layerId,
    start: drag.start.value,
    duration: drag.duration.value,
    sourceRowIndex: drag.sourceRow.value,
    rowIndex: row,
    rowFraction: rowFraction(refs.rows.value, row, refs.fingerY.value + refs.scrollY.value),
    acceptedRowIndex: refs.acceptedRow.value,
    insertIndex: drag.insertIndex.value,
  };
}

/** The finger is up. The picture stays as it is until `settle` brings the committed geometry. */
export function endDrag(refs: TimelineRefs): void {
  'worklet';
  refs.spec.value = null;
  refs.drag.snapTime.value = -1;
  if (refs.fling.value === 'none') refs.isScrubbing.value = false;
}

/** Stays where the user dragged to if the composition now reaches that far; glides back otherwise. */
function returnFromOverscroll(refs: TimelineRefs, geometry: Geometry): void {
  'worklet';
  let end = 0;
  for (const id in geometry) {
    const clip = geometry[id];
    if (clip) end = Math.max(end, clip[0] + clip[1]);
  }
  const pps = refs.pps.value;
  const looking = refs.time.value * pps + refs.overscroll.value;
  const time = snapToFrame(clamp(looking / pps, refs.time.value, Math.max(end, refs.time.value)), refs.fps.value);
  refs.time.value = time;
  refs.overscroll.value = Math.max(0, looking - time * pps);
  refs.overscroll.value = glide(0);
}

/** Ends whatever is running, for a timeline that goes away in the middle of a gesture. */
export function stopEverything(refs: TimelineRefs): void {
  'worklet';
  refs.spec.value = null;
  refs.fling.value = 'none';
  refs.isScrubbing.value = false;
}

/** Shows committed geometry and lets go of a finished drag in the same frame. */
export function settle(refs: TimelineRefs, geometry: Geometry, magnetic: MagneticTrack | null): void {
  'worklet';
  const { drag } = refs;
  refs.geometry.value = geometry;
  refs.magnetic.value = magnetic;
  if (refs.spec.value === null && drag.mode.value !== 'keyframe') {
    drag.mode.value = 'none';
    drag.layerId.value = null;
    drag.insertIndex.value = -1;
    drag.sourceRow.value = -1;
    drag.targetRow.value = -1;
    drag.offsetY.value = 0;
    drag.snapTime.value = -1;
    refs.instance.value = -1;
    refs.anchor.value = 0;
    setCompact(refs, 0);
    if (refs.overscroll.value > 0) returnFromOverscroll(refs, geometry);
  }
  refs.version.value += 1;
}
