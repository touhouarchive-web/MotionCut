import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const quiet = (p: Promise<void>) => {
  p.catch(() => {});
};

/** JS thread. From a worklet: scheduleOnRN(haptics.tick). */
export const haptics = {
  /** Slider detents, snapping, picking a value. */
  tick: () => {
    if (Platform.OS === 'android') quiet(Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick));
    else if (Platform.OS === 'ios') quiet(Haptics.selectionAsync());
  },
  /** Long-press pick-ups and toggled keyframes. */
  impact: () => {
    if (Platform.OS !== 'web') quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  },
  success: () => {
    if (Platform.OS !== 'web') quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  },
  warning: () => {
    if (Platform.OS !== 'web') quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
  },
};
