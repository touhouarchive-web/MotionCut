import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { Icon } from './Icon';
import type { SegmentedOption, SegmentedProps } from './props';
import { useTheme } from './theme';
import type { Theme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

type ItemProps = {
  option: SegmentedOption;
  selected: boolean;
  small: boolean;
  fill: boolean;
  theme: Theme;
  onPress: () => void;
};

function Item({ option, selected, small, fill, theme, onPress }: ItemProps) {
  const fg = selected ? theme.text : theme.textDim;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="tab"
      accessibilityLabel={option.accessibilityLabel ?? option.label ?? option.value}
      accessibilityState={{ selected }}
      style={[
        styles.item,
        fill ? styles.fill : styles.hug,
        { minHeight: small ? 28 : 34, borderRadius: Math.max(theme.radius - 2, 4) },
        selected && { backgroundColor: theme.raisedHi },
      ]}
    >
      {option.icon ? <Icon name={option.icon} size={small ? 16 : 18} color={selected ? theme.accent : fg} /> : null}
      {option.label ? (
        <Txt size={small ? 'sm' : 'md'} weight={selected ? 'semibold' : 'regular'} color={fg} numberOfLines={1}>
          {option.label}
        </Txt>
      ) : null}
    </Pressable>
  );
}

function SegmentedInner<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  scroll = false,
  style,
  accessibilityLabel,
}: SegmentedProps<T>) {
  const theme = useTheme();
  const items = options.map((option) => (
    <Item
      key={option.value}
      option={option}
      selected={option.value === value}
      small={size === 'sm'}
      fill={!scroll}
      theme={theme}
      onPress={() => {
        if (option.value !== value) onChange(option.value);
      }}
    />
  ));
  const well = [styles.root, { backgroundColor: theme.raised, borderRadius: theme.radius }];
  if (scroll) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.scroll, style]}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
      >
        <View style={well}>{items}</View>
      </ScrollView>
    );
  }
  return (
    <View style={[well, style]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {items}
    </View>
  );
}

export const Segmented = memo(SegmentedInner) as typeof SegmentedInner;

const styles = StyleSheet.create({
  root: { flexDirection: 'row', padding: 3, gap: 2 },
  scroll: { flexGrow: 0 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: tokens.space.sm,
  },
  fill: { flex: 1 },
  hug: { paddingHorizontal: tokens.space.md },
});
