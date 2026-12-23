import { beforeEach, expect, it, vi } from 'vitest';

import { useHistoryStore } from '@/engine/historyStore';
import { cloneJson } from '@/engine/factories';
import type { Layer, MediaAsset } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { fake, Directory, File } from './export/files/fakeFileSystem';

vi.mock('expo-file-system', () => import('./export/files/fakeFileSystem'));
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'android' } }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock('./export/files/media', () => ({ audioFacts: vi.fn(), imageFacts: vi.fn(), videoFacts: vi.fn() }));
vi.mock('./export/files/heic', () => ({ convertHeic: vi.fn() }));
vi.mock('./export/render/cover', () => ({ renderCover: vi.fn() }));
vi.mock('./native/skiaVideo', () => ({ grabFrameToFile: vi.fn() }));

const { mediaFolder } = await import('./persistence');
const { pasteClipboard } = await import('./paste');

const store = () => useProjectStore.getState();
const project = () => store().project!;
const layers = (): Layer[] => Object.values(project().comps[project().rootCompId]!.layers);
const bytesOf = (asset: MediaAsset) => fake.files.get(asset.uri);
let serial = 0;

/** Imports a file into the open project, the way the picker does. */
function add(bytes: number[], more: Partial<MediaAsset> = {}): MediaAsset {
  const file = new File(mediaFolder(project().id) as unknown as Directory, `m${++serial}.jpg`);
  file.write(Uint8Array.from(bytes));
  const asset: MediaAsset = {
    id: `asset${serial}`, kind: 'image', name: 'Beach', uri: file.uri, width: 100, height: 50, duration: 0,
    hasAudio: false, rotation: 0, beats: null, ...more,
  };
  store().addAsset(asset);
  store().addMediaLayer(asset.id, { target: 'primary' });
  return asset;
}
const copyAll = () => useEditorStore.getState().copyLayers(layers());

beforeEach(() => {
  fake.reset();
  store().newProject({ name: 'A' });
});

it('brings the file along, so that the other project can go', async () => {
  const asset = add([1, 2, 3]);
  copyAll();
  const from = project().id;
  store().newProject({ name: 'B' });
  const empty = cloneJson(project());
  expect(await pasteClipboard(0)).toMatchObject({ left: 0 });

  const there = project().assets[asset.id]!;
  expect(there.uri).not.toBe(asset.uri);
  expect(there.uri).toContain(project().id);
  mediaFolder(from).delete();
  expect([...bytesOf(there)!]).toEqual([1, 2, 3]);

  // One step, media included.
  useHistoryStore.getState().undo();
  expect({ ...project(), updatedAt: 0 }).toEqual({ ...empty, updatedAt: 0 });
  expect(useHistoryStore.getState().canUndo).toBe(false);
});

it('copies a file once, however often it is pasted', async () => {
  add([1, 2, 3]);
  copyAll();
  store().newProject({ name: 'B' });
  await pasteClipboard(0);
  await pasteClipboard(3);
  expect(layers()).toHaveLength(2);
  expect(Object.keys(project().assets)).toHaveLength(1);
  expect(mediaFolder(project().id).list()).toHaveLength(1);
});

it('uses the same picture if it was imported here before, but not one that only looks alike', async () => {
  add([1, 2, 3]);
  copyAll();
  store().newProject({ name: 'B' });
  const other = add([1, 2, 4]);
  const same = add([1, 2, 3]);
  const pasted = await pasteClipboard(0);
  const [id] = pasted!.ids;
  const clip = layers().find((l) => l.id === id)!;
  expect('assetId' in clip && clip.assetId).toBe(same.id);
  expect(Object.keys(project().assets).sort()).toEqual([other.id, same.id].sort());
});

it('leaves out clips whose file is gone, and says how many', async () => {
  add([1, 2, 3]);
  const lost = add([9]);
  copyAll();
  fake.files.delete(lost.uri);
  store().newProject({ name: 'B' });
  expect(await pasteClipboard(0)).toMatchObject({ left: 1 });
  expect(layers()).toHaveLength(1);
});

it('does nothing if the project was closed while copying', async () => {
  add([1, 2, 3]);
  copyAll();
  store().newProject({ name: 'B' });
  const pasting = pasteClipboard(0);
  store().newProject({ name: 'C' });
  expect(await pasting).toBeNull();
  expect(layers()).toHaveLength(0);
});

it('pastes within a project without touching files', async () => {
  add([1, 2, 3]);
  copyAll();
  await pasteClipboard(3);
  expect(layers()).toHaveLength(2);
  expect(mediaFolder(project().id).list()).toHaveLength(1);
});
