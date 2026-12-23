/**
 * Recording a picture per change on the UI thread, without leaking native memory.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkPicture, SkPictureRecorder } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';

import { release } from '../shaders/runtime';

export type PictureSlot = {
  recorder: SkPictureRecorder;
  /** Replaced pictures, oldest first. */
  retired: SkPicture[];
  /** Inputs of the last recording. */
  seen: readonly unknown[];
  lastError: string;
};

/**
 * A replaced picture is kept for a few more: the canvas may be reading it on the
 * JS thread at that moment (when it mounts), and a disposed one would throw.
 */
const KEEP = 3;

/** JS thread, no GPU involved. What a canvas shows until the first recording. */
export function emptyPicture(): SkPicture {
  const recorder = Skia.PictureRecorder();
  recorder.beginRecording();
  const picture = recorder.finishRecordingAsPicture();
  recorder.dispose();
  return picture;
}

function slotOf(slot: SharedValue<PictureSlot | null>): PictureSlot {
  'worklet';
  let s = slot.value;
  if (s === null) {
    s = { recorder: Skia.PictureRecorder(), retired: [], seen: [], lastError: '' };
    slot.value = s;
  }
  return s;
}

/** True, and remembers `inputs`, unless they are exactly those of the last recording. */
export function inputsChanged(slot: SharedValue<PictureSlot | null>, inputs: readonly unknown[]): boolean {
  'worklet';
  const s = slotOf(slot);
  const { seen } = s;
  let same = seen.length === inputs.length;
  for (let i = 0; same && i < inputs.length; i++) same = seen[i] === inputs[i];
  if (!same) s.seen = inputs;
  return !same;
}

/** Records `draw` and shows the result. An error in it costs one bad frame, not the app. */
export function recordPicture(
  slot: SharedValue<PictureSlot | null>,
  shown: SharedValue<SkPicture>,
  draw: ((canvas: SkCanvas) => void) | null,
): void {
  'worklet';
  const s = slotOf(slot);
  // No cull rect: it would build an R-tree on every frame.
  const canvas = s.recorder.beginRecording();
  try {
    if (draw !== null) draw(canvas);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== s.lastError) console.error(`Preview: ${message}`);
    s.lastError = message;
  }
  const old = shown.value;
  shown.value = s.recorder.finishRecordingAsPicture();
  s.retired.push(old);
  while (s.retired.length > KEEP) release(s.retired.shift());
}

export function releaseSlot(slot: SharedValue<PictureSlot | null>): void {
  'worklet';
  const s = slot.value;
  if (s === null) return;
  slot.value = null;
  for (const picture of s.retired) release(picture);
  release(s.recorder);
}
