import glyphs from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
import { describe, expect, it } from 'vitest';
import { ANIMATION_GROUPS, ANIMATION_PRESETS, clipAnimationDelta, neutralDelta } from './animationPresets';
import type { ClipDelta } from './animationPresets';
import type { ClipAnimation, ClipAnimations } from './types';

const FRAME = { width: 1080, height: 1920 };
const clip = (duration: number, a: Partial<ClipAnimations>) => ({
  duration,
  animations: { in: null, out: null, combo: null, ...a },
});
const anim = (preset: string, duration = 1): ClipAnimation => ({ preset, duration });
const bySlot = (slot: 'in' | 'out' | 'combo') => ANIMATION_PRESETS.filter((p) => p.slot === slot);

/** These move in steps, on purpose. */
const STEPPED = ['typeIn', 'glitchIn', 'neonIn', 'pixelIn', 'typeOut', 'glitchOut', 'pixelOut', 'stopMotionLoop'];
const turned = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180) / 90;

/** Biggest visible difference between two states, in roughly comparable units. */
function distance(a: ClipDelta, b: ClipDelta): number {
  return Math.max(
    Math.abs(a.x - b.x) / 1080,
    Math.abs(a.y - b.y) / 1920,
    Math.abs(a.scaleX - b.scaleX),
    Math.abs(a.scaleY - b.scaleY),
    turned(a.rotation, b.rotation),
    turned(a.turnX, b.turnX),
    turned(a.turnY, b.turnY),
    Math.abs(a.skewX - b.skewX) / 45,
    Math.abs(a.opacity - b.opacity),
    Math.abs(a.blur - b.blur) / 60,
    Math.abs(a.wipe - b.wipe),
    Math.abs(a.smear - b.smear) / 200,
    Math.abs(a.split - b.split) / 60,
    Math.abs(a.wave - b.wave) / 60,
    Math.abs(a.pixels - b.pixels) / 60,
    Math.abs(a.glitch - b.glitch) / 100,
    Math.abs(a.glow - b.glow) / 100,
  );
}

describe('preset list', () => {
  it('has enough of each kind, unique ids and real icons', () => {
    expect(bySlot('in').length).toBeGreaterThanOrEqual(30);
    expect(bySlot('out').length).toBeGreaterThanOrEqual(30);
    expect(bySlot('combo').length).toBeGreaterThanOrEqual(24);
    expect(new Set(ANIMATION_PRESETS.map((p) => p.id)).size).toBe(ANIMATION_PRESETS.length);
    for (const g of ANIMATION_GROUPS) for (const slot of ['in', 'out', 'combo'] as const) {
      expect(bySlot(slot).some((p) => p.group === g.id) || slot === 'combo', `${g.id} ${slot}`).toBe(true);
    }
    for (const p of ANIMATION_PRESETS) expect(p.icon in glyphs, `${p.id}: ${p.icon}`).toBe(true);
  });
});

describe('clipAnimationDelta', () => {
  it('every entrance starts changed, moves without jumps and ends exactly neutral', () => {
    for (const p of bySlot('in')) {
      const c = clip(4, { in: anim(p.id) });
      expect(distance(clipAnimationDelta(c, 0, FRAME), neutralDelta()), p.id).toBeGreaterThan(0.05);
      expect(clipAnimationDelta(c, 1, FRAME), p.id).toEqual(neutralDelta());
      expect(clipAnimationDelta(c, 2, FRAME), p.id).toEqual(neutralDelta());
      if (STEPPED.includes(p.id)) continue;
      let last = clipAnimationDelta(c, 0, FRAME);
      for (let i = 1; i <= 500; i++) {
        const now = clipAnimationDelta(c, i / 500, FRAME);
        expect(distance(now, last), `${p.id} at ${i / 500}`).toBeLessThan(0.12);
        last = now;
      }
    }
  });

  it('every exit starts exactly neutral and ends changed', () => {
    for (const p of bySlot('out')) {
      const c = clip(4, { out: anim(p.id) });
      expect(clipAnimationDelta(c, 3, FRAME), p.id).toEqual(neutralDelta());
      expect(distance(clipAnimationDelta(c, 3.001, FRAME), neutralDelta()), p.id).toBeLessThan(STEPPED.includes(p.id) ? 0.12 : 0.05);
      expect(distance(clipAnimationDelta(c, 4, FRAME), neutralDelta()), p.id).toBeGreaterThan(0.05);
    }
  });

  it('an entrance begins and an exit ends out of sight (or as a mere jolt)', () => {
    const hidden = (d: ClipDelta) =>
      d.opacity < 0.01 || d.wipe < 0.01 || Math.abs(d.x) >= 1079 || Math.abs(d.y) >= 1919 || Math.abs(d.scaleX) < 0.01;
    for (const p of bySlot('in')) expect(hidden(clipAnimationDelta(clip(4, { in: anim(p.id) }), 0, FRAME)), p.id).toBe(true);
    for (const p of bySlot('out')) expect(hidden(clipAnimationDelta(clip(4, { out: anim(p.id) }), 4, FRAME)), p.id).toBe(true);
  });

  it('every loop does something, starts neutral and closes without a jump', () => {
    for (const p of bySlot('combo')) {
      const c = clip(10, { combo: anim(p.id, 2) });
      expect(distance(clipAnimationDelta(c, 0.0001, FRAME), neutralDelta()), p.id).toBeLessThan(0.01);
      if (!STEPPED.includes(p.id)) {
        expect(distance(clipAnimationDelta(c, 1.9999, FRAME), clipAnimationDelta(c, 2.0001, FRAME)), p.id).toBeLessThan(0.01);
      }
      let most = 0;
      for (let i = 0; i < 100; i++) most = Math.max(most, distance(clipAnimationDelta(c, i / 50, FRAME), neutralDelta()));
      expect(most, p.id).toBeGreaterThan(0.005);
    }
  });

  it('squeezes in and out together when they are longer than the clip', () => {
    const c = clip(1, { in: anim('fadeIn', 3), out: anim('fadeOut', 1) });
    // Each is cut to the clip (1 + 1) and then both are halved.
    expect(clipAnimationDelta(c, 0.25).opacity).toBeCloseTo(0.5, 9);
    expect(clipAnimationDelta(c, 0.5).opacity).toBe(1);
    expect(clipAnimationDelta(c, 0.75).opacity).toBeCloseTo(0.5, 9);
  });

  it('gives fractions of the frame without a frame size, px with one', () => {
    const c = clip(4, { in: anim('slideRightIn') });
    expect(clipAnimationDelta(c, 0).x).toBeCloseTo(-1, 9);
    expect(clipAnimationDelta(c, 0, FRAME).x).toBeCloseTo(-1080, 9);
  });

  it('can skip the sides that a transition covers, and ignores unknown presets', () => {
    const c = clip(4, { in: anim('fadeIn'), out: anim('fadeOut') });
    expect(clipAnimationDelta(c, -0.2, FRAME).opacity).toBe(0);
    expect(clipAnimationDelta(c, -0.2, FRAME, true, false).opacity).toBe(1);
    expect(clipAnimationDelta(c, 4.2, FRAME, false, true).opacity).toBe(1);
    const odd = clip(4, { in: anim('nope'), out: anim('nope'), combo: anim('nope') });
    expect(clipAnimationDelta(odd, 0.1, FRAME)).toEqual(neutralDelta());
    expect(clipAnimationDelta(clip(0, { in: anim('fadeIn') }), 0, FRAME)).toEqual(neutralDelta());
  });

  it('gives the same picture for the same time, in every order', () => {
    for (const p of ANIMATION_PRESETS) {
      const c = clip(4, { [p.slot]: anim(p.id) });
      const times = Array.from({ length: 41 }, (_, i) => i / 10);
      const there = times.map((t) => clipAnimationDelta(c, t, FRAME));
      const back = [...times].reverse().map((t) => clipAnimationDelta(c, t, FRAME)).reverse();
      expect(back, p.id).toEqual(there);
      for (const d of there) for (const v of Object.values(d)) expect(Number.isFinite(v), p.id).toBe(true);
    }
  });
});
