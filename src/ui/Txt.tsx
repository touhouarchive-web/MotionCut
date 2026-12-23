import { memo } from 'react';
import { StyleSheet, Text } from 'react-native';

import type { TxtProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';

export const Txt = memo(function Txt({
  children,
  size = 'md',
  weight = 'regular',
  color,
  dim,
  tabular,
  align,
  numberOfLines,
  style,
  accessibilityLabel,
  testID,
}: TxtProps) {
  const theme = useTheme();
  return (
    <Text
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={1.2}
      style={[
        {
          color: color ?? (dim ? theme.textDim : theme.text),
          fontSize: tokens.font[size],
          fontWeight: tokens.weight[weight],
          textAlign: align,
        },
        tabular && styles.tabular,
        style,
      ]}
    >
      {children}
    </Text>
  );
});

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
});
