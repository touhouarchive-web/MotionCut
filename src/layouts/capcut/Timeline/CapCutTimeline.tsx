import { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { compDuration } from '@/engine/selectors';
import type { Layer, LayerType } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { capcutTheme as theme } from '@/ui';
import {
  type ClipDragInfo, Timecode, type TimelineRowSpec, TimelineSurface, TimeRuler, useTimeline,
} from '@/ui/timeline';

import { look } from '../look';

import { DOUBLE_TAP_MS, useCapCutUi } from '../state/capcutUi';
import { useComp } from '../state/hooks';
import { AddRow } from './AddRow';
import { GroupBar } from './GroupBar';
import { LaneClips } from './LaneClips';
import { AddClipButton } from './AddClipButton';
import { buildRows, type LaneRow } from './lanes';
import { moveToNewLane } from './placement';
import { PrimaryRow } from './PrimaryRow';

const FOOTAGE: LayerType[] = ['video', 'image', 'group'];
const VISUAL: LayerType[] = [...FOOTAGE, 'text', 'shape', 'adjustment', 'null', 'camera'];
const HEADER = 24;
const ABOVE_STORYLINE = 14;
const BELOW_STORYLINE = 13;
const ROW_GAP = 8;

/**
 * The engine would take titles and shapes into the storyline too, but a title
 * nudged one row up must not push the whole film along. Ones that are there
 * already, from the other skin, can still be reordered.
 */
function storylineAccepts(clips: Layer[]): LayerType[] {
  return [...new Set([...FOOTAGE, ...clips.map((c) => c.type)])];
}

function toSpec(row: LaneRow, index: number, magnetic: boolean): TimelineRowSpec {
  const base = { id: row.key, height: row.height, gap: index === 0 ? 0 : index === 1 ? BELOW_STORYLINE : ROW_GAP };
  if (row.type === 'add') return { ...base, accepts: [] };
  if (row.type === 'primary') return { ...base, trackId: row.track.id, accepts: storylineAccepts(row.layers), magnetic };
  return { ...base, trackId: row.track.id, accepts: row.track.kind === 'audio' ? ['audio'] : VISUAL };
}

export function CapCutTimeline() {
  const comp = useComp();
  const { magnetic, inGroup } = useProjectStore(
    useShallow((s) => ({
      magnetic: s.project?.magnetic ?? false,
      inGroup: s.project !== null && s.activeCompId !== s.project.rootCompId,
    })),
  );
  // A menu brings its own ways to add things; the offers in the timeline step back.
  const menuOpen = useCapCutUi((s) => s.menu !== null || s.multi);
  const rows = useMemo(() => (comp ? buildRows(comp, !menuOpen) : []), [comp, menuOpen]);
  const specs = useMemo(() => rows.map((row, i) => toSpec(row, i, magnetic)), [rows, magnetic]);
  const duration = useMemo(() => (comp ? compDuration(comp) : 0), [comp]);

  const selectedAt = useRef(0);
  useEffect(
    () =>
      useEditorStore.subscribe((s, before) => {
        if (s.selectedLayerIds !== before.selectedLayerIds) selectedAt.current = Date.now();
      }),
    [],
  );
  const onPressClip = useCallback((layer: Layer) => {
    const editor = useEditorStore.getState();
    if (useCapCutUi.getState().multi) editor.select(layer.id, true);
    else if (editor.selectedLayerIds.length !== 1 || editor.selectedLayerIds[0] !== layer.id) editor.select(layer.id);
    // Another tap on the selected clip lets go of it, unless it is the rest of the double tap that selected or added it.
    else if (Date.now() - selectedAt.current > DOUBLE_TAP_MS) editor.select(null);
  }, []);
  /** Below the last lane, or on an "Add" row: the clip gets a lane of its own there. */
  const onDrop = useCallback(
    (info: ClipDragInfo) => {
      const target = rows[info.rowIndex];
      if (target && target.type !== 'add') return false;
      return moveToNewLane(info.layerId, info.start);
    },
    [rows],
  );

  if (!comp) return <View style={styles.root} />;
  return (
    <TimelineSurface
      testID="capcut-timeline"
      style={styles.root}
      backgroundColor={look.timeline}
      contentDuration={duration}
      rows={specs}
      header={inGroup ? <GroupBar name={comp.name} /> : null}
      stickyHeader={<TimeRuler height={HEADER} textColor={theme.textFaint} />}
      stickyHeaderLeft={<Clock />}
      stickyHeaderHeight={HEADER}
      pinned={<AddClipButton rows={rows} />}
      paddingTop={ABOVE_STORYLINE}
      paddingBottom={16}
    >
      {rows.map((row) =>
        row.type === 'add' ? (
          <AddRow key={row.key} rowId={row.key} family={row.family} duration={duration} />
        ) : row.type === 'primary' ? (
          <PrimaryRow key={row.key} row={row} onPressClip={onPressClip} onDrop={onDrop} />
        ) : (
          <LaneClips key={row.key} row={row} onPressClip={onPressClip} onDrop={onDrop} />
        ),
      )}
      <FollowSelection />
    </TimelineSurface>
  );
}

/** Scrolls the lane of a newly selected clip into view; lanes further down are often hidden. */
function FollowSelection() {
  const { scrollToRow } = useTimeline();
  const trackId = useProjectStore((s) => {
    const { selectedLayerIds } = useEditorStore.getState();
    const id = selectedLayerIds.length === 1 ? selectedLayerIds[0] : undefined;
    return (id && s.project && s.activeCompId && s.project.comps[s.activeCompId]?.layers[id]?.trackId) || null;
  });
  const selected = useEditorStore((s) => (s.selectedLayerIds.length === 1 ? s.selectedLayerIds[0] : null));
  useEffect(() => {
    const { project, activeCompId } = useProjectStore.getState();
    const row = selected && project && activeCompId ? project.comps[activeCompId]?.layers[selected]?.trackId : null;
    if (!row) return;
    // After the row list has been laid out.
    const timer = setTimeout(() => scrollToRow(row), 30);
    return () => clearTimeout(timer);
  }, [selected, trackId, scrollToRow]);
  return null;
}

/** "00:03 / 00:36" in front of the ruler. */
function Clock() {
  const { duration } = usePlayback();
  return (
    <View style={styles.clock}>
      <Timecode format="seconds" size={11} total={duration} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: look.timeline },
  clock: { paddingLeft: 14, paddingRight: 10 },
});
