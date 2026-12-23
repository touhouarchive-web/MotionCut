import createIconSet from '@expo/vector-icons/createIconSet';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import glyphs from './lucideGlyphs.json';

/** Lucide (ISC licence, see assets/icons): thin outline icons, named 'lucide:scissors'. */
export const LucideIcons = createIconSet(glyphs, 'lucide', require('../../assets/icons/lucide.ttf'));

/**
 * For the app shell: `useFonts(iconFont)` (expo-font) before hiding the splash
 * screen, so icons never flash in as empty boxes.
 */
export const iconFont: Record<string, number | string> = { ...MaterialCommunityIcons.font, ...LucideIcons.font };

export type LucideName = keyof typeof glyphs;
export type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

const LUCIDE = 'lucide:';

export function isIconName(name: string): name is IconName {
  return Object.prototype.hasOwnProperty.call(MaterialCommunityIcons.glyphMap, name);
}

/** The Lucide glyph behind 'lucide:name', or null for any other name. */
export function lucideName(name: string): LucideName | null {
  if (!name.startsWith(LUCIDE)) return null;
  const glyph = name.slice(LUCIDE.length);
  return Object.prototype.hasOwnProperty.call(glyphs, glyph) ? (glyph as LucideName) : null;
}
