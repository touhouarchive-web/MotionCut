import { AlphaType, ColorType, ImageFormat, Skia } from '@shopify/react-native-skia';
import { File, Paths, type Directory } from 'expo-file-system';
import { runOnRuntimeAsync } from 'react-native-worklets';

import { createId } from '@/engine/ids';
import { toPath } from '../../native/paths';
import { mediaRuntime } from '../../native/runtimes';
import { createSyncExtractor, frameToImage, makeSkiaContextCurrent, withDecodeTimeout } from '../../native/skiaVideo';
import { errorText, mediaLog } from '../../playback/log';
import { TILE_SECONDS, unpackHeif } from './heif';

/** Stills are drawn at no more than this anyway, and larger surfaces fail on some phones. */
const MAX_SIDE = 4096;

/**
 * Converts a HEIC or AVIF photo to a JPEG next to it, using the video decoder.
 * null if the file is something else or can't be decoded.
 */
export async function convertHeic(file: File, folder: Directory): Promise<File | null> {
  const photo = unpackHeif(await file.bytes());
  if (!photo) return null;
  const video = new File(Paths.cache, `${createId('photo')}.mp4`);
  try {
    video.write(photo.mp4);
    let shrink = 1;
    while (Math.max(photo.width, photo.height) / shrink > MAX_SIDE) shrink *= 2;
    const duration = photo.tiles * TILE_SECONDS;
    const extractor = createSyncExtractor({
      duration: duration + 1,
      items: [{ id: 'tile', path: toPath(video.uri), compositionStartTime: 0, startTime: 0, duration: duration + 1 }],
    });
    const { tiles, columns, tileWidth, tileHeight, rotation, mirrored } = photo;
    const width = Math.floor(photo.width / shrink);
    const height = Math.floor(photo.height / shrink);
    const format = ImageFormat.JPEG;
    const onePixel = { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul };
    const bytes = await withDecodeTimeout(extractor, 25000, () =>
      runOnRuntimeAsync(mediaRuntime('grab'), () => {
        'worklet';
        if (!makeSkiaContextCurrent()) throw new Error('No GPU context for decoding.');
        extractor.start();
        const turned = rotation === 90 || rotation === 270;
        const outWidth = turned ? height : width;
        const outHeight = turned ? width : height;
        const surface = Skia.Surface.MakeOffscreen(outWidth, outHeight);
        if (!surface) throw new Error('Not enough graphics memory for this photo.');
        const canvas = surface.getCanvas();
        canvas.translate(outWidth / 2, outHeight / 2);
        canvas.rotate(rotation, 0, 0);
        if (mirrored) canvas.scale(-1, 1);
        canvas.translate(-width / 2, -height / 2);
        const paint = Skia.Paint();
        for (let i = 0; i < tiles; i++) {
          const frame = extractor.decodeCompositionFrames(i * TILE_SECONDS + 0.002).tile;
          if (!frame) throw new Error('A part of the photo is missing.');
          // Twice, so that the decoder's GPU context hands over what it has drawn.
          extractor.decodeCompositionFrames(i * TILE_SECONDS + 0.002);
          const image = frameToImage(frame);
          const x = (i % columns) * (tileWidth / shrink);
          const y = Math.floor(i / columns) * (tileHeight / shrink);
          canvas.drawImageRect(
            image,
            Skia.XYWHRect(0, 0, frame.width, frame.height),
            Skia.XYWHRect(x, y, tileWidth / shrink, tileHeight / shrink),
            paint,
          );
          // The next tile goes into the same texture, so wait until this one has been copied.
          surface.flush();
          canvas.readPixels(0, 0, onePixel);
          image.dispose();
        }
        const picture = surface.makeImageSnapshot();
        const encoded = picture.encodeToBytes(format, 95);
        picture.dispose();
        surface.dispose();
        return encoded;
      }),
    );
    const out = new File(folder, `${createId('m')}.jpg`);
    out.write(bytes);
    mediaLog('i', 'import', `converted a ${photo.width}x${photo.height} photo of ${tiles} tiles`);
    return out;
  } catch (e) {
    mediaLog('w', 'import', `photo conversion: ${errorText(e)}`);
    return null;
  } finally {
    if (video.exists) video.delete();
  }
}
