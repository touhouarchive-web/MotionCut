import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../Icon';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { useOverlayStore } from './overlayStore';

const ICONS = { info: null, success: 'lucide:circle-check', error: 'lucide:circle-alert' } as const;

export function ToastHost() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const entry = useOverlayStore((s) => s.toast);
  const bottom = useOverlayStore((s) => s.toastBottom);

  useEffect(() => {
    if (!entry) return;
    AccessibilityInfo.announceForAccessibility(entry.message);
    const hide = () => {
      if (useOverlayStore.getState().toast?.id === entry.id) useOverlayStore.setState({ toast: null });
    };
    const timer = setTimeout(hide, entry.duration ?? (entry.action ? 5000 : 2600));
    return () => clearTimeout(timer);
  }, [entry]);

  if (!entry) return null;
  const kind = entry.kind ?? 'info';
  const icon = ICONS[kind];
  return (
    <View pointerEvents="box-none" style={[styles.host, { paddingBottom: bottom ?? insets.bottom + 96 }]}>
      <Animated.View
        key={entry.id}
        entering={FadeInDown.duration(tokens.motion.base)}
        exiting={FadeOutDown.duration(tokens.motion.fast)}
        pointerEvents={entry.action ? 'auto' : 'none'}
        style={[styles.toast, { backgroundColor: theme.raised, borderRadius: theme.radius + 4, borderColor: theme.line }]}
      >
        {icon ? <Icon name={icon} size={18} color={kind === 'error' ? theme.danger : theme.success} /> : null}
        <Txt style={styles.message} numberOfLines={3}>
          {entry.message}
        </Txt>
        {entry.action ? (
          <Pressable
            onPress={() => {
              useOverlayStore.setState({ toast: null });
              entry.action?.onPress();
            }}
            hitSlop={10}
            accessibilityRole="button"
            style={styles.action}
          >
            <Txt weight="semibold" color={theme.accent}>
              {entry.action.label}
            </Txt>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFill,
    zIndex: 50,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: tokens.space.lg,
  },
  toast: {
    maxWidth: 440,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  message: { flexShrink: 1 },
  action: { paddingLeft: tokens.space.sm, minHeight: 28, justifyContent: 'center' },
});
