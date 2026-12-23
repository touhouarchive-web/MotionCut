import { memo, useMemo } from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { RowContext, useHost, useTimeline } from './context';
import type { TimelineRowProps } from './types';
import { useRowMounted } from './windowStore';

const ANDROID = Platform.OS === 'android';

/**
 * Draws a view above its siblings while `on` is true. On Android elevation
 * orders drawing without moving the view in the hierarchy, which would disturb
 * the gesture that is running on it.
 */
export function raised(on: boolean, resting = 0): { elevation: number } | { zIndex: number } {
  'worklet';
  return ANDROID ? { elevation: on ? 8 : 0 } : { zIndex: on ? 8 : resting };
}

/** Keeps a row with a lifted clip above the other rows. For skins that position their rows themselves. */
export function useLiftedRowStyle(rowIndex: number) {
  const { refs } = useHost();
  const sourceRow: SharedValue<number> = refs.drag.sourceRow;
  return useAnimatedStyle(() => raised(sourceRow.value === rowIndex));
}

/** One lane. Placed by its entry in the surface's `rows`; its clips are only mounted near the viewport. */
export const TimelineRow = memo(function TimelineRow({ id, children, style }: TimelineRowProps) {
  const { rows, contentDuration, ppsState } = useTimeline();
  const { window } = useHost();
  const row = rows.find((r) => r.id === id);
  const index = row?.index ?? -1;
  const top = row?.top ?? 0;
  const height = row?.height ?? 0;
  const magnetic = row?.magnetic ?? false;
  const mounted = useRowMounted(window, index);
  const lifted = useLiftedRowStyle(index);
  const context = useMemo(() => ({ index, top, magnetic }), [index, top, magnetic]);
  if (!row || !mounted) return null;
  return (
    <Animated.View
      style={[styles.row, { top, height, width: Math.max(1, contentDuration * ppsState) }, style, lifted]}
      pointerEvents="box-none"
    >
      <RowContext.Provider value={context}>{children}</RowContext.Provider>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0 },
});
