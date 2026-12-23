import { useCallback, useEffect, useRef } from 'react';

import type { Composition, ID, Layer, LayerOf, LayerType } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';

export function getComp(): Composition | null {
  const { project, activeCompId } = useProjectStore.getState();
  return (project && activeCompId && project.comps[activeCompId]) || null;
}

export function getLayer(id: ID | null | undefined): Layer | null {
  return (id && getComp()?.layers[id]) || null;
}

/** The composition being edited. Changes on every edit, never during playback. */
export function useComp(): Composition | null {
  return useProjectStore((s) => (s.project && s.activeCompId && s.project.comps[s.activeCompId]) || null);
}

export function useLayer(id: ID | null | undefined): Layer | null {
  return useProjectStore(
    (s) => (id && s.project && s.activeCompId && s.project.comps[s.activeCompId]?.layers[id]) || null,
  );
}

export function useLayerOf<T extends LayerType>(id: ID | null | undefined, ...types: T[]): LayerOf<T> | null {
  const layer = useLayer(id);
  return layer && (types as LayerType[]).includes(layer.type) ? (layer as LayerOf<T>) : null;
}

/** The one selected layer, or null when none or several are selected. */
export function useSelectedLayer(): Layer | null {
  const id = useEditorStore((s) => (s.selectedLayerIds.length === 1 ? s.selectedLayerIds[0] : undefined));
  return useLayer(id);
}

export function useFps(): number {
  return useProjectStore((s) => s.project?.fps ?? 30);
}

/** Wraps a drag in one undo step. Ends the step if the component goes away mid-drag. */
export function useGesture(): { begin: () => void; end: () => void } {
  const open = useRef(false);
  const begin = useCallback(() => {
    if (open.current) return;
    open.current = true;
    useProjectStore.getState().beginGesture();
  }, []);
  const end = useCallback(() => {
    if (!open.current) return;
    open.current = false;
    useProjectStore.getState().endGesture();
  }, []);
  useEffect(() => end, [end]);
  return { begin, end };
}

/** Several store calls as one undo step. */
export function asOneStep<T>(edit: () => T): T {
  const { beginGesture, endGesture } = useProjectStore.getState();
  beginGesture();
  try {
    return edit();
  } finally {
    endGesture();
  }
}

/** Passes on at most one value per frame, always ending with the newest. */
export function usePerFrame<T>(send: (value: T) => void): { push: (value: T) => void; flush: () => void } {
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  }, [send]);
  const waiting = useRef<{ value: T } | null>(null);
  const frame = useRef<number | null>(null);
  const flush = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const next = waiting.current;
    waiting.current = null;
    if (next) latest.current(next.value);
  }, []);
  const push = useCallback(
    (value: T) => {
      waiting.current = { value };
      frame.current ??= requestAnimationFrame(flush);
    },
    [flush],
  );
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  return { push, flush };
}
