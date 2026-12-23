import { FilterMode, MipmapMode, Skia, type SkImage, TileMode, useImage } from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';

import { compileScene } from '@/engine/compileScene';
import { clampedSourceTime } from '@/engine/timeMap';
import type { Composition, ID, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useThumbnails } from '@/media/thumbnails';

import { fingerprint } from '../../../effects/pictures/fingerprint';
import { afterPainting, type PictureRequest, usePicture } from '../../../effects/pictures/pictures';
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

/** The frame of a project that is made of shapes and text only, made like the tiles: off this thread, and once for the same look. */
function frameRequest(comp: Composition, time: number): PictureRequest | null {
  const { project } = useProjectStore.getState();
  if (!project || Object.keys(comp.layers).length === 0) return null;
  const scale = FRAME_SIDE / Math.min(comp.width, comp.height);
  const scene = compileScene(project);
  return {
    key: `frame-${comp.width}x${comp.height}@${time}-${fingerprint([scene])}`,
    keep: false,
    build: () => ({
      scene, compId: comp.id, time, width: Math.round(comp.width * scale), height: Math.round(comp.height * scale), background: '#000000', images: {},
    }),
  };
}
const FRAME_SIDE = 300;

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
  return useNamedSample(layer).image;
}

type Source = { videoId: ID; times: number[]; still: SkImage | null; uri: string | null; frame: PictureRequest | null; asset: ID };

/** A frame that takes longer than this to load is not waited for. */
const PATIENCE_MS = 1500;

/**
 * The same with a key that tells samples apart: the same moment of the same clip
 * has the same one. `ready`: no better picture is on its way.
 */
export function useNamedSample(layer: Layer | null): { image: SkImage | null; key: string; ready: boolean } {
  const { getTime, images } = usePlayback();
  const { videoId, times, still, uri, frame, asset } = useMemo<Source>(() => {
    const now = getTime();
    const comp = getComp();
    const found = isPicture(layer) ? layer : comp ? clipForEdit(comp, now) : null;
    if (found?.type === 'video') {
      return { videoId: found.assetId, times: [clampedSourceTime(found, now - found.start)], still: null, uri: null, frame: null, asset: '' };
    }
    if (found?.type === 'image') {
      const shown = images.value[found.assetId];
      const decoded = shown ? ownCopy(shown) : null;
      const file = useProjectStore.getState().project?.assets[found.assetId]?.uri ?? null;
      return { videoId: '', times: [], still: decoded, uri: decoded ? null : file, frame: null, asset: found.assetId };
    }
    return { videoId: '', times: [], still: null, uri: null, frame: comp ? frameRequest(comp, now) : null, asset: '' };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [thumb] = useThumbnails(videoId, times, 160);
  // Before all tiles: they need it.
  const painted = usePicture(frame, FIRST);
  const file = thumb ?? uri ?? painted;
  const loaded = useImage(file);
  // The tiles keep what they need of it, but one of them may be drawn at this moment.
  useEffect(() => () => afterPainting(() => still?.dispose()), [still]);
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setPatient(false), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  const waiting = !still && !loaded && (videoId !== '' || uri !== null || frame !== null) && patient;
  const drawn = useMemo(() => (still || loaded || waiting ? null : drawnLandscape()), [still, loaded, waiting]);
  const image = still ?? loaded ?? drawn;
  return { image, key: still ? `still-${asset}` : loaded ? (file ?? '') : 'landscape', ready: image !== null };
}

const FIRST = () => -1;
