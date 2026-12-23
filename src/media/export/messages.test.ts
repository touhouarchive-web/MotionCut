import { describe, expect, it } from 'vitest';
import { clipFailure, clockText, isAudioFailure, readableError } from './messages';

describe('readableError', () => {
  it('keeps messages that were written for people', () => {
    const e = new Error('There is nothing to export yet.');
    expect(readableError(e)).toBe(e);
    expect(readableError(clipFailure('Beach', 65.4, 'x')).message).toContain('“Beach” could not be read at 1:05.');
  });

  it('explains technical ones and keeps the detail', () => {
    const cases: [string, RegExp][] = [
      ['java.io.IOException: write failed: ENOSPC (No space left on device)', /free storage/],
      ['java.lang.RuntimeException: Could not encode composition audio', /sound/],
      ['java.lang.RuntimeException: eglSwapBuffer failed', /encoder/],
      ['android.media.MediaCodec$CodecException: Error 0xfffffff4', /could not be read/],
      ['undefined is not a function', /Something went wrong/],
    ];
    for (const [raw, expected] of cases) {
      const { message } = readableError(new Error(raw));
      expect(message).toMatch(expected);
      expect(message).toContain(raw.slice(0, 40));
    }
  });

  it('recognises sound problems', () => {
    expect(isAudioFailure(new Error('java.lang.RuntimeException: Audio decoder stalled'))).toBe(true);
    expect(isAudioFailure(new Error('Video decoder stalled'))).toBe(false);
  });

  it('formats times', () => {
    expect([0, 4.9, 65, 600].map(clockText)).toEqual(['0:00', '0:04', '1:05', '10:00']);
  });
});
