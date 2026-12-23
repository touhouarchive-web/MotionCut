import { decodeAudio, decodeAudioBytes } from '../../native/audio';
import { memorySource } from './bytes';
import type { PcmDeps } from './pcm';

/** Browser twin: files are read into memory first. */
export const pcmDevice: PcmDeps = {
  open: async (uri) => memorySource(new Uint8Array(await (await fetch(uri)).arrayBuffer())),
  decodeFile: decodeAudio,
  decodeBytes: (bytes, _extension, sampleRate) => decodeAudioBytes(bytes, sampleRate),
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
};
