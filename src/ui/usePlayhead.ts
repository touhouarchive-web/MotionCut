import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { usePlayback } from '@/media/PlaybackProvider';

import { createPlayheadSampler } from './playheadSampler';

/**
 * Sends a shared value to JS at most every `ms`. The last value always arrives,
 * and nothing is sent while it doesn't change.
 */
export function useThrottledValue<T extends number | string | boolean | null>(
  source: Readonly<Pick<SharedValue<T>, 'value'>>,
  send: (value: T) => void,
  ms = 100,
): void {
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  }, [send]);
  const deliver = useCallback((value: T) => latest.current(value), []);
  const lastSent = useSharedValue(0);
  const waiting = useSharedValue(false);

  useAnimatedReaction(
    () => source.value,
    (value, previous) => {
      if (value === previous || waiting.value) return;
      const wait = lastSent.value + ms - Date.now();
      if (wait <= 0) {
        lastSent.value = Date.now();
        scheduleOnRN(deliver, value);
        return;
      }
      waiting.value = true;
      setTimeout(() => {
        waiting.value = false;
        lastSent.value = Date.now();
        scheduleOnRN(deliver, source.value);
      }, wait);
    },
  );
}

/** Composition time for labels, updated about `hz` times a second. */
export function usePlayheadTime(hz = 10): number {
  const { time, getTime } = usePlayback();
  const [shown, setShown] = useState(getTime);
  useThrottledValue(time, setShown, 1000 / hz);
  return shown;
}

/**
 * Something derived from the playhead, computed on the JS thread. Re-renders
 * only when the result changes, so return a primitive or a stable reference.
 */
export function usePlayheadValue<T>(compute: (time: number) => T, hz = 10): T {
  const { time, getTime } = usePlayback();
  // The time is kept here: reading a shared value while rendering is slow and not allowed.
  const [sampler] = useState(() => createPlayheadSampler<T>(getTime()));
  const [, render] = useReducer((n: number) => n + 1, 0);
  const value = compute(sampler.newest());
  useEffect(() => sampler.shown(compute, value));
  const sample = useCallback(
    (t: number) => {
      if (sampler.sample(t)) render();
    },
    [sampler],
  );
  useThrottledValue(time, sample, 1000 / hz);
  return value;
}
