import type { AnyAnimatable } from '@/engine/propertyPath';
import { segmentIndexAt } from '@/engine/propertyPath';

import type { SegmentGap } from '../props';

/**
 * Where to write an easing so that it lands in segment `index`: the playhead if
 * it is inside, otherwise the middle of the segment. Composition time.
 */
export function timeInSegment(track: AnyAnimatable, index: number, layerStart: number, playhead: number): number {
  if (segmentIndexAt(track, playhead - layerStart) === index) return playhead;
  const from = track.keyframes[index];
  const to = track.keyframes[index + 1];
  if (!from || !to) return playhead;
  return layerStart + (Number(from.time) + Number(to.time)) / 2;
}

export const BEFORE = -1;
export const AFTER = -2;

/** Index of the segment at the playhead, or BEFORE / AFTER when there is none. */
export function segmentOrGap(track: AnyAnimatable | null, localTime: number): number {
  'worklet';
  if (!track) return BEFORE;
  const index = segmentIndexAt(track, localTime);
  if (index >= 0) return index;
  return localTime < Number(track.keyframes[0]?.time ?? 0) ? BEFORE : AFTER;
}

/** Why there is no segment at the playhead. */
export function gapReason(track: AnyAnimatable | null, position: number): SegmentGap {
  const count = track?.keyframes.length ?? 0;
  if (count === 0) return 'noKeyframes';
  if (count === 1) return 'oneKeyframe';
  return position === AFTER ? 'after' : 'before';
}
