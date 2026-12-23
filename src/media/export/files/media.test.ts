import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memorySource } from '../audio/bytes';
import { readMp4 } from '../audio/mp4';
import { colourBox, dolbyBox, makeMp4 } from '../audio/testMedia';
import { fake, File } from './fakeFileSystem';

vi.mock('expo-file-system', () => import('./fakeFileSystem'));
vi.mock('@shopify/react-native-skia', () => ({ Skia: {} }));
vi.mock('../../native/audio', () => ({ probeAudioDuration: async () => null }));

const { videoFacts } = await import('./media');

beforeEach(() => fake.reset());

describe('videoFacts', () => {
  it('turns an iPhone video into one that any phone with an HEVC decoder opens', async () => {
    const { bytes } = makeMp4({ video: { width: 1920, height: 1080, rotation: 90, fps: 30, frames: 60, codec: 'hvc1', boxes: [colourBox(18), dolbyBox(8, 4)] } });
    const file = new File('file:///data/files/iphone.mov');
    file.write(bytes);
    expect(await videoFacts(file.uri, {})).toEqual({ facts: { width: 1080, height: 1920, duration: 2, hasAudio: false, rotation: 90 }, hdr: true });

    const after = await file.bytes();
    const changed = [...after].flatMap((b, i) => (b === bytes[i] ? [] : [i]));
    expect(after.length).toBe(bytes.length);
    expect(changed.length).toBeLessThanOrEqual(4);
    expect(readMp4(memorySource(after))!.video).toMatchObject({ codec: 'hvc1', dolbyVisionAt: null, hdr: 'hlg', frameCount: 60 });
  });

  it('leaves every other video untouched', async () => {
    const { bytes } = makeMp4({ video: { width: 640, height: 360, rotation: 0, fps: 25, frames: 25 } });
    const file = new File('file:///data/files/a.mp4');
    file.write(bytes);
    expect((await videoFacts(file.uri, {})).hdr).toBe(false);
    expect(await file.bytes()).toEqual(bytes);
  });
});
