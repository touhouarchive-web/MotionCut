import { Directory, File, FileMode, Paths } from 'expo-file-system';

import { mediaLog, errorText } from '../playback/log';
import { EMPTY_INDEX, parseIndex, type CacheIndex } from './cacheIndex';

/** Baked files live in the cache folder: Android may clear it, and we can always bake again. */
const FOLDER = 'baked-media';
const INDEX = 'index.json';

let folder: Directory | null = null;

function bakeFolder(): Directory {
  if (folder?.exists) return folder;
  folder = new Directory(Paths.cache, FOLDER);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  return folder;
}

export function bakeFile(name: string): File {
  return new File(bakeFolder(), name);
}

export function loadIndex(): CacheIndex {
  try {
    const dir = bakeFolder();
    const names = new Set(dir.list().map((f) => f.name));
    const file = new File(dir, INDEX);
    const index = file.exists ? parseIndex(file.textSync(), (name) => names.has(name)) : EMPTY_INDEX;
    // Whatever the index doesn't know is a leftover of a bake that was cut short.
    const known = new Set([INDEX, ...index.entries.map((e) => e.file)]);
    for (const name of names) if (!known.has(name)) deleteBake(name);
    return index;
  } catch (e) {
    mediaLog('w', 'bake', `cache index unreadable: ${errorText(e)}`);
    return EMPTY_INDEX;
  }
}

export function saveIndex(index: CacheIndex): void {
  try {
    const file = bakeFile(INDEX);
    if (!file.exists) file.create();
    file.write(JSON.stringify(index));
  } catch (e) {
    mediaLog('w', 'bake', `cache index not saved: ${errorText(e)}`);
  }
}

export function deleteBake(name: string): void {
  try {
    const file = bakeFile(name);
    if (file.exists) file.delete();
  } catch (e) {
    mediaLog('w', 'bake', `could not delete ${name}: ${errorText(e)}`);
  }
}

/** Free space left on the phone, bytes. */
export function freeSpace(): number {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export type Bytes = {
  size: number;
  read: (offset: number, length: number) => Uint8Array;
  close: () => void;
};

/** Random access to a file. Synchronous; the caller closes it. */
export function openBytes(uri: string): Bytes {
  const handle = new File(uri).open(FileMode.ReadOnly);
  let open = true;
  return {
    size: handle.size ?? 0,
    read(offset, length) {
      handle.offset = offset;
      return handle.readBytes(length);
    },
    close() {
      if (!open) return;
      open = false;
      handle.close();
    },
  };
}
