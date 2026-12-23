import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from './Icon';
import type { UnderlineTabsProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

type Place = { x: number; width: number };

const HEIGHT = 40;

function UnderlineTabsInner<T extends string>({
  options,
  value,
  onChange,
  inset = 14,
  divider = true,
  style,
  accessibilityLabel,
}: UnderlineTabsProps<T>) {
  const theme = useTheme();
  const list = useRef<ScrollView>(null);
  const viewport = useRef(0);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  const place = places[value];

  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const drawn = useRef(false);
  const reveal = useCallback((to: Place, animated: boolean) => {
    list.current?.scrollTo({ x: Math.max(0, to.x + to.width / 2 - viewport.current / 2), animated });
  }, []);
  useEffect(() => {
    if (!place) {
      width.value = 0;
      drawn.current = false;
      return;
    }
    const slide = (to: number) => (drawn.current ? withTiming(to, { duration: tokens.motion.base }) : to);
    x.value = slide(place.x);
    width.value = slide(place.width);
    reveal(place, drawn.current);
    drawn.current = true;
  }, [place, reveal, x, width]);
  const underline = useAnimatedStyle(() => ({ width: width.value, transform: [{ translateX: x.value }] }));

  return (
    <View style={[divider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line }, style]}>
      <ScrollView
        ref={list}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={{ paddingHorizontal: inset - PAD }}
        onLayout={(e) => {
          viewport.current = e.nativeEvent.layout.width;
        }}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
      >
        {options.map((option) => {
          const selected = option.value === value;
          const color = selected ? theme.text : theme.textDim;
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                if (!selected) onChange(option.value);
              }}
              onLayout={(e) => {
                const { x: left, width: full } = e.nativeEvent.layout;
                const next = { x: left + PAD, width: full - PAD * 2 };
                setPlaces((prev) => {
                  const old = prev[option.value];
                  return old && old.x === next.x && old.width === next.width ? prev : { ...prev, [option.value]: next };
                });
              }}
              accessibilityRole="tab"
              accessibilityLabel={option.accessibilityLabel ?? option.label ?? option.value}
              accessibilityState={{ selected }}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              {option.icon ? <Icon name={option.icon} size={20} color={color} /> : null}
              {option.label ? (
                <Txt size="md" weight={selected ? 'semibold' : 'regular'} color={color} numberOfLines={1}>
                  {option.label}
                </Txt>
              ) : null}
            </Pressable>
          );
        })}
        <Animated.View pointerEvents="none" style={[styles.underline, { backgroundColor: theme.accent }, underline]} />
      </ScrollView>
    </View>
  );
}

export const UnderlineTabs = memo(UnderlineTabsInner) as typeof UnderlineTabsInner;

const PAD = 9;

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  tab: { height: HEIGHT, minWidth: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: PAD },
  underline: { position: 'absolute', left: 0, bottom: 0, height: 2 },
  pressed: { opacity: 0.6 },
});
