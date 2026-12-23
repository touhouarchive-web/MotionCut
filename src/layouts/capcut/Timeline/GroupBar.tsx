import { Pressable, StyleSheet } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme, Icon, Txt } from '@/ui';

/** Shown while a group is open: where you are, and the way out. */
export function GroupBar({ name }: { name: string }) {
  return (
    <Pressable
      testID="close-group"
      accessibilityRole="button"
      accessibilityLabel={`Close group ${name}`}
      onPress={() => useProjectStore.getState().closeComp()}
      style={({ pressed }) => [styles.root, pressed && styles.pressed]}
    >
      <Icon name="lucide:chevron-left" size={20} color={theme.accent} />
      <Icon name="lucide:folder-open" size={16} color={theme.textDim} />
      <Txt size="sm" weight="medium" numberOfLines={1} style={styles.name}>
        {name}
      </Txt>
      <Txt size="sm" color={theme.accent}>
        Close group
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    backgroundColor: theme.surface2,
  },
  name: { flex: 1 },
  pressed: { opacity: 0.6 },
});
