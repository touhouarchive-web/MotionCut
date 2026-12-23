import { Canvas, ClipOp, createPicture, Picture, type SkCanvas, Skia, type SkImage, type SkSurface } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo, useState } from 'react';
import { PixelRatio } from 'react-native';

import { drawScene } from '@/canvas/drawScene';
import { type FontMap, useFontMap } from '@/canvas/fonts';

import type { Shot } from './scene';

export type PlacedShot = { shot: Shot; x: number; y: number; width: number; height: number };

const DENSITY = PixelRatio.get();
const px = (dp: number) => Math.round(dp * DENSITY);
const rounded = (w: number, h: number, radius: number) => Skia.RRectXY(Skia.XYWHRect(0, 0, w, h), radius * DENSITY, radius * DENSITY);

/** In physical pixels, because effects count them. */
function draw(canvas: SkCanvas, { shot, width, height }: PlacedShot, radius: number, fonts: FontMap): void {
  const w = px(width);
  const h = px(height);
  canvas.clipRRect(rounded(w, h, radius), ClipOp.Intersect, true);
  drawScene({ canvas, scene: shot.scene, compId: shot.compId, time: shot.time, width: w, height: h, frames: {}, images: {}, fonts, overrides: null });
}

/** Finished pictures with effects. Rendering one takes a while; showing it again takes nothing. `null`: it could not be made. */
const finished = new WeakMap<Shot, Map<string, SkImage | null>>();
const sizeKey = (p: PlacedShot, radius: number) => `${px(p.width)}x${px(p.height)}r${radius}`;
const pictureOf = (p: PlacedShot, radius: number) => finished.get(p.shot)?.get(sizeKey(p, radius));

/**
 * One drawing surface for all of them, as big as the biggest so far. In a
 * browser each surface is a graphics context, and those are few.
 */
let easel: { surface: SkSurface; side: number } | null = null;
function surfaceFor(side: number): SkSurface | null {
  if (easel && easel.side >= side) return easel.surface;
  const surface = Skia.Surface.MakeOffscreen(Math.max(side, 600), Math.max(side, 600));
  if (!surface) return null;
  easel?.surface.dispose();
  easel = { surface, side: Math.max(side, 600) };
  return surface;
}

function finish(placed: PlacedShot, radius: number, fonts: FontMap): void {
  const w = px(placed.width);
  const h = px(placed.height);
  let image: SkImage | null = null;
  const surface = surfaceFor(Math.max(w, h));
  if (surface) {
    const canvas = surface.getCanvas();
    canvas.save();
    canvas.clear(Skia.Color('transparent'));
    draw(canvas, placed, radius, fonts);
    canvas.restore();
    surface.flush();
    const snapshot = surface.makeImageSnapshot(Skia.XYWHRect(0, 0, w, h));
    // The canvas that shows it draws on another thread, with another graphics context.
    image = snapshot.makeNonTextureImage();
    snapshot.dispose();
  }
  const sizes = finished.get(placed.shot) ?? new Map<string, SkImage | null>();
  sizes.set(sizeKey(placed, radius), image);
  finished.set(placed.shot, sizes);
}

type Props = {
  shots: readonly PlacedShot[];
  width: number;
  height: number;
  radius?: number;
  /** For pictures with effects: makes them one by one, so that the screen opens at once and never stalls. */
  gradual?: boolean;
};

/** Longer than the slide-in of the panels these grids are on. */
const AFTER_OPENING = 220;

/** Many small pictures on one canvas, drawn by the app's own compositor. Buttons go on top of it. */
export const ShotGrid = memo(function ShotGrid({ shots, width, height, radius = 5, gradual = false }: Props) {
  const fonts = useFontMap();
  const [ready, setReady] = useState(0);

  useEffect(() => {
    if (!gradual || !fonts) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const missing = shots.find((p) => pictureOf(p, radius) === undefined);
      if (!missing) return;
      finish(missing, radius, fonts);
      setReady((n) => n + 1);
      timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, AFTER_OPENING);
    return () => clearTimeout(timer);
  }, [fonts, gradual, radius, shots]);

  const picture = useMemo(() => {
    if (!fonts || shots.length === 0) return null;
    const empty = Skia.Paint();
    empty.setColor(Skia.Color('#2B2E3D'));
    return createPicture((canvas) => {
      canvas.scale(1 / DENSITY, 1 / DENSITY);
      for (const placed of shots) {
        canvas.save();
        canvas.translate(px(placed.x), px(placed.y));
        const image = gradual ? pictureOf(placed, radius) : null;
        if (image) canvas.drawImage(image, 0, 0);
        else if (image === undefined) canvas.drawRRect(rounded(px(placed.width), px(placed.height), radius), empty);
        else draw(canvas, placed, radius, fonts);
        canvas.restore();
      }
    });
    // `ready` counts the pictures that were finished since the last time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fonts, gradual, radius, ready, shots]);

  if (!picture) return null;
  return (
    // One plain object: in a browser, Skia hands it to the DOM as it is.
    <Canvas style={{ position: 'absolute', left: 0, top: 0, width, height }} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
});
