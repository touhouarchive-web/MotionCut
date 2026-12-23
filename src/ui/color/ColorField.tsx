import { memo, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { closeColorPicker, openColorPicker } from '../hosts/colorPicker';
import type { ColorFieldProps } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { ColorSwatch } from './ColorSwatch';

/** A colour that isn't animatable: canvas background, text background, ... */
export const ColorField = memo(function ColorField({
  label,
  value,
  onChange,
  onBegin,
  onEnd,
  alpha = false,
  disabled = false,
  testID,
}: ColorFieldProps) {
  const theme = useTheme();
  const handlers = useRef({ onChange, onBegin, onEnd });
  useEffect(() => {
    handlers.current = { onChange, onBegin, onEnd };
  }, [onChange, onBegin, onEnd]);
  const pickerId = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (pickerId.current !== undefined) closeColorPicker(pickerId.current);
    },
    [],
  );

  const open = () => {
    pickerId.current = openColorPicker({
      title: label,
      value,
      alpha,
      onChange: (hex) => handlers.current.onChange(hex),
      onBegin: () => handlers.current.onBegin?.(),
      onEnd: (hex) => handlers.current.onEnd?.(hex),
      onClose: () => {
        pickerId.current = undefined;
      },
    });
  };

  return (
    <Pressable
      testID={testID}
      onPress={open}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityState={{ disabled }}
      style={[styles.row, disabled && styles.disabled]}
    >
      <Txt size="sm" dim style={styles.label} numberOfLines={2}>
        {label}
      </Txt>
      <View style={styles.value} pointerEvents="none">
        <Txt size="sm" tabular color={theme.textDim}>
          {value.toUpperCase()}
        </Txt>
        <ColorSwatch color={value} />
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  label: { flex: 1 },
  value: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  disabled: { opacity: 0.4 },
});
