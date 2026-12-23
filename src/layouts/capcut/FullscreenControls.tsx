import { useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { capcutTheme as theme, IconButton } from '@/ui';
import { Timecode } from '@/ui/timeline';

const HIDE_AFTER = 2600;
const KNOB = 14;

const leave = () => {
  if (useEditorStore.getState().fullscreen) useEditorStore.getState().toggle('fullscreen');
};

/** Minimal transport over the full-screen picture. A tap shows or hides it; it leaves by itself while playing. */
export function FullscreenControls() {
  const insets = useSafeAreaInsets();
  const playback = usePlayback();
  const { playing } = playback;
  const [shown, setShown] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const hideSoon = useCallback(() => {
    stopTimer();
    timer.current = setTimeout(() => setShown(false), HIDE_AFTER);
  }, [stopTimer]);
  useEffect(() => {
    if (playing && shown) hideSoon();
    else stopTimer();
    return stopTimer;
  }, [playing, shown, hideSoon, stopTimer]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable
        style={styles.catcher}
        onPress={() => setShown((s) => !s)}
        accessibilityRole="button"
        accessibilityLabel={shown ? 'Hide controls' : 'Show controls'}
      />
      {shown ? (
        <Animated.View
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(140)}
          style={[styles.bar, { paddingBottom: insets.bottom + 10 }]}
        >
          <SeekBar onBegin={stopTimer} onEnd={() => playing && hideSoon()} />
          <View style={styles.row}>
            <View style={styles.side}>
              <Timecode size={12} color="#FFFFFF" format="seconds" total={playback.duration} />
            </View>
            <IconButton
              icon={playing ? 'lucide:pause' : 'lucide:play'}
              size={28}
              onPress={playback.toggle}
              accessibilityLabel={playing ? 'Pause' : 'Play'}
              testID="fullscreen-play"
            />
            <View style={[styles.side, styles.right]}>
              <IconButton icon="lucide:minimize" size={22} onPress={leave} accessibilityLabel="Leave full screen" testID="fullscreen-exit" />
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Moves with the playhead on the UI thread; dragging it scrubs. */
function SeekBar({ onBegin, onEnd }: { onBegin: () => void; onEnd: () => void }) {
  const { time, duration, isScrubbing, pause, seek, stepFrames } = usePlayback();
  const width = useSharedValue(1);
  const finish = useCallback(
    (at: number) => {
      seek(at);
      onEnd();
    },
    [seek, onEnd],
  );
  const pan = Gesture.Pan()
    .minDistance(0)
    .hitSlop({ top: 8, bottom: 8 })
    .onBegin((e) => {
      scheduleOnRN(pause);
      scheduleOnRN(onBegin);
      isScrubbing.value = true;
      time.value = Math.min(1, Math.max(0, e.x / width.value)) * duration;
    })
    .onUpdate((e) => {
      time.value = Math.min(1, Math.max(0, e.x / width.value)) * duration;
    })
    .onFinalize(() => {
      isScrubbing.value = false;
      scheduleOnRN(finish, time.value);
    });
  const fill = useAnimatedStyle(() => ({ width: width.value * (duration > 0 ? Math.min(1, time.value / duration) : 0) }));
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: width.value * (duration > 0 ? Math.min(1, time.value / duration) : 0) - KNOB / 2 }],
  }));
  return (
    <GestureDetector gesture={pan}>
      <View
        style={styles.seek}
        onLayout={(e: LayoutChangeEvent) => {
          width.value = Math.max(1, e.nativeEvent.layout.width);
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Playback position"
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => stepFrames(e.nativeEvent.actionName === 'increment' ? 30 : -30)}
      >
        <View style={styles.track} />
        <Animated.View style={[styles.fill, fill]} />
        <Animated.View style={[styles.knob, knob]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // Not fully transparent: on Android touches would pass through to the canvas underneath.
  catcher: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.01)' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 18, paddingTop: 6, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  row: { flexDirection: 'row', alignItems: 'center' },
  side: { flex: 1 },
  right: { alignItems: 'flex-end' },
  seek: { height: 32, justifyContent: 'center' },
  track: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.3)' },
  fill: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: theme.accent },
  knob: { position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: '#FFFFFF' },
});
