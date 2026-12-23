/** What an effect definition consists of, and short ways to write its parameters. */
import type { EffectType } from '../types';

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

export type EffectCategory =
  | 'light' | 'color' | 'blur' | 'distort' | 'retro' | 'art' | 'particles'
  | 'motion' | 'repeat' | 'reveal' | 'edge' | 'key';

export type EffectDefinition = {
  type: EffectType;
  label: string;
  category: EffectCategory;
  /** MaterialCommunityIcons name. */
  icon: string;
  params: EffectParam[];
  /** Options for `Effect.preset`, if it has any. */
  presets: { id: string; label: string }[] | null;
  /** How its picture in the menus is made, if the defaults don't show it well. */
  sample?: EffectSample;
};

export type EffectSample = {
  params?: Record<string, number | string>;
  /** 'scene' is a landscape, 'shape' a bright star on nothing, 'dark' neon shapes on black, 'text' a word. */
  subject?: 'scene' | 'shape' | 'dark' | 'text';
  /** Seconds into the layer. */
  time?: number;
};

/** An effect as a pack defines it. `type` comes from its key. */
export type PackEffect = Omit<EffectDefinition, 'type' | 'presets'>;

export const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  def: number,
  unit: NumberParam['unit'] = '',
  step = 1,
): NumberParam => ({ kind: 'number', key, label, min, max, default: def, step, unit });
export const angle = (key: string, label: string, def: number): NumberParam => ({
  kind: 'angle',
  key,
  label,
  min: -360,
  max: 360,
  default: def,
  step: 1,
  unit: '°',
});
export const color = (key: string, label: string, def: string): ColorParam => ({
  kind: 'color',
  key,
  label,
  default: def,
});

/** 0 or 1, shown as a switch-like slider. */
export const toggle = (key: string, label: string, on = false): NumberParam => num(key, label, 0, 1, on ? 1 : 0);
