import type { Layer, LayerType } from '@/engine/types';
import type { Theme } from '@/ui/theme';

const ICONS: Record<LayerType, string> = {
  video: 'movie-open-outline',
  image: 'image-outline',
  audio: 'music-note',
  text: 'format-text',
  shape: 'shape-outline',
  adjustment: 'tune-variant',
  null: 'crosshairs',
  camera: 'camera-outline',
  group: 'folder-outline',
};

const NAMES: Record<LayerType, string> = {
  video: 'Video',
  image: 'Photo',
  audio: 'Audio',
  text: 'Text',
  shape: 'Shape',
  adjustment: 'Adjustment',
  null: 'Null',
  camera: 'Camera',
  group: 'Group',
};

export const clipIcon = (type: LayerType): string => ICONS[type];
export const typeName = (type: LayerType): string => NAMES[type];

export function clipLabel(layer: Layer): string {
  if (layer.type === 'text') {
    const words = layer.text.content.trim().replace(/\s+/g, ' ');
    if (words) return words;
  }
  return layer.name.trim() || NAMES[layer.type];
}

export function clipColor(type: LayerType, theme: Theme): string {
  switch (type) {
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
    default:
      return theme.clip.overlay;
  }
}
