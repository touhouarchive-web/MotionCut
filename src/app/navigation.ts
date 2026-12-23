import { create } from 'zustand';

import type { Project } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { saveProjectFile } from '@/media/persistence';
import { confirm, toast } from '@/ui';

import { recordError } from './lib/errorLog';

/**
 * Where the user is. EditorScreen hands `closeEditor`, `stepBack` and
 * `openExport` to the layouts.
 */
type Navigation = {
  screen: 'home' | 'editor';
  exportOpen: boolean;
  /** Goes up when a project's file or cover was finished after the project list was already showing. */
  savedLate: number;
};

export const useNavigation = create<Navigation>()(() => ({ screen: 'home', exportOpen: false, savedLate: 0 }));

export function openProject(project: Project): void {
  useProjectStore.getState().loadProject(project);
  enterEditor();
}

/** For a project that is already in the store. */
export function enterEditor(): void {
  useEditorStore.getState().resetForProject();
  useNavigation.setState({ screen: 'editor', exportOpen: false });
}

/** A new cover can take a second to draw. The list appears at once and picks it up later. */
const PATIENCE_MS = 200;
let closing = false;

/** Saves, then goes back to the project list. If saving fails, the user decides. */
export async function closeEditor(): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    const { project } = useProjectStore.getState();
    if (project && !(await save(project))) {
      const leave = await confirm({
        title: 'This project could not be saved',
        message: 'Your phone may be out of storage. If you leave now, your latest changes are lost.',
        confirmLabel: 'Leave anyway',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!leave) return;
    }
    useNavigation.setState({ screen: 'home', exportOpen: false });
    useProjectStore.getState().closeProject();
  } finally {
    closing = false;
  }
}

/** Out of the open group first, then out of the project. */
export function stepBack(): void {
  const { project, activeCompId, closeComp } = useProjectStore.getState();
  if (project && activeCompId && activeCompId !== project.rootCompId) closeComp();
  else void closeEditor();
}

/** False if the project could not be written. */
async function save(project: Project): Promise<boolean> {
  const saving = saveProjectFile(project).then(
    () => true,
    (error: unknown) => {
      recordError(error, 'save project');
      return false;
    },
  );
  const first = await Promise.race([
    saving,
    new Promise<'waiting'>((resolve) => setTimeout(() => resolve('waiting'), PATIENCE_MS)),
  ]);
  if (first !== 'waiting') return first;
  // The project itself is written before the cover is drawn, so only the picture is late.
  void saving.then(() => useNavigation.setState((s) => ({ savedLate: s.savedLate + 1 })));
  return true;
}

export function openExport(): void {
  const { project } = useProjectStore.getState();
  const root = project?.comps[project.rootCompId];
  if (!root || Object.keys(root.layers).length === 0) {
    toast('Add a clip before exporting');
    return;
  }
  useNavigation.setState({ exportOpen: true });
}

export function closeExport(): void {
  useNavigation.setState({ exportOpen: false });
}
