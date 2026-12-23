import { StyleSheet, View } from 'react-native';

import { Button } from '../Button';
import { Icon } from '../Icon';
import type { SegmentEasing, SegmentGap } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';

const TEXT: Record<SegmentGap, { title: string; body: string; short: string }> = {
  noKeyframes: {
    title: 'No keyframes yet',
    body: 'Tap the diamond next to a value to add a keyframe. Move the playhead, then change the value: the curve shapes the move between the two.',
    short: 'Add a keyframe, move the playhead, then change the value.',
  },
  oneKeyframe: {
    title: 'One more keyframe needed',
    body: 'Move the playhead to another moment and change the value. The curve shapes the move between the two keyframes.',
    short: 'Move the playhead, then change the value.',
  },
  before: {
    title: 'Nothing moves here',
    body: 'The playhead is before the first keyframe.',
    short: 'The playhead is before the first keyframe.',
  },
  after: {
    title: 'Nothing moves here',
    body: 'The playhead is after the last keyframe.',
    short: 'The playhead is after the last keyframe.',
  },
};

/** Says what to do when there is no segment at the playhead. */
export function NoSegment({ segment, compact = false }: { segment: SegmentEasing; compact?: boolean }) {
  const theme = useTheme();
  const { gap, goTo, count } = segment;
  if (!gap) return null;
  const { title, body, short } = TEXT[gap];
  const jump = gap === 'before' || gap === 'after';
  return (
    <View style={compact ? styles.compact : styles.root}>
      {compact ? null : <Icon name="lucide:spline" size={28} color={theme.textDim} />}
      <Txt size={compact ? 'md' : 'lg'} weight="semibold" align="center">
        {title}
      </Txt>
      <Txt size={compact ? 'sm' : 'md'} color={compact ? 'rgba(255, 255, 255, 0.75)' : theme.textDim} align="center" style={compact ? null : styles.body}>
        {compact ? short : body}
      </Txt>
      {jump && count > 0 ? (
        <Button
          size="sm"
          label={gap === 'before' ? 'Go to the first move' : 'Go to the last move'}
          onPress={() => goTo(gap === 'before' ? 0 : count - 1)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', gap: tokens.space.sm, paddingVertical: tokens.space.xl, paddingHorizontal: tokens.space.lg },
  compact: { alignItems: 'center', gap: 6, padding: tokens.space.md },
  body: { lineHeight: 19 },
});
