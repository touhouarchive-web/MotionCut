import { Pressable, StyleSheet } from 'react-native';

import { Icon, showMenu, tokens, Txt, useTheme } from '@/ui';

type Props<T extends string | number> = {
  /** Names the value for screen readers and titles the menu. */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  testID?: string;
};

/** Shows the chosen option; a tap opens the others in a menu. */
export function SelectField<T extends string | number>({ label, value, options, onChange, testID }: Props<T>) {
  const theme = useTheme();
  const shown = options.find((o) => o.value === value)?.label ?? String(value);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${shown}`}
      accessibilityHint="Opens a list"
      onPress={() =>
        showMenu({
          title: label,
          items: options.map((o) => ({
            id: String(o.value),
            label: o.label,
            selected: o.value === value,
            onPress: () => onChange(o.value),
          })),
        })
      }
      style={({ pressed }) => [
        styles.field,
        { backgroundColor: theme.raised, borderRadius: theme.radius + 4 },
        pressed && styles.pressed,
      ]}
    >
      <Txt size="lg" numberOfLines={1} style={styles.text}>
        {shown}
      </Txt>
      <Icon name="lucide:chevron-down" size={20} color={theme.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: tokens.space.md, gap: tokens.space.sm },
  text: { flex: 1 },
  pressed: { opacity: 0.7 },
});
