import { describe, expect, it } from 'vitest';

import { EFFECT_LIST } from '@/engine/effectRegistry';
import { FILTER_ITEMS, LOOK_ITEMS } from '../../effects/catalog';
import type { Shot } from '../Pictures/scene';

import { BUILT_IN_PRESETS } from '../presets/stylePresets';
import { categoryShot, effectShot, itemShot, presetShot } from './samples';

const effectsIn = (shot: Shot) => JSON.stringify(shot.scene);

describe('effect pictures', () => {
  it.each(EFFECT_LIST.map((e) => e.type))('"%s" is shown by the effect itself', (type) => {
    const shot = effectShot(type);
    expect(effectsIn(shot)).toContain(`"type":"${type}"`);
    expect(effectShot(type)).toBe(shot);
  });

  it('has a picture for every category', () => {
    for (const category of new Set(EFFECT_LIST.map((e) => e.category))) expect(categoryShot(category).width).toBe(540);
  });

  it('shows a filter or a look with all that belongs to it', () => {
    for (const item of [...FILTER_ITEMS, ...LOOK_ITEMS]) {
      const picture = effectsIn(itemShot(item));
      for (const step of item.steps) expect(picture, item.id).toContain(`"type":"${step.type}"`);
    }
  });

  it('shows presets that change the picture, and none that only move it', () => {
    for (const preset of BUILT_IN_PRESETS) {
      expect(presetShot(preset) !== null, preset.name).toBe(preset.parts.includes('effects'));
    }
  });
});
