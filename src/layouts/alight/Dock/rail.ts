import { useEffect } from 'react';

import { type RailTarget, useAlightUi } from '../state/alightUi';

/** Tells the left rail which properties its keyframe, curve and "..." buttons act on. */
export function useRailTarget(target: RailTarget | null): void {
  const key = JSON.stringify(target);
  useEffect(() => {
    useAlightUi.getState().setRail(target);
    // `key` stands for the contents of `target`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => useAlightUi.getState().setRail(null), []);
}
