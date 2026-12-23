import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Txt, useTheme } from '@/ui';

import { RATIO_OPTIONS, type RatioId } from './newProjectOptions';

/** Short side of every tile, dp. The long side follows the ratio. */
const SHORT = 30;

export function RatioTiles({ value, onChange }: { value: RatioId; onChange: (ratio: RatioId) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Aspect ratio">
      {RATIO_OPTIONS.map(({ id, w, h }) => {
        const selected = id === value;
        const k = SHORT / Math.min(w, h);
        return (
          <Pressable
            key={id}
            testID={`aspect-${id}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={id === 'custom' ? 'Custom size' : id.replace(':', ' to ')}
            onPress={() => onChange(id)}
            style={({ pressed }) => [styles.touch, pressed && styles.pressed]}
          >
            <View
              style={[
                styles.tile,
                {
                  width: w * k,
                  height: h * k,
                  backgroundColor: selected ? theme.accent : theme.raised,
                  borderColor: selected ? theme.accent : theme.raisedHi,
                },
              ]}
            >
              {id === 'custom' ? (
                <Icon name="lucide:pencil" size={15} color={selected ? theme.accentText : theme.textDim} />
              ) : (
                <Txt size="xs" weight="semibold" color={selected ? theme.accentText : theme.text} numberOfLines={1}>
                  {id}
                </Txt>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  touch: { minWidth: 38, height: 60, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  tile: { borderRadius: 4, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
