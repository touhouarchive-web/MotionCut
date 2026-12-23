import { Canvas, ClipOp, Picture, Skia } from '@shopify/react-native-skia';
import { memo, useEffect, useState } from 'react';
import { PixelRatio } from 'react-native';
import { type SharedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { drawScene } from '@/canvas/drawScene';
import { type FontMap, useFontMap } from '@/canvas/fonts';
import { emptyPicture, type PictureSlot, recordPicture, releaseSlot } from '@/canvas/overlay/picture';

import type { Painting } from './pictures/paint';

/** Small pictures look smooth enough at this pace, and the phone stays cool. */
const FRAME_MS = 48;
const DENSITY = PixelRatio.get();

type Props = {
  painting: Painting;
  /** On the screen, dp. */
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
};

/** One tile that moves, laid over its still picture. There is never more than one. */
export const Spotlight = memo(function Spotlight(props: Props) {
  const fonts = useFontMap();
  return fonts ? <Stage {...props} fonts={fonts} /> : null;
});

function Stage({ painting, left, top, width, height, radius, fonts }: Props & { fonts: FontMap }) {
  const [nothing] = useState(emptyPicture);
  const picture = useSharedValue(nothing);
  const slot = useSharedValue<PictureSlot | null>(null);
  const drawnAt = useSharedValue(-1e9);
  useFrameCallback(({ timeSinceFirstFrame: now }) => {
    if (now - drawnAt.value < FRAME_MS) return;
    drawnAt.value = now;
    const { scene, compId, time, background, images } = painting;
    const w = Math.round(width * DENSITY);
    const h = Math.round(height * DENSITY);
    recordPicture(slot, picture, (canvas) => {
      canvas.scale(1 / DENSITY, 1 / DENSITY);
      canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, w, h), radius * DENSITY, radius * DENSITY), ClipOp.Intersect, true);
      canvas.drawColor(Skia.Color(background));
      drawScene({ canvas, scene, compId, time: time + now / 1000, width: w, height: h, frames: {}, images, fonts, overrides: null });
    });
  });
  useEffect(() => () => scheduleOnUI(free, slot), [slot]);
  return (
    <Canvas style={{ position: 'absolute', left, top, width, height }} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
}

function free(slot: SharedValue<PictureSlot | null>): void {
  'worklet';
  releaseSlot(slot);
}
