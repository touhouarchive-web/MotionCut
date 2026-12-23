import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, openColorPicker, useTheme } from '@/ui';

export const TRANSPARENT = 'transparent';
const BLACK = '#000000';
const WHITE = '#FFFFFF';
const FIRST_COLOUR = '#3A6FF7';

export function backgroundName(value: string): string {
  if (value === TRANSPARENT) return 'Transparent';
  if (value === BLACK) return 'Black';
  if (value === WHITE) return 'White';
  return value;
}

/** Black, white, a colour of your own, or see-through. */
export function BackgroundChoice({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const theme = useTheme();
  const own = value !== TRANSPARENT && value !== BLACK && value !== WHITE;
  const pick = () => {
    const from = own ? value : FIRST_COLOUR;
    onChange(from);
    openColorPicker({ title: 'Background colour', value: from, onChange });
  };
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Background">
      <Swatch label="Black" selected={value === BLACK} color={BLACK} onPress={() => onChange(BLACK)} />
      <Swatch label="White" selected={value === WHITE} color={WHITE} onPress={() => onChange(WHITE)} />
      <Swatch label="Choose a colour" selected={own} color={own ? value : theme.raised} onPress={pick}>
        <Icon name="lucide:palette" size={16} color={own ? inkOn(value) : theme.text} />
      </Swatch>
      <Swatch label="Transparent" selected={value === TRANSPARENT} color="#E5E5E5" onPress={() => onChange(TRANSPARENT)}>
        <Checker />
      </Swatch>
    </View>
  );
}

function Swatch({
  label,
  color,
  selected,
  onPress,
  children,
}: {
  label: string;
  color: string;
  selected: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      testID={`background-${label.split(' ').pop()?.toLowerCase()}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.touch}
    >
      <View style={[styles.ring, { borderColor: selected ? theme.accent : 'transparent' }]}>
        <View style={[styles.swatch, { backgroundColor: color, borderColor: theme.textFaint }]}>{children}</View>
      </View>
    </Pressable>
  );
}

function Checker() {
  return (
    <View style={styles.checker}>
      {Array.from({ length: 16 }, (_, i) => (
        <View key={i} style={[styles.square, (i + Math.floor(i / 4)) % 2 === 0 && styles.dark]} />
      ))}
    </View>
  );
}

/** Black or white, whichever can be read on `hex`. */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return light > 150 ? BLACK : WHITE;
}

const SQUARE = 7.5;
const styles = StyleSheet.create({
  row: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  touch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  ring: { padding: 2, borderWidth: 2, borderRadius: 11 },
  swatch: {
    width: 30,
    height: 30,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checker: { width: SQUARE * 4, height: SQUARE * 4, flexDirection: 'row', flexWrap: 'wrap' },
  square: { width: SQUARE, height: SQUARE },
  dark: { backgroundColor: '#B0B0B0' },
});
