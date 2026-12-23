import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { Icon } from '../Icon';
import type { ActionMenuItem } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { DialogFrame } from './DialogFrame';

type Props = { title?: string; items: readonly ActionMenuItem[]; done: () => void };

export function MenuDialog({ title, items, done }: Props) {
  const theme = useTheme();
  return (
    <DialogFrame placement="bottom" onDismiss={done} label={title ?? 'Menu'}>
      {title ? (
        <Txt size="sm" dim weight="medium" style={styles.title} numberOfLines={1}>
          {title}
        </Txt>
      ) : null}
      <ScrollView style={styles.list} bounces={false}>
        {items.map((item) => {
          const color = item.disabled ? theme.textFaint : item.destructive ? theme.danger : theme.text;
          return (
            <Pressable
              key={item.id}
              testID={`menu-${item.id}`}
              disabled={item.disabled}
              onPress={() => {
                done();
                item.onPress();
              }}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              accessibilityHint={item.hint}
              accessibilityState={{ disabled: item.disabled, selected: item.selected }}
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.raised }]}
            >
              {item.icon ? <Icon name={item.icon} size={20} color={color} /> : null}
              <View style={styles.text}>
                <Txt size="lg" color={color}>
                  {item.label}
                </Txt>
                {item.hint ? (
                  <Txt size="sm" dim>
                    {item.hint}
                  </Txt>
                ) : null}
              </View>
              {item.selected ? <Icon name="lucide:check" size={18} color={theme.accent} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: tokens.space.lg, paddingTop: tokens.space.md, paddingBottom: tokens.space.xs },
  list: { flexGrow: 0, flexShrink: 1 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    minHeight: 48,
    paddingHorizontal: tokens.space.lg,
    paddingVertical: tokens.space.sm,
  },
  text: { flex: 1, gap: 1 },
});
