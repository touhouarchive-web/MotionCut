import { memo, type ReactElement, useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { EFFECTS } from '@/engine/effectRegistry';
import { haptics, IconButton, Txt, useTheme } from '@/ui';

import { FILTER_GROUPS, type MenuItem } from '../../effects/catalog';
import { toggleFavourite, useMenuStore } from '../../effects/menuStore';
import { isHeavy, movesByItself } from '../../effects/motion';
import { rowTops } from '../../effects/rows';
import { Spotlight } from '../../effects/Spotlight';
import { TilePicture } from '../../effects/TilePicture';
import { useTour } from '../../effects/useTour';
import { Wall, type WallPlace } from '../../effects/Wall';
import { paintingOf, shotRequest } from './pictures';
import { itemShot } from './samples';

const SIDE = 72;
const ROW = SIDE + 14;
const LEFT = 12;
const TOP = 6;
const RADIUS = 5;

/** What there is to set, or for a look what it is made of. */
function detailOf(item: MenuItem): string {
  if (item.kind === 'filter') return `Filter · ${FILTER_GROUPS.find((g) => g.id === item.group)?.label ?? ''}`;
  if (item.kind === 'look') return `Look · ${item.steps.map((s) => EFFECTS[s.type].label).join(' + ')}`;
  return EFFECTS[item.steps[0]!.type].params.map((p) => p.label).join(' · ');
}

type Props = { items: readonly MenuItem[]; bottomInset: number; onPick: (item: MenuItem) => void };

/** One effect per row: its picture, its name and what can be set. */
export const DetailList = memo(function DetailList({ items, bottomInset, onPick }: Props) {
  const favourites = useMenuStore((s) => s.favourites);
  const heights = useMemo(() => items.map(() => ROW), [items]);
  const renderRow = useCallback(
    (row: number, place: WallPlace): ReactElement => {
      const item = items[row];
      return item ? <DetailRow item={item} row={row} place={place} favourite={favourites.includes(item.id)} onPick={onPick} /> : <View />;
    },
    [items, favourites, onPick],
  );
  const places = useMemo(() => {
    const tops = rowTops(heights, TOP);
    return items.flatMap((item, i) => (movesByItself(item) ? [{ item, x: LEFT, y: tops[i]! + 7, height: SIDE }] : []));
  }, [items, heights]);
  const tour = useTour(places, true);
  const shown = tour.current;
  const painting = useMemo(() => (shown ? paintingOf(itemShot(shown.item), SIDE, SIDE) : null), [shown]);
  return (
    <View style={styles.fill}>
      <Wall
        heights={heights}
        renderRow={renderRow}
        header={<View style={styles.top} />}
        headerHeight={TOP}
        footer={bottomInset}
        onRest={tour.onRest}
        style={styles.fill}
        testID="effect-list"
      />
      {shown && painting ? (
        <Spotlight key={shown.item.id} painting={painting} left={shown.x} top={shown.y - tour.offset} width={SIDE} height={SIDE} radius={RADIUS} />
      ) : null}
    </View>
  );
});

type RowProps = { item: MenuItem; row: number; place: WallPlace; favourite: boolean; onPick: (item: MenuItem) => void };

const DetailRow = memo(function DetailRow({ item, row, place, favourite, onPick }: RowProps) {
  const theme = useTheme();
  const request = useMemo(() => shotRequest(item.id, () => itemShot(item), SIDE, SIDE), [item]);
  const urgency = useCallback(() => place.rank(row, isHeavy(item)), [place, row, item]);
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onPick(item)}
        style={({ pressed }) => [styles.press, pressed && { backgroundColor: theme.surface2 }]}
        accessibilityRole="button"
        accessibilityLabel={item.label}
        accessibilityHint={detailOf(item)}
        testID={`effect-${item.id}`}
      >
        <TilePicture request={request} urgency={urgency} width={SIDE} height={SIDE} radius={RADIUS} color="#2B2E3D" icon={item.icon} iconColor={theme.textFaint} />
        <View style={styles.words}>
          <Txt size="lg" weight="medium" numberOfLines={1}>
            {item.label}
          </Txt>
          <Txt size="sm" dim numberOfLines={2} style={styles.detail}>
            {detailOf(item)}
          </Txt>
        </View>
      </Pressable>
      <IconButton
        icon={favourite ? 'heart' : 'lucide:heart'}
        size={19}
        color={favourite ? theme.accent : theme.textFaint}
        width={48}
        onPress={() => {
          haptics.tick();
          void toggleFavourite(item.id);
        }}
        accessibilityLabel={favourite ? `Remove ${item.label} from favourites` : `Add ${item.label} to favourites`}
        testID={`like-${item.id}`}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { height: TOP },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center' },
  press: { flex: 1, height: ROW, flexDirection: 'row', alignItems: 'center', gap: 13, paddingLeft: LEFT },
  words: { flex: 1, minWidth: 0, gap: 4 },
  detail: { lineHeight: 15 },
});
