import { describe, expect, it } from 'vitest';

import { chooseEncoder } from '../export/config';
import { readEncoderConfigs } from './encoderConfigs';

/** What a phone really sent: the flag arrives as a number, whatever the library's types say. */
const raw = (hardwareAccelerated: unknown) => (width: number, height: number, frameRate: number, bitRate: number) => [
  { encoderName: 'c2.mtk.avc.encoder', hardwareAccelerated, width, height, frameRate, bitRate },
];

describe('readEncoderConfigs', () => {
  it.each([[1, true], [0, false], [true, true], [false, false]])('reads the hardware flag %s', (sent, read) => {
    expect(readEncoderConfigs(raw(sent)(1080, 1920, 30, 12e6))[0]!.hardwareAccelerated).toBe(read);
  });

  it.each([1, 0])('lets an export start with the flag sent as %i', (flag) => {
    const phone = (w: number, h: number, f: number, b: number) => readEncoderConfigs(raw(flag)(w, h, f, b));
    const choice = chooseEncoder({ width: 1080, height: 1920 }, { resolution: 1080, fps: 30, quality: 'high' }, phone);
    expect(choice).toMatchObject({ encoderName: 'c2.mtk.avc.encoder', width: 1080, height: 1920, fps: 30 });
  });

  it('ignores answers that make no sense', () => {
    for (const bad of [null, undefined, 5, {}, [null], [{}], [{ encoderName: '', width: 1, height: 1, frameRate: 1, bitRate: 1 }]]) {
      expect(readEncoderConfigs(bad)).toEqual([]);
    }
  });
});
