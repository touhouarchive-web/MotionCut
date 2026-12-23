import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { needsBake } from '@/engine/timeMap';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { useBakeStatus } from '@/media/bakeStore';
import { toast } from '@/ui';

/** Says so once when the retimed copy of a clip can't be made. Progress shows on the clip itself. */
export function BakeErrors() {
  const ids = useProjectStore(
    useShallow((s) => {
      const comp = s.project && s.activeCompId ? s.project.comps[s.activeCompId] : null;
      if (!comp) return [];
      return Object.values(comp.layers)
        .filter((l) => (l.type === 'video' || l.type === 'audio') && needsBake(l))
        .map((l) => l.id);
    }),
  );
  return ids.map((id) => <Watch key={id} id={id} />);
}

function Watch({ id }: { id: ID }) {
  const status = useBakeStatus(id);
  const message = status.state === 'error' ? status.message : null;
  useEffect(() => {
    if (message) toast(message, { kind: 'error' });
  }, [message]);
  return null;
}
