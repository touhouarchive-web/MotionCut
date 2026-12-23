import { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Icon } from './Icon';
import type { ButtonProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

export const Button = memo(function Button({
  label,
  onPress,
  icon,
  variant = 'secondary',
  size = 'md',
  disabled = false,
  loading = false,
  full = false,
  style,
  testID,
  accessibilityLabel,
}: ButtonProps) {
  const theme = useTheme();
  const blocked = disabled || loading;
  const colors = {
    primary: { bg: theme.accent, fg: theme.accentText },
    secondary: { bg: theme.raised, fg: theme.text },
    ghost: { bg: 'transparent', fg: theme.accent },
    danger: { bg: theme.danger, fg: ON_DANGER },
  }[variant];
  const bg = disabled && variant !== 'ghost' ? theme.raised : colors.bg;
  const fg = disabled ? theme.textFaint : colors.fg;
  const small = size === 'sm';

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={blocked}
      hitSlop={small ? 6 : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: blocked, busy: loading }}
      style={({ pressed }) => [
        styles.root,
        small ? styles.sm : styles.md,
        { backgroundColor: bg, borderRadius: theme.radius },
        full && styles.full,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Icon name={icon} size={small ? 16 : 18} color={fg} />
      ) : null}
      <Txt size={small ? 'md' : 'lg'} weight="semibold" color={fg} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
});

/** Dark, like the text on the accent: white on this red is too faint. */
const ON_DANGER = '#2B0709';

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  md: { minHeight: 44, paddingHorizontal: tokens.space.lg },
  sm: { minHeight: 32, paddingHorizontal: tokens.space.md },
  full: { alignSelf: 'stretch' },
  pressed: { opacity: 0.7 },
});
