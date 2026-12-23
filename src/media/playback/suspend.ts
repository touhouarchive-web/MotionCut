/**
 * Lets other work, such as an export, take the phone's video decoders. The
 * preview keeps the picture it is showing and reopens its files afterwards.
 */
type Suspend = () => () => void;

let suspendPreview: Suspend | null = null;

export function registerPreview(suspend: Suspend): () => void {
  suspendPreview = suspend;
  return () => {
    if (suspendPreview === suspend) suspendPreview = null;
  };
}

/** Closes the preview's decoders until the returned function is called. Safe without a preview. */
export function releasePreviewDecoders(): () => void {
  return suspendPreview?.() ?? (() => undefined);
}

let playing = false;

export function setPreviewPlaying(now: boolean): void {
  playing = now;
}

/** While true, background work that needs the graphics chip should take it easy. */
export function isPreviewPlaying(): boolean {
  return playing;
}
