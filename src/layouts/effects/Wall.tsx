import { memo, type ReactElement, type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { holdPictures } from './pictures/pictures';
import { rowAt, rowTops } from './rows';

export type WallHandle = {
  /** Brings a row into view if it isn't, `below` dp of the viewport being covered. */
  reveal: (row: number, below?: number) => void;
};

/** What a row can ask while it is on the wall. */
export type WallPlace = {
  /**
   * When the pictures of a row are due, lowest first: those on screen, there the
   * quick ones before the `heavy`, and from the middle outwards.
   */
  rank: (row: number, heavy: boolean) => number;
};

export type WallRest = { offset: number; viewport: number };

type Props = {
  /** Height of every row, dp. */
  heights: readonly number[];
  renderRow: (row: number, place: WallPlace) => ReactElement;
  /** Above the first row, `headerHeight` dp tall. */
  header?: ReactNode;
  headerHeight?: number;
  /** Free space under the last row. */
  footer?: number;
  /** The wall has come to rest, or (null) starts to move. */
  onRest?: (at: WallRest | null) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<WallHandle>;
};

/** Rows kept ready beyond the screen: one at each end, or both at the end the list moves towards. */
const AHEAD = 1;
/** Faster than this, dp per ms, nobody can look at tiles: their pictures can wait. */
const FAST = 1.5;
const HOLD_MS = 140;
const REST_MS = 160;

/**
 * A scrolling list that only has the rows on screen and a few around them. The
 * views of rows that leave are used again for those that come in, so scrolling
 * through hundreds of tiles creates next to nothing.
 */
export const Wall = memo(function Wall({ heights, renderRow, header, headerHeight = 0, footer = 0, onRest, style, testID, ref }: Props) {
  const window = useWindowDimensions();
  const tops = useMemo(() => rowTops(heights, headerHeight), [heights, headerHeight]);
  const total = tops[heights.length] ?? headerHeight;
  const scroll = useRef<ScrollView>(null);
  const offset = useRef(0);
  const scrolledAt = useRef(0);
  const viewport = useRef(window.height / 2);
  /** Until the first rows are on screen there are no others. */
  const [ahead, setAhead] = useState(0);
  const [range, setRange] = useState<readonly [number, number, number]>(() => [0, rowAt(tops, viewport.current), 0]);
  /** 1 down, -1 up, 0 at rest. */
  const heading = useRef(0);

  const look = useCallback(() => {
    const from = rowAt(tops, offset.current);
    const to = rowAt(tops, offset.current + viewport.current);
    const way = heading.current;
    setRange((old) => (old[0] === from && old[1] === to && old[2] === way ? old : [from, to, way]));
  }, [tops]);
  useEffect(look, [look]);
  useEffect(() => {
    const timer = setTimeout(() => setAhead(AHEAD), 120);
    return () => clearTimeout(timer);
  }, []);

  const latest = useRef(onRest);
  latest.current = onRest;
  const resting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = useCallback((after: number) => {
    if (resting.current) clearTimeout(resting.current);
    else latest.current?.(null);
    resting.current = setTimeout(() => {
      resting.current = null;
      heading.current = 0;
      look();
      latest.current?.({ offset: offset.current, viewport: viewport.current });
    }, after);
  }, [look]);
  useEffect(() => {
    settle(REST_MS * 3);
    return () => {
      if (resting.current) clearTimeout(resting.current);
      resting.current = null;
    };
  }, [settle, tops]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const now = Date.now();
      if (Math.abs(y - offset.current) > FAST * Math.max(8, now - scrolledAt.current)) holdPictures(HOLD_MS);
      scrolledAt.current = now;
      if (y !== offset.current) heading.current = Math.sign(y - offset.current);
      offset.current = y;
      look();
      settle(REST_MS);
    },
    [look, settle],
  );

  const place = useMemo<WallPlace>(
    () => ({
      rank: (row, heavy) => {
        const [top = 0, bottom = 0] = [tops[row], tops[row + 1]];
        const visible = bottom > offset.current && top < offset.current + viewport.current;
        return (visible ? 0 : 2e6) + (heavy ? 1e6 : 0) + Math.abs((top + bottom) / 2 - offset.current - viewport.current / 2);
      },
    }),
    [tops],
  );
  useImperativeHandle(
    ref,
    () => ({
      reveal: (row, below = 0) => {
        const [top = 0, bottom = 0] = [tops[row], tops[row + 1]];
        const room = viewport.current - below;
        if (top < offset.current) scroll.current?.scrollTo({ y: Math.max(0, top - 8), animated: true });
        else if (bottom > offset.current + room) scroll.current?.scrollTo({ y: Math.max(0, Math.min(top - 8, bottom - room)), animated: true });
      },
    }),
    [tops],
  );

  const [from, to, way] = range;
  const first = Math.max(0, from - ahead * (1 - way));
  const last = Math.min(heights.length - 1, to + ahead * (1 + way));
  /** Never fewer than are shown, and stable while scrolling, so that a row keeps its views. */
  const pool = useRef(1);
  pool.current = Math.max(pool.current, last - first + 1);
  const rows: ReactElement[] = [];
  for (let row = first; row <= last; row++) {
    rows.push(
      <View key={row % pool.current} style={{ position: 'absolute', left: 0, right: 0, top: tops[row], height: heights[row] }}>
        {renderRow(row, place)}
      </View>,
    );
  }

  return (
    <ScrollView
      ref={scroll}
      style={style}
      contentContainerStyle={{ height: total + footer }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={onScroll}
      onLayout={(e) => {
        viewport.current = e.nativeEvent.layout.height;
        look();
      }}
      testID={testID}
    >
      {header}
      {rows}
    </ScrollView>
  );
});
