/** What a media file really contains, read from the file itself. */
import { Skia } from '@shopify/react-native-skia';
import { File, FileMode } from 'expo-file-system';

import type { MediaAsset } from '@/engine/types';
import { probeAudioDuration } from '../../native/audio';
import type { ByteSource } from '../audio/bytes';
import { readMp4 } from '../audio/mp4';
import { readWav } from '../audio/wav';
import { errorText, mediaLog } from '../../playback/log';

export type Facts = Pick<MediaAsset, 'width' | 'height' | 'duration' | 'hasAudio' | 'rotation'>;
export type VideoFacts = { facts: Facts; hdr: boolean };
/** What the picker says; used for formats we can't read ourselves. */
export type Hints = { width?: number; height?: number; durationMs?: number | null; rotation?: number };

export function openFile(uri: string): ByteSource {
  const handle = new File(uri).open(FileMode.ReadOnly);
  let open = true;
  return {
    size: handle.size ?? 0,
    read: (offset, length) => {
      handle.offset = offset;
      return handle.readBytes(length);
    },
    close: () => {
      if (open) handle.close();
      open = false;
    },
  };
}

function withFile<T>(uri: string, work: (source: ByteSource) => T): T {
  const source = openFile(uri);
  try {
    return work(source);
  } finally {
    source.close();
  }
}

const turn = (degrees: number | undefined): MediaAsset['rotation'] => {
  const d = ((Math.round((degrees ?? 0) / 90) * 90) % 360 + 360) % 360;
  return d as MediaAsset['rotation'];
};

/**
 * iPhones label ordinary HEVC videos as Dolby Vision as well. Android then lists the
 * Dolby Vision version first, our decoder library takes the first one, and phones
 * without a Dolby decoder (most) fail to open it. Without the label it is plain HEVC.
 * Four bytes in our own copy; the picture itself isn't touched.
 */
function removeDolbyVisionLabel(uri: string, at: number): void {
  const handle = new File(uri).open(FileMode.ReadWrite);
  try {
    handle.offset = at;
    const type = String.fromCharCode(...handle.readBytes(4));
    if (type !== 'dvcC' && type !== 'dvvC') return;
    handle.offset = at;
    handle.writeBytes(Uint8Array.from([0x66, 0x72, 0x65, 0x65])); // 'free'
    mediaLog('i', 'import', 'Dolby Vision label removed, using the plain HEVC picture');
  } finally {
    handle.close();
  }
}

/** `uri` must be our own copy of the file. */
export async function videoFacts(uri: string, hints: Hints): Promise<VideoFacts> {
  const info = withFile(uri, readMp4);
  const video = info?.video;
  if (info && video && video.frameCount > 0 && video.width > 0 && video.height > 0) {
    if (video.dolbyVisionAt !== null) {
      try {
        removeDolbyVisionLabel(uri, video.dolbyVisionAt);
      } catch (e) {
        mediaLog('w', 'import', `Dolby Vision label: ${errorText(e)}`);
      }
    }
    const longest = video.pauses.reduce((n, p) => Math.max(n, p.to - p.from), 0);
    mediaLog(
      'i',
      'import',
      `${video.codec} ${video.fps.toFixed(2)} fps${video.hdr ? ` HDR ${video.hdr}` : ''}, frames ${video.firstTime.toFixed(3)}..${video.lastTime.toFixed(3)}s` +
        (longest > 0 ? `, ${video.pauses.length} pauses up to ${longest.toFixed(1)}s` : ''),
    );
    const pictureEnd = video.lastTime + (video.fps > 0 ? 1 / video.fps : 0);
    const facts: Facts = {
      width: video.width,
      height: video.height,
      // Sound often runs a little longer than the picture. A clip should end with its last frame.
      duration: info.duration > 0 && info.duration - pictureEnd > 0.5 ? info.duration : pictureEnd,
      hasAudio: info.audio !== null,
      rotation: video.rotation,
    };
    return { facts, hdr: video.hdr !== null };
  }
  // WebM, MKV and fragmented MP4: Android's own reader has looked at it already.
  const width = hints.width ?? 0;
  const height = hints.height ?? 0;
  const duration = (hints.durationMs ?? 0) / 1000;
  if (!(width > 0) || !(height > 0) || !(duration > 0)) throw new Error('This file has no picture that this phone can read.');
  const facts: Facts = { width, height, duration, hasAudio: (await probeAudioDuration(uri)) !== null, rotation: turn(hints.rotation) };
  return { facts, hdr: false };
}

/** null when the drawing engine can't decode this format. */
export async function imageFacts(uri: string): Promise<Facts | null> {
  const data = await Skia.Data.fromURI(uri);
  try {
    // Reads the header only. Upright size: the orientation tag of photos is applied.
    const image = Skia.Image.MakeImageFromEncoded(data);
    if (!image) return null;
    const facts: Facts = { width: image.width(), height: image.height(), duration: 0, hasAudio: false, rotation: 0 };
    image.dispose();
    return facts.width > 0 && facts.height > 0 ? facts : null;
  } finally {
    data.dispose();
  }
}

export async function audioFacts(uri: string): Promise<Facts> {
  const known = withFile(uri, (source) => {
    const wav = readWav(source);
    if (wav) return wav.length / wav.sampleRate;
    const audio = readMp4(source)?.audio;
    return audio ? audio.firstTime + audio.packetCount * audio.packetDuration : 0;
  });
  const duration = known > 0 ? known : await probeAudioDuration(uri);
  if (!duration || !(duration > 0)) throw new Error('This sound format is not supported on this phone.');
  return { width: 0, height: 0, duration, hasAudio: true, rotation: 0 };
}
