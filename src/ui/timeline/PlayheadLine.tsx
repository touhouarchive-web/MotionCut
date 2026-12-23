import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/ui/theme';

import { useTimeline } from './context';
import { useLook } from './looks';
import { Timecode } from './Timecode';
import type { PlayheadLineProps, TimeChipProps } from './types';

/** Always in the middle of the timeline: the content moves, this doesn't. */
export const PlayheadLine = memo(function PlayheadLine({ color, width, knob = false, belowRuler }: PlayheadLineProps) {
  const theme = useTheme();
  const look = useLook();
  const { stickyHeaderHeight } = useTimeline();
  const tint = color ?? theme.playhead;
  const thick = width ?? look.playheadWidth;
  return (
    <View
      style={[styles.centre, (belowRuler ?? look.playheadBelowRuler) && { top: stickyHeaderHeight, bottom: 4 }]}
      pointerEvents="none"
    >
      {knob ? <View style={[styles.knob, { backgroundColor: tint }]} /> : null}
      <View style={[styles.line, { width: thick, borderRadius: thick / 2, backgroundColor: tint }]} />
    </View>
  );
});

export const TimeChip = memo(function TimeChip({ top = 18, color, background = '#272C3F', size = 14 }: TimeChipProps) {
  return (
    <View style={[styles.chipRow, { top }]} pointerEvents="none">
      <View style={[styles.chip, { backgroundColor: background }]}>
        <Timecode size={size} color={color} align="center" />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  centre: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  line: { flex: 1 },
  knob: { width: 10, height: 6, borderRadius: 3, marginBottom: -2 },
  chipRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  chip: { height: 18, minWidth: 70, borderRadius: 3, borderTopLeftRadius: 7, paddingHorizontal: 5, justifyContent: 'center' },
});
