import { memo, useCallback, useEffect, useRef } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Pressable, StyleSheet } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { EASING_PRESETS, easingLabel } from '@/engine/bezierMath';
import type { Easing } from '@/engine/types';

import { useTheme } from '../theme';
import type { Theme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { EasingThumb } from './EasingThumb';

type ItemProps = {
  label: string;
  easing: Easing;
  selected: boolean;
  theme: Theme;
  onPick: (easing: Easing) => void;
  onPlace: (label: string, x: number) => void;
};

const Item = memo(function Item({ label, easing, selected, theme, onPick, onPlace }: ItemProps) {
  const color = selected ? theme.accent : theme.text;
  return (
    <Pressable
      onPress={() => onPick(easing)}
      onLayout={(e: LayoutChangeEvent) => onPlace(label, e.nativeEvent.layout.x)}
      accessibilityRole="button"
      accessibilityLabel={`${label} curve`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.item,
        {
          borderRadius: theme.radius,
          backgroundColor: selected ? theme.accentSoft : theme.raised,
          borderColor: selected ? theme.accent : 'transparent',
        },
        pressed && styles.pressed,
      ]}
    >
      <EasingThumb easing={easing} color={color} />
      <Txt size="xs" align="center" numberOfLines={1} color={selected ? theme.accent : theme.textDim}>
        {label}
      </Txt>
    </Pressable>
  );
});

/** One-tap curves. */
export const PresetStrip = memo(function PresetStrip({
  easing,
  onPick,
}: {
  easing: Easing;
  onPick: (easing: Easing) => void;
}) {
  const theme = useTheme();
  const current = easingLabel(easing);

  // Bring the current preset into view, unless it was just tapped and so is in view already.
  const list = useRef<ScrollView>(null);
  const places = useRef<Record<string, number>>({});
  const shown = useRef<string | null>(null);
  const reveal = useCallback((label: string, animated: boolean) => {
    const x = places.current[label];
    if (x === undefined || shown.current === label) return;
    shown.current = label;
    list.current?.scrollTo({ x: Math.max(0, x - 90), animated });
  }, []);
  useEffect(() => reveal(current, true), [current, reveal]);
  const place = useCallback(
    (label: string, x: number) => {
      places.current[label] = x;
      if (label === current) reveal(label, false);
    },
    [current, reveal],
  );
  const pick = useCallback(
    (next: Easing) => {
      shown.current = easingLabel(next);
      onPick(next);
    },
    [onPick],
  );

  return (
    <ScrollView
      ref={list}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.strip}
      style={styles.scroll}
    >
      {EASING_PRESETS.map((preset) => (
        <Item
          key={preset.id}
          label={preset.label}
          easing={preset.easing}
          selected={preset.label === current}
          theme={theme}
          onPick={pick}
          onPlace={place}
        />
      ))}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  strip: { gap: 6 },
  item: { minWidth: 66, alignItems: 'center', gap: 3, paddingVertical: 6, paddingHorizontal: 7, borderWidth: 1 },
  pressed: { opacity: 0.65 },
});
