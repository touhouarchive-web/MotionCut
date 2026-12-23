import { memo, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown, SlideOutDown } from 'react-native-reanimated';

import type { EffectCategory } from '@/engine/effectRegistry';
import { useProjectStore } from '@/engine/useProjectStore';
import { ErrorBoundary, haptics, Icon, IconButton, SearchField, toast, Txt, useBackHandler, useTheme } from '@/ui';

import { useSingleSelection } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { type PlacedShot, ShotGrid } from '../Pictures/ShotGrid';
import { useAlightUi } from '../state/alightUi';
import { recentEffects, rememberEffect } from './recentEffects';
import { categoryShot, EFFECT_CHOICES, type EffectChoice, effectShot } from './samples';

const CATEGORIES: { id: EffectCategory; label: string }[] = [
  { id: 'color', label: 'Colour & Light' },
  { id: 'edge', label: 'Edge & Shadow' },
  { id: 'blur', label: 'Blur' },
  { id: 'distort', label: 'Distort & Warp' },
  { id: 'stylize', label: 'Stylise' },
  { id: 'key', label: 'Matte & Key' },
];
const FEATURED = ['colorAdjust', 'chromaKey', 'directionalBlur', 'glow', 'wave', 'filter:tealOrange', 'glitch', 'dropShadow'];
const featured = FEATURED.flatMap((id) => EFFECT_CHOICES.find((c) => c.id === id) ?? []);

type Props = { width: number; topInset: number; bottomInset: number };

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

function Browser({ layerId, width, topInset, bottomInset }: Props & { layerId: string }) {
  const theme = useTheme();
  const setBrowser = useAlightUi((s) => s.setBrowser);
  const setEffect = useAlightUi((s) => s.setEffect);
  const [category, setCategory] = useState<EffectCategory | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [recent] = useState(() => recentEffects(8));
  const close = () => setBrowser(false);
  useBackHandler(true, close);
  useBackHandler(category !== null, () => setCategory(null));
  useBackHandler(query !== null, () => setQuery(null));

  const pick = useGuarded((choice: EffectChoice) => {
    const id = useProjectStore.getState().addEffect(layerId, choice.type, choice.preset);
    close();
    if (!id) {
      toast('This layer is locked or can’t have effects', { kind: 'error' });
      return;
    }
    rememberEffect(choice.id);
    setEffect(id);
    haptics.tick();
  });

  const found = useMemo(() => {
    const words = (query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length === 0 ? [] : EFFECT_CHOICES.filter((c) => words.every((w) => c.words.includes(w) || c.category.includes(w)));
  }, [query]);
  const inCategory = useMemo(() => EFFECT_CHOICES.filter((c) => c.category === category), [category]);
  const back = query !== null ? () => setQuery(null) : category !== null ? () => setCategory(null) : close;
  const title = CATEGORIES.find((c) => c.id === category)?.label ?? 'Effects';

  return (
    <View style={[styles.fill, { backgroundColor: PANEL, paddingTop: topInset }]} testID="alight-effect-browser">
      <View style={styles.header}>
        <IconButton
          icon={query !== null || category !== null ? 'lucide:arrow-left' : 'lucide:x'}
          size={26}
          onPress={back}
          accessibilityLabel={query !== null || category !== null ? 'Back to all effects' : 'Close'}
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
          <SearchField value={query} onChange={setQuery} placeholder="Search effects" autoFocus style={styles.search} testID="alight-browser-query" />
        )}
      </View>
      <ScrollView
        key={query !== null ? 'search' : (category ?? 'all')}
        style={{ backgroundColor: theme.bg }}
        contentContainerStyle={{ paddingBottom: bottomInset }}
        keyboardShouldPersistTaps="handled"
      >
        {query !== null ? (
          <View style={styles.page}>
            <Tiles choices={found} width={width} columns={4} onPick={pick.run} />
            {query.trim() !== '' && found.length === 0 ? (
              <Txt dim align="center" style={styles.nothing}>
                No effect matches that search.
              </Txt>
            ) : null}
          </View>
        ) : category !== null ? (
          <Animated.View entering={FadeIn.duration(150)} style={styles.page}>
            <Tiles choices={inCategory} width={width} columns={3} onPick={pick.run} />
          </Animated.View>
        ) : (
          <>
            <Featured width={width} onPick={pick.run} />
            {recent.length > 0 ? (
              <View style={styles.recent}>
                <Tiles choices={recent} width={width} columns={4} onPick={pick.run} />
                <View style={styles.clock} accessibilityLabel="Used lately">
                  <Icon name="lucide:clock" size={13} color={theme.accent} />
                </View>
              </View>
            ) : null}
            <Categories width={width} onOpen={setCategory} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

type PickProps = { width: number; onPick: (choice: EffectChoice) => void };

/** Big tiles that scroll sideways. */
function Featured({ width, onPick }: PickProps) {
  const theme = useTheme();
  const side = Math.round(width * 0.293);
  const pitch = Math.round(width * 0.345);
  const inset = Math.round(width * 0.0185);
  const total = inset * 2 + pitch * featured.length - (pitch - side);
  const height = Math.round(width * 0.474);
  const top = Math.round(width * 0.063);
  const shots = useMemo<PlacedShot[]>(
    () => featured.map((c, i) => ({ shot: effectShot(c.type, c.preset), x: inset + i * pitch, y: top, width: side, height: side })),
    [inset, pitch, side, top],
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ height, backgroundColor: '#252839' }}>
      <View style={{ width: total, height }}>
        <ShotGrid shots={shots} width={total} height={height} gradual />
        {featured.map((choice, i) => (
          <Pressable
            key={choice.id}
            onPress={() => onPick(choice)}
            style={({ pressed }) => [styles.tile, { left: inset + i * pitch, top, width: side, height: side + 30 }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            testID={`featured-${choice.id}`}
          >
            <Txt size="sm" align="center" numberOfLines={1} color={theme.text} style={{ marginTop: side + 8 }}>
              {choice.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

/** Square pictures with a name under them, in columns. */
function Tiles({ choices, width, columns, onPick }: PickProps & { choices: EffectChoice[]; columns: 3 | 4 }) {
  const theme = useTheme();
  const cell = width / (columns + 0.12);
  const side = Math.round(cell * (columns === 4 ? 0.72 : 0.84));
  const left = (width - cell * columns) / 2 + (cell - side) / 2;
  const pitch = side + 36;
  const height = Math.ceil(choices.length / columns) * pitch;
  const place = (i: number) => ({ x: Math.round(left + (i % columns) * cell), y: Math.floor(i / columns) * pitch });
  const shots = useMemo<PlacedShot[]>(
    () => choices.map((c, i) => ({ shot: effectShot(c.type, c.preset), ...place(i), width: side, height: side })),
    // `place` only depends on the width and the number of columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [choices, columns, side, width],
  );
  return (
    <View style={{ width, height }}>
      <ShotGrid shots={shots} width={width} height={height} gradual />
      {choices.map((choice, i) => {
        const { x, y } = place(i);
        return (
          <Pressable
            key={choice.id}
            onPress={() => onPick(choice)}
            style={({ pressed }) => [styles.tile, { left: x - (cell - side) / 2, top: y, width: cell, height: side + 30 }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            testID={`effect-${choice.id}`}
          >
            <Txt size="xs" align="center" numberOfLines={2} color={theme.text} style={{ marginTop: side + 5 }}>
              {choice.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const GAP = 1.5;
function Categories({ width, onOpen }: { width: number; onOpen: (category: EffectCategory) => void }) {
  const w = (width - GAP * 3) / 2;
  const h = Math.round(width * 0.166);
  const height = Math.ceil(CATEGORIES.length / 2) * (h + GAP) + GAP;
  const place = (i: number) => ({ x: GAP + (i % 2) * (w + GAP), y: GAP + Math.floor(i / 2) * (h + GAP) });
  const shots = useMemo<PlacedShot[]>(
    () => CATEGORIES.map((c, i) => ({ shot: categoryShot(c.id), ...place(i), width: w, height: h })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [h, w],
  );
  return (
    <View style={{ width, height }}>
      <ShotGrid shots={shots} width={width} height={height} radius={0} gradual />
      {CATEGORIES.map((category, i) => {
        const { x, y } = place(i);
        return (
          <Pressable
            key={category.id}
            onPress={() => onOpen(category.id)}
            style={({ pressed }) => [styles.tile, styles.category, { left: x - 1, top: y - 1, width: w + 2, height: h + 2 }, pressed && styles.categoryPressed]}
            accessibilityRole="button"
            testID={`category-${category.id}`}
          >
            <Txt size="lg" weight="bold" align="center" numberOfLines={1} color="#FFFFFF">
              {category.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const PANEL = '#333750';
const styles = StyleSheet.create({
  top: { zIndex: 40 },
  fill: { flex: 1 },
  header: { height: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 },
  title: { flex: 1 },
  search: { flex: 1, marginRight: 8 },
  page: { paddingTop: 14, minHeight: 200 },
  nothing: { paddingTop: 40 },
  recent: { backgroundColor: PANEL, paddingTop: 13, paddingBottom: 5 },
  clock: { alignItems: 'center' },
  tile: { position: 'absolute' },
  pressed: { opacity: 0.6 },
  category: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16, 18, 28, 0.56)', paddingHorizontal: 6 },
  categoryPressed: { backgroundColor: 'rgba(16, 18, 28, 0.3)' },
});
