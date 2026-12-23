import { memo, useMemo } from 'react';
import { Image, Pressable, StyleSheet } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { SPEED_CURVE_PRESETS, speedAt } from '@/engine/timeMap';
import type { SpeedPoint } from '@/engine/types';

import { useTheme } from '../theme';
import type { Theme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { curveImage } from './curveImage';
import { flatPoints, rateToY } from './speedGeometry';

const W = 48;
const H = 28;
const BOX = { x: 3, y: 3, width: W - 6, height: H - 6 };

type SpeedPreset = (typeof SPEED_CURVE_PRESETS)[number];

function thumb(id: string, points: SpeedPoint[]): string | null {
  const samples = Array.from({ length: 41 }, (_, i) => {
    const x = i / 40;
    return { x: BOX.x + x * BOX.width, y: rateToY(BOX, speedAt({ mode: 'curve', preset: null, points }, x)) };
  });
  return curveImage(`speed:${id}`, samples, W, H, 2);
}

type ItemProps = { label: string; id: string; points: SpeedPoint[]; selected: boolean; theme: Theme; onPress: () => void };

function Item({ label, id, points, selected, theme, onPress }: ItemProps) {
  const uri = useMemo(() => thumb(id, points), [id, points]);
  const color = selected ? theme.accent : theme.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} speed curve`}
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
      {uri ? <Image source={{ uri, width: W, height: H }} style={[styles.thumb, { tintColor: color }]} fadeDuration={0} /> : null}
      <Txt size="xs" align="center" numberOfLines={1} color={selected ? theme.accent : theme.textDim}>
        {label}
      </Txt>
    </Pressable>
  );
}

const FLAT = flatPoints(1);

export const SpeedPresets = memo(function SpeedPresets({
  active,
  onPick,
  onReset,
}: {
  active: string | null;
  onPick: (preset: SpeedPreset) => void;
  onReset: () => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.strip}>
      <Item id="flat" label="Flat" points={FLAT} selected={false} theme={theme} onPress={onReset} />
      {SPEED_CURVE_PRESETS.map((preset) => (
        <Item
          key={preset.id}
          id={preset.id}
          label={preset.label}
          points={preset.points}
          selected={preset.id === active}
          theme={theme}
          onPress={() => onPick(preset)}
        />
      ))}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  strip: { gap: 6 },
  item: { width: 72, alignItems: 'center', gap: 3, paddingVertical: 6, paddingHorizontal: 3, borderWidth: 1 },
  thumb: { width: W, height: H },
  pressed: { opacity: 0.65 },
});
