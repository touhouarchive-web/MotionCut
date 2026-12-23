import { describe, expect, it } from 'vitest';

import type { LayerType } from '@/engine/types';

import { DOCK, hasSection, SECTION_IDS, SECTIONS, sectionsOf } from './sections';

const TYPES: LayerType[] = ['video', 'image', 'audio', 'text', 'shape', 'adjustment', 'null', 'camera', 'group'];

/** The component map imports React Native, which vitest can't run, so its source is read instead. */
type RawGlob = { glob: (patterns: string[], options: object) => Record<string, string> };
const files = (import.meta as unknown as RawGlob).glob(['./sectionComponents.tsx', '../sections/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const source = files['./sectionComponents.tsx']!;
const imports = new Map<string, string>();
for (const [, names, from] of source.matchAll(/import \{ ([^}]+) \} from '(\.\.\/sections\/[^']+)'/g)) {
  for (const name of names!.split(',')) imports.set(name.trim(), from!);
}
const mapped = new Map([...source.matchAll(/^ {2}(\w+): (\w+),$/gm)].map((m) => [m[1]!, m[2]!]));

describe('the dock table', () => {
  it('gives every layer type a dock whose rows fit', () => {
    expect(Object.keys(DOCK).sort()).toEqual([...TYPES].sort());
    for (const type of TYPES) {
      const pages = DOCK[type];
      expect(pages.length, type).toBeGreaterThan(0);
      for (const page of pages) {
        expect(page.length, type).toBeLessThanOrEqual(2);
        for (const row of page) {
          expect(row.length, type).toBeGreaterThan(0);
          expect(row.length, type).toBeLessThanOrEqual(4);
        }
      }
      // The first page always has the familiar three over four.
      expect(pages[0]!.map((row) => row.length), type).toEqual([3, 4]);
      expect(new Set(sectionsOf(type)).size, `${type} has no section twice`).toBe(sectionsOf(type).length);
    }
  });

  it('describes every section it uses, and uses every section it describes', () => {
    const used = new Set(TYPES.flatMap(sectionsOf));
    expect([...used].sort()).toEqual([...SECTION_IDS].sort());
    for (const id of SECTION_IDS) {
      expect(SECTIONS[id].id).toBe(id);
      expect(SECTIONS[id].title.length).toBeLessThanOrEqual(18);
    }
  });

  it('says why a dimmed button is dimmed', () => {
    for (const slot of TYPES.flatMap((type) => DOCK[type].flat(2))) {
      if (slot.kind === 'off') expect(slot.reason.length).toBeGreaterThan(10);
    }
  });

  it.each(SECTION_IDS)('has a component for "%s"', (id) => {
    const component = mapped.get(id);
    expect(component, `no component mapped for ${id}`).toBeDefined();
    const from = imports.get(component!);
    expect(from, `${component} isn't imported`).toBeDefined();
    expect(files[`${from}.tsx`], `${from}.tsx is missing`).toBeDefined();
    expect(files[`${from}.tsx`]).toMatch(new RegExp(`export (function|const) ${component}\\b`));
  });

  it('offers a section only where it makes sense', () => {
    const has = (type: LayerType, id: (typeof SECTION_IDS)[number]) => hasSection({ type }, id);
    expect(has('audio', 'transform')).toBe(false);
    expect(has('audio', 'sound') && has('audio', 'beats') && has('audio', 'speed')).toBe(true);
    expect(has('image', 'speed')).toBe(false);
    expect(has('null', 'blending')).toBe(false);
    expect(has('shape', 'editShape') && has('text', 'editText') && has('camera', 'camera')).toBe(true);
    for (const type of TYPES) expect(has(type, 'layer'), type).toBe(true);
    for (const type of TYPES) if (type !== 'audio') expect(has(type, 'parent') && has(type, 'transform'), type).toBe(true);
  });
});
