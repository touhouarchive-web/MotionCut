import { createContext, useContext, useSyncExternalStore } from 'react';

import type { ID, Layer } from '@/engine/types';

import type { TimelineRefs } from './refs';
import type { ClipBarProps, ClipDragInfo, DragMode, TimelineContextValue } from './types';
import type { WindowStore } from './windowStore';

export type DragHandlers = Pick<ClipBarProps, 'onDragStart' | 'onDragMove' | 'onDrop' | 'onTrim' | 'onDragEnd'>;
export type DragResult = {
  mode: Exclude<DragMode, 'none' | 'keyframe'>;
  /** New time of the dragged edge, or the new start. */
  time: number;
  info: ClipDragInfo;
};

/** What clips need. Stable for the life of the surface, so using it never causes a render. */
export type TimelineHost = {
  refs: TimelineRefs;
  window: WindowStore;
  /** JS thread. Called right after a drag began on the UI thread. */
  dragBegan: (layer: Layer, handlers: DragHandlers, info: ClipDragInfo) => void;
  /** JS thread. Commits as one undo step, then releases the picture. `null` = cancelled. */
  dragEnded: (layerId: ID, result: DragResult | null) => void;
};

export const HostContext = createContext<TimelineHost | null>(null);
export const TimelineContext = createContext<TimelineContextValue | null>(null);
export const RowContext = createContext<{ index: number; top: number; magnetic: boolean } | null>(null);

export function useHost(): TimelineHost {
  const host = useContext(HostContext);
  if (!host) throw new Error('Timeline parts must be inside <TimelineSurface>');
  return host;
}

/** Re-renders when the layout zoom, the size or the rows change; never while scrolling or playing. */
export function useTimeline(): TimelineContextValue {
  const value = useContext(TimelineContext);
  if (!value) throw new Error('useTimeline() must be used inside <TimelineSurface>');
  return value;
}

/** Composition times worth rendering: the visible part plus a screen each side, in half-screen steps. */
export function useTimeWindow(): { from: number; to: number } {
  const { window } = useHost();
  const from = useSyncExternalStore(window.subscribe, () => window.get().from, () => window.get().from);
  const to = useSyncExternalStore(window.subscribe, () => window.get().to, () => window.get().to);
  return { from, to };
}

/** Row indices worth rendering: the visible ones plus a screen above and below. */
export function useRowWindow(): { first: number; last: number } {
  const { window } = useHost();
  const first = useSyncExternalStore(window.subscribe, () => window.get().firstRow, () => window.get().firstRow);
  const last = useSyncExternalStore(window.subscribe, () => window.get().lastRow, () => window.get().lastRow);
  return { first, last };
}
