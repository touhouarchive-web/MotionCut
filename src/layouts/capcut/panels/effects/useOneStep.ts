import { useCallback, useEffect, useRef } from 'react';

import { useHistoryStore } from '@/engine/historyStore';
import type { Project } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

/**
 * Trying things out in a panel ends as one undo step, whatever was tapped and
 * tuned on the way; until then every tap can be undone by itself.
 */
export function useOneStep(): { begin: () => void; end: () => void } {
  const before = useRef<Project | null>(null);
  const begin = useCallback(() => {
    before.current ??= useProjectStore.getState().project;
  }, []);
  const end = useCallback(() => {
    if (before.current) useHistoryStore.getState().join(before.current);
    before.current = null;
  }, []);
  useEffect(() => end, [end]);
  return { begin, end };
}
