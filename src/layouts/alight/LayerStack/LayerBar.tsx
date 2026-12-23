import { memo, useCallback } from 'react';
import { View } from 'react-native';

import { layerKeyframeTimes } from '@/engine/propertyPath';
import type { Layer, Track } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { haptics, toast, useTheme } from '@/ui';
import {
  BakeBadge,
  ClipBar,
  type ClipDragInfo,
  FilmStrip,
  KeyframeDiamonds,
  MarkerDots,
  SpeedBadge,
  useTimeline,
  WaveformStrip,
} from '@/ui/timeline';

import { trimFree } from '../common/actions';
import { isPrimary, layerTitle, tagBarColor } from '../common/layerInfo';
import { getComp, getLayer, getProject, getTrackOf } from '../common/project';
import { ROW_HEIGHT } from '../screen';
import { useAlightUi } from '../state/alightUi';

const BAR_HEIGHT = 23;
const BAR_TOP = (ROW_HEIGHT - BAR_HEIGHT) / 2;

/** Among other rows the name matters more, so the diamonds are small and sit on the lower edge, below it. */
const SMALL = { size: 7, align: 'bottom', height: BAR_HEIGHT + 4 } as const;

/** Bar width from which a name and full-size diamonds rarely meet, px. */
const ROOM_FOR_BOTH = 240;
const hasInnerKeyframe = (layer: Layer) => layerKeyframeTimes(layer).some((t) => t > 0.05 && t < layer.duration - 0.05);

type Props = { layer: Layer; track: Track | null; selected: boolean };

/** A layer's bar: tap selects, a long press on a selected bar picks it up, its ends trim. */
export const LayerBar = memo(function LayerBar({ layer, track, selected }: Props) {
  const theme = useTheme();
  const picking = useAlightUi((s) => s.picking);
  // An open section shows only the keyframes that its own buttons act on.
  const paths = useAlightUi((s) => (selected && s.section !== null ? s.rail?.paths : undefined));
  const segment = useAlightUi((s) => (selected && s.curve ? s.segment : null));
  const alone = selected && !picking;
  const { ppsState } = useTimeline();
  // On a short bar the keyframes would hide half of the name, which the top bar shows anyway.
  const crowded = alone && layer.duration * ppsState < ROOM_FOR_BOTH && hasInnerKeyframe(layer);
  const onStoryline = isPrimary(track);
  const storyline = useProjectStore((s) => s.project?.magnetic ?? false) && onStoryline;
  const hidden = !layer.visible || (track?.hidden ?? false);

  const onPress = useCallback((pressed: Layer) => {
    useEditorStore.getState().select(pressed.id, useAlightUi.getState().picking);
  }, []);

  const onLongPress = useCallback((pressed: Layer) => {
    const { selectedLayerIds, select } = useEditorStore.getState();
    // On a selected bar the long press lifts it instead, to move it in time.
    if (selectedLayerIds.includes(pressed.id)) return;
    haptics.impact();
    select(pressed.id, selectedLayerIds.length > 0);
    useAlightUi.getState().setPicking(true);
  }, []);

  return (
    <View style={{ opacity: hidden ? 0.45 : 1 }}>
      <ClipBar
        layer={layer}
        height={BAR_HEIGHT}
        top={BAR_TOP}
        color={tagBarColor(layer)}
        selected={selected}
        selectedColor={picking ? theme.accent : undefined}
        highlightSegment={segment}
        label={layerTitle(layer)}
        showLabel={!crowded}
        icon={null}
        onPress={onPress}
        onLongPress={onLongPress}
        trimmable={selected && !picking}
        draggable={selected}
        verticalDrag={false}
        // Neighbours on the magnetic storyline give way, so they don't limit a trim.
        magnetic={storyline}
        onDrop={dropLayer}
        onTrim={onStoryline ? undefined : trimFree}
        onDragEnd={restoreSelection}
        badges={
          <>
            <SpeedBadge layer={layer} />
            <BakeBadge layer={layer} />
          </>
        }
        overlay={<KeyframeDiamonds layer={layer} paths={paths} interactive={alone} {...(alone ? { height: BAR_HEIGHT } : SMALL)} />}
        testID={`alight-bar-${layer.id}`}
      >
        {layer.type === 'video' || layer.type === 'image' ? <FilmStrip layer={layer} height={BAR_HEIGHT} /> : null}
        {layer.type === 'audio' ? <WaveformStrip layer={layer} height={BAR_HEIGHT} color="rgba(255, 255, 255, 0.55)" mirrored /> : null}
        <MarkerDots layer={layer} />
      </ClipBar>
    </View>
  );
});

/** The timeline selects the clip that was dragged; a group that moved together stays selected as one. */
let movedTogether: string[] | null = null;
function restoreSelection(): void {
  if (movedTogether) useEditorStore.getState().selectMany(movedTogether);
  movedTogether = null;
}

/**
 * Commits a move in time. With several layers selected they all move by the
 * same amount. Clips of the magnetic storyline have no free position, so the
 * outcome is spelled out.
 */
function dropLayer(info: ClipDragInfo): boolean {
  const layer = getLayer(info.layerId);
  const comp = getComp();
  if (!layer || !comp) return false;
  const store = useProjectStore.getState();
  const magnetic = getProject()?.magnetic ?? false;
  const held = (l: Layer) => magnetic && isPrimary(getTrackOf(l));
  const selected = useEditorStore.getState().selectedLayerIds;
  const others = selected
    .filter((id) => id !== layer.id)
    .map((id) => comp.layers[id])
    .filter((l): l is Layer => l !== undefined && !l.locked && !held(l));

  if (others.length > 0 && !held(layer)) {
    // Nobody may cross 0, or the group would lose its shape.
    const earliest = Math.min(layer.start, ...others.map((l) => l.start));
    const by = Math.max(info.start - layer.start, -earliest);
    const all = [layer, ...others].sort((a, b) => (by > 0 ? b.start - a.start : a.start - b.start));
    all.forEach((l) => store.moveLayer(l.id, l.start + by));
    movedTogether = selected;
    return true;
  }

  store.moveLayer(layer.id, info.start);
  if (held(layer)) {
    const now = getLayer(layer.id);
    const stayed = now !== null && Math.abs(now.start - layer.start) < 1e-3;
    toast(
      stayed
        ? 'Main storyline clips stay together. Drag further to swap places, or hold its pill on the left and drag up to make it a free layer.'
        : `“${layerTitle(layer)}” changed places on the main storyline`,
      { duration: 3500 },
    );
  }
  return true;
}
