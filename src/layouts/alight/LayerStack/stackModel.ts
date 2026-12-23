import type { ID } from '@/engine/types';

import { ROW_HEIGHT, ROW_PITCH } from '../screen';

/** Row geometry of the layer stack: even rows, front layer on top. Free of React, so it can be tested and used in worklets. */
export const rowTop = (index: number): number => {
  'worklet';
  return index * ROW_PITCH;
};
/** Height of all rows, without a gap after the last. */
export const stackHeight = (count: number): number => (count === 0 ? 0 : (count - 1) * ROW_PITCH + ROW_HEIGHT);

const between = (value: number, max: number): number => {
  'worklet';
  return Math.min(max, Math.max(0, value));
};

/** Where every row sits while `dragId` hovers over slot `slot`. Without a drag, the resting tops. */
export function rowTops(order: ID[], dragId: ID | null, slot: number): Record<ID, number> {
  'worklet';
  const tops: Record<ID, number> = {};
  const from = dragId === null ? -1 : order.indexOf(dragId);
  const to = between(slot, order.length - 1);
  for (let i = 0; i < order.length; i++) {
    let place = i;
    if (from >= 0) {
      if (i === from) place = to;
      else if (i > from && i <= to) place = i - 1;
      else if (i < from && i >= to) place = i + 1;
    }
    tops[order[i]!] = rowTop(place);
  }
  return tops;
}

/** The slot (index among the OTHER rows) whose resting place is nearest to the dragged row. */
export function nearestSlot(count: number, dragTop: number): number {
  'worklet';
  return between(Math.round(dragTop / ROW_PITCH), count - 1);
}

/** Turns a slot into the arguments of `reorderLayer`, or null if nothing would move. */
export function dropTarget(order: ID[], dragId: ID, slot: number): { targetId: ID; side: 'above' | 'below' } | null {
  const from = order.indexOf(dragId);
  if (from < 0 || slot === from) return null;
  const others = order.filter((id) => id !== dragId);
  const target = others[slot];
  if (target !== undefined) return { targetId: target, side: 'above' };
  const last = others[others.length - 1];
  return last === undefined ? null : { targetId: last, side: 'below' };
}
