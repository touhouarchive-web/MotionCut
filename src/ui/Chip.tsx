import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Icon } from './Icon';
import type { ChipProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

export const Chip = memo(function Chip({
  label,
  onPress,
  selected = false,
  icon,
  disabled = false,
  onLongPress,
  testID,
  accessibilityLabel,
}: ChipProps) {
  const theme = useTheme();
  const fg = disabled ? theme.textFaint : selected ? theme.accent : theme.text;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.root,
        {
          borderRadius: theme.mode === 'capcut' ? theme.radius : tokens.radius.pill,
          backgroundColor: selected ? theme.accentSoft : theme.raised,
          borderColor: selected ? theme.accent : 'transparent',
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Txt size="md" color={fg} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    paddingHorizontal: tokens.space.md,
    borderWidth: 1,
  },
  pressed: { opacity: 0.65 },
});
