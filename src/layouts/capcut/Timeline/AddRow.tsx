import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { usePlayback } from '@/media/PlaybackProvider';
import { capcutTheme as theme, Icon, Txt } from '@/ui';
import { BeforeStart, TimelineRow, useTimeline } from '@/ui/timeline';

import { addAudioFile, addText } from '../Dock/addContent';
import { look } from '../look';
import { ADD_HEIGHT, BEFORE_START } from './lanes';

const COPY = {
  audio: { label: 'Add audio', icon: 'lucide:music-2' },
  text: { label: 'Add text', icon: 'lucide:type' },
} as const;
const CAPTION_WIDTH = 120;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** An empty lane that offers what belongs there. It is as long as the project, and its caption stays on screen. */
export const AddRow = memo(function AddRow({
  rowId, family, duration,
}: {
  rowId: string;
  family: 'audio' | 'text';
  duration: number;
}) {
  const playback = usePlayback();
  const { time } = playback;
  const { pps, viewportWidth } = useTimeline();
  const copy = COPY[family];

  const bar = useAnimatedStyle(() => ({ width: Math.max(viewportWidth / 2, duration * pps.value) }));
  const caption = useAnimatedStyle(() => {
    const width = Math.max(viewportWidth / 2, duration * pps.value);
    const hidden = time.value * pps.value - viewportWidth / 2;
    return { transform: [{ translateX: Math.min(Math.max(0, hidden), width - CAPTION_WIDTH) }] };
  });

  const press = () => {
    if (family === 'audio') void addAudioFile(playback);
    else addText(playback, 'plain');
  };

  return (
    <TimelineRow id={rowId}>
      <BeforeStart gap={BEFORE_START}>
        <View style={styles.square}>
          <Icon name={copy.icon} size={15} color={theme.textFaint} />
        </View>
      </BeforeStart>
      <AnimatedPressable
        testID={rowId}
        accessibilityRole="button"
        accessibilityLabel={copy.label}
        // The row is 28 dp high; half of the gaps around it belong to it as well.
        hitSlop={{ top: 6, bottom: 4 }}
        onPress={press}
        style={[styles.bar, bar]}
      >
        <Animated.View style={[styles.caption, caption]}>
          <Icon name="lucide:plus" size={14} color={theme.textDim} />
          <Txt size="sm" color={theme.textDim} numberOfLines={1}>
            {copy.label}
          </Txt>
        </Animated.View>
      </AnimatedPressable>
    </TimelineRow>
  );
});

const styles = StyleSheet.create({
  square: {
    width: ADD_HEIGHT,
    height: ADD_HEIGHT,
    borderRadius: 3,
    backgroundColor: look.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: ADD_HEIGHT,
    borderRadius: 3,
    backgroundColor: look.panel,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  caption: { width: CAPTION_WIDTH, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 10 },
});
