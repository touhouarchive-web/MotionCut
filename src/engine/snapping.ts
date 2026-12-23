/**
 * Snapping of dragged times. `snapTime` and `snapRange` are worklets that take
 * plain numbers, so a gesture can call them on every frame of a drag; the
 * targets are collected once, on the JS thread, when the drag starts.
 */
import { layerEnd } from './selectors';
import type { Composition, ID } from './types';

/** `target` is the time that was hit, or null if nothing was near enough. */
export type SnapResult = { time: number; target: number | null };

/** Moves `time` onto the nearest target within `threshold` seconds. Targets need no order. */
export function snapTime(time: number, targets: number[], threshold: number): SnapResult {
  'worklet';
  let target: number | null = null;
  let best = threshold;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i] as number;
    const distance = Math.abs(t - time);
    if (distance < best || (target === null && distance <= best)) {
      best = distance;
      target = t;
    }
  }
  return { time: target === null ? time : target, target };
}

/**
 * The same for a clip that moves as a whole: whichever of its two edges is
 * nearer to a target wins. `time` is the clip's new start.
 */
export function snapRange(start: number, duration: number, targets: number[], threshold: number): SnapResult {
  'worklet';
  const head = snapTime(start, targets, threshold);
  const tail = snapTime(start + duration, targets, threshold);
  if (tail.target === null) return head;
  const tailMove = Math.abs(tail.time - start - duration);
  if (head.target !== null && Math.abs(head.time - start) <= tailMove) return head;
  return { time: tail.time - duration, target: tail.target };
}

export type SnapTargetOptions = {
  playhead?: number | null;
  /** Layers being dragged: their own edges and markers don't count. */
  exclude?: ID[];
  /** Default true: user markers and beats. */
  markers?: boolean;
};

/**
 * Composition times worth snapping to: 0, the playhead, clip edges (the last one is the end of the
 * composition), markers and beats. Sorted.
 */
export function collectSnapTargets(comp: Composition, opts: SnapTargetOptions = {}): number[] {
  const { playhead = null, exclude = [], markers = true } = opts;
  const times = [0];
  if (playhead !== null) times.push(playhead);
  for (const layer of Object.values(comp.layers)) {
    if (exclude.includes(layer.id)) continue;
    times.push(layer.start, layerEnd(layer));
    if (!markers) continue;
    for (const m of layer.markers) if (m >= 0 && m <= layer.duration) times.push(layer.start + m);
  }
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - (times[i - 1] as number) > 1e-4);
}
