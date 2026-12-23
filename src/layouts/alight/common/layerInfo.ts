import type { ID, Layer, LayerType, Track, TransitionType } from '@/engine/types';

const TYPE_ICON: Record<LayerType, string> = {
  video: 'lucide:clapperboard',
  image: 'lucide:image',
  audio: 'lucide:music',
  text: 'lucide:type',
  shape: 'lucide:shapes',
  adjustment: 'lucide:sliders-horizontal',
  null: 'lucide:crosshair',
  camera: 'lucide:camera',
  group: 'lucide:folder',
};

const TYPE_LABEL: Record<LayerType, string> = {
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

export function layerIcon(layer: Layer): string {
  if (layer.type !== 'shape') return TYPE_ICON[layer.type];
  switch (layer.shape.kind) {
    case 'rectangle':
      return 'lucide:rectangle-horizontal';
    case 'ellipse':
      return 'lucide:circle';
    case 'polygon':
      return 'lucide:hexagon';
    case 'star':
      return 'lucide:star';
    case 'path':
      return 'lucide:spline';
  }
}

export const typeLabel = (type: LayerType): string => TYPE_LABEL[type];
export const typeIcon = (type: LayerType): string => TYPE_ICON[type];

/** Name for lists and labels. A text layer nobody has renamed reads best by its words. */
export function layerTitle(layer: Layer): string {
  const name = layer.name.trim();
  if (layer.type === 'text' && /^(Text( \d+)?)?$/.test(name)) {
    return layer.text.content.trim().split('\n')[0]?.trim() || 'Text';
  }
  return name || TYPE_LABEL[layer.type];
}

export const COLOR_TAGS: { value: string; label: string }[] = [
  { value: '#FF6B6B', label: 'Red' },
  { value: '#FF9F45', label: 'Orange' },
  { value: '#F7D154', label: 'Yellow' },
  { value: '#3DDC84', label: 'Green' },
  { value: '#2FC6C8', label: 'Teal' },
  { value: '#4C8DFF', label: 'Blue' },
  { value: '#9B7BFF', label: 'Purple' },
  { value: '#F26DB4', label: 'Pink' },
  { value: '#9AA3B0', label: 'Grey' },
];

export const isPrimary = (track: Track | null | undefined): boolean => track?.kind === 'primary';

/** Layers that may become the parent of `id`: no audio, not itself, and no loops. */
export function parentCandidates(id: ID, layers: Record<ID, Layer>, order: ID[]): Layer[] {
  const descendsFromId = (start: ID): boolean => {
    const seen = new Set<ID>();
    let current: ID | null = start;
    while (current && !seen.has(current)) {
      if (current === id) return true;
      seen.add(current);
      current = layers[current]?.parentId ?? null;
    }
    return false;
  };
  return order
    .map((other) => layers[other])
    .filter((layer): layer is Layer => !!layer && layer.type !== 'audio' && !descendsFromId(layer.id));
}

const DRAWABLE: LayerType[] = ['video', 'image', 'text', 'shape', 'group'];

/** Layers whose picture can cut out `id`, without a layer ending up cutting out itself. */
export function matteCandidates(id: ID, layers: Record<ID, Layer>, order: ID[]): Layer[] {
  const leadsToId = (start: ID): boolean => {
    const seen = new Set<ID>();
    let current: ID | undefined = start;
    while (current && !seen.has(current)) {
      if (current === id) return true;
      seen.add(current);
      current = layers[current]?.matte?.layerId;
    }
    return false;
  };
  return order
    .map((other) => layers[other])
    .filter((layer): layer is Layer => !!layer && DRAWABLE.includes(layer.type) && !leadsToId(layer.id));
}

/** The first layer that `id` cuts out as its matte, or null. That is why such a layer is hidden. */
export function cutOutBy(id: ID, layers: Record<ID, Layer>): Layer | null {
  return Object.values(layers).find((layer) => layer.matte?.layerId === id) ?? null;
}

export const TRANSITIONS: { id: TransitionType; label: string; icon: string }[] = [
  { id: 'dissolve', label: 'Dissolve', icon: 'lucide:blend' },
  { id: 'fadeBlack', label: 'Fade to black', icon: 'lucide:circle' },
  { id: 'fadeWhite', label: 'Fade to white', icon: 'lucide:circle' },
  { id: 'slideLeft', label: 'Slide left', icon: 'lucide:arrow-left' },
  { id: 'slideRight', label: 'Slide right', icon: 'lucide:arrow-right' },
  { id: 'slideUp', label: 'Slide up', icon: 'lucide:arrow-up' },
  { id: 'slideDown', label: 'Slide down', icon: 'lucide:arrow-down' },
  { id: 'wipeLeft', label: 'Wipe left', icon: 'lucide:arrow-left-to-line' },
  { id: 'wipeRight', label: 'Wipe right', icon: 'lucide:arrow-right-to-line' },
  { id: 'zoomIn', label: 'Zoom in', icon: 'lucide:zoom-in' },
  { id: 'zoomOut', label: 'Zoom out', icon: 'lucide:zoom-out' },
  { id: 'spin', label: 'Spin', icon: 'lucide:rotate-cw' },
  { id: 'blur', label: 'Blur', icon: 'lucide:wind' },
];
