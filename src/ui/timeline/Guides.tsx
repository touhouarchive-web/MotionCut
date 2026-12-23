import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useTheme } from '@/ui/theme';

import { useHost, useTimeline } from './context';
import { MAGNETIC_GAP } from './layout';

/** Vertical line at the time a dragged edge snapped to. */
export const SnapLine = memo(function SnapLine() {
  const theme = useTheme();
  const { viewportWidth } = useTimeline();
  const { refs } = useHost();
  const { time, pps, overscroll } = refs;
  const { snapTime } = refs.drag;
  const style = useAnimatedStyle(() => ({
    opacity: snapTime.value >= 0 ? 1 : 0,
    transform: [
      { translateX: viewportWidth / 2 + (snapTime.value - time.value) * pps.value - overscroll.value - 1 },
    ],
  }));
  return <Animated.View style={[styles.snap, { backgroundColor: theme.accent }, style]} />;
});

/** The hole in the magnetic row that a lifted clip would drop into. */
export const InsertMarker = memo(function InsertMarker() {
  const theme = useTheme();
  const { refs } = useHost();
  const { pps, anchor, magnetic, rows } = refs;
  const { mode, insertIndex, start } = refs.drag;
  const style = useAnimatedStyle(() => {
    const track = magnetic.value;
    const row = track ? rows.value[track.row] : undefined;
    const shown = mode.value === 'move' && insertIndex.value >= 0 && row !== undefined;
    return {
      opacity: shown ? 1 : 0,
      top: row ? row.top : 0,
      height: row ? row.height : 0,
      transform: [{ translateX: anchor.value + start.value * pps.value }],
    };
  });
  return (
    <Animated.View style={[styles.hole, style]} pointerEvents="none">
      <View style={[styles.holeBar, { backgroundColor: theme.accent }]} />
      <View style={[styles.holeFill, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  snap: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2 },
  hole: { position: 'absolute', left: 0, width: MAGNETIC_GAP },
  holeBar: { position: 'absolute', left: MAGNETIC_GAP / 2 - 1.5, top: -6, bottom: -6, width: 3, borderRadius: 1.5 },
  holeFill: {
    position: 'absolute',
    left: 3,
    right: 3,
    top: 0,
    bottom: 0,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
