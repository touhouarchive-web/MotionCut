/**
 * Every effect, its parameters, ranges and defaults. The store builds effects
 * from this table, the property panels render from it, and the shaders read
 * the same keys. Add an effect here first.
 */
import type { EffectType } from './types';

export type NumberParam = {
  kind: 'number' | 'angle';
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
  step: number;
  /** Shown after the value. */
  unit: '' | 'px' | '%' | '°';
};
export type ColorParam = { kind: 'color'; key: string; label: string; default: string };
export type EffectParam = NumberParam | ColorParam;

export type EffectCategory = 'blur' | 'color' | 'stylize' | 'edge' | 'key' | 'distort';

export type EffectDefinition = {
  type: EffectType;
  label: string;
  category: EffectCategory;
  /** MaterialCommunityIcons name. */
  icon: string;
  params: EffectParam[];
  /** Options for `Effect.preset`, if it has any. */
  presets: { id: string; label: string }[] | null;
};

const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  def: number,
  unit: NumberParam['unit'] = '',
  step = 1,
): NumberParam => ({ kind: 'number', key, label, min, max, default: def, step, unit });
const angle = (key: string, label: string, def: number): NumberParam => ({
  kind: 'angle',
  key,
  label,
  min: -360,
  max: 360,
  default: def,
  step: 1,
  unit: '°',
});
const color = (key: string, label: string, def: string): ColorParam => ({
  kind: 'color',
  key,
  label,
  default: def,
});

export const FILTER_PRESETS: { id: string; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warmFilm', label: 'Warm film' },
  { id: 'coolFilm', label: 'Cool film' },
  { id: 'tealOrange', label: 'Teal & orange' },
  { id: 'noir', label: 'Noir' },
  { id: 'silver', label: 'Silver' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'faded', label: 'Faded' },
  { id: 'dream', label: 'Dream' },
  { id: 'night', label: 'Night' },
  { id: 'cyber', label: 'Cyber' },
];

export const EFFECTS: Record<EffectType, EffectDefinition> = {
  gaussianBlur: {
    type: 'gaussianBlur', label: 'Gaussian blur', category: 'blur', icon: 'blur', presets: null,
    params: [num('radius', 'Radius', 0, 200, 20, 'px')],
  },
  directionalBlur: {
    type: 'directionalBlur', label: 'Motion blur', category: 'blur', icon: 'blur-linear', presets: null,
    params: [num('distance', 'Distance', 0, 300, 40, 'px'), angle('angle', 'Angle', 0)],
  },
  zoomBlur: {
    type: 'zoomBlur', label: 'Zoom blur', category: 'blur', icon: 'blur-radial', presets: null,
    params: [num('amount', 'Amount', 0, 100, 25, '%'), num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%')],
  },
  chromaticAberration: {
    type: 'chromaticAberration', label: 'Chromatic aberration', category: 'stylize', icon: 'vector-difference', presets: null,
    params: [num('amount', 'Amount', 0, 100, 12, 'px'), angle('angle', 'Angle', 0), num('radial', 'Radial', 0, 100, 0, '%')],
  },
  glow: {
    type: 'glow', label: 'Glow', category: 'stylize', icon: 'lightbulb-on-outline', presets: null,
    params: [num('radius', 'Radius', 0, 200, 40, 'px'), num('intensity', 'Intensity', 0, 300, 100, '%'), num('threshold', 'Threshold', 0, 100, 40, '%'), color('color', 'Tint', '#FFFFFF')],
  },
  vignette: {
    type: 'vignette', label: 'Vignette', category: 'stylize', icon: 'circle-opacity', presets: null,
    params: [num('amount', 'Amount', -100, 100, 50, '%'), num('size', 'Size', 0, 100, 50, '%'), num('feather', 'Feather', 1, 100, 60, '%'), color('color', 'Colour', '#000000')],
  },
  dropShadow: {
    type: 'dropShadow', label: 'Drop shadow', category: 'edge', icon: 'box-shadow', presets: null,
    params: [color('color', 'Colour', '#000000'), num('opacity', 'Opacity', 0, 100, 60, '%'), num('distance', 'Distance', 0, 300, 16, 'px'), angle('angle', 'Angle', 45), num('blur', 'Softness', 0, 200, 24, 'px')],
  },
  border: {
    type: 'border', label: 'Border', category: 'edge', icon: 'border-outside', presets: null,
    params: [color('color', 'Colour', '#FFFFFF'), num('width', 'Width', 0, 100, 8, 'px')],
  },
  chromaKey: {
    type: 'chromaKey', label: 'Chroma key', category: 'key', icon: 'eyedropper', presets: null,
    params: [color('color', 'Key colour', '#00FF00'), num('similarity', 'Strength', 0, 100, 40, '%'), num('smoothness', 'Edge softness', 0, 100, 12, '%'), num('spill', 'Spill removal', 0, 100, 40, '%')],
  },
  colorAdjust: {
    type: 'colorAdjust', label: 'Colour adjust', category: 'color', icon: 'tune-variant', presets: null,
    params: [
      num('brightness', 'Brightness', -100, 100, 0), num('contrast', 'Contrast', -100, 100, 0),
      num('saturation', 'Saturation', -100, 100, 0), num('exposure', 'Exposure', -100, 100, 0),
      num('temperature', 'Temperature', -100, 100, 0), num('tint', 'Tint', -100, 100, 0),
      num('hue', 'Hue', -180, 180, 0, '°'), num('highlights', 'Highlights', -100, 100, 0),
      num('shadows', 'Shadows', -100, 100, 0), num('fade', 'Fade', 0, 100, 0),
    ],
  },
  filter: {
    type: 'filter', label: 'Filter', category: 'color', icon: 'image-filter-vintage', presets: FILTER_PRESETS,
    params: [num('intensity', 'Intensity', 0, 100, 80, '%')],
  },
  grain: {
    type: 'grain', label: 'Film grain', category: 'stylize', icon: 'grain', presets: null,
    params: [num('amount', 'Amount', 0, 100, 25, '%'), num('size', 'Size', 1, 10, 2, 'px', 0.5)],
  },
  pixelate: {
    type: 'pixelate', label: 'Pixelate', category: 'stylize', icon: 'grid', presets: null,
    params: [num('size', 'Block size', 1, 200, 20, 'px')],
  },
  wave: {
    type: 'wave', label: 'Wave warp', category: 'distort', icon: 'waves', presets: null,
    params: [num('amplitude', 'Amplitude', 0, 200, 20, 'px'), num('wavelength', 'Wavelength', 10, 1000, 200, 'px'), num('speed', 'Speed', 0, 10, 1, '', 0.1), angle('angle', 'Angle', 0)],
  },
  glitch: {
    type: 'glitch', label: 'Glitch', category: 'distort', icon: 'flash-alert-outline', presets: null,
    params: [num('amount', 'Amount', 0, 100, 40, '%'), num('speed', 'Speed', 0, 30, 10, '', 0.5), num('blockSize', 'Block size', 2, 200, 40, 'px')],
  },
  mosaicTile: {
    type: 'mosaicTile', label: 'Tile', category: 'distort', icon: 'view-grid-outline', presets: null,
    params: [num('columns', 'Columns', 1, 12, 2), num('rows', 'Rows', 1, 12, 2), num('mirror', 'Mirror', 0, 1, 0)],
  },
};

export const EFFECT_LIST: EffectDefinition[] = Object.values(EFFECTS);

export function effectParam(type: EffectType, key: string): EffectParam | undefined {
  return EFFECTS[type].params.find((p) => p.key === key);
}
