import type { Animatable } from '@/engine/types';

type AnyTrack = Pick<Animatable<number>, 'keyframes'> | Pick<Animatable<string>, 'keyframes'>;

/** Nearest keyframes before and after the playhead, as composition times. */
export function neighbourKeyframes(
  tracks: readonly AnyTrack[],
  layerStart: number,
  time: number,
  fps: number,
): { previous: number | null; next: number | null } {
  const slack = 0.5 / fps;
  let previous: number | null = null;
  let next: number | null = null;
  for (const track of tracks) {
    for (const kf of track.keyframes) {
      const t = layerStart + kf.time;
      if (t < time - slack && (previous === null || t > previous)) previous = t;
      if (t > time + slack && (next === null || t < next)) next = t;
    }
  }
  return { previous, next };
}
