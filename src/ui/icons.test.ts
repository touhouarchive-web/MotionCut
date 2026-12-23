import { expect, it } from 'vitest';

import glyphs from '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
import lucide from './lucideGlyphs.json';

// Vite's own file reading, because the project has no Node typings.
type ViteMeta = ImportMeta & {
  glob: (pattern: string[], options: { query: string; import: string; eager: true }) => Record<string, string>;
};
const files = (import.meta as ViteMeta).glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Names in icon="a", icon: 'a', <Icon name="a", and both branches of icon={x ? 'a' : 'b'}. */
function iconNames(code: string): string[] {
  const found: string[] = [];
  for (const m of code.matchAll(/\bicon(?:=|:\s*)["']([^"']+)["']/g)) found.push(m[1]!);
  for (const m of code.matchAll(/<Icon\b[^>]*?\bname=["']([^"']+)["']/g)) found.push(m[1]!);
  for (const m of code.matchAll(/(?:\bicon|<Icon\b[^>]*?\bname)=\{([^{}]*)\}/g)) {
    const branches = m[1]!.replace(/[!=]==?\s*["'][^"']*["']/g, '');
    for (const s of branches.matchAll(/[?:]\s*["']([^"']+)["']/g)) found.push(s[1]!);
  }
  return found;
}

it('reads the ways icons are written in this project', () => {
  expect(iconNames(`<Icon size={3} name="a" /> <IconButton icon={on === 'x' ? 'b' : 'c'} /> { icon: 'd' }`)).toEqual([
    'd', 'a', 'b', 'c',
  ]);
});

it('uses only icons that exist', () => {
  const missing: string[] = [];
  let checked = 0;
  for (const [file, code] of Object.entries(files)) {
    for (const name of iconNames(code)) {
      checked++;
      const known = name.startsWith('lucide:') ? name.slice(7) in lucide : name in glyphs;
      if (!known) missing.push(`${file}: ${name}`);
    }
  }
  expect(checked).toBeGreaterThan(30);
  expect(missing).toEqual([]);
});
