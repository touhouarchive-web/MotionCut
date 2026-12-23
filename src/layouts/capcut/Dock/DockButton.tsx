import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { capcutTheme as theme, Icon, Txt } from '@/ui';

import { look } from '../look';
import type { ResolvedTool } from './dockConfig';

/** Distance between two tools; six and a bit fit a phone, so the next one always peeks in. */
export const DOCK_PITCH = 55;

export const DockButton = memo(
  function DockButton({ tool, blocked, onPress }: { tool: ResolvedTool; blocked: boolean; onPress: (tool: ResolvedTool) => void }) {
    const disabled = tool.disabled || blocked;
    const color = disabled ? look.glyphOff : tool.active ? theme.accent : look.glyph;
    return (
      <Pressable
        testID={`tool-${tool.id}`}
        disabled={disabled}
        onPress={() => onPress(tool)}
        accessibilityRole="button"
        accessibilityLabel={tool.label}
        accessibilityState={{ disabled, selected: tool.active }}
        style={({ pressed }) => [styles.root, pressed && styles.pressed]}
      >
        <View style={styles.icon}>
          <Icon name={tool.icon} size={21} color={color} />
        </View>
        <Txt color={color} numberOfLines={1} align="center" style={styles.label}>
          {tool.label}
        </Txt>
      </Pressable>
    );
  },
  (a, b) =>
    a.blocked === b.blocked &&
    a.onPress === b.onPress &&
    a.tool.id === b.tool.id &&
    a.tool.label === b.tool.label &&
    a.tool.icon === b.tool.icon &&
    a.tool.active === b.tool.active &&
    a.tool.disabled === b.tool.disabled,
);

const styles = StyleSheet.create({
  // Long captions such as "Extract audio" widen their tool instead of being cut.
  root: { minWidth: DOCK_PITCH, height: 56, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pressed: { opacity: 0.5 },
  icon: { height: 26, justifyContent: 'center' },
  label: { fontSize: 10.5, lineHeight: 14 },
});
