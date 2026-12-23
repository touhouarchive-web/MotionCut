/** Browser twin: projects live in localStorage. Picked media are blob URLs, which last until a reload. */
import { useEffect } from 'react';

import { createId } from '@/engine/ids';
import { compDuration } from '@/engine/selectors';
import type { ID, Project } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { validateProject } from '@/engine/validateProject';
import { createAutosaver } from './export/files/autosave';
import { copyName } from './export/files/paths';
import { NO_SETTINGS, readSettings, type AppSettings } from './export/files/settings';

export type { AppSettings } from './export/files/settings';

export type ProjectSummary = {
  id: ID;
  name: string;
  updatedAt: number;
  duration: number;
  coverUri: string | null;
  size: number;
};

const PREFIX = 'motioncut.project.';
const SETTINGS = 'motioncut.settings';

function parse(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

const read = (id: ID): Project | null => validateProject(parse(localStorage.getItem(PREFIX + id)));
const write = (project: Project): void => localStorage.setItem(PREFIX + project.id, JSON.stringify(project));

export async function saveProjectFile(project: Project): Promise<void> {
  write(project);
}

export async function loadProjectFile(id: ID): Promise<Project> {
  const project = read(id);
  if (!project) throw new Error('This project can no longer be read.');
  return project;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const out: ProjectSummary[] = [];
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX)) continue;
    const project = read(key.slice(PREFIX.length));
    if (!project) continue;
    const root = project.comps[project.rootCompId];
    out.push({
      id: project.id,
      name: project.name,
      updatedAt: project.updatedAt,
      duration: root ? compDuration(root) : 0,
      coverUri: null,
      size: localStorage.getItem(key)?.length ?? 0,
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProjectFile(id: ID): Promise<void> {
  localStorage.removeItem(PREFIX + id);
}

export async function duplicateProjectFile(id: ID): Promise<Project> {
  const original = await loadProjectFile(id);
  const names = (await listProjects()).map((p) => p.name);
  const now = Date.now();
  const copy = { ...original, id: createId('project'), name: copyName(original.name, names), createdAt: now, updatedAt: now };
  write(copy);
  return copy;
}

export async function renameProjectFile(id: ID, name: string): Promise<void> {
  const project = await loadProjectFile(id);
  write({ ...project, name: name.trim() || project.name, updatedAt: Date.now() });
}

export function useAutosave(): void {
  useEffect(() => {
    const saver = createAutosaver<Project>({
      save: write,
      onError: (e) => console.warn('Autosave failed', e),
      delay: 800,
      maxWait: 6000,
      retry: 5000,
    });
    const off = useProjectStore.subscribe((state, before) => {
      if (state.project && state.project !== before.project) saver.changed(state.project);
    });
    const leave = () => void saver.flush();
    window.addEventListener('pagehide', leave);
    return () => {
      off();
      window.removeEventListener('pagehide', leave);
      void saver.flush().then(saver.dispose);
    };
  }, []);
}

export async function loadSettings(): Promise<AppSettings> {
  const stored = parse(localStorage.getItem(SETTINGS));
  return stored === null ? NO_SETTINGS : readSettings(stored);
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  localStorage.setItem(SETTINGS, JSON.stringify({ ...(await loadSettings()), ...patch }));
}
