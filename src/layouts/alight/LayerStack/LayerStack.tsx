import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { layerStack, trackOf } from '@/engine/selectors';
import type { Composition, ID, Layer, Track } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useTheme } from '@/ui';
import { type TimelineRowSpec, TimelineSurface, TimeRuler, useRowWindow, useTimeline } from '@/ui/timeline';
import { RowContext } from '@/ui/timeline/context';
import { scrollIntoView } from '@/ui/timeline/layout';
import { glide } from '@/ui/timeline/motion';

import { cutOutBy, isPrimary, layerTitle } from '../common/layerInfo';
import { getComp, useActiveComp, useSelectedIds } from '../common/project';
import { ROW_HEIGHT, ROW_PITCH, RULER_HEIGHT } from '../screen';
import { useAlightUi } from '../state/alightUi';
import { LayerBar } from './LayerBar';
import { ReorderAutoScroll, ReorderContext, useDraggedRow, useReorderState, useStackRowStyle } from './reorder';
import { RowPill } from './RowPill';
import { RowPointer } from './RowPointers';
import { rowTop, stackHeight } from './stackModel';

/** Room to scroll past the last row, so that the + button never hides one for good. */
const END_SPACE = 64;
const NOTHING: ID[] = [];

/**
 * Zone 4: one row per layer, the front one on top, around a playhead that stays
 * in the middle. While `focus` is set, that layer's row stands alone under the
 * ruler and a panel covers the rest.
 */
export const LayerStack = memo(function LayerStack({ focus, bottomInset }: { focus: ID | null; bottomInset: number }) {
  const theme = useTheme();
  const comp = useActiveComp();
  const { duration } = usePlayback();
  const selected = useSelectedIds();
  const isMagnetic = useProjectStore((s) => s.project?.magnetic ?? false);
  const stack = comp ? layerStack(comp).map((row) => row.layer.id) : NOTHING;
  const key = stack.join();
  // Same ids, same array: an edit then only re-renders the row it touches.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => stack, [key]);
  const reorder = useReorderState(ids);

  const isSelected = useMemo(() => new Set(selected), [selected]);
  const rows = useMemo<TimelineRowSpec[]>(
    () =>
      ids.map((id, i) => {
        const layer = comp?.layers[id];
        const track = comp && layer ? trackOf(comp, layer) : null;
        return {
          id,
          height: ROW_HEIGHT,
          gap: i === 0 ? 0 : ROW_PITCH - ROW_HEIGHT,
          trackId: layer?.trackId,
          // Every layer has its own row, so nothing else can be dropped here.
          accepts: layer ? [layer.type] : [],
          magnetic: isMagnetic && isPrimary(track),
        };
      }),
    [comp, ids, isMagnetic],
  );
  const shared = { comp, ids, isSelected };
  const paddingBottom = END_SPACE + bottomInset;
  const contentHeight = stackHeight(ids.length) + paddingBottom;
  return (
    <ReorderContext.Provider value={reorder}>
      <View style={styles.root}>
        <TimelineSurface
          contentDuration={duration}
          rows={rows}
          focusRow={focus}
          stickyHeader={<TimeRuler height={RULER_HEIGHT} />}
          stickyHeaderHeight={RULER_HEIGHT}
          leftColumnWidth={0}
          pinned={<Pinned {...shared} />}
          paddingBottom={paddingBottom}
          backgroundColor={theme.surface}
          onBackgroundTap={stopPicking}
          testID="alight-stack"
        >
          <Bars {...shared} />
          <ReorderAutoScroll contentHeight={contentHeight} />
          <OpenAtPlayhead ids={ids} contentHeight={contentHeight} />
          <ReturnToRow ids={ids} focus={focus} contentHeight={contentHeight} />
        </TimelineSurface>
      </View>
    </ReorderContext.Provider>
  );
});

const stopPicking = () => useAlightUi.getState().setPicking(false);

type RowsProps = { comp: Composition | null; ids: ID[]; isSelected: ReadonlySet<ID> };

function useMountedRows({ comp, ids }: RowsProps): { layer: Layer; index: number }[] {
  const { first, last } = useRowWindow();
  const dragged = useDraggedRow();
  if (!comp) return [];
  return ids.flatMap((id, index) => {
    const layer = comp.layers[id];
    return layer && ((index >= first && index <= last) || id === dragged) ? [{ layer, index }] : [];
  });
}

function Pinned(props: RowsProps) {
  const { comp, isSelected } = props;
  const mounted = useMountedRows(props);
  if (!comp) return null;
  return (
    <>
      {mounted.map(({ layer, index }) => (
        <RowPointer key={layer.id} layer={layer} top={rowTop(index)} selected={isSelected.has(layer.id)} />
      ))}
      {mounted.map(({ layer, index }) => {
        const cutOut = cutOutBy(layer.id, comp.layers);
        const parent = layer.parentId ? comp.layers[layer.parentId] : undefined;
        return (
          <RowPill
            key={layer.id}
            layer={layer}
            track={trackOf(comp, layer)}
            top={rowTop(index)}
            selected={isSelected.has(layer.id)}
            cutsOut={cutOut ? layerTitle(cutOut) : null}
            parentName={parent ? layerTitle(parent) : null}
          />
        );
      })}
    </>
  );
}

function Bars(props: RowsProps) {
  const { comp, isSelected } = props;
  const mounted = useMountedRows(props);
  if (!comp) return null;
  return mounted.map(({ layer, index }) => (
    <BarRow key={layer.id} track={trackOf(comp, layer)} layer={layer} index={index} selected={isSelected.has(layer.id)} />
  ));
}

type BarRowProps = { track: Track | null; layer: Layer; index: number; selected: boolean };

const BarRow = memo(function BarRow({ track, layer, index, selected }: BarRowProps) {
  const top = rowTop(index);
  const place = useStackRowStyle(layer.id, top);
  const context = useMemo(() => ({ index, top, magnetic: false }), [index, top]);
  return (
    <Animated.View style={[styles.row, place]} pointerEvents="box-none">
      <RowContext.Provider value={context}>
        <LayerBar layer={layer} track={track} selected={selected} />
      </RowContext.Provider>
    </Animated.View>
  );
});

/**
 * The stack opens at the front layer under the playhead: a long project from
 * CapCut mode would otherwise start with rows that lie minutes away.
 */
function OpenAtPlayhead({ ids, contentHeight }: { ids: ID[]; contentHeight: number }) {
  const { scrollY, viewportHeight } = useTimeline();
  const { getTime } = usePlayback();
  useEffect(() => {
    const now = getTime();
    const layers = getComp()?.layers ?? {};
    const front = ids.findIndex((id) => {
      const layer = layers[id];
      return layer !== undefined && now >= layer.start && now < layer.start + layer.duration;
    });
    if (front < 0) return;
    const top = rowTop(front);
    const max = contentHeight - viewportHeight;
    scheduleOnUI(() => {
      'worklet';
      const to = scrollIntoView(scrollY.value, viewportHeight, top, ROW_HEIGHT, max, ROW_PITCH * 2);
      if (to !== scrollY.value) scrollY.value = glide(to);
    });
    // Only when the stack opens; after that the user scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/**
 * When the other rows come back, the surface returns to where they were. If
 * the layer that was worked on lies elsewhere (picked on the canvas, or added),
 * the list goes to it instead.
 */
function ReturnToRow({ ids, focus, contentHeight }: { ids: ID[]; focus: ID | null; contentHeight: number }) {
  const { scrollY, viewportHeight } = useTimeline();
  const last = useRef<{ id: ID; scroll: number } | null>(null);
  // Before the surface starts to move: layout effects of children run first.
  useLayoutEffect(() => {
    if (focus !== null) last.current = { id: focus, scroll: last.current?.scroll ?? scrollY.value };
  }, [focus, scrollY]);
  useEffect(() => {
    if (focus !== null || last.current === null) return;
    const { id, scroll } = last.current;
    last.current = null;
    const index = ids.indexOf(id);
    if (index < 0) return;
    const to = scrollIntoView(scroll, viewportHeight, rowTop(index), ROW_HEIGHT, contentHeight - viewportHeight, ROW_PITCH);
    if (Math.abs(to - scroll) < 1) return;
    scheduleOnUI(() => {
      'worklet';
      scrollY.value = glide(to);
    });
    // Only a change of `focus` moves the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  row: { position: 'absolute', left: 0, top: 0, width: 1, height: ROW_HEIGHT },
});
