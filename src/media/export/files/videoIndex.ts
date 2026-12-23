import { errorText, mediaLog } from '../../playback/log';
import { isSurround, readMp4, type Mp4Video } from '../audio/mp4';
import { openFile } from './media';

export type FileIndex = { video: Mp4Video | null; surround: boolean };

/** What a media file's own index says. null for anything but a complete MP4, MOV or 3GP. */
export function readIndex(uri: string): FileIndex | null {
  const source = openFile(uri);
  try {
    const info = readMp4(source);
    if (!info) return null;
    return {
      video: info.video && info.video.frameCount > 0 ? info.video : null,
      surround: info.audio !== null && isSurround(info.audio),
    };
  } finally {
    source.close();
  }
}

const known = new Map<string, FileIndex | null>();

/** The same, read once per file. For media in a project, which never changes. */
export function fileIndex(uri: string): FileIndex | null {
  const found = known.get(uri);
  if (found !== undefined) return found;
  try {
    const index = readIndex(uri);
    known.set(uri, index);
    return index;
  } catch (e) {
    // The file may be readable later, so this isn't remembered.
    mediaLog('w', 'files', `index of ${uri.split('/').pop()}: ${errorText(e)}`);
    return null;
  }
}
