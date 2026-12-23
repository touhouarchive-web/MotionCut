import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject, createTextLayer } from '@/engine/factories';
import type { MediaAsset, Project } from '@/engine/types';
import { Directory, fake, File, Paths } from './export/files/fakeFileSystem';

const renderCover = vi.fn(async () => Uint8Array.from([1, 2, 3]));
vi.mock('expo-file-system', () => import('./export/files/fakeFileSystem'));
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'android' } }));
vi.mock('./export/render/cover', () => ({ renderCover }));

const store = await import('./persistence');

const folderOf = (id: string) => new Directory(Paths.document, 'projects', id);
const read = async (id: string, name = 'project.json') => JSON.parse(await new File(folderOf(id), name).text()) as Project;

function withClip(name: string): Project {
  const project = createProject({ name });
  const root = project.comps[project.rootCompId]!;
  const text = { ...createTextLayer(), trackId: root.tracks[0]!.id, start: 0, duration: 4 };
  root.layers[text.id] = text;
  const file = new File(store.mediaFolder(project.id) as unknown as Directory, 'm 1.mp4');
  file.write(new Uint8Array(1000));
  const asset: MediaAsset = {
    id: 'a1', kind: 'video', name: 'clip', uri: `${folderOf(project.id).uri}media/m%201.mp4`,
    width: 10, height: 10, duration: 4, hasAudio: false, rotation: 0, beats: null,
  };
  // The fake keeps names as they are; real URIs are percent-encoded.
  fake.files.set(asset.uri, new Uint8Array(1000));
  file.delete();
  project.assets.a1 = asset;
  return project;
}

beforeEach(() => {
  fake.reset();
  renderCover.mockClear();
});

describe('project files', () => {
  it('saves, lists and loads a project', async () => {
    const project = withClip('Trip');
    await store.saveProjectFile(project);
    expect((await read(project.id)).assets.a1!.uri).toBe('media/m%201.mp4');
    const [summary] = await store.listProjects();
    expect(summary).toMatchObject({ id: project.id, name: 'Trip', duration: 4 });
    expect(summary!.coverUri).toMatch(/cover-\d+\.jpg$/);
    expect(summary!.size).toBeGreaterThan(1000);
    expect(await store.loadProjectFile(project.id)).toEqual(project);
  });

  it('keeps the old version when a save fails, and falls back when the file is damaged', async () => {
    const project = withClip('One');
    await store.saveProjectFile(project);
    fake.state.failWrites = true;
    await expect(store.saveProjectFile({ ...project, name: 'Two' })).rejects.toThrow('ENOSPC');
    fake.state.failWrites = false;
    expect((await read(project.id)).name).toBe('One');

    await store.saveProjectFile({ ...project, name: 'Two' });
    new File(folderOf(project.id), 'project.json').write('{"schemaVersion":1,"id":"x');
    expect((await store.loadProjectFile(project.id)).name).toBe('One');
    // Nothing is tidied away on the word of an old version.
    expect(fake.files.has(project.assets.a1!.uri)).toBe(true);
  });

  it('survives a stop between the two halves of a save', async () => {
    const project = withClip('One');
    await store.saveProjectFile(project);
    const file = new File(folderOf(project.id), 'project.json');
    file.moveSync(new File(folderOf(project.id), 'project.json.bak'), { overwrite: true });
    new File(folderOf(project.id), 'project.json.tmp').write(JSON.stringify({ ...(await read(project.id, 'project.json.bak')), name: 'Two' }));
    expect((await store.loadProjectFile(project.id)).name).toBe('Two');
  });

  it('deletes media nothing refers to, but only when opening', async () => {
    const project = withClip('Trip');
    await store.saveProjectFile(project);
    const stray = new File(folderOf(project.id), 'media', 'old.mp4');
    stray.write(new Uint8Array(5));
    await store.saveProjectFile({ ...project, name: 'x' });
    expect(stray.exists).toBe(true);
    await store.loadProjectFile(project.id);
    expect(stray.exists).toBe(false);
    expect(fake.files.has(project.assets.a1!.uri)).toBe(true);
  });

  it('duplicates a project with its own media', async () => {
    const project = withClip('Trip');
    await store.saveProjectFile(project);
    const copy = await store.duplicateProjectFile(project.id);
    expect(copy.id).not.toBe(project.id);
    expect(copy.name).toBe('Trip copy');
    expect(copy.assets.a1!.uri.startsWith(folderOf(copy.id).uri)).toBe(true);
    await store.deleteProjectFile(project.id);
    expect((await store.listProjects()).map((p) => p.name)).toEqual(['Trip copy']);
    expect(new Directory(folderOf(copy.id), 'media').size).toBe(1000);
  });

  it('renames without drawing a new cover, and draws one when the picture changed', async () => {
    const project = withClip('Trip');
    await store.saveProjectFile(project);
    await store.renameProjectFile(project.id, ' Holiday ');
    const loaded = await store.loadProjectFile(project.id);
    expect(loaded.name).toBe('Holiday');
    await store.saveProjectFile({ ...loaded, name: 'Again' });
    expect(renderCover).toHaveBeenCalledTimes(1);
    await store.saveProjectFile({ ...loaded, coverTime: 2 });
    expect(renderCover).toHaveBeenCalledTimes(2);
    expect(folderOf(project.id).list().filter((f) => f.name.startsWith('cover-'))).toHaveLength(1);
  });

  it('says so when a project is gone', async () => {
    await expect(store.loadProjectFile('nope')).rejects.toThrow('can no longer be read');
    expect(await store.listProjects()).toEqual([]);
  });
});

describe('settings', () => {
  it('remembers what was saved', async () => {
    await store.saveSettings({ layoutMode: 'alight_motion' });
    await store.saveSettings({ exportSettings: { resolution: 720, fps: 30, quality: 'low' } });
    await store.saveSettings({ favouriteEffects: ['glow'] });
    expect(await store.loadSettings()).toEqual({
      layoutMode: 'alight_motion', exportSettings: { resolution: 720, fps: 30, quality: 'low' }, stylePresets: [], favouriteEffects: ['glow'], recentEffects: [],
    });
    expect(JSON.parse(await new File(Paths.document, 'settings.json').text())).toEqual(await store.loadSettings());
  });
});
