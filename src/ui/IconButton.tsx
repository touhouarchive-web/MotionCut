import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from './Icon';
import type { IconButtonProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

export const IconButton = memo(function IconButton({
  icon,
  label,
  onPress,
  onLongPress,
  active = false,
  disabled = false,
  size = tokens.icon.lg,
  color,
  variant = 'plain',
  width,
  style,
  testID,
  accessibilityLabel,
}: IconButtonProps) {
  const theme = useTheme();
  const solid = variant === 'solid';
  const tint = disabled
    ? theme.textFaint
    : solid
      ? theme.accentText
      : active
        ? theme.accent
        : (color ?? theme.text);
  const box = Math.max(tokens.hit, size + 16);
  const background = solid ? (disabled ? theme.raised : theme.accent) : variant === 'soft' ? theme.raised : undefined;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected: active }}
      style={({ pressed }) => [
        styles.root,
        { width: width ?? (label ? undefined : box), minWidth: tokens.hit },
        pressed && styles.pressed,
        style,
      ]}
    >
      <View
        style={[
          styles.icon,
          label ? styles.iconWithLabel : { width: box, height: box },
          background !== undefined && {
            backgroundColor: background,
            borderRadius: solid ? box / 2 : theme.radius,
          },
          label && background !== undefined ? styles.filledWithLabel : null,
        ]}
      >
        <Icon name={icon} size={size} color={tint} />
      </View>
      {label ? (
        <Txt size="xs" color={disabled ? theme.textFaint : active ? theme.accent : theme.textDim} numberOfLines={1} align="center">
          {label}
        </Txt>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center', minHeight: tokens.hit },
  icon: { alignItems: 'center', justifyContent: 'center' },
  iconWithLabel: { height: 28 },
  filledWithLabel: { width: 40, height: 32, marginBottom: 3 },
  pressed: { opacity: 0.55 },
});
