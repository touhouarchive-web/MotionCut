import { useEffect } from 'react';
import { startMapper, stopMapper, type SharedValue } from 'react-native-reanimated';

/**
 * Runs `worklet` on the UI thread when an input changes. Unlike
 * useDerivedValue it never runs on the JS thread (GPU images belong to the UI
 * thread), and unlike useAnimatedReaction it declares its outputs, so
 * Reanimated runs whatever reads them later in the SAME frame.
 *
 * Restarts, and therefore runs, when `deps` change.
 */
export function useMapper(
  worklet: () => void,
  inputs: readonly unknown[],
  outputs: readonly unknown[],
  deps: readonly unknown[],
): void {
  useEffect(() => {
    const id = startMapper(worklet, inputs as unknown[], outputs as SharedValue[]);
    return () => stopMapper(id);
    // The caller lists what the worklet captures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
