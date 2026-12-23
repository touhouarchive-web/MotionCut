import { useCallback, useEffect, useRef } from 'react';

import { usePlayback } from '@/media/PlaybackProvider';

/** Plays a short range and stops at its end, unless the user takes over first. */
export function useDemoPlayback(): { play: (from: number, to: number) => void } {
  const playback = usePlayback();
  const latest = useRef(playback);
  useEffect(() => {
    latest.current = playback;
  }, [playback]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const { playing } = playback;
  useEffect(() => {
    if (!playing) cancel();
  }, [playing, cancel]);

  const play = useCallback(
    (from: number, to: number) => {
      cancel();
      latest.current.pause();
      latest.current.seek(from);
      latest.current.play();
      timer.current = setTimeout(() => {
        timer.current = null;
        latest.current.pause();
      }, Math.max(100, (to - from) * 1000));
    },
    [cancel],
  );
  return { play };
}
