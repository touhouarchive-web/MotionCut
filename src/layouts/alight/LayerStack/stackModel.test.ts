import { describe, expect, it } from 'vitest';

import { ROW_HEIGHT, ROW_PITCH } from '../screen';
import { dropTarget, nearestSlot, rowTop, rowTops, stackHeight } from './stackModel';

const order = ['a', 'b', 'c', 'd'];

describe('stack model', () => {
  it('spaces rows evenly', () => {
    expect(rowTops(order, null, 0)).toEqual({ a: 0, b: ROW_PITCH, c: 2 * ROW_PITCH, d: 3 * ROW_PITCH });
    expect(stackHeight(4)).toBe(3 * ROW_PITCH + ROW_HEIGHT);
    expect(stackHeight(0)).toBe(0);
  });

  it('agrees with the resting layout when a row hovers over its own slot', () => {
    expect(rowTops(order, 'b', 1)).toEqual(rowTops(order, null, 0));
  });

  it('moves the other rows apart, and shows exactly the order that a drop makes', () => {
    for (const id of order) {
      for (let slot = 0; slot < order.length; slot++) {
        const others = order.filter((other) => other !== id);
        const after = [...others.slice(0, slot), id, ...others.slice(slot)];
        expect(rowTops(order, id, slot)).toEqual(rowTops(after, null, 0));
      }
    }
  });

  it('finds the slot under a dragged row', () => {
    for (let slot = 0; slot < 4; slot++) {
      expect(nearestSlot(4, rowTop(slot))).toBe(slot);
      expect(nearestSlot(4, rowTop(slot) + 6)).toBe(slot);
    }
    expect(nearestSlot(4, -500)).toBe(0);
    expect(nearestSlot(4, 5000)).toBe(3);
  });

  it('turns a slot into a reorder call', () => {
    expect(dropTarget(order, 'b', 1)).toBeNull();
    expect(dropTarget(order, 'd', 0)).toEqual({ targetId: 'a', side: 'above' });
    expect(dropTarget(order, 'a', 2)).toEqual({ targetId: 'd', side: 'above' });
    expect(dropTarget(order, 'a', 3)).toEqual({ targetId: 'd', side: 'below' });
    expect(dropTarget(['a'], 'a', 1)).toBeNull();
  });
});
