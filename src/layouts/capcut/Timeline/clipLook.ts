import type { Layer } from '@/engine/types';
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

/** Words on the bar: a title shows its text, media its file name. */
export function clipLabel(layer: Layer): string {
  if (layer.type === 'text') return layer.text.content.replace(/\s+/g, ' ').trim() || 'Empty text';
  return layer.name;
}
