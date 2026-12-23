import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Runs an action once, however fast it is tapped: presses are ignored until the
 * action (sync or async) has finished and a short pause has passed.
 */
export function useGuarded<A extends unknown[]>(
  action: (...args: A) => void | Promise<unknown>,
  pause = 350,
): { run: (...args: A) => void; busy: boolean } {
  const latest = useRef(action);
  latest.current = action;
  const locked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const run = useCallback(
    (...args: A) => {
      if (locked.current) return;
      locked.current = true;
      const release = () => {
        if (mounted.current) setBusy(false);
        timer.current = setTimeout(() => {
          locked.current = false;
        }, pause);
      };
      let result: void | Promise<unknown>;
      try {
        result = latest.current(...args);
      } catch (error) {
        release();
        throw error;
      }
      if (result) {
        setBusy(true);
        result.then(release, release);
      } else {
        release();
      }
    },
    [pause],
  );

  return { run, busy };
}
