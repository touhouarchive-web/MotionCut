import { FilterMode, MipmapMode, Skia, type SkData, type SkImage } from '@shopify/react-native-skia';
import { Platform } from 'react-native';
import { runOnRuntimeAsync } from 'react-native-worklets';

import { mediaRuntime } from '../native/runtimes';

/** Longest side kept of a still image, px. */
export const MAX_STILL_SIDE = 2160;

/** Decodes to plain memory, so that any thread can draw it and none has to decode it. */
function decodeStill(data: SkData, maxSide: number): SkImage {
  'worklet';
  const encoded = Skia.Image.MakeImageFromEncoded(data);
  if (!encoded) throw new Error('This image format is not supported.');
  const w = encoded.width();
  const h = encoded.height();
  const k = Math.min(1, maxSide / Math.max(1, w, h));
  const width = Math.max(1, Math.round(w * k));
  const height = Math.max(1, Math.round(h * k));
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Not enough memory for this image.');
  surface
    .getCanvas()
    .drawImageRectOptions(
      encoded,
      Skia.XYWHRect(0, 0, w, h),
      Skia.XYWHRect(0, 0, width, height),
      FilterMode.Linear,
      k < 1 ? MipmapMode.Linear : MipmapMode.None,
      null,
    );
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  encoded.dispose();
  return image;
}

/** On another thread than the caller's, except in the browser. */
async function decodeOff(data: SkData, maxSide: number): Promise<SkImage> {
  try {
    if (Platform.OS === 'web') return decodeStill(data, maxSide);
    return await runOnRuntimeAsync(mediaRuntime('grab'), decodeStill, data, maxSide);
  } finally {
    data.dispose();
  }
}

/** Loads an image file as an SkImage of at most `maxSide` px. */
export async function loadStill(uri: string, maxSide = MAX_STILL_SIDE): Promise<SkImage> {
  return decodeOff(await Skia.Data.fromURI(uri), maxSide);
}

/** The same for an encoded image in memory. */
export function decodeImage(bytes: Uint8Array, maxSide: number): Promise<SkImage> {
  return decodeOff(Skia.Data.fromBytes(bytes), maxSide);
}
