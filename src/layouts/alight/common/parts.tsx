import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, tokens, Txt, useTheme } from '@/ui';

/** Small heading between groups of controls. */
export function Label({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.label}>
      <Txt size="sm" weight="semibold" dim>
        {children}
      </Txt>
      {right}
    </View>
  );
}

export function Wrap({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.wrap, style]}>{children}</View>;
}

export function Stack({ children, gap = tokens.space.md }: { children: ReactNode; gap?: number }) {
  return <View style={{ gap, paddingBottom: tokens.space.xl }}>{children}</View>;
}

export function Spread({ children }: { children: ReactNode }) {
  return <View style={styles.spread}>{children}</View>;
}

/** Explains an empty list or a control that doesn't apply. With a button below, the picture makes way for it. */
export function Empty({ icon, text, children }: { icon: string; text: string; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.empty, children ? styles.withButton : null]}>
      {children ? null : <Icon name={icon} size={28} color={theme.textFaint} />}
      <Txt dim align="center">
        {text}
      </Txt>
      {children}
    </View>
  );
}

type TileProps = {
  icon?: string;
  picture?: ReactNode;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  width: ViewStyle['width'];
  height?: number;
  iconColor?: string;
  testID?: string;
  /** Default: `label`. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/** Square-ish button with a picture over a caption, for grids. */
export function Tile({
  icon,
  picture,
  label,
  onPress,
  onLongPress,
  selected = false,
  disabled = false,
  width,
  height = 76,
  iconColor,
  testID,
  accessibilityLabel = label,
  accessibilityHint,
}: TileProps) {
  const theme = useTheme();
  return (
    <View style={[styles.tileCell, { width }]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onLongPress={onLongPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ selected, disabled }}
        style={({ pressed }) => [
          styles.tile,
          {
            height,
            borderRadius: theme.radius,
            backgroundColor: selected ? theme.accentSoft : theme.raised,
            borderColor: selected ? theme.accent : 'transparent',
          },
          (pressed || disabled) && styles.faded,
        ]}
      >
        {picture ?? (icon ? <Icon name={icon} size={24} color={iconColor ?? (selected ? theme.accent : theme.text)} /> : null)}
        <Txt size="xs" align="center" numberOfLines={2} color={selected ? theme.accent : theme.textDim}>
          {label}
        </Txt>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.space.md },
  empty: { alignItems: 'center', gap: tokens.space.sm, paddingVertical: tokens.space.xl, paddingHorizontal: tokens.space.lg },
  withButton: { paddingVertical: tokens.space.sm },
  tileCell: { padding: tokens.space.xs },
  tile: { alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, paddingHorizontal: tokens.space.xs },
  faded: { opacity: 0.55 },
});
