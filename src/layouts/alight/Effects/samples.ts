import { scaleEffect } from '@/engine/canvasScale';
import { type EffectCategory, EFFECTS } from '@/engine/effectRegistry';
import { effectFrom, LOOKS } from '@/engine/effects/looks';
import { createEffect, createMask, createShapeLayer, createTextLayer } from '@/engine/factories';
import type { BlendMode, Effect, EffectType, Layer, ShapeKind, ShapeLayer, VectorPath } from '@/engine/types';

import type { MenuItem } from '../../effects/catalog';
import { polyline, smooth } from '../AddDrawer/paths';
import { shoot, type Shot } from '../Pictures/scene';
import type { StylePreset } from '../presets/stylePresets';

/**
 * Pictures that show what an effect does. The subjects are drawn here from
 * plain shapes, and the effects are the real ones with settings that read well
 * at the size of a tile.
 */
const SIDE = 360;

type Look = { x?: number; y?: number; w?: number; h?: number; fill?: string; fill2?: string; angle?: number; radial?: boolean; turn?: number; points?: number; inner?: number; corner?: number; stroke?: string; strokeWidth?: number; opacity?: number };

function shape(kind: ShapeKind, look: Look, path: VectorPath | null = null): ShapeLayer {
  const layer = createShapeLayer(kind, path, 10);
  const { shape: s, fill, stroke, transform: t } = layer;
  if (kind !== 'path') {
    t.x.value = look.x ?? 0;
    t.y.value = look.y ?? 0;
    s.width.value = look.w ?? 100;
    s.height.value = look.h ?? look.w ?? 100;
  }
  if (look.turn) t.rotation.value = look.turn;
  if (look.opacity !== undefined) t.opacity.value = look.opacity;
  if (look.points) s.points.value = look.points;
  if (look.inner) s.innerRadius.value = look.inner;
  if (look.corner) s.cornerRadius.value = look.corner;
  if (look.fill) {
    fill.type = look.fill2 ? (look.radial ? 'radial' : 'linear') : 'solid';
    fill.color.value = look.fill;
    fill.color2.value = look.fill2 ?? look.fill;
    fill.angle.value = look.angle ?? 90;
  } else {
    fill.type = 'none';
  }
  if (look.stroke) {
    stroke.enabled = true;
    stroke.color.value = look.stroke;
    stroke.width.value = look.strokeWidth ?? 10;
  }
  return layer;
}

const hill = (width: number, top: number, wave: number): VectorPath => ({
  closed: true,
  nodes: [
    smooth(-width / 2 - 20, top, width / 8, -wave),
    smooth(-width / 8, top + wave * 0.4, width / 8, wave * 0.7),
    smooth(width / 4, top - wave * 0.5, width / 10, 0),
    smooth(width / 2 + 20, top + wave * 0.6, width / 10, wave),
    ...polyline([[width / 2 + 20, 400], [-width / 2 - 20, 400]]).nodes,
  ],
});

/** An evening at the sea: sky, sun, hills and a boat. Enough edges and colours for any effect. */
function landscape(width = SIDE): Layer[] {
  const wide = width > SIDE;
  return [
    shape('rectangle', { w: width, h: SIDE, fill: '#2B3FA8', fill2: '#FF9A62' }),
    shape('ellipse', { x: width * 0.17, y: -30, w: 104, fill: '#FFE9A8', fill2: '#FFC04D', radial: true }),
    shape('path', { fill: '#5A3E9B' }, hill(width, 8, 46)),
    shape('path', { fill: '#C8457B' }, hill(width * 1.2, 52, 34)),
    shape('rectangle', { y: 136, w: width, h: 100, fill: '#0F7F93', fill2: '#0A3F63' }),
    shape('rectangle', { x: width * 0.17, y: 104, w: 90, h: 6, corner: 3, fill: '#FFD98A' }),
    shape('rectangle', { x: width * 0.17, y: 122, w: 58, h: 5, corner: 2, fill: '#FFD98A', opacity: 0.7 }),
    shape('path', { fill: '#FFFFFF' }, polyline([[-96 - (wide ? 60 : 0), 22], [-96 - (wide ? 60 : 0), 112], [-30 - (wide ? 60 : 0), 112]], true)),
    shape('path', { fill: '#FF6B5E' }, polyline([[-104 - (wide ? 60 : 0), 44], [-104 - (wide ? 60 : 0), 112], [-150 - (wide ? 60 : 0), 112]], true)),
    shape('path', { fill: '#14213D' }, polyline([[-160 - (wide ? 60 : 0), 120], [-24 - (wide ? 60 : 0), 120], [-46 - (wide ? 60 : 0), 146], [-138 - (wide ? 60 : 0), 146]], true)),
  ];
}

const stripes = (width = SIDE): Layer[] =>
  ['#0E3B52', '#7FB6C9', '#12202E', '#E8A45C', '#1C6D88', '#0E3B52', '#B9D6DD', '#12202E', '#1C6D88'].map((fill, i) =>
    shape('rectangle', { y: -176 + i * 44, w: width * 1.3, h: 46, fill }),
  );
const paper = (fill = '#F4F5F8', width = SIDE) => shape('rectangle', { w: width, h: SIDE, fill });
const star = (fill: string, look: Look = {}) => shape('star', { w: 220, points: 9, inner: 0.62, fill, ...look });
/** The pattern that stands for "nothing here", only as tall as the picture. */
const CHECK = 45;
const checker = (width = SIDE, height = SIDE): Layer[] => {
  const columns = Math.ceil(width / CHECK);
  const rows = Math.ceil(height / CHECK);
  const squares: Layer[] = [paper('#E5E5E5', width)];
  for (let i = 0; i < columns * rows; i++) {
    const column = i % columns;
    const row = Math.floor(i / columns);
    if ((column + row) % 2 === 0) squares.push(shape('rectangle', { x: (column + 0.5) * CHECK - width / 2, y: (row + 0.5) * CHECK - height / 2, w: CHECK, fill: '#CCCCCC' }));
  }
  return squares;
};

const SCREEN = '#0AA85A';
/** A folded paper plane with its trail; `size` 1 fills a square tile. */
const plane = (size = 1, x = 0): Layer[] => {
  const at = (points: [number, number][]) => polyline(points.map(([px, py]): [number, number] => [x + px * size, py * size]), true);
  const dot = (px: number, py: number, w: number) => shape('ellipse', { x: x + px * size, y: py * size, w: w * size, fill: '#FF7A59' });
  return [
    dot(-128, 112, 14),
    dot(-98, 122, 14),
    dot(-68, 116, 14),
    dot(-42, 98, 14),
    // Far wing, body and near wing, from dark to light.
    shape('path', { fill: '#8D9BC4' }, at([[132, -112], [-30, 24], [-14, 104]])),
    shape('path', { fill: '#5C6A9C' }, at([[132, -112], [-14, 104], [18, 52]])),
    shape('path', { fill: '#FFFFFF' }, at([[132, -112], [-140, -6], [-30, 24]])),
    shape('path', { fill: '#DCE3F7' }, at([[132, -112], [18, 52], [84, 80]])),
  ];
};

function effect(type: EffectType, params: Record<string, number | string> = {}, preset: string | null = null): Effect {
  const made = createEffect(type, preset);
  for (const [key, value] of Object.entries(params)) {
    const animatable = made.params[key];
    if (animatable) animatable.value = value;
  }
  return made;
}
const having = <L extends Layer>(layer: L, ...effects: Effect[]): L => {
  layer.effects = effects;
  return layer;
};

/** Shows only what is right of `from` (0 left edge, 1 right edge). */
function rightOf(layer: Layer, from: number, width = SIDE): Layer {
  const mask = createMask('rectangle', { width, height: SIDE });
  mask.width.value = width * (1 - from) + 2;
  mask.height.value = SIDE + 2;
  mask.x.value = (width * from) / 2;
  layer.masks = [mask];
  return layer;
}

type Group = (layers: Layer[], background?: string) => Layer;
const square = (build: (group: Group) => Layer[]) => shoot({ width: SIDE, height: SIDE, background: '#141720' }, build);
/** The same picture without the effect on its left half. */
const compared = (layers: () => Layer[], fx: Effect) =>
  square((group) => [group(layers()), rightOf(having(group(layers()), fx), 0.5)]);

const EFFECT_SHOTS: Partial<Record<EffectType, () => Shot>> = {
  gaussianBlur: () => square(() => [paper(), having(star('#4A90E2'), effect('gaussianBlur', { radius: 16 }))]),
  directionalBlur: () => square(() => [paper(), having(shape('ellipse', { w: 190, fill: '#2F6FD6' }), effect('directionalBlur', { distance: 130 }))]),
  zoomBlur: () => square((group) => [having(group(landscape()), effect('zoomBlur', { amount: 42 }))]),
  chromaticAberration: () =>
    square((group) => [having(group([star('#FFFFFF', { points: 5, inner: 0.46, w: 250 })], '#0C0E16'), effect('chromaticAberration', { amount: 16 }))]),
  glow: () => square((group) => [having(group([shape('ellipse', { w: 170, stroke: '#01FFA9', strokeWidth: 16 })], '#0C0E16'), effect('glow', { radius: 46, intensity: 230, threshold: 0 }))]),
  vignette: () => square((group) => [having(group(landscape()), effect('vignette', { amount: 92, size: 38, feather: 60 }))]),
  dropShadow: () => square(() => [paper('#DDE3EE'), having(star('#FF7A59'), effect('dropShadow', { distance: 30, blur: 26, opacity: 65 }))]),
  border: () => square(() => [paper('#5B4BD6'), having(star('#FFC24B'), effect('border', { width: 14 }))]),
  chromaKey: () =>
    square((group) => [
      ...checker(),
      having(group(plane(), SCREEN), effect('chromaKey', { color: SCREEN, similarity: 40 })),
      rightOf(group(plane(), SCREEN), 0.62),
    ]),
  colorAdjust: () => compared(landscape, effect('colorAdjust', { brightness: 14, contrast: 34, saturation: 46, temperature: 22 })),
  filter: () => compared(landscape, effect('filter', { intensity: 100 }, 'tealOrange')),
  grain: () => compared(landscape, effect('grain', { amount: 85, size: 3 })),
  pixelate: () => compared(landscape, effect('pixelate', { size: 26 })),
  wave: () => square((group) => [having(group(stripes()), effect('wave', { amplitude: 26, wavelength: 210 }))]),
  glitch: () => square((group) => [having(group(landscape()), effect('glitch', { amount: 75, blockSize: 26 }))]),
  mosaicTile: () => square((group) => [having(group([star('#FF6B5E', { points: 5, inner: 0.5, w: 260 })], '#2A3170'), effect('mosaicTile', { columns: 3, rows: 3 }))]),
};

const WIDE = { width: 540, height: 180, background: '#141720' };
const CATEGORY_SHOTS: Partial<Record<EffectCategory, () => Shot>> = {
  blur: () => shoot(WIDE, (group) => [group(landscape(540)), rightOf(having(group(landscape(540)), effect('gaussianBlur', { radius: 22 })), 0.5, 540)]),
  distort: () => shoot(WIDE, (group) => [having(group(stripes(540)), effect('wave', { amplitude: 24, wavelength: 250 }))]),
  edge: () =>
    shoot(WIDE, () =>
      ['#FFC24B', '#FF6B5E', '#38BDF8'].map((fill, i) =>
        having(star(fill, { x: (i - 1) * 180, w: 130, points: 5 + i * 3 }), effect('border', { width: 8 }), effect('dropShadow', { distance: 14, blur: 14 })),
      ),
    ),
  key: () =>
    shoot(WIDE, (group) => [
      ...checker(WIDE.width, WIDE.height),
      having(group(plane(0.62), SCREEN), effect('chromaKey', { color: SCREEN })),
      rightOf(group(plane(0.62), SCREEN), 0.52, WIDE.width),
    ]),
  retro: () => shoot(WIDE, (group) => [group(landscape(540)), rightOf(having(group(landscape(540)), effect('pixelate', { size: 22 })), 0.4, 540)]),
};

type Subject = NonNullable<NonNullable<(typeof EFFECTS)[EffectType]['sample']>['subject']>;

/** A street at night: neon outlines and points of light on black, for everything that glows. */
const night = (): Layer[] => [
  shape('ellipse', { x: -38, y: -34, w: 176, stroke: '#FF3D9A', strokeWidth: 13 }),
  shape('polygon', { x: 66, y: 34, w: 176, points: 3, stroke: '#2DE2E6', strokeWidth: 12 }),
  shape('star', { x: 104, y: -112, w: 58, points: 4, inner: 0.3, fill: '#FFFFFF' }),
  ...[-146, -112, -70, -22, 34, 84, 132].map((x, i) => shape('ellipse', { x, y: 134 + (i % 3) * 7, w: [13, 8, 16, 9, 14, 8, 12][i]!, fill: i % 2 ? '#FFFFFF' : '#FFC861' })),
];

/** One short word, for effects that are made for titles. */
function word(content: string, color: string): Layer {
  const layer = createTextLayer({ content, fontFamily: 'Montserrat', bold: true }, 10, SIDE);
  layer.text.fontSize.value = 128;
  layer.text.color.value = color;
  return layer;
}

/** The subject wearing the effects. Their settings are meant for 1080p, and this picture is smaller. */
function dressed(effects: Effect[], subject: Subject | undefined, time: number | undefined): Shot {
  // Edges are drawn stronger than life, or they would be lost at the size of a tile.
  for (const e of effects) scaleEffect(e, subject === 'shape' ? 0.65 : SIDE / 1080);
  const stage = { width: SIDE, height: SIDE, background: '#141720' };
  return shoot(
    stage,
    (group) => {
      switch (subject) {
        case 'shape':
          return [paper(), having(star('#FF7A59'), ...effects)];
        case 'text':
          return [paper('#1D2140'), having(word('Text', '#FFFFFF'), ...effects)];
        case 'dark':
          return [having(group(night(), '#07080F'), ...effects)];
        default:
          // On a solid ground: a picture with gaps can't be repeated beyond its edges.
          return [having(group(landscape(), '#14213D'), ...effects)];
      }
    },
    time,
  );
}

/** An effect of a pack on the picture its definition asks for. */
function packShot(type: EffectType): Shot {
  const { params, subject, time } = EFFECTS[type].sample ?? {};
  return dressed([effect(type, params ?? {})], subject, time);
}

/** Pictures for categories whose first effect doesn't speak for the rest. */
const SPOKESMAN: Partial<Record<EffectCategory, EffectType>> = {
  light: 'lensFlare', color: 'duotone', motion: 'echoTrail', particles: 'petals', art: 'crosshatch', repeat: 'gridRepeat', reveal: 'blockDissolve',
};

/** An effect of the category over the right half of our picture. */
function categoryDefault(category: EffectCategory): Shot {
  const type = SPOKESMAN[category] ?? Object.values(EFFECTS).find((e) => e.category === category)?.type;
  if (!type) return shoot(WIDE, (group) => [group(landscape(540))]);
  const { params, time } = EFFECTS[type].sample ?? {};
  const fx = effect(type, params ?? {});
  scaleEffect(fx, SIDE / 1080);
  return shoot(WIDE, (group) => [group(landscape(540)), rightOf(having(group(landscape(540), '#14213D'), fx), 0.4, 540)], time);
}

const made = new Map<string, Shot>();
function once(key: string, make: () => Shot): Shot {
  const known = made.get(key);
  if (known) return known;
  const shot = make();
  made.set(key, shot);
  return shot;
}

export const effectShot = (type: EffectType, preset: string | null = null): Shot =>
  once(`fx:${type}:${preset}`, () =>
    preset ? square((group) => [having(group(landscape()), effect(type, { intensity: 100 }, preset))]) : (EFFECT_SHOTS[type]?.() ?? packShot(type)),
  );
export const categoryShot = (category: EffectCategory): Shot => once(`cat:${category}`, () => CATEGORY_SHOTS[category]?.() ?? categoryDefault(category));

/** What the tile of anything in the menus shows. */
export function itemShot(item: MenuItem): Shot {
  if (item.kind === 'look') return once(item.id, () => dressed(item.steps.map(effectFrom), item.look?.subject, item.look?.time));
  const step = item.steps[0]!;
  return effectShot(step.type, step.preset ?? null);
}

/** The three wide tiles that aren't categories of effects. */
export const looksShot = (): Shot =>
  once('cat:looks', () =>
    shoot(WIDE, (group) => [
      group(landscape(540)),
      ...SHOWN_LOOKS.map((id, i) => {
        const effects = (LOOKS.find((l) => l.id === id)?.steps ?? []).map(effectFrom);
        for (const e of effects) scaleEffect(e, SIDE / 1080);
        return rightOf(having(group(landscape(540), '#14213D'), ...effects), i / 3, 540);
      }),
    ]),
  );
export const filtersShot = (): Shot =>
  once('cat:filters', () => shoot(WIDE, (group) => [group(landscape(540)), rightOf(having(group(landscape(540)), effect('filter', { intensity: 100 }, 'noir')), 0.5, 540)]));
const SHOWN_LOOKS = ['openingTheme', 'mainframe', 'atticReel'];

const ALPHA_EFFECTS: EffectType[] = ['border', 'dropShadow'];
/** The look of a preset on our sample; null if it only moves things. */
export function presetShot(preset: StylePreset): Shot | null {
  const { effects, blendMode, transform } = preset.layer;
  if (!preset.parts.includes('effects') && !preset.parts.includes('fill')) return null;
  const blend: BlendMode = preset.parts.includes('blending') ? blendMode : 'normal';
  const used = preset.parts.includes('effects') ? effects.filter((e) => e.enabled) : [];
  const cutOut = preset.layer.type === 'shape' && preset.parts.includes('fill');
  const outlined = used.some((e) => ALPHA_EFFECTS.includes(e.type));
  return once(`preset:${preset.id}`, () =>
    square((group) => {
      const subject = cutOut || outlined ? star('#FF7A59') : having(group(landscape()));
      if (cutOut && subject.type === 'shape' && preset.layer.type === 'shape') {
        subject.fill = preset.layer.fill;
        subject.stroke = preset.layer.stroke;
      }
      having(subject, ...used);
      subject.blendMode = blend;
      if (preset.parts.includes('blending')) subject.transform.opacity = transform.opacity;
      return [cutOut || outlined ? paper('#D5DAE6') : paper('#20243A'), subject];
    }),
  );
}
