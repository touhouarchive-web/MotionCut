/** The part of usePlayheadValue that has to be right, without React. */
export type PlayheadSampler<T> = {
  /** Time of the newest sample. A render computes with this, also when only `compute` changed. */
  newest: () => number;
  /** What the screen shows now, and how it was computed. */
  shown: (compute: (time: number) => T, value: T) => void;
  /** Takes a new time. True when what is shown is out of date. */
  sample: (time: number) => boolean;
};

export function createPlayheadSampler<T>(start: number): PlayheadSampler<T> {
  let time = start;
  let current: { compute: (time: number) => T; value: T } | null = null;
  return {
    newest: () => time,
    shown: (compute, value) => {
      current = { compute, value };
    },
    sample: (next) => {
      // Kept even when nothing changes: a later `compute` must not see an old time.
      time = next;
      return current !== null && !Object.is(current.compute(next), current.value);
    },
  };
}
