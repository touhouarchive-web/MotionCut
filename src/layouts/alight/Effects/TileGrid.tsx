import { memo, type ReactElement, useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { haptics, Icon, toast, Txt, useTheme } from '@/ui';

import type { MenuItem } from '../../effects/catalog';
import { toggleFavourite, useMenuStore } from '../../effects/menuStore';
import { isHeavy, movesByItself } from '../../effects/motion';
import { inRows, rowTops } from '../../effects/rows';
import { Spotlight } from '../../effects/Spotlight';
import { TilePicture } from '../../effects/TilePicture';
import { useTour } from '../../effects/useTour';
import { Wall, type WallPlace } from '../../effects/Wall';
import { paintingOf, shotRequest } from './pictures';
import { itemShot } from './samples';

export type Shelf = { label: string; items: readonly MenuItem[] };

const HEADING = 36;
const LABEL = 34;
const RADIUS = 5;

/** Holding a tile adds it to the favourites or takes it out again. */
export function useFavouriteHold(item: MenuItem): () => void {
  return useCallback(() => {
    haptics.impact();
    toast(useMenuStore.getState().favourites.includes(item.id) ? 'Removed from favourites' : 'Added to favourites');
    void toggleFavourite(item.id);
  }, [item]);
}

type Props = { shelves: readonly Shelf[]; width: number; columns: number; bottomInset: number; onPick: (item: MenuItem) => void };
type Row = { heading: string; count: number } | { cells: MenuItem[] };

/** Pictures with a name under them, in groups: for looks and filters, where the picture says it all. */
export const TileGrid = memo(function TileGrid({ shelves, width, columns, bottomInset, onPick }: Props) {
  const theme = useTheme();
  const cell = width / (columns + 0.12);
  const side = Math.round(cell * 0.88);
  const left = (width - cell * columns) / 2 + (cell - side) / 2;
  const favourites = useMenuStore((s) => s.favourites);
  const rows = useMemo<Row[]>(
    () => shelves.flatMap(({ label, items }): Row[] => [{ heading: label, count: items.length }, ...inRows(items, columns).map((cells) => ({ cells }))]),
    [shelves, columns],
  );
  const heights = useMemo(() => rows.map((row) => ('heading' in row ? HEADING : side + LABEL)), [rows, side]);
  const renderRow = useCallback(
    (index: number, place: WallPlace): ReactElement => {
      const row = rows[index];
      if (!row) return <View />;
      if ('heading' in row) {
        return (
          <View style={[styles.heading, { paddingHorizontal: left }]}>
            <Txt weight="semibold">{row.heading}</Txt>
            <Txt size="sm" color={theme.textFaint}>
              {row.count}
            </Txt>
          </View>
        );
      }
      return (
        <View style={[styles.row, { paddingLeft: left, gap: cell - side }]}>
          {row.cells.map((item, column) => (
            <GridTile key={column} item={item} side={side} row={index} place={place} favourite={favourites.includes(item.id)} onPick={onPick} />
          ))}
        </View>
      );
    },
    [rows, left, cell, side, favourites, onPick, theme],
  );
  const places = useMemo(() => {
    const tops = rowTops(heights);
    return rows.flatMap((row, r) =>
      'heading' in row ? [] : row.cells.flatMap((item, column) => (movesByItself(item) ? [{ item, x: left + column * cell, y: tops[r]!, height: side }] : [])),
    );
  }, [rows, heights, left, cell, side]);
  const tour = useTour(places, true);
  const shown = tour.current;
  const painting = useMemo(() => (shown ? paintingOf(itemShot(shown.item), side, side) : null), [shown, side]);
  return (
    <View style={styles.fill}>
      <Wall heights={heights} renderRow={renderRow} footer={bottomInset + 8} onRest={tour.onRest} style={styles.fill} testID="effect-list" />
      {shown && painting ? (
        <Spotlight key={shown.item.id} painting={painting} left={shown.x} top={shown.y - tour.offset} width={side} height={side} radius={RADIUS} />
      ) : null}
    </View>
  );
});

type TileProps = { item: MenuItem; side: number; row: number; place: WallPlace; favourite: boolean; onPick: (item: MenuItem) => void };

const GridTile = memo(function GridTile({ item, side, row, place, favourite, onPick }: TileProps) {
  const theme = useTheme();
  const hold = useFavouriteHold(item);
  const request = useMemo(() => shotRequest(item.id, () => itemShot(item), side, side), [item, side]);
  const urgency = useCallback(() => place.rank(row, isHeavy(item)), [place, row, item]);
  return (
    <Pressable
      onPress={() => onPick(item)}
      onLongPress={hold}
      delayLongPress={350}
      style={({ pressed }) => [{ width: side }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityHint="Hold to add to or remove from favourites"
      testID={`effect-${item.id}`}
    >
      <TilePicture request={request} urgency={urgency} width={side} height={side} radius={RADIUS} color="#2B2E3D" icon={item.icon} iconColor={theme.textFaint} />
      {favourite ? (
        <View style={styles.heart}>
          <Icon name="heart" size={12} color={theme.accent} />
        </View>
      ) : null}
      <Txt size="sm" align="center" numberOfLines={1} color={theme.text} style={styles.name}>
        {item.label}
      </Txt>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { height: HEADING, flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row' },
  name: { marginTop: 5 },
  pressed: { opacity: 0.6 },
  heart: {
    position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(10, 12, 20, 0.6)',
  },
});
