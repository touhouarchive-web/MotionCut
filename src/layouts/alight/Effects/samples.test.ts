import { describe, expect, it } from 'vitest';

import { EFFECT_LIST } from '@/engine/effectRegistry';
import type { Shot } from '../Pictures/scene';

import { BUILT_IN_PRESETS } from '../presets/stylePresets';
import { categoryShot, EFFECT_CHOICES, effectShot, presetShot } from './samples';

const effectsIn = (shot: Shot) => JSON.stringify(shot.scene);

describe('effect pictures', () => {
  it.each(EFFECT_LIST.map((e) => e.type))('"%s" is shown by the effect itself', (type) => {
    const shot = effectShot(type);
    expect(effectsIn(shot)).toContain(`"type":"${type}"`);
    expect(effectShot(type)).toBe(shot);
  });

  it('has a picture for every category and a tile for every effect', () => {
    for (const category of new Set(EFFECT_LIST.map((e) => e.category))) expect(categoryShot(category).width).toBe(540);
    expect(new Set(EFFECT_CHOICES.map((c) => c.type))).toEqual(new Set(EFFECT_LIST.map((e) => e.type)));
    expect(new Set(EFFECT_CHOICES.map((c) => c.id)).size).toBe(EFFECT_CHOICES.length);
  });

  it('shows presets that change the picture, and none that only move it', () => {
    for (const preset of BUILT_IN_PRESETS) {
      expect(presetShot(preset) !== null, preset.name).toBe(preset.parts.includes('effects'));
    }
  });
});
