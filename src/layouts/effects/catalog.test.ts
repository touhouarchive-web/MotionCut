import { describe, expect, it } from 'vitest';

import { EFFECT_CATEGORIES, EFFECT_LIST, FILTER_PRESETS } from '@/engine/effectRegistry';
import { LOOKS } from '@/engine/effects/looks';

import { categoriesOf, EFFECT_ITEMS, FILTER_GROUPS, FILTER_ITEMS, LOOK_ITEMS, MENU_ITEMS, menuItem, menuItems, searchMenu } from './catalog';
import { fingerprint } from './pictures/fingerprint';
import { inRows, rowAt, rowTops } from './rows';
import { SYNONYMS } from './synonyms';

const find = (text: string) => searchMenu(MENU_ITEMS, text).map((i) => i.id);

describe('catalog', () => {
  it('has a tile for everything, once', () => {
    expect(new Set(MENU_ITEMS.map((i) => i.id)).size).toBe(MENU_ITEMS.length);
    expect(EFFECT_ITEMS).toHaveLength(EFFECT_LIST.length - 1);
    expect(LOOK_ITEMS).toHaveLength(LOOKS.length);
    expect(FILTER_ITEMS).toHaveLength(FILTER_PRESETS.length - 1);
    for (const { group, id } of FILTER_ITEMS) expect(FILTER_GROUPS.some((g) => g.id === group), id).toBe(true);
    for (const { group, id } of EFFECT_ITEMS) expect(EFFECT_CATEGORIES.some((c) => c.id === group), id).toBe(true);
  });

  it('knows other words only for what exists', () => {
    expect(Object.keys(SYNONYMS).filter((id) => !menuItem(id))).toEqual([]);
  });

  it('ignores saved ids it does not know', () => {
    expect(menuItems(['glow', 'fromTheFuture', 'filter:noir']).map((i) => i.id)).toEqual(['glow', 'filter:noir']);
  });

  it('lists the categories that have something in them', () => {
    expect(categoriesOf(EFFECT_ITEMS.filter((i) => i.group === 'edge' || i.group === 'color')).map((c) => c.id)).toEqual(['color', 'edge']);
  });
});

describe('search', () => {
  it('puts names first, then other words, then categories and settings', () => {
    expect(find('glow')[0]).toBe('glow');
    expect(find('GLO')[0]).toBe('glow');
    expect(find('noir')[0]).toBe('filter:noir');
    expect(find('speed streak')).toContain('directionalBlur');
    const wavelength = find('wavelength');
    expect(wavelength).toContain('wave');
  });

  it('takes American spelling and accents', () => {
    expect(find('color adjust')[0]).toBe('colorAdjust');
    expect(find('gláss')).toEqual(find('glass'));
  });

  it('needs every word to match, and something to be typed', () => {
    expect(find('glow xyzzy')).toEqual([]);
    expect(find('  ')).toEqual([]);
  });
});

describe('rows', () => {
  it('finds the row at a height', () => {
    const tops = rowTops([30, 100, 100, 50], 10);
    expect(tops).toEqual([10, 40, 140, 240, 290]);
    expect([-5, 0, 10, 39, 40, 139, 140, 289, 290, 9999].map((y) => rowAt(tops, y))).toEqual([0, 0, 0, 0, 1, 1, 2, 3, 3, 3]);
    expect(rowAt([0], 50)).toBe(0);
  });
  it('cuts a list into rows', () => {
    expect(inRows([1, 2, 3, 4, 5], 4)).toEqual([[1, 2, 3, 4], [5]]);
    expect(inRows([], 4)).toEqual([]);
  });
});

describe('fingerprint', () => {
  const worklet = (code: number, uses: object) => Object.assign(() => undefined, { __workletHash: code, __closure: uses });
  it('follows worklets into what they use', () => {
    const drawing = (shader: string, inner: number) => worklet(1, { SHADERS: { a: shader }, inner: worklet(inner, {}) });
    const now = fingerprint([drawing('x', 7)]);
    expect(fingerprint([drawing('x', 7)])).toBe(now);
    expect(fingerprint([drawing('y', 7)])).not.toBe(now);
    expect(fingerprint([drawing('x', 8)])).not.toBe(now);
  });
  it('leaves out ids and what it is told to skip, and survives loops', () => {
    const layer = (id: string) => ({ id, effects: { [id]: 3 } });
    expect(fingerprint([layer('fx_mb1c2d3e4f5g6')])).toBe(fingerprint([layer('fx_mb9z8y7x6w5v4')]));
    const native = { a: 1 };
    expect(fingerprint([{ native }], [native])).toBe(fingerprint([{ native: native }], [native]));
    const loop: { self?: object } = {};
    loop.self = loop;
    expect(fingerprint([loop])).toMatch(/^[0-9a-z]+$/);
  });
});
