/**
 * What is mounted. A tiny store instead of React context, so that a scroll step
 * re-renders only the clips and rows whose visibility changed.
 */
import { useRef, useSyncExternalStore } from 'react';

import type { ID } from '@/engine/types';

import { overlaps } from './layout';

export type TimelineWindow = {
  /** Zoom the content is laid out for. */
  pps: number;
  /** Composition times to keep mounted. */
  from: number;
  to: number;
  firstRow: number;
  lastRow: number;
  /** The clip being dragged and its row stay mounted wherever they go: unmounting would end the gesture. */
  pinnedLayer: ID | null;
  pinnedRow: number;
};

export type WindowStore = {
  get: () => TimelineWindow;
  set: (patch: Partial<TimelineWindow>) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createWindowStore(initial: TimelineWindow): WindowStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (patch) => {
      const next = { ...state, ...patch };
      const keys = Object.keys(next) as (keyof TimelineWindow)[];
      if (keys.every((k) => next[k] === state[k])) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useClipMounted(store: WindowStore, id: ID | null, start: number, duration: number): boolean {
  const read = () => {
    const w = store.get();
    return (id !== null && w.pinnedLayer === id) || overlaps(start, start + duration, w.from, w.to);
  };
  return useSyncExternalStore(store.subscribe, read, read);
}

export function useRowMounted(store: WindowStore, index: number): boolean {
  const read = () => {
    const w = store.get();
    return w.pinnedRow === index || (index >= w.firstRow && index <= w.lastRow);
  };
  return useSyncExternalStore(store.subscribe, read, read);
}

/** Zoom the content is laid out for; changes in steps while pinching. */
export function useLayoutPps(store: WindowStore): number {
  const read = () => store.get().pps;
  return useSyncExternalStore(store.subscribe, read, read);
}

/** Share of the mounted time to leave out on each side for costly content: leaves half a screen of margin. */
const TIGHT = 0.75 / 3.5;

/**
 * The mounted part of a clip, in seconds from its start, optionally reaching
 * `spare` seconds beyond its ends. Short clips keep one constant value. While
 * the clip is dragged the value stands still, because the clip leaves the place
 * it was laid out for.
 */
export function useClipWindow(
  store: WindowStore,
  id: ID,
  start: number,
  duration: number,
  options: { spare?: number; tight?: boolean } = {},
): { from: number; to: number } {
  const { spare = 0, tight = false } = options;
  const last = useRef<{ from: number; to: number } | null>(null);
  const laidOutFor = useRef('');
  const read = () => {
    const w = store.get();
    const key = `${start}|${duration}|${spare}`;
    if (last.current && w.pinnedLayer === id && laidOutFor.current === key) return last.current;
    laidOutFor.current = key;
    const inset = tight ? (w.to - w.from) * TIGHT : 0;
    const from = Math.min(duration + spare, Math.max(-spare, w.from + inset - start));
    const to = Math.max(-spare, Math.min(duration + spare, w.to - inset - start));
    if (last.current?.from !== from || last.current.to !== to) last.current = { from, to };
    return last.current;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}
