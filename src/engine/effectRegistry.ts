/**
 * Every effect, its parameters, ranges and defaults. The store builds effects
 * from this table, the property panels render from it, and the shaders read
 * the same keys. The first ones are listed here; the packs are in ./effects.
 */
import { PACK_EFFECTS, type PackEffectType } from './effects';
import { angle, color, num } from './effects/define';
import type { EffectCategory, EffectDefinition, EffectParam, PackEffect } from './effects/define';
import type { CoreEffectType, EffectType } from './types';

export type { ColorParam, EffectCategory, EffectDefinition, EffectParam, EffectSample, NumberParam } from './effects/define';

export type FilterGroup = 'cinema' | 'film' | 'portrait' | 'nature' | 'food' | 'night' | 'retro' | 'mono' | 'pop';
export const FILTER_PRESETS: { id: string; label: string; group: FilterGroup | null }[] = [
  { id: 'none', label: 'None', group: null },
  { id: 'tealOrange', label: 'Teal & orange', group: 'cinema' },
  { id: 'bigScreen', label: 'Big screen', group: 'cinema' },
  { id: 'lowTide', label: 'Low tide', group: 'cinema' },
  { id: 'lastLight', label: 'Last light', group: 'cinema' },
  { id: 'basement', label: 'Basement', group: 'cinema' },
  { id: 'lowKey', label: 'Low key', group: 'cinema' },
  { id: 'desertRoad', label: 'Desert road', group: 'cinema' },
  { id: 'bareMetal', label: 'Bare metal', group: 'cinema' },
  { id: 'redCurtain', label: 'Red curtain', group: 'cinema' },
  { id: 'warmFilm', label: 'Warm film', group: 'film' },
  { id: 'coolFilm', label: 'Cool film', group: 'film' },
  { id: 'chalk', label: 'Chalk', group: 'film' },
  { id: 'slideShow', label: 'Slide show', group: 'film' },
  { id: 'expired', label: 'Expired', group: 'film' },
  { id: 'crossWash', label: 'Cross wash', group: 'film' },
  { id: 'matinee', label: 'Matinee', group: 'film' },
  { id: 'fieldNotes', label: 'Field notes', group: 'film' },
  { id: 'dream', label: 'Dream', group: 'portrait' },
  { id: 'softSkin', label: 'Soft skin', group: 'portrait' },
  { id: 'peach', label: 'Peach', group: 'portrait' },
  { id: 'porcelain', label: 'Porcelain', group: 'portrait' },
  { id: 'bronze', label: 'Bronze', group: 'portrait' },
  { id: 'rosewood', label: 'Rosewood', group: 'portrait' },
  { id: 'linen', label: 'Linen', group: 'portrait' },
  { id: 'studio', label: 'Studio', group: 'portrait' },
  { id: 'vivid', label: 'Vivid', group: 'nature' },
  { id: 'animeSky', label: 'Anime sky', group: 'nature' },
  { id: 'sakura', label: 'Sakura', group: 'nature' },
  { id: 'moss', label: 'Moss', group: 'nature' },
  { id: 'fallenLeaves', label: 'Fallen leaves', group: 'nature' },
  { id: 'goldenHour', label: 'Golden hour', group: 'nature' },
  { id: 'lagoon', label: 'Lagoon', group: 'nature' },
  { id: 'alpine', label: 'Alpine', group: 'nature' },
  { id: 'nordic', label: 'Nordic', group: 'nature' },
  { id: 'fresh', label: 'Fresh', group: 'food' },
  { id: 'bakery', label: 'Bakery', group: 'food' },
  { id: 'coffeeTable', label: 'Coffee table', group: 'food' },
  { id: 'citrus', label: 'Citrus', group: 'food' },
  { id: 'berry', label: 'Berry', group: 'food' },
  { id: 'darkPlate', label: 'Dark plate', group: 'food' },
  { id: 'matcha', label: 'Matcha', group: 'food' },
  { id: 'night', label: 'Night', group: 'night' },
  { id: 'cyber', label: 'Cyber', group: 'night' },
  { id: 'neonCity', label: 'Neon city', group: 'night' },
  { id: 'nightBus', label: 'Night bus', group: 'night' },
  { id: 'streetLamp', label: 'Street lamp', group: 'night' },
  { id: 'moonlit', label: 'Moonlit', group: 'night' },
  { id: 'ultraviolet', label: 'Ultraviolet', group: 'night' },
  { id: 'sepia', label: 'Sepia', group: 'retro' },
  { id: 'faded', label: 'Faded', group: 'retro' },
  { id: 'dusty70s', label: 'Dusty 70s', group: 'retro' },
  { id: 'flash90s', label: '90s flash', group: 'retro' },
  { id: 'camcorder', label: 'Camcorder', group: 'retro' },
  { id: 'postcard', label: 'Postcard', group: 'retro' },
  { id: 'instant', label: 'Instant', group: 'retro' },
  { id: 'mixtape', label: 'Mixtape', group: 'retro' },
  { id: 'dialUp', label: 'Dial-up', group: 'retro' },
  { id: 'noir', label: 'Noir', group: 'mono' },
  { id: 'silver', label: 'Silver', group: 'mono' },
  { id: 'blackWhite', label: 'Black & white', group: 'mono' },
  { id: 'thunderhead', label: 'Thunderhead', group: 'mono' },
  { id: 'whiteRoom', label: 'White room', group: 'mono' },
  { id: 'charcoal', label: 'Charcoal', group: 'mono' },
  { id: 'oldReel', label: 'Old reel', group: 'mono' },
  { id: 'paperMoon', label: 'Paper moon', group: 'mono' },
  { id: 'walnut', label: 'Walnut', group: 'mono' },
  { id: 'cyanotype', label: 'Cyanotype', group: 'mono' },
  { id: 'plumInk', label: 'Plum ink', group: 'mono' },
  { id: 'daily', label: 'Daily', group: 'pop' },
  { id: 'sorbet', label: 'Sorbet', group: 'pop' },
  { id: 'bubblegum', label: 'Bubblegum', group: 'pop' },
  { id: 'lemonade', label: 'Lemonade', group: 'pop' },
  { id: 'poolParty', label: 'Pool party', group: 'pop' },
  { id: 'tropic', label: 'Tropic', group: 'pop' },
  { id: 'mintChip', label: 'Mint chip', group: 'pop' },
];

const CORE: Record<CoreEffectType, EffectDefinition> = {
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
    type: 'chromaticAberration', label: 'Chromatic aberration', category: 'light', icon: 'vector-difference', presets: null,
    params: [num('amount', 'Amount', 0, 100, 12, 'px'), angle('angle', 'Angle', 0), num('radial', 'Radial', 0, 100, 0, '%')],
  },
  glow: {
    type: 'glow', label: 'Glow', category: 'light', icon: 'lightbulb-on-outline', presets: null,
    params: [num('radius', 'Radius', 0, 200, 40, 'px'), num('intensity', 'Intensity', 0, 300, 100, '%'), num('threshold', 'Threshold', 0, 100, 40, '%'), color('color', 'Tint', '#FFFFFF')],
  },
  vignette: {
    type: 'vignette', label: 'Vignette', category: 'light', icon: 'circle-opacity', presets: null,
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
    type: 'grain', label: 'Film grain', category: 'retro', icon: 'grain', presets: null,
    params: [num('amount', 'Amount', 0, 100, 25, '%'), num('size', 'Size', 1, 10, 2, 'px', 0.5)],
  },
  pixelate: {
    type: 'pixelate', label: 'Pixelate', category: 'retro', icon: 'grid', presets: null,
    params: [num('size', 'Block size', 1, 200, 20, 'px')],
  },
  wave: {
    type: 'wave', label: 'Wave warp', category: 'distort', icon: 'waves', presets: null,
    params: [num('amplitude', 'Amplitude', 0, 200, 20, 'px'), num('wavelength', 'Wavelength', 10, 1000, 200, 'px'), num('speed', 'Speed', 0, 10, 1, '', 0.1), angle('angle', 'Angle', 0)],
  },
  glitch: {
    type: 'glitch', label: 'Glitch', category: 'retro', icon: 'flash-alert-outline', presets: null,
    params: [num('amount', 'Amount', 0, 100, 40, '%'), num('speed', 'Speed', 0, 30, 10, '', 0.5), num('blockSize', 'Block size', 2, 200, 40, 'px')],
  },
  mosaicTile: {
    type: 'mosaicTile', label: 'Tile', category: 'repeat', icon: 'view-grid-outline', presets: null,
    params: [num('columns', 'Columns', 1, 12, 2), num('rows', 'Rows', 1, 12, 2), num('mirror', 'Mirror', 0, 1, 0)],
  },
};

const packed = Object.fromEntries(
  Object.entries<PackEffect>(PACK_EFFECTS).map(([type, def]) => [type, { ...def, type: type as PackEffectType, presets: null }]),
) as Record<PackEffectType, EffectDefinition>;

export const EFFECTS: Record<EffectType, EffectDefinition> = { ...CORE, ...packed };

/** Categories in menu order. */
export const EFFECT_CATEGORIES: { id: EffectCategory; label: string; short: string }[] = [
  { id: 'light', label: 'Light & Lens', short: 'Light' },
  { id: 'color', label: 'Colour', short: 'Colour' },
  { id: 'blur', label: 'Blur & Focus', short: 'Blur' },
  { id: 'retro', label: 'Retro & Glitch', short: 'Retro' },
  { id: 'motion', label: 'Move & Shake', short: 'Motion' },
  { id: 'distort', label: 'Distort & Warp', short: 'Distort' },
  { id: 'particles', label: 'Weather & Particles', short: 'Particles' },
  { id: 'art', label: 'Art & Sketch', short: 'Art' },
  { id: 'repeat', label: 'Repeat & Mirror', short: 'Repeat' },
  { id: 'reveal', label: 'Opacity & Reveal', short: 'Reveal' },
  { id: 'edge', label: 'Edge & Shadow', short: 'Edge' },
  { id: 'key', label: 'Matte & Key', short: 'Key' },
];

export const EFFECT_LIST: EffectDefinition[] = Object.values(EFFECTS);

export function effectParam(type: EffectType, key: string): EffectParam | undefined {
  return EFFECTS[type].params.find((p) => p.key === key);
}
