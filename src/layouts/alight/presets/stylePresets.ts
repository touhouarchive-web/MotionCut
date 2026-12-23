import { ANIMATION_PRESETS } from '@/engine/animationPresets';
import { effectParam, EFFECTS } from '@/engine/effectRegistry';
import { createEffect, createShapeLayer } from '@/engine/factories';
import type { StylePart } from '@/engine/storeTypes';
import { presetFrom } from '@/engine/timelineOps';
import type { BlendMode, Effect, EffectType, Layer, Project } from '@/engine/types';

/**
 * A look that can be put on other layers. `layer` is a whole layer used as a
 * carrier: only the listed parts of it are ever applied.
 */
export type StylePreset = { id: string; name: string; parts: StylePart[]; layer: Layer };

export const STYLE_PARTS: { id: StylePart; label: string; icon: string }[] = [
  { id: 'fill', label: 'Colour & fill', icon: 'lucide:paint-bucket' },
  { id: 'stroke', label: 'Outline', icon: 'lucide:square' },
  { id: 'text', label: 'Text style', icon: 'lucide:type' },
  { id: 'blending', label: 'Blending & opacity', icon: 'lucide:layers-2' },
  { id: 'effects', label: 'Effects', icon: 'lucide:sparkles' },
  { id: 'transform', label: 'Move & transform', icon: 'lucide:move' },
  { id: 'animations', label: 'Animations', icon: 'lucide:square-play' },
  { id: 'masks', label: 'Masks', icon: 'lucide:venetian-mask' },
];
export const ALL_PARTS: StylePart[] = STYLE_PARTS.map((p) => p.id);
/** What a saved preset carries: the look, but not where the layer is. */
const LOOK_PARTS: StylePart[] = ALL_PARTS.filter((p) => p !== 'transform' && p !== 'masks');

/** Whether a kind of layer has this part at all. */
export function hasPart(type: Layer['type'], part: StylePart): boolean {
  switch (part) {
    case 'fill':
    case 'stroke':
      return type === 'shape';
    case 'text':
      return type === 'text';
    case 'animations':
      return !['audio', 'null', 'camera', 'adjustment'].includes(type);
    case 'effects':
    case 'masks':
    case 'blending':
      return !['audio', 'null', 'camera'].includes(type);
    case 'transform':
      return type !== 'audio';
  }
}

/** The parts a layer has something to give for. */
export function partsOf(layer: Layer): StylePart[] {
  const { animations, effects, masks } = layer;
  return ALL_PARTS.filter((part) => {
    if (part === 'effects') return effects.length > 0;
    if (part === 'masks') return masks.length > 0;
    if (part === 'animations') return animations.in !== null || animations.out !== null || animations.combo !== null;
    return hasPart(layer.type, part);
  });
}

/** Sizes are kept as at 1080p, so a preset looks the same in a project of any resolution. */
export function presetOf(project: Project, layer: Layer, id: string, name: string): StylePreset {
  return { id, name, parts: partsOf(layer).filter((p) => LOOK_PARTS.includes(p)), layer: presetFrom(project, layer) };
}

/** Reads what was saved, by this version or another one, and drops what it doesn't understand. */
export function readPresets(saved: unknown): StylePreset[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((entry: unknown): StylePreset[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { id, name, parts, layer } = entry as Partial<Record<keyof StylePreset, unknown>>;
    if (typeof id !== 'string' || typeof name !== 'string' || !Array.isArray(parts)) return [];
    if (typeof layer !== 'object' || layer === null) return [];
    const carrier = layer as Partial<Layer>;
    const sound = typeof carrier.type === 'string' && Array.isArray(carrier.effects) && typeof carrier.transform === 'object';
    if (!sound || !carrier.effects!.every((e) => e.type in EFFECTS)) return [];
    const known = parts.filter((p): p is StylePart => ALL_PARTS.includes(p as StylePart));
    return known.length > 0 ? [{ id, name, parts: known, layer: layer as Layer }] : [];
  });
}

type Recipe = {
  id: string;
  name: string;
  effects?: [type: EffectType, params?: Record<string, number | string>, preset?: string][];
  blend?: BlendMode;
  opacity?: number;
  in?: string;
  out?: string;
  loop?: string;
};

const RECIPES: Recipe[] = [
  { id: 'softShadow', name: 'Soft shadow', effects: [['dropShadow', { opacity: 45, distance: 18, blur: 48 }]] },
  { id: 'sticker', name: 'Sticker', effects: [['border', { width: 14, color: '#FFFFFF' }], ['dropShadow', { opacity: 40, distance: 10, blur: 14 }]] },
  { id: 'neon', name: 'Neon', effects: [['glow', { radius: 70, intensity: 190, threshold: 0 }]], blend: 'screen' },
  { id: 'dream', name: 'Dream', effects: [['filter', { intensity: 70 }, 'dream'], ['glow', { radius: 90, intensity: 60, threshold: 45 }]] },
  { id: 'oldFilm', name: 'Old film', effects: [['filter', { intensity: 85 }, 'sepia'], ['grain', { amount: 34, size: 2 }], ['vignette', { amount: 65, size: 45 }]] },
  { id: 'tape', name: 'Worn tape', effects: [['chromaticAberration', { amount: 10 }], ['glitch', { amount: 14, speed: 6 }], ['grain', { amount: 22 }]] },
  { id: 'noir', name: 'Noir', effects: [['filter', { intensity: 100 }, 'noir'], ['vignette', { amount: 55 }]] },
  { id: 'ghost', name: 'Ghost', blend: 'screen', opacity: 0.55, effects: [['gaussianBlur', { radius: 6 }]] },
  { id: 'popInOut', name: 'Pop in and out', in: 'popIn', out: 'popOut' },
  { id: 'riseAndSink', name: 'Rise and sink', in: 'riseIn', out: 'sinkOut' },
  { id: 'pulse', name: 'Pulse', loop: 'pulseLoop' },
];

function effectOf([type, params = {}, preset]: NonNullable<Recipe['effects']>[number]): Effect {
  const effect = createEffect(type, preset ?? null);
  for (const [key, value] of Object.entries(params)) {
    const animatable = effect.params[key];
    if (animatable && effectParam(type, key)) animatable.value = value;
  }
  return effect;
}

function animationOf(preset: string | undefined) {
  const found = ANIMATION_PRESETS.find((p) => p.id === preset);
  return found ? { preset: found.id, duration: found.defaultDuration } : null;
}

/** Our own presets, made from the same effects and animations the user has. */
export const BUILT_IN_PRESETS: StylePreset[] = RECIPES.map((recipe) => {
  const layer = createShapeLayer('rectangle');
  layer.effects = (recipe.effects ?? []).map(effectOf);
  if (recipe.blend) layer.blendMode = recipe.blend;
  if (recipe.opacity !== undefined) layer.transform.opacity.value = recipe.opacity;
  layer.animations = { in: animationOf(recipe.in), out: animationOf(recipe.out), combo: animationOf(recipe.loop) };
  const parts: StylePart[] = [];
  if (recipe.effects) parts.push('effects');
  if (recipe.blend || recipe.opacity !== undefined) parts.push('blending');
  if (recipe.in || recipe.out || recipe.loop) parts.push('animations');
  return { id: recipe.id, name: recipe.name, parts, layer };
});
