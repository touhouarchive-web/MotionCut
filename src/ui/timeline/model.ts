/** The UI thread's picture of the active composition: where clips are, and the magnetic row. */
import { activeComp, layersOnTrack } from '@/engine/selectors';
import type { ProjectState } from '@/engine/storeTypes';

import type { MagneticTrack } from './layout';
import type { Geometry } from './refs';
import type { TimelineRowSpec } from './types';

export type TimelineModel = { geometry: Geometry; magnetic: MagneticTrack | null };

export function readModel(state: ProjectState, rows: readonly TimelineRowSpec[]): TimelineModel {
  const comp = activeComp(state);
  const geometry: Geometry = {};
  if (!comp) return { geometry, magnetic: null };
  for (const layer of Object.values(comp.layers)) geometry[layer.id] = [layer.start, layer.duration];
  const row = rows.findIndex((r) => r.magnetic && r.trackId !== undefined);
  const trackId = rows[row]?.trackId;
  if (trackId === undefined) return { geometry, magnetic: null };
  const clips = layersOnTrack(comp, trackId);
  return {
    geometry,
    magnetic: {
      row,
      trackId,
      ids: clips.map((c) => c.id),
      starts: clips.map((c) => c.start),
      durations: clips.map((c) => c.duration),
    },
  };
}

export function sameModel(a: TimelineModel, b: TimelineModel): boolean {
  if (a.magnetic?.row !== b.magnetic?.row || a.magnetic?.trackId !== b.magnetic?.trackId) return false;
  // Order and membership of the magnetic row follow from its ids; times are in `geometry`.
  if ((a.magnetic?.ids ?? []).join() !== (b.magnetic?.ids ?? []).join()) return false;
  const ids = Object.keys(a.geometry);
  if (ids.length !== Object.keys(b.geometry).length) return false;
  return ids.every((id) => {
    const p = a.geometry[id];
    const q = b.geometry[id];
    return p !== undefined && q !== undefined && p[0] === q[0] && p[1] === q[1];
  });
}
