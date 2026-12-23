import { decodeAudio, decodeAudioBytes } from '../../native/audio';
import { openFile } from '../files/media';
import type { PcmDeps } from './pcm';

/** Reads and decodes sound files on the phone. */
export const pcmDevice: PcmDeps = {
  open: async (uri) => openFile(uri),
  decodeFile: decodeAudio,
  decodeBytes: (bytes, _extension, sampleRate) => decodeAudioBytes(bytes, sampleRate),
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
};
