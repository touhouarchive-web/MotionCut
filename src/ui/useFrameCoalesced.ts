import { useCallback, useEffect, useMemo, useRef } from 'react';

/**
 * Calls `send` at most once per frame with the newest value. When JS is busy
 * the queue can't build up: only the latest value survives.
 */
export function useFrameCoalesced<T>(send: (value: T) => void) {
  const latest = useRef(send);
  const pending = useRef<{ value: T } | null>(null);
  const frame = useRef<number | null>(null);
  useEffect(() => {
    latest.current = send;
  }, [send]);

  const flush = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) latest.current(p.value);
  }, []);
  const push = useCallback(
    (value: T) => {
      pending.current = { value };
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
  return useMemo(() => ({ push, flush }), [push, flush]);
}
