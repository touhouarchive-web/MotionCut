import { Pressable, StyleSheet } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme, ColorField, Icon } from '@/ui';

import { useComp, useGesture } from '../state/hooks';
import { Hint, PanelBody, Row } from './parts';

const COLORS = [
  '#000000', '#FFFFFF', '#1C1C1E', '#8E8E93', '#FF5A5F', '#FF8A3D', '#FFD23F', '#3ED598', '#22E1E6', '#3A86FF',
  '#8A5CF6', '#FF6FB5', '#F4E9DA', '#0B1B3A',
];

export function BackgroundPanel() {
  const comp = useComp();
  const gesture = useGesture();
  const isGroup = useProjectStore((s) => s.project !== null && s.activeCompId !== s.project.rootCompId);
  if (!comp) return null;
  const set = (color: string) => useProjectStore.getState().setBackground(color);
  const current = comp.background.toUpperCase();
  const clear = comp.background === 'transparent';

  return (
    <PanelBody gap={12}>
      <Row wrap>
        {isGroup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Transparent"
            accessibilityState={{ selected: clear }}
            onPress={() => set('transparent')}
            style={[styles.color, styles.none, clear && styles.selected]}
          >
            <Icon name="lucide:ban" size={20} />
          </Pressable>
        ) : null}
        {COLORS.map((color) => (
          <Pressable
            key={color}
            accessibilityRole="button"
            accessibilityLabel={`Background ${color}`}
            accessibilityState={{ selected: current === color }}
            onPress={() => set(color)}
            style={({ pressed }) => [
              styles.color,
              { backgroundColor: color },
              current === color && styles.selected,
              pressed && styles.pressed,
            ]}
          />
        ))}
      </Row>
      <ColorField
        label="Any colour"
        value={clear ? '#000000' : comp.background}
        onBegin={gesture.begin}
        onChange={set}
        onEnd={gesture.end}
      />
      <Hint>The background shows wherever no clip covers the canvas.</Hint>
    </PanelBody>
  );
}

const styles = StyleSheet.create({
  color: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  none: { backgroundColor: theme.surface2 },
  selected: { borderWidth: 2.5, borderColor: theme.accent },
  pressed: { opacity: 0.6 },
});
