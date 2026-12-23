import { HANDLE_HIT, handleInset } from '@/ui/timeline/layout';

export const ADD_SIZE = 28;
/** From the right edge of the screen. */
export const ADD_MARGIN = 10;
/** Touch area around the button. */
export const ADD_SLOP = 8;

/** Left edge of the button after making way for a handle that takes the touches in [from, to]. */
function clearOf(left: number, from: number, to: number): number {
  'worklet';
  const touches = left - ADD_SLOP < to && left + ADD_SIZE + ADD_SLOP > from;
  return touches ? from - ADD_SLOP - ADD_SIZE : left;
}

/**
 * How far the "+" moves (px, 0 or less) so that no trim handle lies under it:
 * just to the left of the handle, and back once the handle has scrolled past.
 * `clips` are the bars that show handles, in px on screen, from left to right.
 */
export function addButtonShift(viewport: number, clips: readonly { from: number; to: number }[]): number {
  'worklet';
  const home = viewport - ADD_MARGIN - ADD_SIZE;
  let left = home;
  // From the right, because moving left may bring the next handle under it.
  for (let i = clips.length - 1; i >= 0; i--) {
    const { from, to } = clips[i]!;
    const inside = handleInset(to - from);
    left = clearOf(left, to - inside, to - inside + HANDLE_HIT);
    left = clearOf(left, from + inside - HANDLE_HIT, from + inside);
  }
  return left - home;
}
