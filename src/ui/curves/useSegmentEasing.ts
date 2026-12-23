import { useEffect, useMemo, useRef, useState } from 'react';
import { useDerivedValue } from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { easingLabel, mirrorEasing, sameEasing } from '@/engine/bezierMath';
import type { AnyAnimatable } from '@/engine/propertyPath';
import { getAnimatable, listAnimatable } from '@/engine/propertyPath';
import type { Easing, ID, PropertyPath } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';

import { promptText } from '../hosts/promptText';
import { toast } from '../hosts/toast';
import { selectLayer, useLayerTiming } from '../layerSelect';
import type { SegmentEasing } from '../props';
import { useThrottledValue } from '../usePlayhead';
import { handlesOf, parseBezier } from './curveGeometry';
import { gapReason, segmentOrGap, timeInSegment } from './segments';

/** See `SegmentEasing` in props.ts. */
export function useSegmentEasing(layerId: ID, paths: readonly PropertyPath[]): SegmentEasing {
  const { time, getTime, seek, pause } = usePlayback();
  const { start, locked } = useLayerTiming(layerId);
  const tracks = useProjectStore(
    useShallow((s): (AnyAnimatable | null)[] => {
      const layer = selectLayer(s, layerId);
      return paths.map((p) => (layer ? getAnimatable(layer, p) : null));
    }),
  );
  const clipboard = useEditorStore((s) => s.easingClipboard);

  const shownAt = pickTrack(tracks);
  const track = tracks[shownAt] ?? null;
  const path = paths[shownAt] ?? null;
  const label = useProjectStore((s) => {
    const layer = selectLayer(s, layerId);
    return (layer && listAnimatable(layer).find((p) => p.path === path)?.label) ?? '';
  });

  const live = useDerivedValue(() => segmentOrGap(track, time.value - start));
  const [position, setPosition] = useState(() => segmentOrGap(track, getTime() - start));
  useThrottledValue(live, setPosition, 60);

  const from = track?.keyframes[position];
  const to = track?.keyframes[position + 1];
  const easing = from && to ? (from.easing as Easing) : null;
  const count = Math.max(0, (track?.keyframes.length ?? 0) - 1);
  const editable = easing !== null && !locked;

  const latest = useRef({ track, position, start, paths, easing, editable });
  latest.current = { track, position, start, paths, easing, editable };

  const actions = useMemo(() => {
    // The target is fixed when an edit begins, whatever the playhead does meanwhile.
    let target = 0;
    let open = false;
    const begin = () => {
      const now = latest.current;
      if (open || !now.editable || !now.track) return;
      open = true;
      pause();
      target = timeInSegment(now.track, now.position, now.start, getTime());
      useProjectStore.getState().beginGesture();
    };
    const write = (next: Easing) => {
      if (open) useProjectStore.getState().setSegmentEasing(layerId, [...latest.current.paths], target, next);
    };
    const end = () => {
      if (!open) return;
      open = false;
      useProjectStore.getState().endGesture();
    };
    const setEasing = (next: Easing) => {
      begin();
      write(next);
      end();
    };
    const goTo = (index: number) => {
      const now = latest.current;
      const a = now.track?.keyframes[index];
      const b = now.track?.keyframes[index + 1];
      if (a && b) seek(now.start + (a.time + b.time) / 2);
    };
    const applyToAll = () => {
      const now = latest.current;
      const store = useProjectStore.getState();
      const layer = selectLayer(store, layerId);
      if (!now.easing || !now.editable || !layer) return;
      // X and Y of one move are one segment to the user.
      let changed = 0;
      store.beginGesture();
      for (const p of now.paths) {
        const keyframes = (getAnimatable(layer, p)?.keyframes ?? []).slice(0, -1);
        for (const kf of keyframes) store.setKeyframeEasing(layerId, p, kf.id, now.easing);
        changed = Math.max(changed, keyframes.length);
      }
      store.endGesture();
      toast(changed === 1 ? 'Curve applied to 1 segment' : `Curve applied to ${changed} segments`);
    };
    const typeValues = () => {
      const now = latest.current.easing;
      const shown = (now && handlesOf(now)) ?? [0.42, 0, 0.58, 1];
      void promptText({
        title: 'Curve values',
        message: 'x1, y1, x2, y2',
        initialValue: shown.map((v) => String(Math.round(v * 1000) / 1000)).join(', '),
        selectAll: true,
        validate: (text) => (parseBezier(text) ? null : 'Type four numbers, like 0.42, 0, 0.58, 1'),
      }).then((text) => {
        const p = text === null ? null : parseBezier(text);
        if (p) setEasing({ type: 'bezier', p });
      });
    };
    return {
      begin,
      write,
      end,
      setEasing,
      goTo,
      applyToAll,
      typeValues,
      swapDirection: () => {
        const now = latest.current.easing;
        if (now) setEasing(mirrorEasing(now));
      },
      copy: () => {
        const now = latest.current.easing;
        if (!now) return;
        useEditorStore.getState().copyEasing(now);
        toast('Curve copied');
      },
      paste: () => {
        const copied = useEditorStore.getState().easingClipboard;
        if (copied) setEasing(copied);
      },
    };
  }, [getTime, layerId, pause, seek]);
  // A drag that is cut off by closing the panel must not leave its undo step open.
  useEffect(() => actions.end, [actions]);

  const startTime = from && to ? start + from.time : 0;
  const endTime = from && to ? start + to.time : 0;
  return useMemo(
    () => ({
      ...actions,
      easing,
      gap: easing ? null : gapReason(track, position),
      name: easing ? easingLabel(easing) : '',
      path,
      label,
      index: easing ? position : -1,
      count,
      startTime,
      endTime,
      locked,
      canSwap: editable && !sameEasing(mirrorEasing(easing), easing),
      canPaste: editable && clipboard !== null,
      canApplyToAll: editable && count > 1,
    }),
    [actions, easing, track, position, path, label, count, startTime, endTime, locked, editable, clipboard],
  );
}

/** The first track with a segment; failing that, the first with any keyframe. */
function pickTrack(tracks: readonly (AnyAnimatable | null)[]): number {
  const moving = tracks.findIndex((t) => (t?.keyframes.length ?? 0) > 1);
  if (moving >= 0) return moving;
  return Math.max(0, tracks.findIndex((t) => (t?.keyframes.length ?? 0) > 0));
}
