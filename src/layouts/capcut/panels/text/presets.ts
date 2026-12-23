import type { EffectType, TextStyle } from '@/engine/types';

/** Text looks made for this app from its own fonts. Lengths are fractions of the font size. */
export type TextPreset = {
  id: string;
  label: string;
  group: 'basic' | 'bold' | 'glow' | 'label' | 'script';
  fontFamily: string;
  bold?: boolean;
  italic?: boolean;
  color: string;
  stroke?: { color: string; width: number };
  letterSpacing?: number;
  background?: { color: string; radius: number; padding: number };
  effects?: { type: EffectType; params: Record<string, number | string>; /** Params that are lengths. */ em: string[] }[];
};

const glow = (color: string, radius = 0.3, intensity = 160) => ({
  type: 'glow' as const, params: { color, radius, intensity, threshold: 0 }, em: ['radius'],
});
const shadow = (color: string, distance: number, blur: number, opacity = 100, angle = 45) => ({
  type: 'dropShadow' as const, params: { color, distance, blur, opacity, angle }, em: ['distance', 'blur'],
});

export const TEXT_PRESETS: TextPreset[] = [
  { id: 'default', label: 'Default', group: 'basic', fontFamily: 'Inter', color: '#FFFFFF' },
  { id: 'outline', label: 'Outline', group: 'basic', fontFamily: 'Montserrat', bold: true, color: '#FFFFFF', stroke: { color: '#000000', width: 0.05 } },
  { id: 'tall', label: 'Tall', group: 'basic', fontFamily: 'Bebas Neue', color: '#FFFFFF', letterSpacing: 0.02 },
  { id: 'inverse', label: 'Inverse', group: 'basic', fontFamily: 'Montserrat', bold: true, color: '#111111', stroke: { color: '#FFFFFF', width: 0.06 } },
  { id: 'poster', label: 'Poster', group: 'bold', fontFamily: 'Anton', color: '#FFFFFF', effects: [shadow('#000000', 0.06, 0.02)] },
  { id: 'lemon', label: 'Lemon', group: 'bold', fontFamily: 'Montserrat', bold: true, color: '#FFE14D', stroke: { color: '#1B1B1B', width: 0.07 } },
  { id: 'comic', label: 'Comic', group: 'bold', fontFamily: 'Bangers', color: '#FFD23F', stroke: { color: '#D7263D', width: 0.06 }, effects: [shadow('#2B0A0F', 0.07, 0)] },
  { id: 'plate', label: 'Plate', group: 'label', fontFamily: 'Playfair Display', bold: true, color: '#FFFFFF', background: { color: '#000000', radius: 0, padding: 0.16 } },
  { id: 'chapter', label: 'Chapter', group: 'label', fontFamily: 'Inter', color: '#FFFFFF', letterSpacing: 0.06, background: { color: '#2F6BFF', radius: 0.04, padding: 0.24 } },
  { id: 'soft', label: 'Soft glow', group: 'glow', fontFamily: 'Bebas Neue', color: '#FFFFFF', effects: [glow('#FFFFFF', 0.28)] },
  { id: 'neonPink', label: 'Neon pink', group: 'glow', fontFamily: 'Pacifico', color: '#FFE3F1', effects: [glow('#FF2E93', 0.34, 220)] },
  { id: 'neonBlue', label: 'Neon blue', group: 'glow', fontFamily: 'Montserrat', bold: true, color: '#DDF9FF', effects: [glow('#00B8FF', 0.34, 220)] },
  { id: 'arcade', label: 'Arcade', group: 'bold', fontFamily: 'Press Start 2P', color: '#7CFF6B', stroke: { color: '#0B3D1E', width: 0.05 } },
  { id: 'bubble', label: 'Bubble', group: 'bold', fontFamily: 'Fredoka', bold: true, color: '#FF7AB6', stroke: { color: '#FFFFFF', width: 0.09 } },
  { id: 'ice', label: 'Ice', group: 'bold', fontFamily: 'Fredoka', bold: true, color: '#4CC9F0', stroke: { color: '#0B2A4A', width: 0.07 }, effects: [glow('#4CC9F0', 0.2, 90)] },
  { id: 'note', label: 'Note', group: 'script', fontFamily: 'Caveat', bold: true, color: '#1D1D1F', background: { color: '#FFE98A', radius: 0.04, padding: 0.2 } },
  { id: 'marker', label: 'Marker', group: 'script', fontFamily: 'Permanent Marker', color: '#FF5A3D' },
  { id: 'signature', label: 'Signature', group: 'script', fontFamily: 'Pacifico', color: '#FFFFFF', effects: [shadow('#000000', 0.04, 0.08, 70)] },
  { id: 'elegant', label: 'Elegant', group: 'basic', fontFamily: 'Playfair Display', italic: true, color: '#F4E9DA' },
  { id: 'terminal', label: 'Terminal', group: 'label', fontFamily: 'JetBrains Mono', color: '#8BE9A8', background: { color: '#101417', radius: 0.1, padding: 0.22 } },
  { id: 'subtitle', label: 'Subtitle', group: 'label', fontFamily: 'Inter', bold: true, color: '#FFFFFF', background: { color: '#000000B3', radius: 0.16, padding: 0.24 } },
  { id: 'pop', label: 'Pop', group: 'bold', fontFamily: 'Montserrat', bold: true, italic: true, color: '#00E0C6', effects: [shadow('#FF3D8B', 0.06, 0)] },
  { id: 'gold', label: 'Gold', group: 'glow', fontFamily: 'Playfair Display', bold: true, color: '#F7D774', effects: [glow('#C98A1B', 0.22, 120)] },
  { id: 'warning', label: 'Alert', group: 'label', fontFamily: 'Anton', color: '#111111', letterSpacing: 0.03, background: { color: '#FFC400', radius: 0.03, padding: 0.16 } },
];

const px = (value: number) => Math.round(value * 100) / 100;

/** The style fields a preset decides. Content, size, alignment and wrapping stay the user's. */
export function presetStyle(preset: TextPreset, fontSize: number): Partial<TextStyle> {
  const { background: plate, stroke } = preset;
  return {
    fontFamily: preset.fontFamily,
    bold: preset.bold ?? false,
    italic: preset.italic ?? false,
    color: { value: preset.color, keyframes: [] },
    letterSpacing: { value: px((preset.letterSpacing ?? 0) * fontSize), keyframes: [] },
    strokeColor: { value: stroke?.color ?? '#000000', keyframes: [] },
    strokeWidth: { value: px((stroke?.width ?? 0) * fontSize), keyframes: [] },
    background: plate
      ? { enabled: true, color: plate.color, radius: px(plate.radius * fontSize), padding: px(plate.padding * fontSize) }
      : { enabled: false, color: '#000000', radius: px(0.16 * fontSize), padding: px(0.24 * fontSize) },
  };
}

/** Effect parameters in px for this font size. */
export function presetEffects(preset: TextPreset, fontSize: number): { type: EffectType; params: Record<string, number | string> }[] {
  return (preset.effects ?? []).map(({ type, params, em }) => ({
    type,
    params: Object.fromEntries(
      Object.entries(params).map(([key, value]) => [key, typeof value === 'number' && em.includes(key) ? px(value * fontSize) : value]),
    ),
  }));
}

/** Effects that belong to text presets: choosing another preset replaces them. */
export const PRESET_EFFECTS: readonly EffectType[] = ['glow', 'dropShadow'];

/** The preset a text looks like now, or null once the user has changed it. */
export function matchingPreset(text: TextStyle, effects: readonly { type: EffectType }[]): string | null {
  const own = effects.filter((e) => PRESET_EFFECTS.includes(e.type)).map((e) => e.type).join();
  const found = TEXT_PRESETS.find(
    (p) =>
      p.fontFamily === text.fontFamily &&
      (p.bold ?? false) === text.bold &&
      (p.italic ?? false) === text.italic &&
      p.color === text.color.value &&
      (p.stroke !== undefined) === text.strokeWidth.value > 0.01 &&
      (!p.stroke || p.stroke.color === text.strokeColor.value) &&
      (p.background !== undefined) === text.background.enabled &&
      (!p.background || p.background.color === text.background.color) &&
      (p.effects ?? []).map((e) => e.type).join() === own,
  );
  return found?.id ?? null;
}
