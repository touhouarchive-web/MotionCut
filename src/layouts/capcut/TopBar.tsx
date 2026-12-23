import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LayoutSwitcher } from '@/app/LayoutSwitcher';
import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme, Icon, IconButton, Txt } from '@/ui';

import { resolutionLabel } from './formatOptions';
import { look } from './look';

type Props = { height: number; onClose: () => void; onExport: () => void; onFormat: () => void; formatOpen: boolean };

/** Zone 1. */
export const TopBar = memo(function TopBar({ height, onClose, onExport, onFormat, formatOpen }: Props) {
  const label = useProjectStore((s) => {
    const root = s.project?.comps[s.project.rootCompId];
    return root ? resolutionLabel(root.width, root.height) : '';
  });
  return (
    <View style={[styles.root, { height }]}>
      <IconButton icon="lucide:x" size={24} color={look.glyph} onPress={onClose} accessibilityLabel="Close project" testID="close-project" />
      <LayoutSwitcher compact />
      <View style={styles.space} />
      <Pressable
        testID="format"
        accessibilityRole="button"
        accessibilityLabel={`Resolution, frame rate and ratio: ${label}`}
        accessibilityState={{ expanded: formatOpen }}
        onPress={onFormat}
        hitSlop={6}
        style={({ pressed }) => [styles.format, pressed && styles.pressed]}
      >
        <Txt size="md" weight="medium" numberOfLines={1}>
          {label}
        </Txt>
        <Icon name={formatOpen ? 'menu-up' : 'menu-down'} size={18} />
      </Pressable>
      <Pressable
        testID="export"
        accessibilityRole="button"
        accessibilityLabel="Export"
        onPress={onExport}
        hitSlop={{ top: 6, bottom: 6, left: 2, right: 12 }}
        style={({ pressed }) => [styles.export, pressed && styles.pressed]}
      >
        <Txt size="md" weight="semibold" color={theme.accentText} numberOfLines={1}>
          Export
        </Txt>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', paddingLeft: 5, paddingRight: 14, gap: 4 },
  space: { flex: 1 },
  format: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 10,
    paddingRight: 4,
    marginRight: 6,
    borderRadius: 8,
    backgroundColor: look.pill,
  },
  pressed: { opacity: 0.6 },
  export: {
    height: 30,
    minWidth: 62,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.accent,
  },
});
