import { sourceToTimeline } from '@/engine/timeMap';
import type { Layer } from '@/engine/types';

export type TrimLimits = {
  /** Composition times each edge may be dragged to. */
  start: { min: number; max: number };
  end: { min: number; max: number };
  /** Material left beyond each end, timeline seconds; Infinity for layers without a source. */
  head: number;
  tail: number;
};

const EPS = 1e-6;

/**
 * How far a clip's edges can move. The same limits as the engine's `trimLayer`,
 * so that the bar never shows a length that the commit would take back: one
 * frame stays, the media can't run out (rounded to whole frames), and on an
 * ordinary track the neighbours are in the way.
 *
 * On a magnetic track the clip slides back into its place after the trim, so
 * there neighbours give way and the start may even pass 0.
 */
export function trimLimits(
  layer: Layer,
  options: { assetDuration: number; fps: number; magnetic: boolean; previousEnd: number; nextStart: number },
): TrimLimits {
  const { assetDuration, fps, magnetic, previousEnd, nextStart } = options;
  let head = Infinity;
  let tail = Infinity;
  if (layer.type === 'group') {
    head = layer.compOffset;
  } else if (layer.type === 'video' || layer.type === 'audio') {
    const length = Math.max(assetDuration, layer.sourceOut);
    head = Math.max(0, -sourceToTimeline(layer, layer.reversed ? length : 0));
    tail = Math.max(0, sourceToTimeline(layer, layer.reversed ? 0 : length) - layer.duration);
  }
  const { start } = layer;
  const end = start + layer.duration;
  const shortest = Math.min(1 / fps, layer.duration);

  const earliest = start - head;
  const before = magnetic ? -Infinity : Math.max(0, previousEnd);
  const min = before >= earliest ? before : Math.min(Math.ceil(earliest * fps - EPS) / fps, Math.max(start, earliest));

  const latest = end + tail;
  const after = magnetic ? Infinity : nextStart;
  const max = after <= latest ? after : Math.max(Math.floor(latest * fps + EPS) / fps, Math.min(end, latest));

  return {
    start: { min: Math.min(min, start), max: end - shortest },
    end: { min: start + shortest, max: Math.max(max, end) },
    head,
    tail,
  };
}
