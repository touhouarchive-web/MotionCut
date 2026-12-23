import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { formatDuration } from '@/ui/format';
import { useTheme } from '@/ui/theme';
import { tokens } from '@/ui/tokens';

import { timecode } from './layout';
import { LiveText } from './LiveText';
import type { TimecodeProps, TimeLabelProps } from './types';

/** Digits and colons of the system font, tabular, in em. */
const EM_PER_CHAR = 0.6;

/** The playhead's time. Runs on the UI thread, so it can sit in any component. Works outside the timeline too. */
export const Timecode = memo(function Timecode({
  color,
  size = tokens.font.md,
  format = 'frames',
  value,
  total,
  align = 'left',
  style,
}: TimecodeProps) {
  const theme = useTheme();
  const { time, duration } = usePlayback();
  const fps = useProjectStore((s) => s.project?.fps ?? 30);
  const frames = format === 'frames';
  const text = useDerivedValue(() => timecode(value ?? time.value, fps, frames));
  const longest = timecode(Math.max(value ?? 0, total ?? 0, duration), fps, frames).length;
  // Same box for the input and the plain text, or their baselines differ.
  const line = Math.ceil(size * 1.4);
  const look = [{ color: color ?? theme.text, fontSize: size, height: line, lineHeight: line }, styles.digits, style];
  return (
    <View
      style={[styles.line, align === 'center' && styles.centre, align === 'right' && styles.right]}
      accessible
      accessibilityLabel={value === undefined ? 'Playhead time' : `Time ${timecode(value, fps, frames)}`}
      pointerEvents="none"
    >
      {value === undefined ? (
        <LiveText
          text={text}
          initial={timecode(0, fps, frames)}
          style={[look, { width: Math.ceil(longest * EM_PER_CHAR * size) + 2, textAlign: total === undefined ? align : 'right' }]}
        />
      ) : (
        <Text style={look} allowFontScaling={false} numberOfLines={1}>
          {timecode(value, fps, frames)}
        </Text>
      )}
      {total === undefined ? null : (
        <Text
          style={[look, { color: theme.textDim, marginLeft: size * 0.3 }]}
          allowFontScaling={false}
          numberOfLines={1}
        >
          {`/ ${timecode(total, fps, frames)}`}
        </Text>
      )}
    </View>
  );
});

/** A length of time as people say it: "3.2s", "1:05". */
export const TimeLabel = memo(function TimeLabel({ seconds, color, size = tokens.font.xs, style }: TimeLabelProps) {
  const theme = useTheme();
  return (
    <Text
      style={[{ color: color ?? theme.textDim, fontSize: size }, styles.digits, style]}
      allowFontScaling={false}
      numberOfLines={1}
    >
      {formatDuration(seconds)}
    </Text>
  );
});

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center' },
  centre: { justifyContent: 'center' },
  right: { justifyContent: 'flex-end' },
  digits: { fontVariant: ['tabular-nums'], includeFontPadding: false, textAlignVertical: 'center' },
});
