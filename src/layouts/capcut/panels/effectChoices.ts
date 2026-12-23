import { EFFECTS } from '@/engine/effectRegistry';

import { EFFECT_ITEMS, FILTER_ITEMS, LOOK_ITEMS, type MenuItem } from '../../effects/catalog';

/** These need the outline of one layer. "Everything below" (an adjustment layer) has none. */
const needsLayer = (item: MenuItem) =>
  item.steps.some(({ type }) => EFFECTS[type].category === 'edge' || EFFECTS[type].category === 'key');

type Choices = { effects: MenuItem[]; looks: MenuItem[]; filters: MenuItem[] };
/** What the panel is for: a title or shape, a photo or video, or the whole picture. */
export type Target = 'cutout' | 'media' | 'picture';
const CHOICES: Record<Target, Choices> = {
  cutout: { effects: EFFECT_ITEMS, looks: LOOK_ITEMS, filters: FILTER_ITEMS },
  // Looks for titles fill the letters, and would cover a photo.
  media: { effects: EFFECT_ITEMS, looks: LOOK_ITEMS.filter((item) => item.group !== 'text'), filters: FILTER_ITEMS },
  picture: {
    effects: EFFECT_ITEMS.filter((item) => !needsLayer(item)),
    looks: LOOK_ITEMS.filter((item) => item.group !== 'text' && !needsLayer(item)),
    filters: FILTER_ITEMS,
  },
};

export const effectChoices = (target: Target): Choices => CHOICES[target];
