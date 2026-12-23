import { useState } from 'react';
import { useAnimatedReaction, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';

import type { Layer } from '@/engine/types';

import { useHost } from '../context';
import { MAGNETIC_GAP, magneticOffset, trimOffset } from '../layout';
import { glide } from '../motion';
import { isInitialRun } from '../refs';

let instances = 0;

export type ClipGeometry = {
  /** Identifies this mounted bar to the drag logic. */
  instance: number;
  /** Left edge in content space and width, px, without the glide. */
  x: SharedValue<number>;
  width: SharedValue<number>;
  /** Vertical offset while lifted, px. */
  y: SharedValue<number>;
  /** Added to x / y: runs to 0 after the clip's place changed, so it glides there. */
  glideX: SharedValue<number>;
  glideY: SharedValue<number>;
  /** px to move the strips by, so that pictures stay put while the start is trimmed. */
  contentShift: SharedValue<number>;
  /** Lifted right now. */
  lifted: SharedValue<boolean>;
};

/**
 * Where a clip is on screen, on the UI thread: committed geometry, or the live
 * drag, or the place it moves to while others are dragged.
 */
export function useClipGeometry(layer: Layer, magnetic: boolean): ClipGeometry {
  const { refs, window } = useHost();
  const [instance] = useState(() => ++instances);
  const [firstPps] = useState(() => window.get().pps);
  const { id, start, duration } = layer;
  const { pps, geometry, version, magnetic: magneticTrack, instance: draggedInstance } = refs;
  const { liftX, ghostX, compact, ghostId, grabX, anchor } = refs;
  const { mode, layerId, start: dragStart, duration: dragDuration, insertIndex, offsetY } = refs.drag;

  const x = useDerivedValue(() => {
    if (isInitialRun()) return start * firstPps;
    const p = pps.value;
    const m = mode.value;
    if (m !== 'none' && layerId.value === id) {
      // A bar that replaced the dragged one (new row) already has the committed start.
      if (draggedInstance.value !== instance) return start * p;
      if (m === 'move') return liftX.value + (ghostX.value - liftX.value) * compact.value;
      return dragStart.value * p;
    }
    const placed = (geometry.value[id]?.[0] ?? start) * p;
    const track = magneticTrack.value;
    if (!magnetic || m === 'none' || m === 'keyframe' || !track) return placed;
    const index = track.ids.indexOf(id);
    if (index < 0) return placed;
    const other = layerId.value === null ? -1 : track.ids.indexOf(layerId.value);
    if (m === 'move') {
      const width = other >= 0 ? track.durations[other]! * p : 0;
      return placed + magneticOffset(index, other, insertIndex.value, width, MAGNETIC_GAP, anchor.value);
    }
    if (other < 0) return placed;
    const from = track.starts[other]!;
    const length = track.durations[other]!;
    const end = dragStart.value + dragDuration.value;
    return placed + trimOffset(index, other, m, (dragStart.value - from) * p, (end - from - length) * p);
  });

  const width = useDerivedValue(() => {
    if (isInitialRun()) return duration * firstPps;
    const p = pps.value;
    const mine = layerId.value === id && draggedInstance.value === instance;
    if (mine && (mode.value === 'trimStart' || mode.value === 'trimEnd')) return dragDuration.value * p;
    const full = (geometry.value[id]?.[1] ?? duration) * p;
    if (ghostId.value !== id || compact.value === 0) return full;
    return full + (MAGNETIC_GAP - full) * compact.value;
  });

  const lifted = useDerivedValue(() => {
    if (isInitialRun()) return false;
    return mode.value === 'move' && layerId.value === id && draggedInstance.value === instance;
  });
  const y = useDerivedValue(() => (isInitialRun() ? 0 : lifted.value ? offsetY.value : 0));

  const contentShift = useDerivedValue(() => {
    if (isInitialRun()) return 0;
    if (mode.value === 'trimStart' && layerId.value === id && draggedInstance.value === instance) {
      return (start - dragStart.value) * pps.value;
    }
    // A shrunk clip keeps showing the part that was picked up.
    if (ghostId.value === id && compact.value > 0) return (MAGNETIC_GAP / 2 - grabX.value) * compact.value;
    return 0;
  });

  const glideX = useSharedValue(0);
  const glideY = useSharedValue(0);
  // This reaction must keep a constant closure: it then stays registered ahead of the
  // styles that read glideX/Y, and the jump and its compensation land in one frame.
  useAnimatedReaction(
    () => {
      const making = magnetic && mode.value === 'move' && !lifted.value;
      return { x: x.value, y: y.value, place: making ? `${version.value}:${insertIndex.value}` : `${version.value}` };
    },
    (now, before) => {
      if (!before || now.place === before.place) return;
      const dx = glideX.value + before.x - now.x;
      const dy = glideY.value + before.y - now.y;
      if (Math.abs(dx) > 0.5) {
        glideX.value = dx;
        glideX.value = glide(0);
      }
      if (Math.abs(dy) > 0.5) {
        glideY.value = dy;
        glideY.value = glide(0);
      }
    },
  );

  return { instance, x, width, y, glideX, glideY, contentShift, lifted };
}
