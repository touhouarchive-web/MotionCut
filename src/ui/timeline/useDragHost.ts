import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { collectSnapTargets } from '@/engine/snapping';
import { activeComp } from '@/engine/selectors';
import type { ID, Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { haptics } from '@/ui/haptics';

import type { DragHandlers, DragResult, TimelineHost } from './context';
import { rowFraction } from './layout';
import { readModel, sameModel, type TimelineModel } from './model';
import { settle } from './motion';
import type { TimelineRefs } from './refs';
import type { ClipDragInfo, RowLayout } from './types';
import type { WindowStore } from './windowStore';

/**
 * The JS side of dragging: snap targets when a drag begins, one undo step when
 * it ends, and a copy of the store's clip geometry for the UI thread.
 *
 * Clips are positioned from that copy, not from React props. So when a drag
 * ends, the committed positions and the end of the drag reach the screen in one
 * frame, for the clip that moved and for every clip that made room for it.
 */
export function useDragHost(
  refs: TimelineRefs,
  windowStore: WindowStore,
  rows: readonly RowLayout[],
  firstModel: TimelineModel,
  pause: () => void,
): TimelineHost {
  const model = useRef(firstModel);
  const rowsRef = useRef(rows);
  const dragging = useRef<{ layer: Layer; handlers: DragHandlers } | null>(null);

  const pushModel = useCallback(
    (always: boolean) => {
      const next = readModel(useProjectStore.getState(), rowsRef.current);
      if (!always && sameModel(model.current, next)) return;
      model.current = next;
      scheduleOnUI(settle, refs, next.geometry, next.magnetic);
    },
    [refs],
  );

  useEffect(() => {
    // Catches an edit made between the first render and this subscription.
    pushModel(false);
    return useProjectStore.subscribe((state, prev) => {
      if (state.project === prev.project && state.activeCompId === prev.activeCompId) return;
      if (!dragging.current) pushModel(false);
    });
  }, [pushModel]);

  useLayoutEffect(() => {
    rowsRef.current = rows;
    refs.rows.value = rows;
    if (!dragging.current) pushModel(false);
  }, [refs, rows, pushModel]);

  const dragBegan = useCallback(
    (layer: Layer, handlers: DragHandlers, info: ClipDragInfo) => {
      dragging.current = { layer, handlers };
      windowStore.set({ pinnedLayer: layer.id, pinnedRow: info.sourceRowIndex });
      pause();
      const comp = activeComp(useProjectStore.getState());
      if (comp && useEditorStore.getState().snapping) {
        refs.targets.value = collectSnapTargets(comp, { exclude: [layer.id] });
      }
      handlers.onDragStart?.(info);
    },
    [refs, pause, windowStore],
  );

  const dragEnded = useCallback(
    (layerId: ID, result: DragResult | null) => {
      const current = dragging.current;
      if (current && result) {
        commit(current.layer, current.handlers, result, rowsRef.current);
        useEditorStore.getState().select(layerId);
      }
      // A timeout runs after React has rendered the edit, so strips and bars change together.
      setTimeout(() => {
        dragging.current = null;
        windowStore.set({ pinnedLayer: null, pinnedRow: -1 });
        pushModel(true);
        current?.handlers.onDragEnd?.(layerId);
      }, 0);
    },
    [pushModel, windowStore],
  );

  const reportMove = useCallback((info: ClipDragInfo) => {
    dragging.current?.handlers.onDragMove?.(info);
  }, []);

  const { mode, layerId, start, duration, targetRow, sourceRow, insertIndex, snapTime } = refs.drag;
  const { fingerY, scrollY, acceptedRow } = refs;
  useAnimatedReaction(
    () => {
      if (mode.value !== 'move') return null;
      const fraction = rowFraction(rows, targetRow.value, fingerY.value + scrollY.value);
      return `${start.value}|${targetRow.value}|${insertIndex.value}|${fraction < 0.5 ? 'above' : 'below'}`;
    },
    (key, previous) => {
      const id = layerId.value;
      if (key === null || previous === null || key === previous || id === null) return;
      scheduleOnRN(reportMove, {
        layerId: id,
        start: start.value,
        duration: duration.value,
        sourceRowIndex: sourceRow.value,
        rowIndex: targetRow.value,
        rowFraction: rowFraction(rows, targetRow.value, fingerY.value + scrollY.value),
        acceptedRowIndex: acceptedRow.value,
        insertIndex: insertIndex.value,
      });
    },
  );
  useAnimatedReaction(
    () => snapTime.value,
    (now, previous) => {
      if (previous !== null && now >= 0 && now !== previous) scheduleOnRN(haptics.tick);
    },
  );
  useAnimatedReaction(
    () => insertIndex.value,
    (now, previous) => {
      if (previous !== null && previous >= 0 && now >= 0 && now !== previous) scheduleOnRN(haptics.tick);
    },
  );

  return useMemo(
    () => ({ refs, window: windowStore, dragBegan, dragEnded }),
    [refs, windowStore, dragBegan, dragEnded],
  );
}

function commit(layer: Layer, handlers: DragHandlers, result: DragResult, rows: readonly RowLayout[]): void {
  const { info, mode, time } = result;
  const before = mode === 'trimEnd' ? layer.start + layer.duration : layer.start;
  const sameTime = Math.abs(time - before) < 1e-4;
  if (sameTime && (mode !== 'move' || info.rowIndex === info.sourceRowIndex)) return;
  const store = useProjectStore.getState();
  store.beginGesture();
  try {
    if (mode === 'trimStart') store.trimLayer(layer.id, 'start', time);
    else if (mode === 'trimEnd') store.trimLayer(layer.id, 'end', time);
    else if (handlers.onDrop?.(info) !== true && !(sameTime && info.acceptedRowIndex === info.sourceRowIndex)) {
      store.moveLayer(layer.id, info.start, rows[info.acceptedRowIndex]?.trackId);
    }
  } finally {
    store.endGesture();
  }
}
