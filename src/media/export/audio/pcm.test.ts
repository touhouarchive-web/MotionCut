import { describe, expect, it } from 'vitest';
import { memorySource } from './bytes';
import { indexMp3, mp3Frames } from './mp3';
import { adtsPackets, isPlainAac, isSurround, parseAacConfig, readMp4 } from './mp4';
import { openPcm, pcmBlocks, toMono, toStereo, type Pcm, type PcmDeps } from './pcm';
import { addPeaks, packPeaks, unpackPeaks } from './peaks';
import { colourBox, dolbyBox, makeMp3, makeMp4 } from './testMedia';
import { readWav, wavFrames, wavHeader } from './wav';

describe('readMp4', () => {
  it('reads size, rotation, frame rate and duration of both tracks', () => {
    const { bytes } = makeMp4({ video: { width: 1920, height: 1080, rotation: 90, fps: 30, frames: 90 }, audio: { packets: 141 } });
    const info = readMp4(memorySource(bytes))!;
    expect(info.duration).toBeCloseTo(3.008, 3);
    expect(info.video).toMatchObject({ width: 1080, height: 1920, codedWidth: 1920, rotation: 90, fps: 30, frameCount: 90 });
    expect(info.video!.lastTime).toBeCloseTo(89 / 30, 5);
    expect(info.video!.syncTimes).toEqual([0, 1, 2]);
    expect(info.audio).toMatchObject({ codec: 'mp4a', objectType: 2, frequencyIndex: 3, channelConfig: 2, sampleRate: 48000, packetCount: 141 });
    expect(isPlainAac(info.audio!)).toBe(true);
  });

  it('knows all four rotations and files without sound', () => {
    for (const rotation of [0, 90, 180, 270]) {
      const { bytes } = makeMp4({ video: { width: 640, height: 360, rotation, fps: 25, frames: 25 } });
      const info = readMp4(memorySource(bytes))!;
      expect(info.video!.rotation).toBe(rotation);
      expect(info.video!.width).toBe(rotation % 180 ? 360 : 640);
      expect(info.audio).toBeNull();
    }
  });

  it('turns packets into an ADTS stream', () => {
    const { bytes, packets } = makeMp4({ audio: { packets: 20, priming: true } });
    const source = memorySource(bytes);
    const audio = readMp4(source)!.audio!;
    expect(audio.firstTime).toBeCloseTo(-1024 / 48000, 6);
    const adts = adtsPackets(source, audio, 3, 11);
    let at = 0;
    for (let i = 3; i < 11; i++) {
      expect([adts[at], adts[at + 1]! & 0xf6]).toEqual([0xff, 0xf0]);
      const size = ((adts[at + 3]! & 3) << 11) | (adts[at + 4]! << 3) | (adts[at + 5]! >> 5);
      expect([...adts.subarray(at + 7, at + size)]).toEqual(packets[i]);
      at += size;
    }
    expect(at).toBe(adts.length);
  });

  it('lists the frames of a screen recording that stay for long', () => {
    const video = { width: 1080, height: 2400, rotation: 0, fps: 60, frames: 122, timing: [[60, 1 / 60], [1, 6], [60, 1 / 60], [1, 0.3]] as [number, number][] };
    const found = readMp4(memorySource(makeMp4({ video }).bytes))!.video!;
    expect(found.pauses).toHaveLength(2);
    expect(found.pauses[0]!.from).toBeCloseTo(1, 5);
    expect(found.pauses[0]!.to).toBeCloseTo(7, 5);
    expect(found.lastTime).toBeCloseTo(8, 5);
    expect(readMp4(memorySource(makeMp4({ video: { ...video, timing: [[122, 1 / 60]] } }).bytes))!.video!.pauses).toEqual([]);
  });

  it('recognises HDR, and Dolby Vision that is also plain HEVC', () => {
    const read = (codec: string, boxes: number[][]) => {
      const { bytes } = makeMp4({ video: { width: 1920, height: 1080, rotation: 90, fps: 30, frames: 30, codec, boxes } });
      return { bytes, video: readMp4(memorySource(bytes))!.video! };
    };
    const iphone = read('hvc1', [colourBox(18), dolbyBox(8, 4)]);
    expect(iphone.video).toMatchObject({ hdr: 'hlg', codec: 'hvc1' });
    const at = iphone.video.dolbyVisionAt!;
    expect(String.fromCharCode(...iphone.bytes.subarray(at, at + 4))).toBe('dvvC');
    // These can't be shown as anything else.
    expect(read('dvh1', [dolbyBox(5, 0)]).video.dolbyVisionAt).toBeNull();
    expect(read('hvc1', [dolbyBox(5, 0)]).video.dolbyVisionAt).toBeNull();
    expect(read('hvc1', [colourBox(16)]).video.hdr).toBe('pq');
    expect(read('avc1', [colourBox(1)]).video).toMatchObject({ hdr: null, dolbyVisionAt: null });
  });

  it('goes by the AAC configuration to tell surround sound', () => {
    const audio = readMp4(memorySource(makeMp4({ audio: { packets: 8 } }).bytes))!.audio!;
    expect(isSurround(audio)).toBe(false);
    expect(isSurround({ ...audio, channelConfig: 6 })).toBe(true);
  });

  it('rejects other files', () => {
    expect(readMp4(memorySource(new Uint8Array(4)))).toBeNull();
    expect(readMp4(memorySource(makeMp3(4)))).toBeNull();
    const { bytes } = makeMp4({ audio: { packets: 8 } });
    expect(readMp4(memorySource(bytes.subarray(0, bytes.length - 40)))).toBeNull();
  });

  it('reads AAC configurations', () => {
    expect(parseAacConfig(Uint8Array.from([0x12, 0x10]))).toEqual({ objectType: 2, frequencyIndex: 4, channelConfig: 2 });
    expect(parseAacConfig(Uint8Array.from([0x2b, 0x92, 0x08, 0x00]))).toMatchObject({ objectType: 5, frequencyIndex: 7 });
  });
});

describe('indexMp3', () => {
  it('finds frames behind tags and reads the encoder delay', async () => {
    const source = memorySource(makeMp3(700, { id3: 1000, info: { delay: 576 } }));
    const index = (await indexMp3(source))!;
    expect(index).toMatchObject({ sampleRate: 44100, samplesPerFrame: 1152, frameCount: 700, delay: 576 + 529 });
    const bytes = mp3Frames(source, index, 650, 652);
    expect(bytes.length).toBe(417 * 2);
    expect(bytes[4]! + bytes[5]! * 256).toBe(650);
  });

  it('returns null for something else', async () => {
    expect(await indexMp3(memorySource(new Uint8Array(5000)))).toBeNull();
  });
});

/** Pretends to decode: every sample tells which packet it came from. */
function fakeDeps(bytes: Uint8Array, log: string[] = []): PcmDeps {
  const byPacket = (ids: number[], perPacket: number, sampleRate: number): Pcm => {
    const data = new Float32Array(ids.length * perPacket);
    ids.forEach((id, i) => data.fill(id, i * perPacket, (i + 1) * perPacket));
    return { sampleRate, length: data.length, channels: [data] };
  };
  return {
    open: async () => memorySource(bytes),
    decodeFile: async (_uri, rate) => {
      log.push(`file ${rate ?? 'native'}`);
      return { sampleRate: rate ?? 44100, length: 100, channels: [new Float32Array(100)] };
    },
    decodeBytes: async (data, extension) => {
      const ids: number[] = [];
      if (extension === 'aac') {
        for (let at = 0; at < data.length; ) {
          const size = ((data[at + 3]! & 3) << 11) | (data[at + 4]! << 3) | (data[at + 5]! >> 5);
          ids.push(data[at + 7]! + data[at + 8]! * 256);
          at += size;
        }
        log.push(`aac ${ids[0]}-${ids[ids.length - 1]}`);
        return byPacket(ids, 1024, 48000);
      }
      for (let at = 0; at < data.length; at += 417) ids.push(data[at + 4]! + data[at + 5]! * 256);
      log.push(`mp3 ${ids[0]}-${ids[ids.length - 1]}`);
      // A real decoder loses the first frames, which refer to earlier data.
      return byPacket(ids[0] === 0 ? ids : ids.slice(2), 1152, 44100);
    },
    pause: async () => {},
  };
}

describe('toStereo', () => {
  const pcm = (...values: number[]): Pcm => ({ sampleRate: 48000, length: 2, channels: values.map((v) => new Float32Array(2).fill(v)) });

  it('keeps mono and stereo as they are', () => {
    for (const p of [pcm(1), pcm(1, 0.5)]) expect(toStereo(p)).toBe(p);
  });

  it('mixes the centre into both sides and never gets too loud', () => {
    // Front left, front right, centre, low, left behind, right behind.
    const voice = toStereo(pcm(0, 0, 1, 0, 0, 0));
    expect(voice.channels).toHaveLength(2);
    expect(voice.channels[0]![0]).toBeGreaterThan(0.25);
    expect(voice.channels[0]![0]).toBe(voice.channels[1]![0]);
    const left = toStereo(pcm(1, 0, 0, 0, 1, 0));
    expect(left.channels[0]![0]).toBeGreaterThan(0.6);
    expect(left.channels[1]![0]).toBe(0);
    for (const n of [3, 4, 5, 6, 8]) {
      for (const c of toStereo(pcm(...new Array<number>(n).fill(1))).channels) expect(c[0]).toBeLessThanOrEqual(1.000001);
    }
  });
});

describe('openPcm', () => {
  it('decodes long AAC in pieces that join without a gap', async () => {
    const { bytes } = makeMp4({ audio: { packets: 1000, priming: true } });
    const log: string[] = [];
    const reader = await openPcm('a.m4a', { wholeBytes: 0 }, fakeDeps(bytes, log));
    expect(reader.duration).toBeCloseTo((999 * 1024) / 48000, 5);
    const all: number[] = [];
    for await (const block of pcmBlocks(reader, 3.7)) for (const v of block.channels[0]!) all.push(v);
    expect(all.length).toBe(999 * 1024);
    // Sample 0 is the first one after the priming packet.
    all.forEach((v, i) => {
      if (v !== Math.floor(i / 1024) + 1) throw new Error(`sample ${i} is from packet ${v}`);
    });
    expect(log.length).toBe(6);
  });

  it('decodes long MP3 in pieces, also when the first frames come out empty', async () => {
    const deps = fakeDeps(makeMp3(800, { info: { delay: 576 } }));
    const reader = await openPcm('a.mp3', { wholeBytes: 0 }, deps);
    const lead = 576 + 529;
    for (const start of [0, 5.5, 11.123]) {
      const pcm = await reader.read(start, 2);
      expect(pcm.length).toBe(88200);
      const first = Math.round(start * 44100) + lead;
      expect(pcm.channels[0]![0]).toBe(Math.floor(first / 1152));
      expect(pcm.channels[0]![88199]).toBe(Math.floor((first + 88199) / 1152));
    }
    expect((await reader.read(reader.duration + 5, 1)).length).toBe(0);
  });

  it('decodes short files whole and long odd ones at a rate that fits', async () => {
    const log: string[] = [];
    const { bytes } = makeMp4({ audio: { packets: 100 } });
    await (await openPcm('a.m4a', { sampleRate: 11025 }, fakeDeps(bytes, log))).read(0, 1);
    const unknown = fakeDeps(new Uint8Array(64), log);
    await (await openPcm('a.ogg', { duration: 3600, sampleRate: 11025 }, unknown)).read(0, 1);
    expect(log[0]).toBe('file 11025');
    expect(Number(log[1]!.split(' ')[1])).toBeLessThan(8100);
    await expect(openPcm('a.ogg', { duration: 36000 }, unknown)).rejects.toThrow('too long');
  });

  it('falls back to a whole decode when pieces fail', async () => {
    const log: string[] = [];
    const { bytes } = makeMp4({ audio: { packets: 1000 } });
    const deps = { ...fakeDeps(bytes, log), decodeBytes: () => Promise.reject(new Error('no')) };
    const reader = await openPcm('a.m4a', { wholeBytes: 0 }, deps);
    expect((await reader.read(0, 1)).length).toBe(100);
    expect(log).toEqual(['file native']);
  });

  it('says so when a video has no sound', async () => {
    const { bytes } = makeMp4({ video: { width: 64, height: 64, rotation: 0, fps: 30, frames: 3 } });
    await expect(openPcm('a.mp4', {}, fakeDeps(bytes))).rejects.toThrow('no sound');
  });
});

describe('WAV', () => {
  const file = (samples: Int16Array, channels: number): Uint8Array => {
    const out = new Uint8Array(44 + samples.byteLength);
    out.set(wavHeader(22050, channels, samples.length / channels));
    out.set(new Uint8Array(samples.buffer), 44);
    return out;
  };

  it('reads back what it writes', () => {
    const source = memorySource(file(Int16Array.from([0, 100, 16384, -16384, 32767, -32768]), 2));
    const wav = readWav(source)!;
    expect(wav).toMatchObject({ sampleRate: 22050, channels: 2, bits: 16, length: 3, dataOffset: 44 });
    const [l, r] = wavFrames(source, wav, 1, 3);
    expect([...l!]).toEqual([0.5, 32767 / 32768]);
    expect([...r!]).toEqual([-0.5, -1]);
  });
});

describe('peaks and mixing down', () => {
  it('finds the peak of every bucket across block borders', () => {
    const data = new Float32Array(8000);
    for (let b = 0; b < 50; b++) data[b * 160 + 77] = -(b + 1) / 50;
    const out = new Float32Array(50);
    for (let at = 0; at < 8000; at += 1234) {
      const part = data.subarray(at, at + 1234);
      addPeaks(out, { sampleRate: 8000, length: part.length, channels: [part] }, at / 8000);
    }
    for (let b = 0; b < 50; b++) expect(out[b]).toBeCloseTo((b + 1) / 50, 5);
  });

  it('packs peaks into bytes with little loss', () => {
    const peaks = [0, 0.01, 0.1, 0.5, 1];
    unpackPeaks(packPeaks(peaks)).forEach((v, i) => expect(v).toBeCloseTo(peaks[i]!, 2));
  });

  it('averages to mono at a lower rate', () => {
    const left = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 100));
    const mono = toMono({ sampleRate: 40000, length: 4000, channels: [left, left] }, 10000);
    expect(mono.length).toBe(1000);
    for (let i = 0; i < 1000; i += 97) expect(mono[i]).toBeCloseTo(Math.sin((i * 4 + 1.5) / 100), 3);
  });
});
