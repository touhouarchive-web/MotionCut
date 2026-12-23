import { useMemo } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { clamp, clampPps, FLING_MIN_VELOCITY, needsRelayout, rowAt } from './layout';
import { endScrub, startFling, stopFling } from './motion';
import type { TimelineRefs } from './refs';

/** Finger travel before a scroll starts, dp. */
const SCROLL_SLOP = 6;

type SurfaceCallbacks = {
  pause: () => void;
  relayout: (pps: number) => void;
  commitZoom: (pps: number) => void;
  backgroundTap: (time: number, rowIndex: number) => void;
};

/**
 * GESTURE PRECEDENCE on the timeline, strongest first. It follows from the view
 * tree and from activation thresholds, not from a list of who disables whom.
 *
 *  1. Trim handles and keyframe diamonds: Pans that activate after 4 dp. They
 *     are siblings ABOVE the bar, so a touch on them never reaches the bar's own
 *     gestures, and they activate before the surface starts to scroll (6 dp).
 *  2. Lifting a clip: a Pan on the bar with activateAfterLongPress. Moving more
 *     than the touch slop first makes it fail, which leaves the touch to 4.
 *     Once active it cancels scroll and pinch for that touch.
 *  3. Pinch: on the surface, simultaneous with scroll, so that it can still win
 *     when the second finger lands late. The scroll has maxPointers(1) and ends
 *     as soon as that finger touches, so the two never write at the same time.
 *  4. Scroll: one Pan for both axes. It locks to the axis the finger set off
 *     along: x scrubs, y scrolls the rows. On the left column it is y only.
 *  5. Taps: clip, diamond, transition button, background. Any of the above
 *     cancels them, and a touch that stops a fling doesn't count as a tap.
 *
 * Pressables that skins place on the timeline work as well: the gesture root
 * cancels their touch when one of 1-4 activates.
 */
export function useSurfaceGestures(refs: TimelineRefs, leftColumnWidth: number, callbacks: SurfaceCallbacks) {
  const { pause, relayout, commitZoom, backgroundTap } = callbacks;
  const axis = useSharedValue<'none' | 'x' | 'y'>('none');
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const onLeftColumn = useSharedValue(false);
  const base = useSharedValue(0);
  const pinchBase = useSharedValue(0);
  const pinching = useSharedValue(false);

  const surface = useMemo(() => {
    const scroll = Gesture.Pan()
      .maxPointers(1)
      .activeOffsetX([-SCROLL_SLOP, SCROLL_SLOP])
      .activeOffsetY([-SCROLL_SLOP, SCROLL_SLOP])
      .onBegin((e) => {
        'worklet';
        axis.value = 'none';
        startX.value = e.absoluteX;
        startY.value = e.absoluteY;
        onLeftColumn.value = e.x < leftColumnWidth;
        refs.swallowTap.value = stopFling(refs);
      })
      .onStart((e) => {
        'worklet';
        const dx = Math.abs(e.absoluteX - startX.value);
        const dy = Math.abs(e.absoluteY - startY.value);
        const canScrollRows = refs.maxScrollY.value > 0 && !refs.focused.value;
        if (onLeftColumn.value || (canScrollRows && dy > dx)) {
          axis.value = 'y';
          base.value = refs.scrollY.value;
          return;
        }
        axis.value = 'x';
        refs.isScrubbing.value = true;
        base.value = refs.time.value;
        scheduleOnRN(pause);
      })
      .onUpdate((e) => {
        'worklet';
        if (axis.value === 'x') {
          refs.time.value = clamp(base.value - e.translationX / refs.pps.value, 0, refs.duration.value);
        } else if (axis.value === 'y') {
          refs.scrollY.value = clamp(base.value - e.translationY, 0, refs.maxScrollY.value);
        }
      })
      .onEnd((e, success) => {
        'worklet';
        if (!success) return;
        if (axis.value === 'x' && Math.abs(e.velocityX) > FLING_MIN_VELOCITY) startFling(refs, 'x', -e.velocityX);
        if (axis.value === 'y' && Math.abs(e.velocityY) > FLING_MIN_VELOCITY) startFling(refs, 'y', -e.velocityY);
      })
      .onFinalize(() => {
        'worklet';
        if (axis.value === 'x' && refs.fling.value !== 'x') endScrub(refs);
        axis.value = 'none';
      });

    const pinch = Gesture.Pinch()
      .onStart(() => {
        'worklet';
        pinching.value = true;
        pinchBase.value = refs.pps.value;
      })
      .onUpdate((e) => {
        'worklet';
        // The playhead's time doesn't change, so the zoom is centred on it by itself.
        const next = clampPps(pinchBase.value * e.scale);
        refs.pps.value = next;
        if (needsRelayout(next, refs.requestedPps.value)) {
          refs.requestedPps.value = next;
          scheduleOnRN(relayout, next);
        }
      })
      .onFinalize(() => {
        'worklet';
        if (!pinching.value) return;
        pinching.value = false;
        refs.requestedPps.value = refs.pps.value;
        scheduleOnRN(commitZoom, refs.pps.value);
      });

    return Gesture.Simultaneous(pinch, scroll);
    // The shared values made here never change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs, leftColumnWidth, pause, relayout, commitZoom]);

  const background = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(300)
        .onEnd((e, success) => {
          'worklet';
          if (!success || refs.swallowTap.value) return;
          const x = e.x - refs.viewportWidth.value / 2 + refs.overscroll.value;
          const time = clamp(refs.time.value + x / refs.pps.value, 0, refs.duration.value);
          scheduleOnRN(backgroundTap, time, rowAt(refs.rows.value, e.y + refs.scrollY.value));
        }),
    [refs, backgroundTap],
  );

  return { surface, background };
}
