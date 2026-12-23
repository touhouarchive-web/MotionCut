import { memo, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';

import type { EffectCategory } from '@/engine/effectRegistry';
import { LOOK_GROUPS } from '@/engine/effects/looks';
import { useProjectStore } from '@/engine/useProjectStore';
import { ErrorBoundary, haptics, Icon, IconButton, SearchField, toast, Txt, useBackHandler, useTheme } from '@/ui';

import { categoriesOf, EFFECT_ITEMS, FILTER_GROUPS, FILTER_ITEMS, LOOK_ITEMS, MENU_ITEMS, type MenuItem, menuItems, searchMenu } from '../../effects/catalog';
import { loadMenu, rememberUse, useMenuStore } from '../../effects/menuStore';
import { TilePicture } from '../../effects/TilePicture';
import { useSingleSelection } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import type { Shot } from '../Pictures/scene';
import { useAlightUi } from '../state/alightUi';
import { DetailList } from './DetailList';
import { shotRequest } from './pictures';
import { recentItems } from './recentEffects';
import { categoryShot, filtersShot, itemShot, looksShot } from './samples';
import { type Shelf, TileGrid, useFavouriteHold } from './TileGrid';

const FEATURED = [
  'look:afterglow', 'chillShake', 'glow', 'lightLeak', 'chromaKey', 'colorAdjust', 'glitch', 'directionalBlur', 'filter:tealOrange', 'dropShadow',
];

type Props = { width: number; topInset: number; bottomInset: number };
/** A category, or one of the two that aren't effects. */
type PageId = EffectCategory | 'looks' | 'filters';

/** Every effect as a picture, over the whole screen. */
export const EffectBrowser = memo(function EffectBrowser(props: Props) {
  const open = useAlightUi((s) => s.browser);
  const layerId = useSingleSelection();
  if (!open || !layerId) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.top]} entering={SlideInDown.duration(200)} exiting={SlideOutDown.duration(170)}>
      <ErrorBoundary name="Effects">
        <Browser layerId={layerId} {...props} />
      </ErrorBoundary>
    </Animated.View>
  );
});

const LOOK_SHELVES: Shelf[] = LOOK_GROUPS.map((g) => ({ label: g.label, items: LOOK_ITEMS.filter((i) => i.group === g.id) })).filter((s) => s.items.length > 0);
const FILTER_SHELVES: Shelf[] = FILTER_GROUPS.map((g) => ({ label: g.label, items: FILTER_ITEMS.filter((i) => i.group === g.id) })).filter((s) => s.items.length > 0);
const CATEGORIES = categoriesOf(EFFECT_ITEMS).map((c) => ({ ...c, items: EFFECT_ITEMS.filter((i) => i.group === c.id) }));

function Browser({ layerId, width, topInset, bottomInset }: Props & { layerId: string }) {
  const theme = useTheme();
  const setBrowser = useAlightUi((s) => s.setBrowser);
  const setEffect = useAlightUi((s) => s.setEffect);
  const [page, setPage] = useState<PageId | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  useEffect(() => void loadMenu(), []);
  const close = () => setBrowser(false);
  useBackHandler(true, close);
  useBackHandler(page !== null, () => setPage(null));
  useBackHandler(query !== null, () => setQuery(null));

  const { run: pick } = useGuarded((item: MenuItem) => {
    const ids = useProjectStore.getState().applyEffects(layerId, item.steps);
    close();
    if (ids.length === 0) {
      toast('This layer is locked or can’t have effects', { kind: 'error' });
      return;
    }
    void rememberUse(item.id);
    setEffect(ids[0]!);
    haptics.tick();
    if (ids.length > 1) toast(`${item.label}: ${ids.length} effects added`);
  });

  const found = useMemo(() => searchMenu(MENU_ITEMS, query ?? ''), [query]);
  const category = CATEGORIES.find((c) => c.id === page);
  const inside = query !== null || page !== null;
  const back = query !== null ? () => setQuery(null) : page !== null ? () => setPage(null) : close;
  const title = category?.label ?? (page === 'looks' ? 'Looks' : page === 'filters' ? 'Filters' : 'Effects');

  let body: ReactNode;
  if (query !== null) {
    body =
      found.length > 0 ? (
        <DetailList key="search" items={found} bottomInset={bottomInset} onPick={pick} />
      ) : (
        <Txt dim align="center" style={styles.nothing}>
          {query.trim() === '' ? 'Try “shake”, “anime” or “neon”.' : 'No effect matches that search.'}
        </Txt>
      );
  } else if (category) {
    body = <DetailList key={category.id} items={category.items} bottomInset={bottomInset} onPick={pick} />;
  } else if (page !== null) {
    body = <TileGrid key={page} shelves={page === 'looks' ? LOOK_SHELVES : FILTER_SHELVES} width={width} columns={3} bottomInset={bottomInset} onPick={pick} />;
  } else {
    body = (
      <ScrollView contentContainerStyle={{ paddingBottom: bottomInset }}>
        <Featured width={width} onPick={pick} />
        <Shortcuts width={width} onPick={pick} />
        <Categories width={width} onOpen={setPage} />
      </ScrollView>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: PANEL, paddingTop: topInset }]} testID="alight-effect-browser">
      <View style={styles.header}>
        <IconButton
          icon={inside ? 'lucide:arrow-left' : 'lucide:x'}
          size={26}
          onPress={back}
          accessibilityLabel={inside ? 'Back to all effects' : 'Close'}
          testID="alight-browser-back"
        />
        {query === null ? (
          <>
            <Txt size="lg" align="center" numberOfLines={1} style={styles.title}>
              {title}
            </Txt>
            <IconButton icon="lucide:search" size={24} onPress={() => setQuery('')} accessibilityLabel="Search effects" testID="alight-browser-search" />
          </>
        ) : (
          <SearchField
            value={query} onChange={setQuery} placeholder={`Search ${MENU_ITEMS.length} effects and looks`} autoFocus style={styles.search}
            testID="alight-browser-query"
          />
        )}
      </View>
      <View style={[styles.fill, { backgroundColor: theme.bg }]}>{body}</View>
    </View>
  );
}

type PickProps = { width: number; onPick: (item: MenuItem) => void };

/** Big tiles that scroll sideways. */
function Featured({ width, onPick }: PickProps) {
  const items = useMemo(() => menuItems(FEATURED), []);
  const side = Math.round(width * 0.293);
  const inset = Math.round(width * 0.0185);
  const gap = Math.round(width * 0.052);
  /** Tiles that have been on screen, and one more. The others have no picture yet. */
  const [reached, setReached] = useState(() => Math.ceil(width / (side + gap)) + 1);
  return (
    <ScrollView
      horizontal
      scrollEventThrottle={50}
      onScroll={(e) => {
        const last = Math.ceil((e.nativeEvent.contentOffset.x + width) / (side + gap)) + 1;
        setReached((old) => Math.max(old, last));
      }}
      showsHorizontalScrollIndicator={false}
      style={styles.featured}
      contentContainerStyle={{ paddingHorizontal: inset, gap, paddingTop: Math.round(width * 0.05), paddingBottom: Math.round(width * 0.03) }}
    >
      {items.map((item, i) => (
        <PictureTile key={item.id} item={item} side={side} order={i} label="sm" shown={i < reached} onPick={onPick} testID={`featured-${item.id}`} />
      ))}
    </ScrollView>
  );
}

type TileProps = { item: MenuItem; side: number; order: number; label: 'xs' | 'sm'; shown?: boolean; onPick: (item: MenuItem) => void; testID: string };
const PictureTile = memo(function PictureTile({ item, side, order, label, shown = true, onPick, testID }: TileProps) {
  const theme = useTheme();
  const hold = useFavouriteHold(item);
  const request = useMemo(() => (shown ? shotRequest(item.id, () => itemShot(item), side, side) : null), [item, side, shown]);
  const urgency = useCallback(() => order, [order]);
  return (
    <Pressable
      onPress={() => onPick(item)}
      onLongPress={hold}
      delayLongPress={350}
      style={({ pressed }) => [{ width: side }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      testID={testID}
    >
      <TilePicture request={request} urgency={urgency} width={side} height={side} radius={5} color="#2B2E3D" icon={item.icon} iconColor={theme.textFaint} />
      <Txt size={label} align="center" numberOfLines={1} color={theme.text} style={styles.name}>
        {item.label}
      </Txt>
    </Pressable>
  );
});

/** Small tiles: what was used lately, or the favourites. */
function Shortcuts({ width, onPick }: PickProps) {
  const theme = useTheme();
  const loaded = useMenuStore((s) => s.loaded);
  const favourites = useMenuStore((s) => s.favourites);
  const [chosen, setChosen] = useState<'recent' | 'favourites' | null>(null);
  // Once per opening, so that nothing moves; `loaded`: the saved ones have arrived.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recent = useMemo(() => recentItems(8), [loaded]);
  const liked = useMemo(() => menuItems(favourites), [favourites]);
  const shown = chosen ?? (recent.length > 0 || liked.length === 0 ? 'recent' : 'favourites');
  if (recent.length === 0 && liked.length === 0) return null;
  const items = shown === 'recent' ? recent : liked;
  const cell = width / 4.12;
  const side = Math.round(cell * 0.72);
  return (
    <View style={styles.shortcuts}>
      <View style={[styles.wrap, { paddingLeft: (width - cell * 4) / 2 + (cell - side) / 2, columnGap: cell - side }]}>
        {items.length > 0 ? (
          items.map((item, i) => <PictureTile key={item.id} item={item} side={side} order={20 + i} label="xs" onPick={onPick} testID={`effect-${item.id}`} />)
        ) : (
          <Txt size="sm" dim style={styles.hint}>
            {shown === 'recent' ? 'What you use shows up here.' : 'Hold a tile to keep it here.'}
          </Txt>
        )}
      </View>
      <View style={styles.switch}>
        <IconButton
          icon="lucide:clock" size={15} color={theme.textDim} active={shown === 'recent'} onPress={() => setChosen('recent')}
          accessibilityLabel="Used lately" testID="alight-recent"
        />
        <IconButton
          icon="lucide:heart" size={15} color={theme.textDim} active={shown === 'favourites'} onPress={() => setChosen('favourites')}
          accessibilityLabel="Favourites" testID="alight-favourites"
        />
      </View>
    </View>
  );
}

const GAP = 1.5;
const WIDE_TILES: { id: PageId; label: string; count: number; shot: () => Shot }[] = [
  { id: 'looks', label: 'Looks', count: LOOK_ITEMS.length, shot: looksShot },
  { id: 'filters', label: 'Filters', count: FILTER_ITEMS.length, shot: filtersShot },
  ...CATEGORIES.map((c) => ({ id: c.id, label: c.label, count: c.items.length, shot: () => categoryShot(c.id) })),
];

function Categories({ width, onOpen }: { width: number; onOpen: (page: PageId) => void }) {
  const w = (width - GAP * 3) / 2;
  const h = Math.round(width * 0.166);
  return (
    <View style={styles.categories}>
      {WIDE_TILES.map((tile, i) => (
        <CategoryTile key={tile.id} tile={tile} width={w} height={h} order={40 + i} onOpen={onOpen} />
      ))}
    </View>
  );
}

function CategoryTile({ tile, width, height, order, onOpen }: { tile: (typeof WIDE_TILES)[number]; width: number; height: number; order: number; onOpen: (page: PageId) => void }) {
  const request = useMemo(() => shotRequest(`category-${tile.id}`, tile.shot, width, height), [tile, width, height]);
  const urgency = useCallback(() => order, [order]);
  return (
    <Pressable
      onPress={() => onOpen(tile.id)}
      accessibilityRole="button"
      accessibilityLabel={`${tile.label}, ${tile.count}`}
      testID={`category-${tile.id}`}
      style={{ width, height }}
    >
      {({ pressed }) => (
        <>
          <TilePicture request={request} urgency={urgency} width={width} height={height} radius={0} color="#2B2E3D" />
          <View style={[StyleSheet.absoluteFill, styles.category, pressed && styles.categoryPressed]}>
            <Txt size="lg" weight="bold" align="center" numberOfLines={1} color="#FFFFFF">
              {tile.label}
            </Txt>
            <Txt size="xs" align="center" color="rgba(255, 255, 255, 0.72)">
              {tile.count}
            </Txt>
          </View>
        </>
      )}
    </Pressable>
  );
}

const PANEL = '#333750';
const styles = StyleSheet.create({
  top: { zIndex: 40 },
  fill: { flex: 1 },
  header: { height: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 },
  title: { flex: 1 },
  search: { flex: 1, marginRight: 8 },
  nothing: { paddingTop: 40, paddingHorizontal: 20 },
  featured: { backgroundColor: '#252839', flexGrow: 0 },
  shortcuts: { backgroundColor: PANEL, paddingTop: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  hint: { paddingVertical: 20 },
  switch: { flexDirection: 'row', justifyContent: 'center' },
  name: { marginTop: 6 },
  pressed: { opacity: 0.6 },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, padding: GAP },
  category: { alignItems: 'center', justifyContent: 'center', gap: 1, backgroundColor: 'rgba(16, 18, 28, 0.5)', paddingHorizontal: 6 },
  categoryPressed: { backgroundColor: 'rgba(16, 18, 28, 0.25)' },
});
