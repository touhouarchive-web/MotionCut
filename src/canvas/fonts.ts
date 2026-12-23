/**
 * The bundled fonts. All are open source (OFL or Apache); the licence texts are
 * in assets/fonts/licenses. See assets/fonts/README.md for what was changed.
 */
import { loadData, Skia } from '@shopify/react-native-skia';
import type { SkTypeface, SkTypefaceFontProvider } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * What the compositor needs to draw text. `provider` is a native object without
 * thread ties, so a FontMap can be captured by a worklet, put in a shared value
 * or sent to the export runtime as it is.
 */
export type FontMap = {
  provider: SkTypefaceFontProvider;
  /** Tells font sets apart in the layout cache. Leave it out for an empty provider (system fonts only). */
  id?: string;
};

/** `id` is `TextStyle.fontFamily`. */
export const FONT_FAMILIES: { id: string; label: string }[] = [
  { id: 'Inter', label: 'Inter' },
  { id: 'Montserrat', label: 'Montserrat' },
  { id: 'Fredoka', label: 'Fredoka' },
  { id: 'Anton', label: 'Anton' },
  { id: 'Bebas Neue', label: 'Bebas Neue' },
  { id: 'Playfair Display', label: 'Playfair' },
  { id: 'Pacifico', label: 'Pacifico' },
  { id: 'Caveat', label: 'Caveat' },
  { id: 'Permanent Marker', label: 'Marker' },
  { id: 'Bangers', label: 'Bangers' },
  { id: 'JetBrains Mono', label: 'Mono' },
  { id: 'Press Start 2P', label: 'Pixel' },
];

/**
 * Files per family. Skia picks the closest weight and makes a bold or slanted
 * version itself where a family has no file for it.
 */
const FONT_FILES: Record<string, number[]> = {
  Inter: [require('../../assets/fonts/Inter-Regular.ttf'), require('../../assets/fonts/Inter-Bold.ttf')],
  Montserrat: [require('../../assets/fonts/Montserrat-Medium.ttf'), require('../../assets/fonts/Montserrat-ExtraBold.ttf')],
  Fredoka: [require('../../assets/fonts/Fredoka-Medium.ttf'), require('../../assets/fonts/Fredoka-Bold.ttf')],
  Anton: [require('../../assets/fonts/Anton-Regular.ttf')],
  'Bebas Neue': [require('../../assets/fonts/BebasNeue-Regular.ttf')],
  'Playfair Display': [
    require('../../assets/fonts/PlayfairDisplay-Regular.ttf'),
    require('../../assets/fonts/PlayfairDisplay-Bold.ttf'),
  ],
  Pacifico: [require('../../assets/fonts/Pacifico-Regular.ttf')],
  Caveat: [require('../../assets/fonts/Caveat-Regular.ttf'), require('../../assets/fonts/Caveat-Bold.ttf')],
  'Permanent Marker': [require('../../assets/fonts/PermanentMarker-Regular.ttf')],
  Bangers: [require('../../assets/fonts/Bangers-Regular.ttf')],
  'JetBrains Mono': [
    require('../../assets/fonts/JetBrainsMono-Regular.ttf'),
    require('../../assets/fonts/JetBrainsMono-Bold.ttf'),
  ],
  'Press Start 2P': [require('../../assets/fonts/PressStart2P-Regular.ttf')],
};

function loadTypeface(file: number): Promise<SkTypeface | null> {
  // Skia's own asset lookup builds file names that a web export doesn't have.
  const source = Platform.OS === 'web' ? Asset.fromModule(file).uri : file;
  return loadData(source, (data) => Skia.Typeface.MakeFreeTypeFaceFromData(data));
}

let loading: Promise<FontMap> | null = null;

async function load(): Promise<FontMap> {
  const provider = Skia.TypefaceFontProvider.Make();
  const jobs: Promise<void>[] = [];
  for (const family of Object.keys(FONT_FILES)) {
    for (const file of FONT_FILES[family] ?? []) {
      jobs.push(
        loadTypeface(file).then((typeface) => {
          if (!typeface) throw new Error(`The font ${family} could not be read`);
          provider.registerFont(typeface, family);
        }),
      );
    }
  }
  await Promise.all(jobs);
  return { provider, id: 'bundled' };
}

/** Loads the fonts once; later calls share the result. A failed load can be tried again. */
export function loadFontMap(): Promise<FontMap> {
  if (!loading) {
    loading = load();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** The fonts, or null while they load. */
export function useFontMap(): FontMap | null {
  const [fonts, setFonts] = useState<FontMap | null>(null);
  useEffect(() => {
    let active = true;
    loadFontMap().then(
      (map) => {
        if (active) setFonts(map);
      },
      (error: unknown) => console.warn('Fonts could not be loaded', error),
    );
    return () => {
      active = false;
    };
  }, []);
  return fonts;
}

export { measureText } from './text';
export type { ResolvedTextStyle } from './text';
