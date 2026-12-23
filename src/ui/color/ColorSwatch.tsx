import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '../Icon';
import { useTheme } from '../theme';
import { readableOn } from './colorMath';

export type ColorSwatchProps = {
  color: string;
  /** Without it the swatch only shows a colour. */
  onPress?: () => void;
  selected?: boolean;
  /** Default 28; the touch target is at least 40. */
  size?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

/** Checks behind it show how transparent a colour is. */
export const ColorSwatch = memo(function ColorSwatch({
  color,
  onPress,
  selected = false,
  size = 28,
  disabled = false,
  accessibilityLabel,
  testID,
}: ColorSwatchProps) {
  const theme = useTheme();
  const translucent = color.length === 9 || color === 'transparent';
  const radius = theme.mode === 'capcut' ? 5 : size / 2;
  const slop = Math.max(0, (40 - size) / 2);
  const cell = size / 2;
  const box = [
    styles.root,
    { width: size, height: size, borderRadius: radius, borderColor: selected ? theme.accent : theme.line },
    disabled && styles.disabled,
  ];
  const label = accessibilityLabel ?? `Colour ${color}`;
  const face = (
    <>
      {translucent ? (
        <>
          <View style={[styles.cell, { width: cell, height: cell }]} />
          <View style={[styles.cell, { width: cell, height: cell, left: cell, top: cell }]} />
        </>
      ) : null}
      <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: color }]}>
        {selected ? <Icon name="lucide:check" size={size * 0.55} color={readableOn(color)} /> : null}
      </View>
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} style={box} accessibilityLabel={label}>
        {face}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      hitSlop={slop}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={box}
    >
      {face}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: { borderWidth: 1.5, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  cell: { position: 'absolute', left: 0, top: 0, backgroundColor: '#BDBDBD' },
  center: { alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
});
