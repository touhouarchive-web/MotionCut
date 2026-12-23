import { memo, type ReactElement, type Ref, useCallback, useEffect, useMemo, useState } from 'react';
import { PixelRatio, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { usePlayback } from '@/media/PlaybackProvider';
import { capcutTheme as theme, haptics, Icon, toast, Txt } from '@/ui';

import type { MenuItem } from '../../../effects/catalog';
import { toggleFavourite, useMenuStore } from '../../../effects/menuStore';
import { isHeavy, movesByItself } from '../../../effects/motion';
import { setPreviewPlaying } from '../../../effects/pictures/pictures';
import { inRows, rowTops } from '../../../effects/rows';
import { Spotlight } from '../../../effects/Spotlight';
import { TilePicture } from '../../../effects/TilePicture';
import { useTour } from '../../../effects/useTour';
import { Wall, type WallHandle, type WallPlace } from '../../../effects/Wall';
import { look } from '../../look';
import { requestFor, type Stage } from './stage';

const COLUMNS = 4;
const MARGIN = 14;
const LABEL = 20;
const ROW_GAP = 12;
const TOP = 12;
const HEADING = 30;
const RADIUS = 8;
/** Names reach a little into the gaps. */
const REACH = 5;
const DENSITY = PixelRatio.get();

/** Names that would be cut under a tile. */
const SHORT: Record<string, string> = {
  chromaticAberration: 'Colour split', gradientMap: 'Three-tone', posterInks: 'Four inks', colorPulse: 'Light pulse', blackWhite: 'Black & white',
  keepColor: 'Keep a colour', replaceColor: 'Swap a colour', tuneColor: 'Tune a colour', bulge: 'Bulge', squashStretch: 'Squash',
  handheld: 'Handheld', electricOutline: 'Electric', roundCorners: 'Corners', colorRangeKey: 'Range key', progressiveBlur: 'Progressive',
  twinkles: 'Stars',
};

/** Items under one heading. Without a label there is none. */
export type Shelf = { label: string | null; items: readonly MenuItem[] };
type Row = { heading: string } | { cells: (MenuItem | null)[] };

type Props = {
  shelves: readonly Shelf[];
  /** First tile: takes away what is there. Left out, there is none. */
  onNone?: () => void;
  onPress: (item: MenuItem) => void;
  /** Ids of the tiles in use; `tuned` is the one whose settings a second tap opens. */
  selected: readonly string[];
  tuned?: string | null;
  stage: Stage | null;
  /** Covered at the bottom, dp. */
  covered?: number;
  ref?: Ref<WallHandle>;
};

/** The tiles of a panel, four in a row, drawn as they come into view. */
export const Tiles = memo(function Tiles({ shelves, onNone, onPress, selected, tuned = null, stage, covered = 0, ref }: Props) {
  const { width } = useWindowDimensions();
  const { playing } = usePlayback();
  const favourites = useMenuStore((s) => s.favourites);
  // The same proportions as the kit's TileGrid.
  const room = width - MARGIN * 2;
  const face = Math.floor(room / (COLUMNS + (COLUMNS - 1) / 7));
  const gap = (room - face * COLUMNS) / (COLUMNS - 1);
  const side = Math.round(face * DENSITY);
  useEffect(() => {
    setPreviewPlaying(playing);
    return () => setPreviewPlaying(false);
  }, [playing]);

  const withNone = onNone !== undefined;
  const rows = useMemo<Row[]>(
    () =>
      shelves.flatMap(({ label, items }, i): Row[] => [
        ...(label === null ? [] : [{ heading: label }]),
        ...inRows<MenuItem | null>(withNone && i === 0 ? [null, ...items] : items, COLUMNS).map((cells) => ({ cells })),
      ]),
    [shelves, withNone],
  );
  const heights = useMemo(() => rows.map((row) => ('heading' in row ? HEADING : face + LABEL + ROW_GAP)), [rows, face]);

  const press = useCallback(
    (item: MenuItem | null) => {
      haptics.tick();
      if (item) onPress(item);
      else onNone?.();
    },
    [onNone, onPress],
  );
  const renderRow = useCallback(
    (index: number, place: WallPlace): ReactElement => {
      const row = rows[index];
      if (!row) return <View />;
      if ('heading' in row) {
        return (
          <Txt size="sm" weight="semibold" dim style={styles.heading}>
            {row.heading}
          </Txt>
        );
      }
      return (
        <View style={[styles.row, { gap }]}>
          {row.cells.map((item, column) => (
            <Tile
              key={column}
              item={item}
              face={face}
              side={side}
              stage={stage}
              row={index}
              place={place}
              on={item ? selected.includes(item.id) : selected.length === 0}
              tuned={item !== null && item.id === tuned}
              favourite={item !== null && favourites.includes(item.id)}
              onPress={press}
            />
          ))}
        </View>
      );
    },
    [rows, gap, face, side, stage, selected, tuned, favourites, press],
  );

  // While the preview rests, the moving effects on screen show themselves one after the other.
  const tops = useMemo(() => rowTops(heights, TOP), [heights]);
  const places = useMemo(
    () =>
      stage === null
        ? []
        : rows.flatMap((row, r) =>
            'heading' in row
              ? []
              : row.cells.flatMap((item, column) =>
                  item && movesByItself(item) ? [{ item, x: MARGIN + column * (face + gap), y: tops[r]!, height: face }] : [],
                ),
          ),
    [rows, stage, tops, face, gap],
  );
  // The one that is tried plays all the time: a still may not show at all what it does.
  const held = useMemo(() => places.find((p) => p.item.id === tuned) ?? null, [places, tuned]);
  const tour = useTour(places, !playing, covered, held);
  const shown = tour.current;
  const painting = useMemo(() => (shown && stage ? stage.paint(shown.item, side) : null), [shown, stage, side]);

  return (
    <View style={styles.fill}>
      <Wall
        ref={ref}
        heights={heights}
        renderRow={renderRow}
        header={<View style={styles.top} />}
        headerHeight={TOP}
        footer={covered + 8}
        onRest={tour.onRest}
        style={styles.fill}
        testID="effect-tiles"
      />
      {shown && painting ? (
        // Clipped, or it would lie over the strip.
        <View style={[styles.window, { bottom: covered }]} pointerEvents="none">
          <Spotlight key={shown.item.id} painting={painting} left={shown.x} top={shown.y - tour.offset} width={face} height={face} radius={RADIUS} />
          {shown === held ? (
            <View style={[styles.tuned, { left: shown.x, top: shown.y - tour.offset, width: face, height: face }]}>
              <View style={styles.adjust}>
                <Icon name="lucide:sliders-horizontal" size={18} color="#FFFFFF" />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

type TileProps = {
  item: MenuItem | null;
  face: number;
  side: number;
  stage: Stage | null;
  row: number;
  place: WallPlace;
  on: boolean;
  tuned: boolean;
  favourite: boolean;
  onPress: (item: MenuItem | null) => void;
};

const Tile = memo(function Tile({ item, face, side, stage, row, place, on, tuned, favourite, onPress }: TileProps) {
  const request = useMemo(() => (item && stage ? requestFor(stage, item, side) : null), [item, stage, side]);
  const urgency = useCallback(() => place.rank(row, item !== null && isHeavy(item)), [place, row, item]);
  const hold = () => {
    if (!item) return;
    haptics.impact();
    toast(favourite ? 'Removed from favourites' : 'Added to favourites');
    void toggleFavourite(item.id);
  };
  const label = item?.label ?? 'None';
  return (
    <Pressable
      testID={`tile-${item?.id ?? 'none'}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      accessibilityHint={item ? 'Hold to add to or remove from favourites' : undefined}
      onPress={() => onPress(item)}
      onLongPress={item ? hold : undefined}
      delayLongPress={350}
      style={({ pressed }) => [{ width: face }, pressed && styles.pressed]}
    >
      <View>
        {on ? <View style={styles.ring} /> : null}
        {item ? (
          <TilePicture request={request} urgency={urgency} width={face} height={face} radius={RADIUS} color={look.field} icon={item.icon} iconColor="#58595D" />
        ) : (
          <View style={[styles.none, { width: face, height: face }]}>
            <Icon name="lucide:ban" size={26} color={look.glyph} />
          </View>
        )}
        {favourite ? (
          <View style={styles.heart}>
            <Icon name="heart" size={12} color="#FFFFFF" />
          </View>
        ) : null}
        {tuned ? (
          <View style={[styles.tuned, { width: face, height: face }]} pointerEvents="none">
            <View style={styles.adjust}>
              <Icon name="lucide:sliders-horizontal" size={18} color="#FFFFFF" />
            </View>
          </View>
        ) : null}
      </View>
      <Txt numberOfLines={1} align="center" color={on ? theme.text : theme.textDim} style={[styles.label, { width: face + REACH * 2, maxWidth: face + REACH * 2 }]}>
        {(item && SHORT[item.id]) ?? label}
      </Txt>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { height: TOP },
  window: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  heading: { paddingHorizontal: MARGIN, lineHeight: HEADING - 8 },
  row: { flexDirection: 'row', paddingHorizontal: MARGIN },
  none: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS, backgroundColor: look.field },
  ring: { position: 'absolute', left: -3, top: -3, right: -3, bottom: -3, borderWidth: 1.5, borderColor: '#FFFFFF', borderRadius: RADIUS + 3 },
  heart: {
    position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  tuned: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  adjust: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  label: { fontSize: 11, lineHeight: 14, marginTop: 5, marginLeft: -REACH },
  pressed: { opacity: 0.6 },
});
