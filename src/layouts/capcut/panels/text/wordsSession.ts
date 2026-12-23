import { useHistoryStore } from '@/engine/historyStore';
import type { ID, Project } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { getLayer } from '../../state/hooks';

const holds = (project: Project, id: ID) => Object.values(project.comps).some((c) => c.layers[id]);

/**
 * Call when the words of a text open for editing, and the returned function
 * when they close. A text left without words can't be seen or found on the
 * canvas, so it goes. If it was new, nothing has happened, and no undo step
 * says otherwise; if not, deleting it is one step together with the typing.
 */
export function openWords(id: ID): () => void {
  const { project } = useProjectStore.getState();
  const last = useProjectStore.temporal.getState().pastStates.at(-1)?.project;
  const before = last && !holds(last, id) ? last : project;
  return () => {
    const layer = getLayer(id);
    if (layer?.type !== 'text' || layer.text.content.trim() !== '') return;
    useProjectStore.getState().removeLayers([id]);
    if (before) useHistoryStore.getState().join(before);
  };
}
