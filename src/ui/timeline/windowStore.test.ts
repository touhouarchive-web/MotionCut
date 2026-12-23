import { describe, expect, it, vi } from 'vitest';

import { createWindowStore } from './windowStore';

const initial = { pps: 80, from: 0, to: 10, firstRow: 0, lastRow: 3, pinnedLayer: null, pinnedRow: -1 };

describe('createWindowStore', () => {
  it('tells listeners only about real changes', () => {
    const store = createWindowStore(initial);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.set({ from: 0, to: 10 });
    expect(listener).not.toHaveBeenCalled();
    store.set({ from: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get()).toEqual({ ...initial, from: 1 });
    stop();
    store.set({ from: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
