import { expect, it } from 'vitest';

import { applyEasing, EASING_PRESETS } from '@/engine/bezierMath';

import type { Family } from './families';
import { FAMILY_DEFAULT, FAMILY_PRESETS, familyLabel, familyOf, neighbourPreset, presetIndex } from './families';

const FAMILIES: Family[] = ['bezier', 'spring', 'steps'];

it('puts every preset in exactly one family, the common ones first', () => {
  const listed = [...FAMILY_PRESETS.bezier, ...FAMILY_PRESETS.spring].map((p) => p.id);
  expect(new Set(listed).size).toBe(listed.length);
  expect([...listed, 'steps'].sort()).toEqual(EASING_PRESETS.map((p) => p.id).sort());
  expect(FAMILY_PRESETS.bezier.slice(0, 4).map((p) => p.id)).toEqual(['linear', 'easeIn', 'easeOut', 'easeInOut']);
});

it('steps through a family and comes round, without leaving it', () => {
  for (const family of FAMILIES) {
    const list = FAMILY_PRESETS[family];
    let easing = FAMILY_DEFAULT[family];
    expect(presetIndex(easing)).toBeGreaterThanOrEqual(0);
    const seen = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      seen.add(presetIndex(easing));
      expect(neighbourPreset(neighbourPreset(easing, 1), -1)).toEqual(easing);
      easing = neighbourPreset(easing, 1);
      expect(familyOf(easing)).toBe(family);
    }
    expect(seen.size).toBe(list.length);
  }
});

it('enters the list from either end when the curve is not a preset', () => {
  const custom = { type: 'bezier' as const, p: [0.1, 0.9, 0.2, 0.4] as [number, number, number, number] };
  expect(neighbourPreset(custom, 1)).toEqual(FAMILY_PRESETS.bezier[0]?.easing);
  expect(neighbourPreset(custom, -1)).toEqual(FAMILY_PRESETS.bezier.at(-1)?.easing);
  expect(neighbourPreset({ type: 'steps', count: 7 }, 1)).toEqual({ type: 'steps', count: 4 });
});

it('names curves for the bar under the graph', () => {
  expect(familyLabel({ type: 'steps', count: 7 })).toBe('7 steps');
  expect(familyLabel({ type: 'linear' })).toBe('Linear');
  for (const p of FAMILY_PRESETS.steps) expect(applyEasing(p.easing, 1)).toBe(1);
});
