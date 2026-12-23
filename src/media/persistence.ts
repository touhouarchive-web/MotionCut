/**
 * Projects on disk:
 *
 *   <document>/projects/<id>/project.json   the project, media paths relative to this folder
 *                          /project.json.bak  the version before the last save
 *                          /cover-<time>.jpg
 *                          /media/...        our own copies of the user's files
 *   <document>/settings.json
 *
 * Saving writes a new file first and swaps it in, so a crash or a full disk
 * leaves the previous version readable.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { createId } from '@/engine/ids';
import { compDuration } from '@/engine/selectors';
import type { ID, Project } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { validateProject } from '@/engine/validateProject';
import { createAutosaver } from './export/files/autosave';
import {
  copyName,
  MEDIA_FOLDER,
  parseProject,
  PROJECT_FILE,
  PROJECTS_FOLDER,
  serialiseProject,
  unusedFiles,
} from './export/files/paths';
import { NO_SETTINGS, readSettings, type AppSettings } from './export/files/settings';
import { renderCover } from './export/render/cover';
import { errorText, mediaLog } from './playback/log';

export type { AppSettings } from './export/files/settings';

export type ProjectSummary = {
  id: ID;
  name: string;
  updatedAt: number;
  /** Seconds. */
  duration: number;
  coverUri: string | null;
  /** The project and its media, bytes. */
  size: number;
};

const BACKUP = `${PROJECT_FILE}.bak`;
const TEMPORARY = `${PROJECT_FILE}.tmp`;
const COVER = /^cover-(\d+)\.jpg$/;
const AUTOSAVE_MS = 800;
const AUTOSAVE_MAX_MS = 6000;
/** How long leaving the editor may wait for a new cover. */
const COVER_WAIT_MS = 1200;

const log = (level: 'i' | 'w' | 'e', text: string): void => mediaLog(level, 'files', text);

// ───────────── Folders ─────────────

function folder(...parts: string[]): Directory {
  const dir = new Directory(Paths.document, PROJECTS_FOLDER, ...parts);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Where a project's own copies of media files go. */
export function mediaFolder(projectId: ID): Directory {
  return folder(projectId, MEDIA_FOLDER);
}

/** Replaces a file in one step, keeping the old one as a backup. */
function replaceFile(dir: Directory, name: string, text: string, backup: string | null): void {
  const temporary = new File(dir, `${name}.tmp`);
  temporary.write(text);
  // A full disk doesn't always raise an error.
  if (temporary.size < text.length) throw new Error('The file was not written completely.');
  const current = new File(dir, name);
  if (backup && current.exists) current.moveSync(new File(dir, backup), { overwrite: true });
  temporary.moveSync(new File(dir, name), { overwrite: true });
}

// ───────────── Projects ─────────────

type Stored = { project: Project; damaged: boolean };

async function readProject(id: ID): Promise<Stored | null> {
  const dir = new Directory(Paths.document, PROJECTS_FOLDER, id);
  if (!dir.exists) return null;
  // The temporary file is complete if the app stopped between the two moves of a save.
  for (const name of [PROJECT_FILE, TEMPORARY, BACKUP]) {
    const file = new File(dir, name);
    if (!file.exists) continue;
    try {
      const project = parseProject(await file.text(), dir.uri, validateProject);
      if (project) {
        const damaged = name !== PROJECT_FILE;
        if (damaged) log('w', `${id}: read from ${name}`);
        // The folder is what we find it by.
        return { project: { ...project, id }, damaged };
      }
    } catch (e) {
      log('w', `${id}/${name}: ${errorText(e)}`);
    }
  }
  return null;
}

/** The newest project object written to disk, per project. */
const written = new Map<ID, Project>();
/** Projects deleted while something was still about to save them. */
const deleted = new Set<ID>();

function writeProject(project: Project): void {
  if (written.get(project.id) === project || deleted.has(project.id)) return;
  const dir = folder(project.id);
  replaceFile(dir, PROJECT_FILE, serialiseProject(project, dir.uri), BACKUP);
  written.set(project.id, project);
}

function coverFiles(dir: Directory): File[] {
  return dir
    .list()
    .filter((f): f is File => f instanceof File && COVER.test(f.name))
    .sort((a, b) => Number(COVER.exec(b.name)![1]) - Number(COVER.exec(a.name)![1]));
}

const coverOf = new Map<ID, Project>();
let coverJob: Promise<void> = Promise.resolve();

/** Draws a new cover if the picture may have changed since the last one. Never fails. */
function updateCover(project: Project): Promise<void> {
  const last = coverOf.get(project.id);
  if (last && last.comps === project.comps && last.assets === project.assets && last.coverTime === project.coverTime) {
    return Promise.resolve();
  }
  coverOf.set(project.id, project);
  coverJob = coverJob.then(async () => {
    try {
      const bytes = await renderCover(project, project.coverTime);
      if (deleted.has(project.id)) return;
      const dir = folder(project.id);
      const old = coverFiles(dir);
      // A new name each time, because the image cache goes by name. Two saves can fall in one millisecond.
      const newest = old[0] ? Number(COVER.exec(old[0].name)![1]) : 0;
      if (bytes) new File(dir, `cover-${Math.max(Date.now(), newest + 1)}.jpg`).write(bytes);
      for (const file of bytes ? old : old.slice(1)) file.delete();
      // Nothing was drawn because an export is running: try again at the next save.
      if (!bytes) coverOf.delete(project.id);
    } catch (e) {
      coverOf.delete(project.id);
      log('w', `cover: ${errorText(e)}`);
    }
  });
  return coverJob;
}

export async function saveProjectFile(project: Project): Promise<void> {
  deleted.delete(project.id);
  writeProject(project);
  await Promise.race([updateCover(project), new Promise((resolve) => setTimeout(resolve, COVER_WAIT_MS))]);
}

export async function loadProjectFile(id: ID): Promise<Project> {
  const stored = await readProject(id);
  if (!stored) throw new Error('This project can no longer be read.');
  const { project, damaged } = stored;
  if (damaged) {
    // An older version may not know the newest media. Keep them, and write a good file soon.
    written.delete(id);
  } else {
    written.set(id, project);
    tidyMedia(project);
  }
  coverOf.set(id, project);
  return project;
}

/** Deletes media that no clip refers to any more. Only while opening: undo can bring clips back. */
function tidyMedia(project: Project): void {
  try {
    const files = mediaFolder(project.id).list();
    const unused = new Set(unusedFiles(files.map((f) => f.name), project));
    for (const file of files) if (unused.has(file.name)) file.delete();
    if (unused.size > 0) log('i', `${unused.size} unused media files deleted`);
  } catch (e) {
    log('w', `tidy: ${errorText(e)}`);
  }
}

/** Newest first. Folders that can't be read are left alone and left out. */
export async function listProjects(): Promise<ProjectSummary[]> {
  await Promise.race([coverJob, new Promise((resolve) => setTimeout(resolve, 300))]);
  const out: ProjectSummary[] = [];
  for (const dir of folder().list()) {
    if (!(dir instanceof Directory)) continue;
    const stored = await readProject(dir.name);
    if (!stored) continue;
    const { project } = stored;
    const root = project.comps[project.rootCompId];
    out.push({
      id: project.id,
      name: project.name,
      updatedAt: project.updatedAt,
      duration: root ? compDuration(root) : 0,
      coverUri: coverFiles(dir)[0]?.uri ?? null,
      size: dir.size ?? 0,
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProjectFile(id: ID): Promise<void> {
  deleted.add(id);
  written.delete(id);
  coverOf.delete(id);
  const dir = new Directory(Paths.document, PROJECTS_FOLDER, id);
  if (dir.exists) dir.delete();
}

/** Copies a project with all its media. Returns the copy. */
export async function duplicateProjectFile(id: ID): Promise<Project> {
  const original = (await readProject(id))?.project;
  if (!original) throw new Error('This project can no longer be read.');
  const names = (await listProjects()).map((p) => p.name);
  const now = Date.now();
  const copy: Project = { ...original, id: createId('project'), name: copyName(original.name, names), createdAt: now, updatedAt: now };
  const from = new Directory(Paths.document, PROJECTS_FOLDER, id);
  const to = folder(copy.id);
  try {
    const media = new Directory(from, MEDIA_FOLDER);
    if (media.exists) {
      const target = mediaFolder(copy.id);
      for (const file of media.list()) if (file instanceof File) await file.copy(new File(target, file.name));
    }
    const cover = coverFiles(from)[0];
    if (cover) await cover.copy(new File(to, cover.name));
    // Paths are relative to the folder in the file, so writing against the old folder moves them.
    replaceFile(to, PROJECT_FILE, serialiseProject(copy, from.uri), null);
  } catch (e) {
    if (to.exists) to.delete();
    throw e;
  }
  return loadProjectFile(copy.id);
}

export async function renameProjectFile(id: ID, name: string): Promise<void> {
  const project = (await readProject(id))?.project;
  if (!project) throw new Error('This project can no longer be read.');
  const renamed = { ...project, name: name.trim() || project.name, updatedAt: Date.now() };
  writeProject(renamed);
}

// ───────────── Autosave ─────────────

/**
 * Saves the open project shortly after every change, and at once when the app
 * leaves the screen or the editor closes.
 */
export function useAutosave(): void {
  useEffect(() => {
    const saver = createAutosaver<Project>({
      save: writeProject,
      onError: (e) => log('e', `autosave: ${errorText(e)}`),
      delay: AUTOSAVE_MS,
      maxWait: AUTOSAVE_MAX_MS,
      retry: 5000,
    });
    const isSaved = (p: Project) => written.get(p.id) === p;
    const first = useProjectStore.getState().project;
    if (first && !isSaved(first)) saver.changed(first);

    const offStore = useProjectStore.subscribe((state, before) => {
      if (!state.project || state.project === before.project) return;
      if (isSaved(state.project)) saver.saved(state.project);
      else saver.changed(state.project);
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') return;
      void saver.flush();
      const { project } = useProjectStore.getState();
      // iOS doesn't let apps use the graphics chip in the background.
      if (project && Platform.OS === 'android') void updateCover(project);
    });
    return () => {
      offStore();
      appState.remove();
      void saver.flush().then(saver.dispose);
    };
  }, []);
}

// ───────────── Settings ─────────────

const SETTINGS_FILE = 'settings.json';
let settings: AppSettings | null = null;

export async function loadSettings(): Promise<AppSettings> {
  if (settings) return settings;
  try {
    const file = new File(Paths.document, SETTINGS_FILE);
    settings = file.exists ? readSettings(JSON.parse(await file.text())) : NO_SETTINGS;
  } catch (e) {
    log('w', `settings: ${errorText(e)}`);
    settings = NO_SETTINGS;
  }
  return settings;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  settings = { ...(await loadSettings()), ...patch };
  replaceFile(new Directory(Paths.document), SETTINGS_FILE, JSON.stringify(settings), null);
}
