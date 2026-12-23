import type { ReactNode } from 'react';
import { memo, useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { FlatList } from 'react-native-gesture-handler';

import { Icon } from './Icon';
import type { TileGridItem, TileGridProps } from './props';
import { useTheme } from './theme';
import type { Theme } from './theme';
import { tileSize } from './tileLayout';
import { tokens } from './tokens';
import { Txt } from './Txt';

const RADIUS = 8;
const LABEL = 20;
const ROW_GAP = 12;
/** The selection ring sits this far outside the picture. */
const RING = 3;

type TileProps = {
  label: string;
  size: number;
  selected: boolean;
  disabled: boolean;
  icon: string | undefined;
  accessibilityLabel: string | undefined;
  picture: ReactNode;
  theme: Theme;
  testID: string;
  onPress: () => void;
  onLongPress: (() => void) | undefined;
};

function Tile({ label, size, selected, disabled, icon, accessibilityLabel, picture, theme, testID, onPress, onLongPress }: TileProps) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [{ width: size }, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={[styles.face, { width: size, height: size, backgroundColor: theme.raised }]}>
        {picture ?? (icon ? <Icon name={icon} size={26} color={theme.text} /> : null)}
      </View>
      {selected ? (
        <View
          pointerEvents="none"
          style={[styles.ring, { width: size + RING * 2, height: size + RING * 2, borderColor: theme.text }]}
        />
      ) : null}
      <Txt size="sm" align="center" numberOfLines={1} color={selected ? theme.text : theme.textDim} style={styles.label}>
        {label}
      </Txt>
    </Pressable>
  );
}

type Cell<T> = { key: string; item: T | null };

function TileGridInner<T extends TileGridItem>({
  items,
  selectedId,
  onSelect,
  onLongPress,
  noneLabel,
  renderTile,
  columns = 4,
  inset = 14,
  bottomInset = 0,
  header = null,
  emptyText,
  testID,
}: TileGridProps<T>) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const { size, gap } = tileSize(width, columns, inset);

  const cells = useMemo<Cell<T>[]>(() => {
    const own = items.map((item) => ({ key: item.id, item }));
    return noneLabel === undefined ? own : [{ key: 'tile-none', item: null }, ...own];
  }, [items, noneLabel]);

  const renderCell = useCallback(
    ({ item: cell }: { item: Cell<T> }) => {
      const { item } = cell;
      return (
        <Tile
          testID={item ? `tile-${item.id}` : 'tile-none'}
          label={item ? item.label : (noneLabel ?? '')}
          size={size}
          selected={item ? item.id === selectedId : selectedId === null}
          disabled={item?.disabled ?? false}
          icon={item ? item.icon : 'lucide:ban'}
          accessibilityLabel={item?.accessibilityLabel}
          picture={item ? renderTile?.(item, size) : null}
          theme={theme}
          onPress={() => onSelect(item)}
          onLongPress={item && onLongPress ? () => onLongPress(item) : undefined}
        />
      );
    },
    [noneLabel, onLongPress, onSelect, renderTile, selectedId, size, theme],
  );

  return (
    <View style={styles.root} testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {size > 0 ? (
        <FlatList
          // FlatList can't change its number of columns while mounted.
          key={columns}
          data={cells}
          numColumns={columns}
          renderItem={renderCell}
          keyExtractor={(cell) => cell.key}
          getItemLayout={
            header
              ? undefined
              : (_, index) => {
                  // With several columns FlatList asks about rows.
                  const row = size + LABEL + ROW_GAP;
                  return { length: row, offset: TOP + row * index, index };
                }
          }
          initialNumToRender={columns * 4}
          maxToRenderPerBatch={columns * 2}
          windowSize={3}
          removeClippedSubviews={Platform.OS === 'android'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={header}
          ListFooterComponent={
            emptyText && items.length === 0 ? (
              <Txt dim align="center" style={styles.empty}>
                {emptyText}
              </Txt>
            ) : null
          }
          columnWrapperStyle={columns > 1 ? { gap, marginBottom: ROW_GAP } : undefined}
          contentContainerStyle={{ paddingHorizontal: inset, paddingTop: TOP, paddingBottom: bottomInset + tokens.space.sm }}
        />
      ) : null}
    </View>
  );
}

export const TileGrid = memo(TileGridInner) as typeof TileGridInner;

const TOP = 12;

const styles = StyleSheet.create({
  root: { flex: 1 },
  face: { borderRadius: RADIUS, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: -RING, top: -RING, borderRadius: RADIUS + RING, borderWidth: 1.5 },
  label: { height: LABEL, paddingTop: 5, lineHeight: 14 },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.35 },
  empty: { paddingVertical: tokens.space.xl },
});
