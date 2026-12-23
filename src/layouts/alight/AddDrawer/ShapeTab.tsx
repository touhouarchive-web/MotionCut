import { useMemo, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { createShapeLayer } from '@/engine/factories';
import type { ShapeLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, toast, useTheme } from '@/ui';

import { asOneStep } from '../common/actions';
import { getComp, getLayer, useCompSize } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { shoot, type Shot } from '../Pictures/scene';
import { type PlacedShot, ShotGrid } from '../Pictures/ShotGrid';
import { useAlightUi } from '../state/alightUi';
import type { TabProps } from './AddDrawer';
import { type ShapeDef, shapeRecipe, SHAPES, SHAPES_PER_PAGE } from './shapeLibrary';

const COLUMNS = 6;
const ROWS = SHAPES_PER_PAGE / COLUMNS;
const DOTS = 14;
const SILHOUETTE = '#BCBDC1';
const PALETTE = ['#3DDC84', '#38BDF8', '#FF6B5E', '#FFC24B', '#7C5CFF', '#F26DB4'];
const PAGES = Array.from({ length: Math.ceil(SHAPES.length / SHAPES_PER_PAGE) }, (_, i) => SHAPES.slice(i * SHAPES_PER_PAGE, (i + 1) * SHAPES_PER_PAGE));

/** A shape as it will be, in the grey of the drawer. Its box is two thirds of the picture's width. */
function silhouette(def: ShapeDef): Shot {
  const { kind, path, values, line } = shapeRecipe(def, 200, SILHOUETTE);
  const layer = createShapeLayer(kind, path);
  const { shape, fill, stroke, transform } = layer;
  transform.x.value = transform.y.value = 0;
  fill.color.value = stroke.color.value = SILHOUETTE;
  if (line) {
    fill.type = 'none';
    stroke.enabled = true;
  }
  const put = (target: { value: number }, key: string) => {
    const value = values[key];
    if (typeof value === 'number') target.value = value;
  };
  put(shape.width, 'shape.width');
  put(shape.height, 'shape.height');
  put(shape.cornerRadius, 'shape.cornerRadius');
  put(shape.points, 'shape.points');
  put(shape.innerRadius, 'shape.innerRadius');
  put(stroke.width, 'stroke.width');
  put(stroke.trimStart, 'stroke.trimStart');
  put(stroke.trimEnd, 'stroke.trimEnd');
  return shoot({ width: 300, height: 300 }, () => [layer]);
}
let pictures: Shot[][] | null = null;
const silhouettes = () => (pictures ??= PAGES.map((page) => page.map(silhouette)));

export function ShapeTab({ width, height }: TabProps) {
  const theme = useTheme();
  const { getTime } = usePlayback();
  const canvas = useCompSize();
  const [page, setPage] = useState(0);
  const inset = Math.round(width * 0.031);
  const cell = (width - inset * 2) / COLUMNS;
  const pitch = (height - DOTS) / ROWS;
  const side = Math.min(cell, pitch);

  const pages = useMemo<PlacedShot[][]>(
    () =>
      silhouettes().map((shots) =>
        shots.map((shot, i) => ({
          shot,
          x: inset + (i % COLUMNS) * cell + (cell - side) / 2,
          y: Math.floor(i / COLUMNS) * pitch + (pitch - side) / 2,
          width: side,
          height: side,
        })),
      ),
    [cell, inset, pitch, side],
  );

  const add = useGuarded((def: ShapeDef) => {
    const store = useProjectStore.getState();
    const size = Math.round(Math.min(canvas.width, canvas.height) * 0.4);
    const time = getTime();
    const color = PALETTE[Object.keys(getComp()?.layers ?? {}).length % PALETTE.length]!;
    const { kind, path, values, line } = shapeRecipe(def, size, color);
    const added = asOneStep(() => {
      const id = store.addShapeLayer(kind, path, { start: time, name: def.label });
      const layer = getLayer(id);
      if (layer?.type !== 'shape') return false;
      store.updateLayer<ShapeLayer>(id, { fill: { ...layer.fill, type: line ? 'none' : 'solid' }, stroke: { ...layer.stroke, enabled: line } });
      // A path keeps the place it was drawn at. These come out in the middle, at round numbers.
      store.setProperties(id, { ...values, 'transform.x': 0, 'transform.y': 0 }, time);
      return true;
    });
    if (!added) {
      toast('The shape could not be added here', { kind: 'error' });
      return;
    }
    useAlightUi.getState().closeAdd();
    haptics.tick();
  });

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== page) setPage(next);
  };
  return (
    <View style={{ width, height }}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} testID="alight-shape-pages">
        {PAGES.map((shapes, p) => (
          <View key={p} style={{ width, height: height - DOTS }}>
            {/* The neighbours are drawn too, so that a swipe never shows an empty page. */}
            {Math.abs(p - page) <= 1 ? <ShotGrid shots={pages[p]!} width={width} height={height - DOTS} radius={0} /> : null}
            {shapes.map((def, i) => (
              <Pressable
                key={def.id}
                onPress={() => add.run(def)}
                style={({ pressed }) => [
                  styles.shape,
                  { left: inset + (i % COLUMNS) * cell, top: Math.floor(i / COLUMNS) * pitch, width: cell, height: pitch },
                  pressed && { backgroundColor: theme.raised },
                ]}
                accessibilityRole="button"
                accessibilityLabel={def.label}
                testID={`alight-shape-${def.id}`}
              />
            ))}
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots} pointerEvents="none">
        {PAGES.map((_, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: i === page ? theme.text : theme.textFaint }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shape: { position: 'absolute', borderRadius: 6, opacity: 0.999 },
  dots: { height: DOTS, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 3, marginTop: 3 },
});
