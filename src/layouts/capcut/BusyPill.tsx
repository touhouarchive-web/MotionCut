import { ActivityIndicator, StyleSheet } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { capcutTheme as theme, Txt } from '@/ui';

import { useCapCutUi } from './state/capcutUi';

/** Over the foot of the preview, clear of toasts. Names the job that keeps the buttons waiting: importing, grabbing a frame, finding beats. */
export function BusyPill({ top }: { top: number }) {
  const busy = useCapCutUi((s) => s.busy);
  if (!busy) return null;
  return (
    <Animated.View
      entering={FadeIn.delay(150).duration(150)}
      exiting={FadeOut.duration(120)}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.root, { top }]}
    >
      <ActivityIndicator size="small" color={theme.accent} />
      <Txt size="md" weight="medium">
        {busy}
      </Txt>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: theme.raised,
    elevation: 16,
  },
});
