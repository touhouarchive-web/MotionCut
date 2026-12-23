import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { decimalsFor, formatValue } from './format';
import { promptNumber } from './hosts/promptNumber';
import { IconButton } from './IconButton';
import type { NumberFieldProps } from './props';
import { snapToStep } from './sliderMath';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

export const NumberField = memo(function NumberField({
  value,
  onChange,
  label,
  min,
  max,
  step = 1,
  unit = '',
  displayScale = 1,
  decimals,
  stepper = false,
  width,
  disabled = false,
  testID,
  accessibilityLabel,
}: NumberFieldProps) {
  const theme = useTheme();
  const digits = decimals ?? decimalsFor(step, displayScale);
  const text = formatValue(value, { displayScale, unit, decimals: digits });
  const name = accessibilityLabel ?? label ?? 'Value';

  const edit = async () => {
    const next = await promptNumber({ title: name, value, min, max, unit, displayScale, decimals: digits });
    if (next !== null && next !== value) onChange(next);
  };
  const nudge = (by: number) => onChange(snapToStep(value + by, min ?? -1e9, max ?? 1e9, step));

  const field = (
    <Pressable
      testID={testID}
      onPress={() => void edit()}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${text}`}
      accessibilityHint="Type an exact value"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.field,
        { backgroundColor: theme.raised, borderRadius: theme.radius, borderColor: pressed ? theme.accent : 'transparent' },
        width !== undefined ? { width } : styles.grow,
      ]}
    >
      {label && !stepper ? (
        <Txt size="sm" dim numberOfLines={1}>
          {label}
        </Txt>
      ) : null}
      <Txt tabular align={label && !stepper ? 'right' : 'center'} style={styles.value} numberOfLines={1}>
        {text}
      </Txt>
    </Pressable>
  );

  if (!stepper) return <View style={disabled && styles.disabled}>{field}</View>;
  return (
    <View style={[styles.row, disabled && styles.disabled]}>
      {label ? <Txt style={styles.label}>{label}</Txt> : null}
      <IconButton
        icon="lucide:minus"
        accessibilityLabel={`Less ${name}`}
        disabled={disabled || (min !== undefined && value <= min)}
        onPress={() => nudge(-step)}
      />
      <View style={{ width: width ?? 72 }}>{field}</View>
      <IconButton
        icon="lucide:plus"
        accessibilityLabel={`More ${name}`}
        disabled={disabled || (max !== undefined && value >= max)}
        onPress={() => nudge(step)}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  label: { flex: 1 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.xs,
    minHeight: 34,
    paddingHorizontal: tokens.space.sm,
    borderWidth: 1,
  },
  grow: { alignSelf: 'stretch' },
  value: { flex: 1 },
  disabled: { opacity: 0.4 },
});
