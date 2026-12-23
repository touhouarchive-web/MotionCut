import { Directory, File, Paths } from 'expo-file-system';

import { errorText, mediaLog } from '../../playback/log';
import { baseName } from './paths';

const FOLDER = 'waveforms';

function cacheFile(uri: string): File {
  const folder = new Directory(Paths.cache, FOLDER);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  // Our media files have unique names that never change their contents.
  return new File(folder, `${baseName(uri).replace(/[^\w.-]/g, '_')}.v1`);
}

export async function readPeaks(uri: string): Promise<Uint8Array | null> {
  try {
    const file = cacheFile(uri);
    return file.exists && file.size > 0 ? await file.bytes() : null;
  } catch (e) {
    mediaLog('w', 'waveform', errorText(e));
    return null;
  }
}

export function writePeaks(uri: string, bytes: Uint8Array): void {
  try {
    cacheFile(uri).write(bytes);
  } catch (e) {
    mediaLog('w', 'waveform', errorText(e));
  }
}
