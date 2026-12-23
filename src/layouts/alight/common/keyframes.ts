import { type AnyKeyframe, getAnimatable, hasKeyframeAt, layerKeyframeTimes } from '@/engine/propertyPath';
import type { Layer, PropertyPath } from '@/engine/types';

/**
 * Trimming keeps the keyframes that fall outside a clip, so that they come back
 * when it is made longer. These helpers only tell about the part inside it.
 */
type VisibleSegment = {
  /** Index of `from` among all keyframes of the property. */
  index: number;
  from: AnyKeyframe;
  to: AnyKeyframe;
  /** The stretch between the two that lies inside the clip, layer-local seconds. */
  start: number;
  end: number;
};

/** Shorter leftovers of a trimmed segment can't be seen or tapped. */
const SHORTEST = 0.01;

export function visibleSegments(layer: Layer, path: PropertyPath): VisibleSegment[] {
  const keyframes = (getAnimatable(layer, path)?.keyframes ?? []) as AnyKeyframe[];
  const out: VisibleSegment[] = [];
  keyframes.forEach((from, index) => {
    const to = keyframes[index + 1];
    if (!to) return;
    const start = Math.max(0, from.time);
    const end = Math.min(layer.duration, to.time);
    if (end - start >= SHORTEST) out.push({ index, from, to, start, end });
  });
  return out;
}

/** Times of the property's keyframes that show as diamonds. */
export function visibleTimes(layer: Layer, path: PropertyPath): number[] {
  const shown = layerKeyframeTimes(layer);
  return ((getAnimatable(layer, path)?.keyframes ?? []) as AnyKeyframe[])
    .map((k) => k.time)
    .filter((time) => shown.some((t) => Math.abs(t - time) < 0.005));
}

/** Those of the properties that have a keyframe at composition time `time`: what "Remove" takes away. */
export function keyedAt(layer: Layer, paths: PropertyPath[], time: number, fps: number): PropertyPath[] {
  return paths.filter((path) => hasKeyframeAt(layer, [path], time, fps));
}

/**
 * What "Add" gives a keyframe. A section with a diamond at every value keeps to what is animated
 * already; Move & Transform has only this one, so there it takes in the whole control.
 */
export function pathsToKey(layer: Layer, paths: PropertyPath[]): PropertyPath[] {
  const animated = paths.filter((path) => (getAnimatable(layer, path)?.keyframes.length ?? 0) > 0);
  return animated.length === 0 || animated.some((path) => path.startsWith('transform.')) ? paths : animated;
}

/** Moves the playhead into the nearest stretch between two keyframes of these properties. False: there is none. */
export function goToSegment(layer: Layer, paths: PropertyPath[], time: number, seek: (time: number) => void): boolean {
  const segments = paths.map((path) => visibleSegments(layer, path)).find((s) => s.length > 0);
  if (!segments) return false;
  const local = time - layer.start;
  if (segments.some((s) => local >= s.start - 0.004 && local <= s.end + 0.004)) return true;
  const distance = (s: VisibleSegment) => Math.min(Math.abs(s.start - local), Math.abs(s.end - local));
  const nearest = segments.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  seek(layer.start + (nearest.start + nearest.end) / 2);
  return true;
}
