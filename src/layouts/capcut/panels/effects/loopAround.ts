import type { Layer } from '@/engine/types';

const SECONDS = 2;
/** Of which this much lies before the playhead. */
const BEFORE = 0.3;
/** Playback stops by itself at the very end of the project; the loop has to turn before. */
const SHY = 0.08;

/** The stretch around `now` that shows an effect on `layer`: inside it, and inside the project. */
export function loopAround(now: number, layer: Pick<Layer, 'start' | 'duration'>, end: number): { from: number; to: number } {
  const first = Math.max(0, layer.start);
  const last = Math.max(first, Math.min(end - SHY, layer.start + layer.duration));
  const from = Math.min(Math.max(now - BEFORE, first), Math.max(first, last - SECONDS));
  return { from, to: Math.min(last, from + SECONDS) };
}
