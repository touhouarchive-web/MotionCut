import type {
  ExportOptions,
  RNSkiaVideoModule,
  VideoComposition,
  VideoCompositionFramesExtractor,
  VideoCompositionFramesExtractorSync,
  VideoCompositionItem,
  VideoEncoder,
  VideoFrame,
} from '@azzapp/react-native-skia-video';
import type { SkImage } from '@shopify/react-native-skia';

/** Browser twin: there is no decoder or encoder, so video layers stay empty. */
export type {
  ExportOptions,
  VideoComposition,
  VideoCompositionFramesExtractor,
  VideoCompositionFramesExtractorSync,
  VideoCompositionItem,
  VideoEncoder,
  VideoFrame,
};

export type PreviewExtractor = Omit<VideoCompositionFramesExtractor, 'decodeCompositionFrames'> & {
  decodeCompositionFrames(): Record<string, VideoFrame & { timestamp: number }>;
  readonly frameTime: number;
};

const MESSAGE = 'Video is not available in the browser.';

export const skiaVideo: RNSkiaVideoModule | null = null;

export function skiaVideoLoadError(): string | null {
  return MESSAGE;
}

export function createFramesExtractor(_composition: VideoComposition): PreviewExtractor {
  throw new Error(MESSAGE);
}

export function createSyncExtractor(_composition: VideoComposition): VideoCompositionFramesExtractorSync {
  throw new Error(MESSAGE);
}

export function createEncoder(
  _api: RNSkiaVideoModule,
  _options: ExportOptions,
  _composition: VideoComposition | null,
): VideoEncoder {
  'worklet';
  throw new Error('Video is not available in the browser.');
}

export type EncoderConfig = {
  encoderName: string;
  hardwareAccelerated: boolean;
  width: number;
  height: number;
  frameRate: number;
  bitRate: number;
};

export function encoderConfigs(
  _width: number,
  _height: number,
  _frameRate: number,
  _bitRate: number,
): EncoderConfig[] {
  return [];
}

export function videoDecoderLimit(cap: number): number {
  return cap;
}

export function frameToImage(_frame: VideoFrame, _recycle?: SkImage): SkImage {
  'worklet';
  throw new Error('Video is not available in the browser.');
}

export function decodeSyncFrame(
  _extractor: VideoCompositionFramesExtractorSync,
  _itemId: string,
  _time: number,
): VideoFrame | undefined {
  'worklet';
  return undefined;
}

export function makeSkiaContextCurrent(): boolean {
  'worklet';
  return true;
}

export function copyToGpu(image: SkImage, _width: number, _height: number): SkImage | null {
  'worklet';
  return image;
}

export async function withDecodeTimeout<T>(
  extractor: { dispose: () => void },
  _ms: number,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } finally {
    extractor.dispose();
  }
}

export type GrabOptions = {
  maxSide?: number;
  source?: { width: number; height: number; rotation: 0 | 90 | 180 | 270 };
  format?: 'jpeg' | 'png';
  quality?: number;
};

export function decodeSize(
  _source: { width: number; height: number; rotation: 0 | 90 | 180 | 270 },
  _maxSide: number,
): { width: number; height: number } | undefined {
  return undefined;
}

export function grabFrame(
  _uri: string,
  _time: number,
  _opts: GrabOptions = {},
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  return Promise.reject(new Error(MESSAGE));
}

export function grabFrameToFile(
  _uri: string,
  _time: number,
  _outPath: string,
  _opts: GrabOptions = {},
): Promise<{ width: number; height: number }> {
  return Promise.reject(new Error(MESSAGE));
}
