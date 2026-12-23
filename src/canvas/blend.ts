import type { BlendMode as SkBlendMode } from '@shopify/react-native-skia';
import type { BlendMode } from '@/engine/types';

/** Layer blend mode → SkBlendMode. 'add' is Skia's Plus. */
const SK_BLEND: Record<BlendMode, number> = {
  normal: 3,
  multiply: 24,
  screen: 14,
  overlay: 15,
  add: 12,
  difference: 22,
  darken: 16,
  lighten: 17,
  colorDodge: 18,
  colorBurn: 19,
  hardLight: 20,
  softLight: 21,
  exclusion: 23,
  hue: 25,
  saturation: 26,
  color: 27,
  luminosity: 28,
};

export function skBlendMode(mode: BlendMode): SkBlendMode {
  'worklet';
  return (SK_BLEND[mode] ?? 3) as SkBlendMode;
}
