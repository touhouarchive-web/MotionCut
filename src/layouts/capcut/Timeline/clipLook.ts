import { EFFECTS } from '@/engine/effectRegistry';
import type { Effect, Layer } from '@/engine/types';
import { capcutTheme as theme } from '@/ui';

export function clipColor(layer: Layer): string {
  switch (layer.type) {
    case 'video':
    case 'image':
      return theme.clip.video;
    case 'audio':
      return theme.clip.audio;
    case 'text':
      return theme.clip.text;
    case 'shape':
      return theme.clip.shape;
    case 'adjustment':
      return theme.clip.effect;
    case 'group':
    case 'camera':
    case 'null':
      return theme.clip.overlay;
  }
}

/** Names that an adjustment layer gets by itself. */
const PLAIN_LOOK = /^(Effect|Filter|Adjustment)( \d+)?$/;

/** Words on the bar: a title shows its text, media its file name, a look what it does ("Glitch", "Noir"). */
export function clipLabel(layer: Layer): string {
  if (layer.type === 'text') return layer.text.content.replace(/\s+/g, ' ').trim() || 'Empty text';
  if (layer.type === 'adjustment' && PLAIN_LOOK.test(layer.name)) return layer.effects.map(lookName).join(', ') || layer.name;
  return layer.name;
}

function lookName(effect: Effect): string {
  const { label, presets } = EFFECTS[effect.type];
  if (effect.type === 'colorAdjust') return 'Adjust';
  return presets?.find((p) => p.id === effect.preset)?.label ?? label;
}
