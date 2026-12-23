import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { usePlayback } from '@/media/PlaybackProvider';
import { Slider, tokens } from '@/ui';
import { Timecode } from '@/ui/timeline';

/** In full screen the timeline is gone, so the time gets a slider. */
export function Scrubber() {
  const { time, duration, isScrubbing, seek, pause, getTime } = usePlayback();
  const [first] = useState(getTime);
  return (
    <View style={styles.root}>
      <Timecode size={11} />
      <View style={styles.slider}>
        <Slider
          value={first}
          liveValue={time}
          min={0}
          max={Math.max(0.01, duration)}
          haptics={false}
          onBegin={pause}
          onChangeUI={(value) => {
            'worklet';
            isScrubbing.value = true;
            time.value = value;
          }}
          onChange={ignore}
          onEnd={(value) => {
            isScrubbing.value = false;
            seek(value);
          }}
          accessibilityLabel="Position in the project"
        />
      </View>
      <Timecode size={11} value={duration} />
    </View>
  );
}

const ignore = () => undefined;

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md, paddingHorizontal: tokens.space.lg },
  slider: { flex: 1 },
});
