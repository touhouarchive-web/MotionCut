import { useEffect, useMemo, useRef } from 'react';

import { getAnimatable, valueAt } from '@/engine/propertyPath';
import type { ID, PropertyPath } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';

import { selectLayer } from './layerSelect';
import { linkedValue } from './sliderMath';

/**
 * Writes one property (and the ones linked to it) at the playhead. Everything
 * between begin() and end() is one undo step.
 */
export function usePropertyWriter(layerId: ID, path: PropertyPath, linkedPaths?: readonly PropertyPath[]) {
  const playback = usePlayback();
  const latest = useRef({ playback, linkedPaths });
  latest.current = { playback, linkedPaths };

  const writer = useMemo(() => {
    let time = 0;
    let base: Record<PropertyPath, number> = {};
    let open = false;

    const begin = () => {
      const store = useProjectStore.getState();
      const layer = selectLayer(store, layerId);
      const { playback: player, linkedPaths: linked = [] } = latest.current;
      const keyframed = layer
        ? [path, ...linked].some((p) => (getAnimatable(layer, p)?.keyframes.length ?? 0) > 0)
        : false;
      // A moving playhead would leave a trail of keyframes behind.
      if (keyframed) player.pause();
      time = player.getTime();
      base = {};
      if (layer) {
        for (const p of [path, ...linked]) {
          const v = valueAt(layer, p, time);
          if (typeof v === 'number') base[p] = v;
        }
      }
      if (!open) store.beginGesture();
      open = true;
    };

    const resolve = (value: number | string): Record<PropertyPath, number | string> => {
      const values: Record<PropertyPath, number | string> = { [path]: value };
      if (typeof value === 'number') {
        for (const p of latest.current.linkedPaths ?? []) {
          values[p] = linkedValue(base[path] ?? 0, base[p] ?? 0, value);
        }
      }
      return values;
    };

    const write = (value: number | string) => {
      const values = resolve(value);
      const store = useProjectStore.getState();
      if (Object.keys(values).length > 1) store.setProperties(layerId, values, time);
      else store.setProperty(layerId, path, value, time);
      return values;
    };

    const end = () => {
      if (!open) return;
      open = false;
      useProjectStore.getState().endGesture();
    };

    /** begin + write + end. */
    const commit = (value: number | string) => {
      begin();
      const values = write(value);
      end();
      return values;
    };

    return { begin, write, end, commit };
  }, [layerId, path]);
  // A drag that is cut off by closing the panel must not leave its undo step open.
  useEffect(() => writer.end, [writer]);
  return writer;
}
