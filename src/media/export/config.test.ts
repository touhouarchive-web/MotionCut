import { describe, expect, it } from 'vitest';
import type { ExportSettings } from '../types';
import { chooseEncoder, estimateBytes, outputSize, RESOLUTIONS, videoBitRate, type EncoderConfig } from './config';

const portrait = { width: 1080, height: 1920 };
const landscape = { width: 1920, height: 1080 };
const settings = (over: Partial<ExportSettings> = {}): ExportSettings => ({ resolution: 1080, fps: 30, quality: 'medium', ...over });

describe('outputSize', () => {
  it('uses the resolution for the short side and keeps the aspect ratio', () => {
    expect(outputSize(portrait, 1080)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize(landscape, 2160)).toEqual({ width: 3840, height: 2160 });
    expect(outputSize(portrait, 480)).toEqual({ width: 480, height: 854 });
    expect(outputSize({ width: 1080, height: 1080 }, 720)).toEqual({ width: 720, height: 720 });
    expect(outputSize({ width: 2520, height: 1080 }, 720)).toEqual({ width: 1680, height: 720 });
  });

  it('always gives aligned sizes close to the aspect ratio', () => {
    for (const [w, h] of [[9, 16], [16, 9], [4, 5], [4, 3], [3, 4], [21, 9], [1000, 777], [333, 1001]] as const) {
      for (const r of RESOLUTIONS) {
        for (const align of [2, 16]) {
          const s = outputSize({ width: w, height: h }, r, align);
          expect(s.width % align).toBe(0);
          expect(s.height % align).toBe(0);
          expect(Math.abs(s.width / s.height / (w / h) - 1)).toBeLessThan(align === 2 ? 0.005 : 0.04);
        }
      }
    }
  });
});

describe('videoBitRate', () => {
  it('grows with size, frame rate and quality', () => {
    const at = (r: number, fps: number, q: ExportSettings['quality']) => {
      const s = outputSize(landscape, r);
      return videoBitRate(s.width, s.height, fps, q);
    };
    for (let i = 1; i < RESOLUTIONS.length; i++) {
      expect(at(RESOLUTIONS[i]!, 30, 'medium')).toBeGreaterThan(at(RESOLUTIONS[i - 1]!, 30, 'medium'));
    }
    expect(at(1080, 60, 'medium')).toBeGreaterThan(at(1080, 30, 'medium') * 1.3);
    expect(at(1080, 60, 'medium')).toBeLessThan(at(1080, 30, 'medium') * 2);
    expect(at(1080, 30, 'low')).toBeLessThan(at(1080, 30, 'medium'));
    expect(at(1080, 30, 'high')).toBeGreaterThan(at(1080, 30, 'medium'));
    expect(at(1080, 30, 'medium') / 1e6).toBeCloseTo(12, 0);
  });

  it('does not depend on orientation, and square needs less', () => {
    expect(videoBitRate(1080, 1920, 30, 'high')).toBe(videoBitRate(1920, 1080, 30, 'high'));
    expect(videoBitRate(1080, 1080, 30, 'high')).toBeLessThan(videoBitRate(1920, 1080, 30, 'high'));
  });

  it('gives a sensible file size', () => {
    const mb = estimateBytes(portrait, settings(), 60) / 1e6;
    expect(mb).toBeGreaterThan(60);
    expect(mb).toBeLessThan(120);
  });
});

/** An encoder with limits, answering the way the library does: adjusted, not refused. */
function phone(opts: { maxShort: number; maxFps: (short: number) => number; align?: number; hardware?: boolean; name?: string }) {
  return (width: number, height: number, fps: number, bitRate: number): EncoderConfig[] => {
    const short = Math.min(width, height);
    const align = opts.align ?? 2;
    if (width % align || height % align) return [];
    const k = Math.min(1, opts.maxShort / short);
    return [
      {
        encoderName: opts.name ?? 'c2.mtk.avc.encoder',
        hardwareAccelerated: opts.hardware ?? true,
        width: Math.round(width * k),
        height: Math.round(height * k),
        frameRate: Math.min(fps, opts.maxFps(Math.min(short, opts.maxShort))),
        bitRate,
      },
    ];
  };
}

describe('chooseEncoder', () => {
  const midRange = phone({ maxShort: 2160, maxFps: (s) => (s > 1440 ? 30 : 60) });

  it('takes what was asked for when it works', () => {
    expect(chooseEncoder(portrait, settings({ fps: 60 }), midRange)).toMatchObject({ width: 1080, height: 1920, fps: 60, message: null });
  });

  it('lowers the frame rate before the size, and says so', () => {
    const choice = chooseEncoder(landscape, settings({ resolution: 2160, fps: 60 }), midRange)!;
    expect(choice).toMatchObject({ width: 3840, height: 2160, fps: 30 });
    expect(choice.message).toBe("This phone can't export 4K at 60 fps, so 4K at 30 fps is used.");
  });

  it('falls back to a smaller size', () => {
    const weak = phone({ maxShort: 1080, maxFps: () => 30 });
    expect(chooseEncoder(portrait, settings({ resolution: 2160 }), weak)).toMatchObject({ width: 1080, height: 1920, fps: 30 });
  });

  it('uses multiples of 16 when the encoder insists', () => {
    const picky = phone({ maxShort: 1080, maxFps: () => 60, align: 16 });
    expect(chooseEncoder(portrait, settings(), picky)).toMatchObject({ width: 1072, height: 1920, message: null });
  });

  it('prefers hardware at a lower size over software at full size', () => {
    const hw = phone({ maxShort: 720, maxFps: () => 30 });
    const sw = phone({ maxShort: 2160, maxFps: () => 60, hardware: false, name: 'c2.android.avc.encoder' });
    const both = (w: number, h: number, f: number, b: number) => [...sw(w, h, f, b), ...hw(w, h, f, b)];
    expect(chooseEncoder(portrait, settings(), both)).toMatchObject({ encoderName: 'c2.mtk.avc.encoder', height: 1280 });
    expect(chooseEncoder(portrait, settings(), sw)).toMatchObject({ encoderName: 'c2.android.avc.encoder', height: 1920 });
  });

  it('returns null without any encoder and never asks the same twice', () => {
    const asked: string[] = [];
    const none = (w: number, h: number, f: number) => {
      asked.push(`${w}x${h}@${f}`);
      return [];
    };
    expect(chooseEncoder(portrait, settings({ resolution: 2160, fps: 60 }), none)).toBeNull();
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('takes an offer that breaks our rules rather than refuse, but only in the right shape', () => {
    const odd = (width: number, height: number, _fps: number, bitRate: number): EncoderConfig[] => [
      { encoderName: 'c2.mtk.avc.encoder', hardwareAccelerated: true, width: 1088, height: 1920, frameRate: 25, bitRate },
      { encoderName: 'c2.mtk.avc.encoder', hardwareAccelerated: true, width: height, height: width, frameRate: 60, bitRate },
    ];
    expect(chooseEncoder(portrait, settings({ fps: 30 }), odd)).toMatchObject({ width: 1088, height: 1920, fps: 25 });
  });
});
