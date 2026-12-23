import { useMemo } from 'react';

import { scaleEffect } from '@/engine/canvasScale';
import { EFFECTS } from '@/engine/effectRegistry';
import { effectFrom } from '@/engine/effects/looks';
import { cloneJson } from '@/engine/factories';
import type { Effect, Layer, LayerOf } from '@/engine/types';

import type { MenuItem } from '../../../effects/catalog';
import { fingerprint } from '../../../effects/pictures/fingerprint';
import type { Painting } from '../../../effects/pictures/paint';
import type { PictureRequest } from '../../../effects/pictures/pictures';
import { look } from '../../look';
import { pictureScene, SAMPLE_ID, titleScene } from '../live/scenes';
import { useNamedSample } from '../live/useSample';

/** What the tiles of a panel are tried on. */
export type Stage = { key: string; paint: (item: MenuItem, side: number) => Painting };

/** Off zero, where moving effects may be at rest. */
const TIME = 0.37;
/** Behind a title: whatever its letters stand out from. */
const DARK = '#17181C';
const LIGHT = '#C9CCD3';

/** An effect by itself shows the settings its author chose for this; a look shows its own. */
function effectsOf(item: MenuItem): Effect[] {
  return item.steps.map((step) => effectFrom(item.look ? step : { ...step, params: { ...EFFECTS[step.type].sample?.params, ...step.params } }));
}

/** Edges stronger than life, or they would be lost at the size of a tile. */
function boldEffectsOf(item: MenuItem): Effect[] {
  const effects = effectsOf(item);
  for (const e of effects) if (!item.look && EFFECTS[e.type].sample?.subject === 'shape') scaleEffect(e, 1.8);
  return effects;
}

const timeOf = (item: MenuItem) => item.look?.time ?? EFFECTS[item.steps[0]!.type].sample?.time ?? TIME;

/** These change the outline, so there has to be one. */
function needsOutline(item: MenuItem): boolean {
  if (item.look?.subject) return item.look.subject === 'shape' || item.look.subject === 'text';
  return item.steps.some(({ type }) => {
    const { category, sample } = EFFECTS[type];
    return category === 'edge' || sample?.subject === 'shape';
  });
}

const isDark = (color: string) => {
  const part = (at: number) => parseInt(color.slice(at, at + 2), 16) || 0;
  return color.startsWith('#') && part(1) * 0.3 + part(3) * 0.59 + part(5) * 0.11 < 70;
};

/**
 * For a title its own first word, for anything else the picture at the
 * playhead. null while that picture is on its way.
 */
export function useStage(layer: Layer | null): Stage | null {
  const { image, key, ready } = useNamedSample(layer);
  // The title as it was when the panel opened: tiles that follow every change would never be done.
  const title = useMemo(() => {
    if (layer?.type !== 'text' || layer.text.content.trim() === '') return null;
    const text: LayerOf<'text'>['text'] = cloneJson(layer.text);
    return { text, key: `title-${fingerprint([text])}` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer?.id]);
  return useMemo<Stage | null>(() => {
    if (title) {
      const background = isDark(title.text.color.value) ? LIGHT : DARK;
      return {
        key: title.key,
        paint: (item, side) => {
          const scene = titleScene(title.text, effectsOf(item));
          return { scene, compId: scene.rootCompId, time: timeOf(item), width: side, height: side, background, images: {} };
        },
      };
    }
    if (!ready || !image) return null;
    const size = { width: image.width(), height: image.height() };
    return {
      key,
      paint: (item, side) => {
        const scene = pictureScene(size, (l) => void (l.effects = boldEffectsOf(item)), needsOutline(item));
        return { scene, compId: scene.rootCompId, time: timeOf(item), width: side, height: side, background: look.field, images: { [SAMPLE_ID]: image } };
      },
    };
  }, [title, image, key, ready]);
}

export const requestFor = (stage: Stage, item: MenuItem, side: number): PictureRequest => ({
  key: `${stage.key}|${item.id}|${side}`,
  keep: false,
  build: () => stage.paint(item, side),
});
