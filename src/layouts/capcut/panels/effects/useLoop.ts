import { useCallback, useEffect, useRef } from 'react';

import { compDuration } from '@/engine/selectors';
import type { Layer } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';

import { getComp } from '../../state/hooks';
import { loopAround } from './loopAround';

const ROUNDS = 3;

/**
 * Plays a few rounds around the playhead and puts it back. Pressing Pause, or
 * anything else that stops playback, ends it where it is.
 */
export function useLoop(): (layer: Layer) => void {
  const playback = usePlayback();
  const latest = useRef(playback);
  latest.current = playback;
  const run = useRef<{ home: number; timer: ReturnType<typeof setTimeout> } | null>(null);

  const stop = useCallback((goHome: boolean) => {
    const current = run.current;
    if (!current) return;
    clearTimeout(current.timer);
    run.current = null;
    if (!goHome) return;
    latest.current.pause();
    latest.current.seek(current.home);
  }, []);
  const { playing } = playback;
  useEffect(() => {
    if (!playing) stop(false);
  }, [playing, stop]);
  // The panel closes: nothing is being tried any more.
  useEffect(() => () => stop(true), [stop]);

  return useCallback((layer) => {
    const comp = getComp();
    if (!comp) return;
    const player = latest.current;
    const home = run.current?.home ?? player.getTime();
    if (run.current) clearTimeout(run.current.timer);
    const { from, to } = loopAround(home, layer, compDuration(comp));
    if (to - from < 0.1) return;
    let left = ROUNDS;
    const round = () => {
      if (left === 0) {
        stop(true);
        return;
      }
      left--;
      latest.current.seek(from);
      if (left === ROUNDS - 1) latest.current.play();
      run.current = { home, timer: setTimeout(round, (to - from) * 1000) };
    };
    round();
  }, [stop]);
}
