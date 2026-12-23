import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { useBackHandler } from '../useBackHandler';
import { useKeyboardHeight } from '../useKeyboardHeight';

type Props = {
  onDismiss: () => void;
  /** 'bottom' for menus, 'center' for questions and prompts. */
  placement: 'center' | 'bottom';
  label: string;
  children: ReactNode;
};

/** Scrim + card. Stays above the keyboard; back and an outside tap dismiss it. */
export function DialogFrame({ onDismiss, placement, label, children }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  useBackHandler(true, onDismiss);
  const bottom = placement === 'bottom';

  return (
    <View style={styles.root} accessibilityViewIsModal>
      <Animated.View
        entering={FadeIn.duration(tokens.motion.fast)}
        exiting={FadeOut.duration(tokens.motion.fast)}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
      </Animated.View>
      <View
        pointerEvents="box-none"
        style={[
          StyleSheet.absoluteFill,
          bottom ? styles.bottom : styles.center,
          { paddingTop: insets.top + 12, paddingBottom: (keyboard > 0 ? keyboard : insets.bottom) + 12 },
        ]}
      >
        <Animated.View
          entering={bottom ? SlideInDown.duration(tokens.motion.base) : ZoomIn.duration(tokens.motion.fast)}
          exiting={bottom ? SlideOutDown.duration(tokens.motion.base) : FadeOut.duration(tokens.motion.fast)}
          accessibilityLabel={label}
          style={[
            styles.card,
            { backgroundColor: theme.surface2, borderColor: theme.line, borderRadius: theme.cardRadius },
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Above sheets (20): a prompt can be opened from one.
  root: { ...StyleSheet.absoluteFill, zIndex: 40 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: tokens.space.xl },
  bottom: { alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: tokens.space.md },
  card: {
    width: '100%',
    maxWidth: 420,
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
