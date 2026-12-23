import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { promptText } from '../hosts/promptText';
import { IconButton } from '../IconButton';
import type { ColorPickerProps } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { useFrameCoalesced } from '../useFrameCoalesced';
import { ColorCanvas } from './ColorCanvas';
import type { Hsva } from './colorMath';
import { DEFAULT_SWATCHES, hexToHsva, hsvaToHex, normalizeHex } from './colorMath';
import { ColorSwatch } from './ColorSwatch';
import type { PickerZone } from './pickerLayout';
import { pickerLayout, within, zoneAt } from './pickerLayout';
import { useRecentColors } from './recentColors';

/**
 * Fills the height it is given (at least 230 dp). Put it in a container that
 * doesn't scroll vertically: a touch anywhere on the square changes the colour.
 */
export const ColorPicker = memo(function ColorPicker({
  value,
  onChange,
  onBegin,
  onEnd,
  alpha = false,
  swatches = DEFAULT_SWATCHES,
  onPickFromCanvas,
}: ColorPickerProps) {
  const theme = useTheme();
  const recent = useRecentColors((s) => s.colors);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const layout = useMemo(() => pickerLayout(size.width, size.height, alpha), [size, alpha]);

  const hsva = useSharedValue<Hsva>(hexToHsva(value));
  const zone = useSharedValue<PickerZone | null>(null);
  const lastHex = useSharedValue(value);
  const emitted = useRef(value);

  // Follow outside changes, but not our own echo: grey and black have no hue of
  // their own, and reading them back would throw the bars to red.
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    hsva.value = hexToHsva(value);
  }, [value, hsva]);

  const handlers = useRef({ onChange, onBegin, onEnd });
  useEffect(() => {
    handlers.current = { onChange, onBegin, onEnd };
  }, [onChange, onBegin, onEnd]);

  const emit = useCallback((hex: string) => {
    emitted.current = hex;
    handlers.current.onChange(hex);
  }, []);
  const { push, flush } = useFrameCoalesced(emit);
  const begin = useCallback(() => handlers.current.onBegin?.(), []);
  const end = useCallback(
    (hex: string) => {
      flush();
      handlers.current.onEnd?.(hex);
      useRecentColors.getState().push(hex);
    },
    [flush],
  );
  /** Swatches, typed values and the eyedropper. */
  const choose = useCallback(
    (hex: string) => {
      hsva.value = hexToHsva(hex);
      begin();
      emit(hex);
      end(hex);
    },
    [begin, emit, end, hsva],
  );

  const gesture = useMemo(() => {
    const apply = (x: number, y: number) => {
      'worklet';
      const { square, hue, alpha: bar } = layout;
      const now = hsva.value;
      if (zone.value === 'square') {
        hsva.value = { ...now, s: within(x, square.x, square.width), v: 1 - within(y, square.y, square.height) };
      } else if (zone.value === 'hue') {
        // 360 is red again; stopping just short keeps the thumb at the end of the bar.
        hsva.value = { ...now, h: Math.min(359.99, within(x, hue.x, hue.width) * 360) };
      } else if (zone.value === 'alpha' && bar) {
        hsva.value = { ...now, a: within(x, bar.x, bar.width) };
      }
      const c = hsva.value;
      const hex = hsvaToHex(c.h, c.s, c.v, c.a);
      if (hex !== lastHex.value) {
        lastHex.value = hex;
        scheduleOnRN(push, hex);
      }
    };
    return Gesture.Pan()
      .minDistance(0)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .onBegin((e) => {
        zone.value = zoneAt(layout, e.y);
        lastHex.value = '';
        scheduleOnRN(begin);
        apply(e.x, e.y);
      })
      .onUpdate((e) => apply(e.x, e.y))
      .onFinalize(() => {
        if (zone.value === null) return;
        zone.value = null;
        const c = hsva.value;
        scheduleOnRN(end, hsvaToHex(c.h, c.s, c.v, c.a));
      });
  }, [layout, begin, push, end, hsva, lastHex, zone]);

  const typeHex = async () => {
    const text = await promptText({
      title: 'Hex colour',
      initialValue: value.replace('#', ''),
      placeholder: alpha ? 'RRGGBB or RRGGBBAA' : 'RRGGBB',
      maxLength: 9,
      selectAll: true,
      validate: (t) => (normalizeHex(t, alpha) ? null : 'Use 6 digits, like FF8800'),
    });
    const hex = text === null ? null : normalizeHex(text, alpha);
    if (hex) choose(hex);
  };
  const pick = async () => {
    const hex = await onPickFromCanvas?.();
    if (hex) choose(hex);
  };

  return (
    <View style={styles.root}>
      <GestureDetector gesture={gesture}>
        <View
          collapsable={false}
          style={styles.canvas}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setSize({ width, height });
          }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Colour picker, ${value}. Use the hex field or the swatches to set an exact colour.`}
        >
          {size.width > 0 ? <ColorCanvas color={hsva} layout={layout} /> : null}
        </View>
      </GestureDetector>
      <View style={styles.row}>
        <ColorSwatch color={value} size={32} accessibilityLabel={`Current colour ${value}`} />
        <Pressable
          onPress={() => void typeHex()}
          accessibilityRole="button"
          accessibilityLabel={`Hex ${value}`}
          accessibilityHint="Type an exact colour"
          testID="color-hex"
          style={({ pressed }) => [
            styles.hex,
            { backgroundColor: pressed ? theme.raisedHi : theme.raised, borderRadius: theme.radius },
          ]}
        >
          <Txt tabular>{value.toUpperCase()}</Txt>
        </Pressable>
        {onPickFromCanvas ? (
          <IconButton icon="lucide:pipette" variant="soft" accessibilityLabel="Pick from the canvas" onPress={() => void pick()} />
        ) : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.swatches}
        >
          {recent.map((c) => (
            <ColorSwatch key={`recent-${c}`} color={c} selected={c === value} onPress={() => choose(c)} accessibilityLabel={`Recent colour ${c}`} />
          ))}
          {recent.length > 0 ? <View style={[styles.divider, { backgroundColor: theme.line }]} /> : null}
          {swatches.map((c) => (
            <ColorSwatch key={c} color={c} selected={c === value} onPress={() => choose(c)} />
          ))}
        </ScrollView>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 230, gap: tokens.space.xs },
  canvas: { flex: 1, marginHorizontal: -4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, minHeight: 44 },
  hex: { minHeight: 34, minWidth: 84, alignItems: 'center', justifyContent: 'center', paddingHorizontal: tokens.space.sm },
  scroll: { flex: 1 },
  swatches: { alignItems: 'center', gap: 12, paddingHorizontal: tokens.space.xs, minHeight: 40 },
  divider: { width: 1, height: 22 },
});
