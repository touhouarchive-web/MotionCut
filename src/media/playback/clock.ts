/** The playhead's clock while playing. Worklets, no state of their own. */

/** Largest step after a stalled frame; a voice's own clock corrects the rest. */
const MAX_STEP_S = 0.1;
/** Share of a frame's length by which the clock may run faster or slower to catch up. */
const SLEW = 0.15;
/** Beyond this the voice is wrong, not the clock: it gets a seek instead. */
export const RESYNC_S = 0.18;

/**
 * Next playhead time. Without a leader it advances by the frame's length. With
 * one (a decoder or audio player that is running) it drifts towards the
 * leader's position, always moving forward, so sound and picture stay together
 * without a visible jump.
 */
export function advanceClock(time: number, frameSeconds: number, leader: number | null): number {
  'worklet';
  const step = frameSeconds > 0 ? Math.min(frameSeconds, MAX_STEP_S) : 0;
  const next = time + step;
  if (leader === null) return next;
  const error = leader - next;
  // After a stall the voices kept going: rejoin them at once.
  if (frameSeconds > MAX_STEP_S && error > 0 && error < 2) return leader;
  if (error > RESYNC_S || error < -RESYNC_S) return next;
  const limit = step * SLEW;
  return next + (error > limit ? limit : error < -limit ? -limit : error);
}
