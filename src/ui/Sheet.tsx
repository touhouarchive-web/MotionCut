import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { IconButton } from './IconButton';
import type { SheetProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';
import { useBackHandler } from './useBackHandler';
import { useKeyboardHeight } from './useKeyboardHeight';

const OPEN = { duration: tokens.motion.base, easing: Easing.out(Easing.cubic) };
const CLOSE = { duration: tokens.motion.base, easing: Easing.in(Easing.cubic) };

export const Sheet = memo(function Sheet({
  visible,
  onClose,
  title,
  height = 0.42,
  headerLeft,
  headerRight,
  dim = false,
  scroll = true,
  padded = true,
  children,
  testID,
}: SheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const window = useWindowDimensions();
  const wanted = height <= 1 ? window.height * height : height;
  const panelHeight = Math.min(wanted, window.height - keyboard - insets.top - 24);

  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  // Parents often drop the content together with `visible`; keep the last one for the way out.
  const last = useRef<{ title?: string; children: ReactNode }>({ title, children });
  if (visible) last.current = { title, children };
  const shown = visible ? { title, children } : last.current;

  const offset = useSharedValue(panelHeight);
  const state = useRef({ visible, onClose });
  useEffect(() => {
    state.current = { visible, onClose };
  }, [visible, onClose]);
  const unmount = useCallback(() => {
    if (!state.current.visible) setMounted(false);
  }, []);

  useEffect(() => {
    if (!mounted) {
      offset.value = panelHeight;
    } else if (visible) {
      offset.value = withTiming(0, OPEN);
    } else {
      offset.value = withTiming(panelHeight, CLOSE, () => {
        scheduleOnRN(unmount);
      });
    }
    // The panel's height only matters for where it leaves to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mounted]);

  const requestClose = useCallback(() => {
    state.current.onClose();
    // A parent may refuse to close: slide back up then.
    setTimeout(() => {
      if (state.current.visible) offset.value = withTiming(0, OPEN);
    }, 60);
  }, [offset]);
  useBackHandler(visible, requestClose);

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .failOffsetX([-24, 24])
        .onUpdate((e) => {
          offset.value = Math.max(0, e.translationY);
        })
        .onEnd((e) => {
          if (e.translationY > panelHeight * 0.28 || e.velocityY > 900) scheduleOnRN(requestClose);
          else offset.value = withTiming(0, OPEN);
        }),
    [offset, panelHeight, requestClose],
  );

  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, offset.value / Math.max(1, panelHeight)) }));

  if (!mounted) return null;

  const padding = padded ? styles.padded : null;
  const bottomPad = { paddingBottom: (keyboard > 0 ? 0 : insets.bottom) + (padded ? tokens.space.md : 0) };
  return (
    <View pointerEvents="box-none" style={styles.host}>
      {dim ? (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }, scrimStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={requestClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>
      ) : null}
      <Animated.View
        testID={testID}
        accessibilityViewIsModal={dim}
        style={[
          styles.panel,
          {
            height: panelHeight,
            bottom: keyboard,
            backgroundColor: theme.surface2,
            borderColor: theme.line,
            borderTopLeftRadius: theme.cardRadius,
            borderTopRightRadius: theme.cardRadius,
          },
          panelStyle,
        ]}
      >
        <GestureDetector gesture={drag}>
          <View collapsable={false} style={styles.header}>
            <View style={[styles.grip, { backgroundColor: theme.textFaint }]} />
            <View style={styles.headerRow}>
              {headerLeft}
              <Txt size="lg" weight="semibold" numberOfLines={1} style={styles.title}>
                {shown.title ?? ''}
              </Txt>
              {headerRight}
              {/* Over a dimmed screen a tick would read as "confirm", but this only closes. */}
              <IconButton
                icon={dim ? 'lucide:x' : 'lucide:check'}
                accessibilityLabel={dim ? 'Close' : 'Done'}
                onPress={requestClose}
              />
            </View>
          </View>
        </GestureDetector>
        {scroll ? (
          <ScrollView
            style={styles.body}
            contentContainerStyle={[padding, bottomPad]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {shown.children}
          </ScrollView>
        ) : (
          <View style={[styles.body, padding, bottomPad]}>{shown.children}</View>
        )}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  host: { ...StyleSheet.absoluteFill, zIndex: 20 },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: { paddingTop: 6 },
  grip: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, opacity: 0.7 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: tokens.hit,
    paddingLeft: tokens.space.md,
    paddingRight: tokens.space.xs,
    gap: tokens.space.xs,
  },
  title: { flex: 1 },
  body: { flex: 1 },
  padded: { paddingHorizontal: tokens.space.md, paddingTop: tokens.space.xs },
});
