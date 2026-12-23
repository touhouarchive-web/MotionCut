import { layersOnTrack, primaryTrack } from '@/engine/selectors';
import type { Composition, ID, Layer } from '@/engine/types';

export type RowDrop = { targetId: ID; side: 'above' | 'below' };

export type DropPlan =
  /** An ordinary change of what is in front. */
  | { kind: 'reorder' }
  /** Both rows are clips of the magnetic storyline: the clip changes its place in time. */
  | { kind: 'time'; time: number; after: Layer | null }
  /** Storyline clips that don't close up have a fixed time and never overlap: nothing to change. */
  | { kind: 'nothing' };

/**
 * What dropping a row means. The clips of the main storyline follow each other
 * in time and their rows are listed last clip first, so among themselves "above"
 * is "after".
 */
export function planDrop(comp: Composition, magnetic: boolean, id: ID, drop: RowDrop): DropPlan {
  const primary = primaryTrack(comp);
  const layer = comp.layers[id];
  const target = comp.layers[drop.targetId];
  if (!primary || !layer || !target || layer.trackId !== primary.id || target.trackId !== primary.id) {
    return { kind: 'reorder' };
  }
  if (!magnetic) return { kind: 'nothing' };
  const others = layersOnTrack(comp, primary.id).filter((l) => l.id !== id);
  const place = others.findIndex((l) => l.id === target.id) + (drop.side === 'above' ? 1 : 0);
  // Clips are packed from 0, so the cut before clip `place` is at the sum of what comes first.
  const time = others.slice(0, place).reduce((sum, l) => sum + l.duration, 0);
  return { kind: 'time', time, after: others[place - 1] ?? null };
}

/** Ids on the main storyline, for telling what a move did to it. */
export function storylineIds(comp: Composition | null): ID[] {
  const primary = comp && primaryTrack(comp);
  return comp && primary ? layersOnTrack(comp, primary.id).map((l) => l.id) : [];
}
