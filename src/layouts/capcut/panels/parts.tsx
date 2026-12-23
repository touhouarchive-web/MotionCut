import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import type { ID } from '@/engine/types';
import type { SliderProps } from '@/ui';
import { capcutTheme as theme, Icon, Slider, tokens, Txt } from '@/ui';

import { look } from '../look';

/** Every panel gets the layer it edits; project panels ignore it. */
export type PanelProps = { layerId: ID | null };

export const LABEL_WIDTH = 86;

/** Scrolling body of a panel. */
export function PanelBody({ children, gap = 6 }: { children?: ReactNode; gap?: number }) {
  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.body, { gap }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

/** Tiles in a row that scrolls sideways. */
export function TileRow({ children, inset = 14 }: { children?: ReactNode; inset?: number }) {
  return (
    <ScrollView
      horizontal
      style={styles.noGrow}
      contentContainerStyle={[styles.tileRow, { paddingHorizontal: inset }]}
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

export function Tile({
  icon,
  label,
  selected = false,
  onPress,
  children,
  disabled = false,
  badge,
  testID,
}: {
  icon?: string;
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** Replaces the icon: a drawn preview. */
  children?: ReactNode;
  disabled?: boolean;
  badge?: string;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={[styles.tileFace, selected && styles.tileSelected]}>
        {children ?? (icon ? <Icon name={icon} size={24} color={selected ? '#FFFFFF' : look.glyph} /> : null)}
        {badge ? (
          <View style={styles.badge}>
            <Txt size="xs" weight="bold" color={theme.accentText}>
              {badge}
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt size="xs" color={selected ? theme.text : theme.textDim} numberOfLines={2} align="center" style={styles.tileLabel}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Slider for a plain (not keyframable) value. Same look as a PropertySlider row. */
export function FieldSlider({ label, disabled, ...slider }: { label: string } & SliderProps) {
  return (
    <View style={styles.fieldRow}>
      <Txt size="sm" color={disabled ? theme.textFaint : theme.textDim} numberOfLines={1} style={styles.fieldLabel}>
        {label}
      </Txt>
      <View style={styles.flex}>
        <Slider accessibilityLabel={label} disabled={disabled} {...slider} />
      </View>
    </View>
  );
}

export function Hint({ children, icon }: { children: ReactNode; icon?: string }) {
  return (
    <View style={styles.hint}>
      {icon ? <Icon name={icon} size={18} color={theme.textFaint} /> : null}
      <Txt size="sm" dim align="center" style={styles.hintText}>
        {children}
      </Txt>
    </View>
  );
}

export function Heading({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.heading}>
      <Txt size="sm" weight="semibold" dim>
        {children}
      </Txt>
      {right}
    </View>
  );
}

export function Row({ children, wrap = false }: { children?: ReactNode; wrap?: boolean }) {
  return <View style={[styles.row, wrap && styles.wrap]}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  noGrow: { flexGrow: 0, flexShrink: 0 },
  body: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 18 },
  tileRow: { gap: 8, alignItems: 'flex-start', paddingVertical: 4 },
  tile: { width: 64, alignItems: 'center', gap: 4 },
  tileFace: {
    width: 60,
    height: 56,
    borderRadius: 8,
    backgroundColor: look.field,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  tileSelected: { borderColor: '#FFFFFF' },
  tileLabel: { width: 64, lineHeight: 12 },
  badge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.accent,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.35 },
  fieldRow: { minHeight: tokens.hit, flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldLabel: { width: LABEL_WIDTH },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 12 },
  hintText: { flexShrink: 1 },
  heading: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexWrap: 'wrap' },
});
