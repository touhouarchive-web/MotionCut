import { FilterMode, MipmapMode, Skia, type SkImage, TileMode, useImage } from '@shopify/react-native-skia';
import { useMemo } from 'react';

import { drawScene } from '@/canvas/drawScene';
import { type FontMap, useFontMap } from '@/canvas/fonts';
import { compileScene } from '@/engine/compileScene';
import { clampedSourceTime } from '@/engine/timeMap';
import type { Composition, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useThumbnails } from '@/media/thumbnails';

import { getComp } from '../../state/hooks';
import { clipForEdit } from '../../Timeline/lanes';

const isPicture = (l: Layer | null) => l?.type === 'video' || l?.type === 'image';

let landscape: SkImage | null = null;
/** For a project without pictures: light, dark, colour and edges, so that every look has something to work on. */
function drawnLandscape(): SkImage | null {
  if (landscape) return landscape;
  const side = 240;
  const surface = Skia.Surface.Make(side, side);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 }, { x: 0, y: side }, ['#4F86D9', '#F6C58A', '#E2725B'].map((c) => Skia.Color(c)), [0, 0.6, 1], TileMode.Clamp,
    ),
  );
  canvas.drawPaint(paint);
  paint.setShader(null);
  paint.setColor(Skia.Color('#FFF3CF'));
  canvas.drawCircle(side * 0.68, side * 0.34, side * 0.11, paint);
  const hill = (color: string, points: [number, number][]) => {
    paint.setColor(Skia.Color(color));
    const path = Skia.Path.MakeFromSVGString(
      `M0 ${side} ${points.map(([x, y]) => `L${x * side} ${y * side}`).join(' ')} L${side} ${side} Z`,
    );
    if (path) canvas.drawPath(path, paint);
  };
  hill('#3E5C76', [[0, 0.7], [0.3, 0.46], [0.62, 0.76], [0.8, 0.62], [1, 0.8]]);
  hill('#1D2D44', [[0, 0.86], [0.45, 0.72], [1, 0.92]]);
  surface.flush();
  landscape = surface.makeImageSnapshot();
  return landscape;
}

/** The frame of a project that is made of shapes and text only. */
function drawnFrame(comp: Composition, time: number, fonts: FontMap): SkImage | null {
  const { project } = useProjectStore.getState();
  if (!project || Object.keys(comp.layers).length === 0) return null;
  const scale = 300 / Math.min(comp.width, comp.height);
  const width = Math.round(comp.width * scale);
  const height = Math.round(comp.height * scale);
  const surface = Skia.Surface.Make(width, height);
  if (!surface) return null;
  drawScene({
    canvas: surface.getCanvas(), scene: compileScene(project), compId: comp.id, time, width, height, frames: {}, images: {}, fonts,
    overrides: null,
  });
  surface.flush();
  return surface.makeImageSnapshot();
}

const COPY_SIDE = 640;

/** Playback frees its pictures as soon as their file leaves the project, which one tap on Undo can do. */
function ownCopy(image: SkImage): SkImage | null {
  const scale = Math.min(1, COPY_SIDE / Math.max(image.width(), image.height()));
  const surface = Skia.Surface.Make(Math.max(1, Math.round(image.width() * scale)), Math.max(1, Math.round(image.height() * scale)));
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.scale(scale, scale);
  canvas.drawImageOptions(image, 0, 0, FilterMode.Linear, MipmapMode.Linear);
  surface.flush();
  return surface.makeImageSnapshot();
}

/**
 * The picture that looks are tried on: the frame at the playhead of the given
 * clip, or of the clip on screen, or what the project's shapes and titles look
 * like. Chosen when the panel opens; it doesn't change while someone compares.
 */
export function useSample(layer: Layer | null): SkImage | null {
  const { getTime, images } = usePlayback();
  const fonts = useFontMap();
  const { videoId, times, still, uri, frame } = useMemo(() => {
    const now = getTime();
    const comp = getComp();
    const found = isPicture(layer) ? layer : comp ? clipForEdit(comp, now) : null;
    if (found?.type === 'video') {
      return { videoId: found.assetId, times: [clampedSourceTime(found, now - found.start)], still: null, uri: null, frame: null };
    }
    if (found?.type === 'image') {
      const shown = images.value[found.assetId];
      const decoded = shown ? ownCopy(shown) : null;
      const file = useProjectStore.getState().project?.assets[found.assetId]?.uri ?? null;
      return { videoId: '', times: [], still: decoded, uri: decoded ? null : file, frame: null };
    }
    return { videoId: '', times: [], still: null, uri: null, frame: comp ? { comp, time: now } : null };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [thumb] = useThumbnails(videoId, times, 160);
  const loaded = useImage(thumb ?? uri);
  const drawn = useMemo(() => {
    if (still) return null;
    return (frame && fonts ? drawnFrame(frame.comp, frame.time, fonts) : null) ?? drawnLandscape();
  }, [still, frame, fonts]);
  return still ?? loaded ?? drawn;
}
