import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeOutDown, SlideInRight, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from './Icon';
import { IconButton } from './IconButton';
import type { FloatingCardProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';
import { useKeyboardHeight } from './useKeyboardHeight';

export const FloatingCard = memo(function FloatingCard({
  visible,
  onClose,
  title,
  icon,
  width,
  maxHeight = 300,
  bottom = 12,
  right = 12,
  headerRight,
  toolbar,
  scroll = true,
  collapsed: controlled,
  onCollapsedChange,
  children,
  testID,
}: FloatingCardProps) {
  const theme = useTheme();
  const keyboard = useKeyboardHeight();
  const window = useWindowDimensions();
  const [own, setOwn] = useState(false);
  const collapsed = controlled ?? own;
  const setCollapsed = useCallback(
    (next: boolean) => {
      setOwn(next);
      onCollapsedChange?.(next);
    },
    [onCollapsedChange],
  );

  const open = useSharedValue(collapsed ? 0 : 1);
  useEffect(() => {
    open.value = withTiming(collapsed ? 0 : 1, { duration: tokens.motion.base });
  }, [collapsed, open]);
  const bodyStyle = useAnimatedStyle(() => ({ maxHeight: open.value * maxHeight, opacity: open.value }));

  const grip = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .onUpdate((e) => {
          const from = collapsed ? 0 : 1;
          open.value = Math.min(1, Math.max(0, from - e.translationY / Math.max(1, maxHeight)));
        })
        .onEnd((e) => {
          const next = Math.abs(e.velocityY) > 500 ? e.velocityY > 0 : open.value < 0.5;
          open.value = withTiming(next ? 0 : 1, { duration: tokens.motion.base });
          if (next !== collapsed) scheduleOnRN(setCollapsed, next);
        }),
    [collapsed, maxHeight, open, setCollapsed],
  );

  if (!visible) return null;
  return (
    <Animated.View
      testID={testID}
      entering={SlideInRight.duration(tokens.motion.base)}
      exiting={FadeOutDown.duration(tokens.motion.fast)}
      style={[
        styles.card,
        {
          right,
          bottom: Math.max(bottom, keyboard > 0 ? keyboard + 8 : 0),
          width: width ?? Math.min(340, window.width - 24),
          backgroundColor: theme.surface2,
          borderColor: theme.line,
          borderRadius: theme.cardRadius,
        },
      ]}
    >
      <GestureDetector gesture={grip}>
        <View collapsable={false} style={styles.header}>
          <View style={[styles.grip, { backgroundColor: theme.textFaint }]} />
          <View style={styles.headerRow}>
            {icon ? <Icon name={icon} size={18} color={theme.accent} /> : null}
            <Txt size="lg" weight="semibold" numberOfLines={1} style={styles.title}>
              {title ?? ''}
            </Txt>
            {headerRight}
            <IconButton
              icon={collapsed ? 'lucide:chevron-up' : 'lucide:chevron-down'}
              accessibilityLabel={collapsed ? 'Expand' : 'Collapse'}
              onPress={() => setCollapsed(!collapsed)}
            />
            {onClose ? <IconButton icon="lucide:x" size={20} accessibilityLabel="Close" onPress={onClose} /> : null}
          </View>
        </View>
      </GestureDetector>
      <Animated.View
        style={[styles.clip, bodyStyle]}
        pointerEvents={collapsed ? 'none' : 'auto'}
        accessibilityElementsHidden={collapsed}
        importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
      >
        {toolbar}
        {scroll ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={styles.body}>{children}</View>
        )}
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    // No `elevation`: on Android it would lift the card above sheets.
    zIndex: 15,
    boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 20, color: 'rgba(0, 0, 0, 0.45)' }],
  },
  header: { paddingTop: 6 },
  grip: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, opacity: 0.7 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: tokens.hit,
    paddingLeft: tokens.space.lg,
    paddingRight: tokens.space.xs,
    gap: tokens.space.sm,
  },
  title: { flex: 1 },
  clip: { overflow: 'hidden' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: tokens.space.md, paddingBottom: tokens.space.md },
});
