/**
 * What the effect menus of both skins offer, as one list: every effect, every
 * filter, every look. Tabs, search, favourites and pictures all work with it.
 */
import { EFFECT_CATEGORIES, EFFECT_LIST, FILTER_PRESETS, type EffectCategory, type FilterGroup } from '@/engine/effectRegistry';
import { LOOK_GROUPS, LOOKS, type EffectStep, type Look, type LookGroup } from '@/engine/effects/looks';
import type { EffectType } from '@/engine/types';

import { SYNONYMS } from './synonyms';

export type MenuItem = {
  /** 'glow', 'filter:noir' or 'look:afterglow'. Favourites are saved as these. */
  id: string;
  kind: 'effect' | 'filter' | 'look';
  label: string;
  icon: string;
  group: EffectCategory | FilterGroup | LookGroup;
  /** What a tap adds. */
  steps: readonly EffectStep[];
  look: Look | null;
  /** Lower-case words it is found by, best ones first. */
  words: { name: string[]; like: string[]; group: string[]; settings: string[] };
};

/** Spelling differs, and nobody types accents. */
const SPELLINGS: [RegExp, string][] = [[/\bcolor/g, 'colour'], [/\bgray/g, 'grey'], [/\bcenter/g, 'centre'], [/\bblack and white\b/g, 'mono']];

export function wordsOf(text: string): string[] {
  let plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (const [from, to] of SPELLINGS) plain = plain.replace(from, to);
  return plain.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

const CATEGORY_LABELS = Object.fromEntries(EFFECT_CATEGORIES.map((c) => [c.id, c.label])) as Record<EffectCategory, string>;
export const FILTER_GROUPS: { id: FilterGroup; label: string }[] = [
  { id: 'cinema', label: 'Cinema' },
  { id: 'film', label: 'Film' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'nature', label: 'Nature' },
  { id: 'food', label: 'Food' },
  { id: 'night', label: 'Night' },
  { id: 'retro', label: 'Retro' },
  { id: 'mono', label: 'Mono' },
  { id: 'pop', label: 'Pop' },
];
const nameOf = <T extends string>(list: { id: T; label: string }[], id: T) => list.find((g) => g.id === id)?.label ?? '';

const LABELS = Object.fromEntries(EFFECT_LIST.map((e) => [e.type, e.label])) as Record<EffectType, string>;

export const EFFECT_ITEMS: MenuItem[] = EFFECT_LIST.filter((e) => e.type !== 'filter').map((e) => ({
  id: e.type,
  kind: 'effect',
  label: e.label,
  icon: e.icon,
  group: e.category,
  steps: [{ type: e.type }],
  look: null,
  words: {
    name: wordsOf(e.label),
    like: wordsOf(SYNONYMS[e.type] ?? ''),
    group: wordsOf(CATEGORY_LABELS[e.category]),
    settings: wordsOf(e.params.map((p) => p.label).join(' ')),
  },
}));

export const FILTER_ITEMS: MenuItem[] = FILTER_PRESETS.flatMap((f): MenuItem[] =>
  f.group === null
    ? []
    : [{
        id: `filter:${f.id}`,
        kind: 'filter',
        label: f.label,
        icon: 'lucide:blend',
        group: f.group,
        steps: [{ type: 'filter', preset: f.id }],
        look: null,
        words: { name: wordsOf(f.label), like: wordsOf(SYNONYMS[`filter:${f.id}`] ?? ''), group: ['filter', ...wordsOf(nameOf(FILTER_GROUPS, f.group))], settings: [] },
      }],
);

export const LOOK_ITEMS: MenuItem[] = LOOKS.map((look) => ({
  id: `look:${look.id}`,
  kind: 'look',
  label: look.label,
  icon: 'lucide:wand-sparkles',
  group: look.group,
  steps: look.steps,
  look,
  words: {
    name: wordsOf(look.label),
    like: wordsOf(SYNONYMS[`look:${look.id}`] ?? ''),
    group: ['look', ...wordsOf(nameOf(LOOK_GROUPS, look.group))],
    settings: wordsOf(look.steps.map((s) => LABELS[s.type]).join(' ')),
  },
}));

export const MENU_ITEMS: MenuItem[] = [...EFFECT_ITEMS, ...LOOK_ITEMS, ...FILTER_ITEMS];
const BY_ID = new Map(MENU_ITEMS.map((item) => [item.id, item]));
export const menuItem = (id: string): MenuItem | undefined => BY_ID.get(id);
/** Ids that an older or newer version of the app has saved may mean nothing here. */
export const menuItems = (ids: readonly string[]): MenuItem[] => ids.flatMap((id) => BY_ID.get(id) ?? []);

/** Categories that have something in them, in menu order. */
export const categoriesOf = (items: readonly MenuItem[]) => EFFECT_CATEGORIES.filter((c) => items.some((i) => i.kind === 'effect' && i.group === c.id));

const starts = (words: readonly string[], typed: string) => words.some((w) => w.startsWith(typed));

function score(item: MenuItem, typed: readonly string[]): number {
  const { name, like, group, settings } = item.words;
  let total = 0;
  for (const word of typed) {
    if (name[0]?.startsWith(word)) total += 100;
    else if (starts(name, word)) total += 70;
    else if (starts(like, word)) total += 45;
    else if (starts(group, word)) total += 25;
    else if (word.length > 2 && name.some((w) => w.includes(word))) total += 20;
    else if (starts(settings, word)) total += 8;
    else return 0;
  }
  return total;
}

/** Everything that matches all the typed words, best first. The last word may be unfinished. */
export function searchMenu(items: readonly MenuItem[], text: string): MenuItem[] {
  const typed = wordsOf(text);
  if (typed.length === 0) return [];
  return items
    .map((item, order) => ({ item, order, points: score(item, typed) }))
    .filter((hit) => hit.points > 0)
    .sort((a, b) => b.points - a.points || a.order - b.order)
    .map((hit) => hit.item);
}
