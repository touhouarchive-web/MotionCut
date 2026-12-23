import { memo, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Icon, tokens, Txt, useBackHandler, useTheme } from '@/ui';

export type MenuItem = {
  id: string;
  label: string;
  /** Small second line. */
  hint?: string;
  icon: string;
  /** Of the icon alone. */
  iconColor?: string;
  disabled?: boolean;
  /** Tick on the right, for switches. */
  checked?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  /** Opens these in place of the menu. */
  items?: MenuItem[];
};

type Props = {
  visible: boolean;
  onClose: () => void;
  items: MenuItem[];
  side: 'left' | 'right';
  /** Distance from the side, dp. */
  inset?: number;
  /** Either edge can be fixed; the menu is never taller than `maxHeight`. */
  top?: number;
  bottom?: number;
  maxHeight: number;
  width?: number;
  testID?: string;
};

const MENU = '#333750';
const ROW = 42;

/** Icon and label rows on a rounded panel at the edge of the screen. A tap beside it closes it. */
export const Popover = memo(function Popover({ visible, onClose, items, side, inset = 0, top, bottom, maxHeight, width = 236, testID }: Props) {
  const theme = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);
  const parent = openId === null ? null : (items.find((item) => item.id === openId) ?? null);
  useEffect(() => {
    if (!visible) setOpenId(null);
  }, [visible]);
  useBackHandler(visible, () => (parent ? setOpenId(null) : onClose()));
  if (!visible) return null;
  const shown = parent?.items ?? items;
  return (
    <View style={styles.host}>
      <Pressable style={styles.outside} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" />
      <Animated.View
        entering={FadeIn.duration(120)}
        exiting={FadeOut.duration(90)}
        testID={testID}
        accessibilityRole="menu"
        style={[
          styles.menu,
          { width, maxHeight, top, bottom },
          side === 'left' ? { left: inset } : { right: inset },
          inset === 0 && (side === 'right' ? styles.dockRight : styles.dockLeft),
        ]}
      >
        {/* Each list starts at its top. */}
        <ScrollView key={openId} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {parent ? (
            <Row item={{ id: 'back', label: parent.label, icon: 'lucide:chevron-left' }} onPress={() => setOpenId(null)} dim />
          ) : null}
          {shown.map((item) => (
            <Row
              key={item.id}
              item={item}
              onPress={() => {
                if (item.items) {
                  setOpenId(item.id);
                  return;
                }
                onClose();
                item.onPress?.();
              }}
              tint={item.destructive ? theme.danger : undefined}
            />
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
});

function Row({ item, onPress, tint, dim = false }: { item: MenuItem; onPress: () => void; tint?: string; dim?: boolean }) {
  const theme = useTheme();
  const color = item.disabled ? '#737893' : (tint ?? (dim ? theme.textDim : theme.text));
  return (
    <Pressable
      onPress={onPress}
      disabled={item.disabled}
      testID={`menu-${item.id}`}
      accessibilityRole="menuitem"
      accessibilityLabel={item.label}
      accessibilityHint={item.hint}
      accessibilityState={{ disabled: item.disabled, checked: item.checked }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Icon name={item.icon} size={22} color={item.iconColor ?? color} />
      <View style={styles.text}>
        <Txt size="md" color={color} numberOfLines={1}>
          {item.label}
        </Txt>
        {item.hint ? (
          <Txt size="xs" color={item.disabled ? color : theme.textDim} numberOfLines={1}>
            {item.hint}
          </Txt>
        ) : null}
      </View>
      {item.checked ? <Icon name="lucide:check" size={18} color={theme.accent} /> : null}
      {item.items ? <Icon name="lucide:chevron-right" size={18} color={color} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  host: { ...StyleSheet.absoluteFill, zIndex: 40 },
  // Not quite transparent: on Android, gestures go through views without a background.
  outside: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20, 23, 32, 0.01)' },
  menu: { position: 'absolute', backgroundColor: MENU, borderRadius: 10, overflow: 'hidden', elevation: 12 },
  dockRight: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  dockLeft: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  list: { paddingVertical: tokens.space.xs },
  row: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: tokens.space.lg, paddingHorizontal: tokens.space.lg, paddingVertical: 4 },
  pressed: { backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  text: { flex: 1, minWidth: 0 },
});
