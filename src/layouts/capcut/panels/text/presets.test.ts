import { describe, expect, it } from 'vitest';

import { EFFECTS, effectParam } from '@/engine/effectRegistry';
import { createEffect, createTextStyle } from '@/engine/factories';

import { matchingPreset, PRESET_EFFECTS, presetEffects, presetStyle, TEXT_PRESETS } from './presets';

describe('text presets', () => {
  it('have distinct ids and names', () => {
    expect(new Set(TEXT_PRESETS.map((p) => p.id)).size).toBe(TEXT_PRESETS.length);
    expect(new Set(TEXT_PRESETS.map((p) => p.label)).size).toBe(TEXT_PRESETS.length);
  });

  it('start with the look of a new text', () => {
    expect(matchingPreset(createTextStyle(), [])).toBe('default');
  });

  it('are recognised again after being applied', () => {
    for (const preset of TEXT_PRESETS) {
      const text = { ...createTextStyle(), ...presetStyle(preset, 97) };
      const effects = presetEffects(preset, 97).map((e) => createEffect(e.type));
      expect(matchingPreset(text, effects), preset.id).toBe(preset.id);
    }
  });

  it('use only effects and parameters that exist, within their ranges', () => {
    for (const preset of TEXT_PRESETS) {
      for (const effect of presetEffects(preset, 120)) {
        expect(PRESET_EFFECTS).toContain(effect.type);
        for (const [key, value] of Object.entries(effect.params)) {
          const param = effectParam(effect.type, key);
          expect(param, `${preset.id} ${EFFECTS[effect.type].label} ${key}`).toBeDefined();
          if (param && param.kind !== 'color') {
            expect(value, `${preset.id} ${key}`).toBeGreaterThanOrEqual(param.min);
            expect(value, `${preset.id} ${key}`).toBeLessThanOrEqual(param.max);
          }
        }
      }
    }
  });

  it('scale with the font size', () => {
    const lemon = TEXT_PRESETS.find((p) => p.id === 'lemon')!;
    expect(presetStyle(lemon, 200).strokeWidth?.value).toBeCloseTo(2 * (presetStyle(lemon, 100).strokeWidth?.value ?? 0), 2);
  });
});
