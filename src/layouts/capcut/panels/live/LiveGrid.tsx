import { Canvas, ClipOp, createPicture, Picture, Skia, type SkImage } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { PixelRatio, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { drawScene } from '@/canvas/drawScene';
import { type FontMap, useFontMap } from '@/canvas/fonts';
import { capcutTheme as theme, Icon, Txt } from '@/ui';

import { look } from '../../look';
import { type LiveTile, SAMPLE_ID } from './scenes';

const COLUMNS = 4;
const MARGIN = 14;
const LABEL = 20;
const ROW_GAP = 12;
const RADIUS = 8;

type Place = { x: number; y: number };

/** All tiles in one picture. It is recorded in physical pixels, because the effects count them. */
function record(tiles: readonly LiveTile[], places: Place[], face: number, sample: SkImage | null, fonts: FontMap) {
  const density = PixelRatio.get();
  const side = Math.round(face * density);
  const images = sample ? { [SAMPLE_ID]: sample } : {};
  return createPicture((canvas) => {
    canvas.scale(1 / density, 1 / density);
    tiles.forEach((tile, i) => {
      const place = places[i];
      if (!tile.scene || !place) return;
      canvas.save();
      canvas.translate(Math.round(place.x * density), Math.round(place.y * density));
      canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, side, side), RADIUS * density, RADIUS * density), ClipOp.Intersect, true);
      drawScene({
        canvas, scene: tile.scene, compId: tile.scene.rootCompId, time: tile.time, width: side, height: side, frames: {},
        images, fonts, overrides: null,
      });
      canvas.restore();
    });
  });
}

/**
 * The kit's TileGrid with live pictures: each tile is drawn by the app's own
 * compositor. One canvas holds them all, where the kit would need one per tile,
 * and every canvas is a surface of its own on Android. It is drawn once; only a
 * new list or a new sample picture makes it draw again.
 */
export const LiveGrid = memo(function LiveGrid({
  tiles, selected, onPress, sample = null, framed = false, editable = false,
}: {
  tiles: readonly LiveTile[];
  /** Ids of the tiles in use. */
  selected: readonly string[];
  onPress: (id: string) => void;
  sample?: SkImage | null;
  /** Thin frames, for tiles that show words instead of pictures. */
  framed?: boolean;
  /** Selected tiles open their settings when tapped again, and say so. */
  editable?: boolean;
}) {
  const { width } = useWindowDimensions();
  const fonts = useFontMap();
  // The same proportions as the kit's TileGrid.
  const room = width - MARGIN * 2;
  const face = Math.floor(room / (COLUMNS + (COLUMNS - 1) / 7));
  const gap = (room - face * COLUMNS) / (COLUMNS - 1);
  const hasLabels = tiles.some((t) => t.label !== '');
  const pitch = face + (hasLabels ? LABEL : 0) + ROW_GAP;
  const height = Math.ceil(tiles.length / COLUMNS) * pitch;
  const places = useMemo(
    () => tiles.map((_, i) => ({ x: (i % COLUMNS) * (face + gap), y: Math.floor(i / COLUMNS) * pitch })),
    [tiles, face, gap, pitch],
  );
  const picture = useMemo(
    () => (fonts && tiles.some((t) => t.scene) ? record(tiles, places, face, sample, fonts) : null),
    [fonts, tiles, places, face, sample],
  );

  return (
    <View style={{ height, marginHorizontal: MARGIN, marginTop: 12 }}>
      {tiles.map((tile, i) => (
        <View
          key={`face-${tile.id}`}
          pointerEvents="none"
          style={[styles.face, framed ? styles.framed : styles.filled, { width: face, height: face, left: places[i]?.x, top: places[i]?.y }]}
        />
      ))}
      {picture ? (
        <Canvas style={{ position: 'absolute', left: 0, top: 0, width: room, height }} pointerEvents="none">
          <Picture picture={picture} />
        </Canvas>
      ) : null}
      {tiles.map((tile, i) => {
        const on = selected.includes(tile.id);
        return (
          <Pressable
            key={tile.id}
            testID={`tile-${tile.id}`}
            accessibilityRole="button"
            accessibilityLabel={tile.label || tile.id}
            accessibilityState={{ selected: on }}
            onPress={() => onPress(tile.id)}
            style={({ pressed }) => [
              styles.tile, { width: face, height: pitch - ROW_GAP, left: places[i]?.x, top: places[i]?.y }, pressed && styles.pressed,
            ]}
          >
            <View style={{ width: face, height: face, alignItems: 'center', justifyContent: 'center' }}>
              {on ? <View style={styles.ring} /> : null}
              {tile.scene ? null : <Icon name="lucide:ban" size={26} color={look.glyph} />}
              {on && editable && tile.scene ? (
                <View style={styles.adjust}>
                  <Icon name="lucide:sliders-horizontal" size={18} color="#FFFFFF" />
                </View>
              ) : null}
            </View>
            {tile.label ? (
              <Txt numberOfLines={1} align="center" color={on ? theme.text : theme.textDim} style={styles.label}>
                {tile.label}
              </Txt>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  face: { position: 'absolute', borderRadius: RADIUS },
  filled: { backgroundColor: look.field },
  framed: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#48484B' },
  tile: { position: 'absolute' },
  ring: { position: 'absolute', left: -3, top: -3, right: -3, bottom: -3, borderWidth: 1.5, borderColor: '#FFFFFF', borderRadius: RADIUS + 3 },
  adjust: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  label: { fontSize: 11, lineHeight: 14, marginTop: 5 },
  pressed: { opacity: 0.6 },
});
