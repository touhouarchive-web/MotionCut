import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import {
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { ID } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics } from '@/ui';
import { useTimeline } from '@/ui/timeline';
import { autoScrollSpeed } from '@/ui/timeline/layout';
import { isInitialRun } from '@/ui/timeline/refs';
import { raised } from '@/ui/timeline/TimelineRow';

import { dropRow } from '../common/actions';
import { getStackIds } from '../common/project';
import { ROW_HEIGHT } from '../screen';
import { nearestSlot, rowTop, rowTops } from './stackModel';

const GLIDE = { duration: 160 };

export type Reorder = {
  /** Content-space top of every row, with room made for the row being dragged. UI thread. */
  tops: SharedValue<Record<ID, number>>;
  /** Layer ids, front first. */
  order: SharedValue<ID[]>;
  dragId: SharedValue<ID | null>;
  dragTop: SharedValue<number>;
  /** Index among the other rows where the dragged row would land. */
  slot: SharedValue<number>;
  startTop: SharedValue<number>;
  startScroll: SharedValue<number>;
  /** Finger travel, px. */
  travel: SharedValue<number>;
  /** React copy of `dragId`: that row stays mounted while the list scrolls under it. */
  draggedId: ID | null;
  /** From the lift until the drop is done: the tap that some systems send at the end of a drag doesn't count. */
  isDragging: () => boolean;
  began: (id: ID) => void;
  ended: () => void;
  commit: (id: ID, slot: number) => void;
};

export const ReorderContext = createContext<Reorder | null>(null);

function useReorder(): Reorder {
  const value = useContext(ReorderContext);
  if (!value) throw new Error('Stack rows must be inside <ReorderContext.Provider>');
  return value;
}

/**
 * State for dragging rows by their pill. Rows are placed on the UI thread
 * from `tops`, so nothing re-renders while they move apart, and the committed
 * order appears exactly where the drag left it.
 */
export function useReorderState(next: ID[]): Reorder {
  const { pause } = usePlayback();
  const order = useSharedValue(next);
  const dragId = useSharedValue<ID | null>(null);
  const dragTop = useSharedValue(0);
  const slot = useSharedValue(-1);
  const startTop = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const travel = useSharedValue(0);
  const [draggedId, setDraggedId] = useState<ID | null>(null);
  const dragging = useRef(false);
  const isDragging = useCallback(() => dragging.current, []);

  const key = next.join();
  useLayoutEffect(() => {
    order.value = next;
    // `key` stands for the contents of `next`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, order]);

  const tops = useDerivedValue(() => rowTops(order.value, dragId.value, slot.value));

  const began = useCallback(
    (id: ID) => {
      pause();
      dragging.current = true;
      setDraggedId(id);
      haptics.impact();
    },
    [pause],
  );
  const ended = useCallback(() => {
    dragging.current = false;
    setDraggedId(null);
  }, []);

  const commit = useCallback(
    (id: ID, at: number) => {
      dropRow(id, at);
      const committed = getStackIds();
      scheduleOnUI(() => {
        'worklet';
        // The committed order and the end of the drag reach the screen in the same frame.
        order.value = committed;
        dragId.value = null;
        slot.value = -1;
      });
      ended();
    },
    [dragId, ended, order, slot],
  );

  return useMemo(
    () => ({ tops, order, dragId, dragTop, slot, startTop, startScroll, travel, draggedId, isDragging, began, ended, commit }),
    [began, commit, dragId, dragTop, draggedId, ended, isDragging, order, slot, startScroll, startTop, tops, travel],
  );
}

/** Keeps the list moving while a dragged row rests near its top or bottom edge. Goes inside the surface. */
export function ReorderAutoScroll({ contentHeight }: { contentHeight: number }) {
  const { scrollY, viewportHeight } = useTimeline();
  const { dragId, dragTop, slot, order, startTop, startScroll, travel, draggedId } = useReorder();
  const maxScroll = Math.max(0, contentHeight - viewportHeight);
  const ticker = useFrameCallback((frame) => {
    const id = dragId.value;
    if (id === null) return;
    const speed = autoScrollSpeed(dragTop.value - scrollY.value + ROW_HEIGHT / 2, viewportHeight);
    if (speed === 0) return;
    const dt = Math.min(48, frame.timeSincePreviousFrame ?? 16);
    const y = Math.min(maxScroll, Math.max(0, scrollY.value + (speed * dt) / 1000));
    if (y === scrollY.value) return;
    scrollY.value = y;
    dragTop.value = startTop.value + travel.value + y - startScroll.value;
    const at = nearestSlot(order.value.length, dragTop.value);
    if (at !== slot.value) {
      slot.value = at;
      scheduleOnRN(haptics.tick);
    }
  }, false);
  const active = draggedId !== null;
  useEffect(() => {
    ticker.setActive(active);
  }, [active, ticker]);
  return null;
}

/** Which rows are worth mounting: those near the viewport, plus the one being dragged. */
export function useDraggedRow(): ID | null {
  return useReorder().draggedId;
}

export const useIsDragging = () => useReorder().isDragging;

/** Places a row (or its pill) and lifts it while it is dragged. `top` is where it rests. */
export function useStackRowStyle(id: ID, top: number) {
  const { tops, dragId, dragTop } = useReorder();
  return useAnimatedStyle(() => {
    if (isInitialRun()) return { ...raised(false), opacity: 1, transform: [{ translateY: top }] };
    const lifted = dragId.value === id;
    return {
      ...raised(lifted),
      opacity: withTiming(lifted ? 0.92 : 1, GLIDE),
      transform: [{ translateY: lifted ? dragTop.value : withTiming(tops.value[id] ?? top, GLIDE) }],
    };
  });
}

/** Long press on a row's pill, then drag. Until then a finger on it scrolls the list as usual. */
export function usePillGesture(id: ID, locked: boolean) {
  const { scrollY } = useTimeline();
  const { order, dragId, dragTop, slot, startTop, startScroll, travel, began, ended, commit } = useReorder();
  return useMemo(
    () =>
      Gesture.Pan()
        .enabled(!locked)
        .activateAfterLongPress(300)
        .onStart(() => {
          if (dragId.value !== null) return;
          const from = order.value.indexOf(id);
          if (from < 0) return;
          const top = rowTop(from);
          startTop.value = top;
          startScroll.value = scrollY.value;
          travel.value = 0;
          dragTop.value = top;
          slot.value = from;
          dragId.value = id;
          scheduleOnRN(began, id);
        })
        .onUpdate((e) => {
          if (dragId.value !== id) return;
          travel.value = e.translationY;
          dragTop.value = startTop.value + e.translationY + scrollY.value - startScroll.value;
          const at = nearestSlot(order.value.length, dragTop.value);
          if (at !== slot.value) {
            slot.value = at;
            scheduleOnRN(haptics.tick);
          }
        })
        .onFinalize((_, success) => {
          if (dragId.value !== id) return;
          const at = success ? slot.value : order.value.indexOf(id);
          slot.value = at;
          dragTop.value = withTiming(rowTop(at), { duration: 130 }, () => {
            if (success) {
              scheduleOnRN(commit, id, at);
            } else {
              dragId.value = null;
              scheduleOnRN(ended);
            }
          });
        }),
    [began, commit, dragId, dragTop, ended, id, locked, order, scrollY, slot, startScroll, startTop, travel],
  );
}
