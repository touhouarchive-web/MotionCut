/**
 * What an export needs open at which frame. Pure. Clips come from the same code
 * as the preview's, so both show the same frame at the same time.
 */
import type { Composition, ID, Layer, Project, Scene, SceneComp } from '@/engine/types';
import type { Mp4Video } from '../audio/mp4';
import {
  buildRuns,
  clipInRun,
  clipSourceTime,
  collectVideoClips,
  type VideoResolver,
  type VideoRun,
} from '../../playback/clips';

/** Matches evaluateScene: a layer is on screen while start - ε <= t < end - ε. */
const EPS = 1e-4;

/** On screen in frames [firstFrame, endFrame). */
type FrameSpan = { firstFrame: number; endFrame: number };

export type RenderRun = VideoRun &
  FrameSpan & {
    /** File times of the first and last frame it shows. */
    fileFrom: number;
    fileTo: number;
  };
export type ImageUse = FrameSpan & { assetId: ID };

export type RenderPlan = {
  fps: number;
  frameCount: number;
  runs: RenderRun[];
  images: ImageUse[];
};

/** First frame shown at or after `time`. */
export function frameAt(time: number, fps: number): number {
  return Math.max(0, Math.ceil((time - EPS) * fps - 1e-9));
}

function frameSpan(from: number, to: number, fps: number, frameCount: number): FrameSpan | null {
  const firstFrame = frameAt(from, fps);
  const endFrame = Number.isFinite(to) ? Math.min(frameCount, frameAt(to, fps)) : frameCount;
  return endFrame > firstFrame ? { firstFrame, endFrame } : null;
}

/** When each still image is on screen, with uses that overlap or nearly touch merged. */
function collectImages(scene: Scene, compId: ID, fps: number, frameCount: number): ImageUse[] {
  const spans = new Map<ID, FrameSpan[]>();
  const visit = (id: ID, shift: number, from: number, to: number, depth: number): void => {
    const comp: SceneComp | undefined = scene.comps[id];
    if (!comp || depth > 8) return;
    const ids = new Set(comp.order);
    // Matte sources are usually hidden, but still drawn.
    for (const layerId of comp.order) {
      const matte = comp.layers[layerId]?.matte;
      if (matte) ids.add(matte.layerId);
    }
    for (const layerId of ids) {
      const layer: Layer | undefined = comp.layers[layerId] ?? comp.parents[layerId];
      const range = comp.ranges[layerId];
      if (!layer || !range) continue;
      const start = Math.max(from, range.start + shift);
      const end = Math.min(to, range.end + shift);
      if (end <= start) continue;
      if (layer.type === 'group') {
        visit(layer.compId, layer.start + shift - layer.compOffset, start, end, depth + 1);
      } else if (layer.type === 'image') {
        const span = frameSpan(start, end, fps, frameCount);
        if (span) spans.set(layer.assetId, [...(spans.get(layer.assetId) ?? []), span]);
      }
    }
  };
  visit(compId, 0, 0, Infinity, 0);

  const out: ImageUse[] = [];
  for (const [assetId, list] of spans) {
    list.sort((a, b) => a.firstFrame - b.firstFrame);
    let current: ImageUse | null = null;
    for (const span of list) {
      // Keeping an image for a few seconds is cheaper than loading it again.
      if (current && span.firstFrame <= current.endFrame + fps * 10) {
        current.endFrame = Math.max(current.endFrame, span.endFrame);
      } else {
        current = { assetId, ...span };
        out.push(current);
      }
    }
  }
  return out;
}

export function planRender(scene: Scene, compId: ID, fps: number, resolve: VideoResolver): RenderPlan {
  const comp = scene.comps[compId];
  const frameCount = comp ? Math.max(1, frameAt(comp.duration, fps)) : 0;
  const runs: RenderRun[] = [];
  for (const run of buildRuns(collectVideoClips(scene, compId, resolve))) {
    const span = frameSpan(run.from, run.to, fps, frameCount);
    if (!span) continue;
    const first = span.firstFrame / fps;
    const last = (span.endFrame - 1) / fps;
    runs.push({
      ...run,
      ...span,
      fileFrom: clipSourceTime(clipInRun(run, first), first),
      fileTo: clipSourceTime(clipInRun(run, last), last),
    });
  }
  return { fps, frameCount, runs, images: collectImages(scene, compId, fps, frameCount) };
}

/** Next frame after `frame` at which something has to be opened or closed. */
export function nextChange(plan: RenderPlan, frame: number): number {
  let next = plan.frameCount;
  for (const use of [...plan.runs, ...plan.images]) {
    if (use.firstFrame > frame && use.firstFrame < next) next = use.firstFrame;
    if (use.endFrame > frame && use.endFrame < next) next = use.endFrame;
  }
  return next;
}

// ───────────── Opening files ─────────────

/** When a file's frames are shown, as far as opening it in the right place depends on it. */
export type FrameTiming = Pick<Mp4Video, 'firstTime' | 'lastTime' | 'pauses'>;

/**
 * The part of a file to open for showing [from, to]. The decoder library waits for
 * ever when that part holds no frame, and shows a later frame too early when it
 * doesn't hold the one on screen at `from`. Screen recordings store no frames while
 * nothing moves, so that one can be many seconds back.
 */
export function openRange(
  from: number,
  to: number,
  fileDuration: number,
  lookback: number,
  timing: FrameTiming | null,
): { start: number; end: number } {
  let shown = fileDuration > 0 ? Math.min(from, fileDuration) : from;
  let end = Math.max(from, to);
  if (timing) {
    shown = Math.min(shown, timing.lastTime);
    const pause = timing.pauses.find((p) => p.from <= shown && shown < p.to);
    if (pause) shown = pause.from;
    end = Math.max(end, timing.firstTime);
  }
  return { start: Math.max(0, shown - lookback), end: end + 0.25 };
}

/** Two 4K videos at once, or eight in 1080p: more could make Android stop the app for its memory use. */
const DECODER_PIXELS = 2 * 3840 * 2160;

/** Videos to decode at the same time to begin with. The render loop finds out if the phone can do less. */
export function decoderLimit(runs: RenderRun[]): number {
  const largest = Math.max(1, ...runs.map((r) => r.clips[0]!.width * r.clips[0]!.height));
  return Math.max(2, Math.min(8, Math.floor(DECODER_PIXELS / largest)));
}

const STILL_BYTES = 400e6;

/** Longest side to load photos at: `wanted`, or less if many are on screen together. */
export function stillSide(images: ImageUse[], wanted: number): number {
  let most = 1;
  for (const use of images) {
    most = Math.max(most, images.filter((o) => o.firstFrame <= use.firstFrame && use.firstFrame < o.endFrame).length);
  }
  // Four bytes for each pixel of a 4:3 picture.
  return Math.min(wanted, Math.floor(Math.sqrt(STILL_BYTES / (most * 3))));
}

// ───────────── Files in use ─────────────

/** Assets that are seen or heard in the finished video, hidden layers that serve as a matte included. */
export function usedAssets(project: Project): Set<ID> {
  const out = new Set<ID>();
  const visited = new Set<ID>();
  const visit = (compId: ID): void => {
    const comp: Composition | undefined = project.comps[compId];
    if (!comp || visited.has(compId)) return;
    visited.add(compId);
    const tracks = new Map(comp.tracks.map((t) => [t.id, t]));
    const shown = Object.values(comp.layers).filter((l) => l.visible && !tracks.get(l.trackId)?.hidden);
    const mattes = shown.flatMap((l) => (l.matte ? (comp.layers[l.matte.layerId] ?? []) : []));
    for (const layer of [...shown, ...mattes]) {
      if (layer.type === 'group') visit(layer.compId);
      else if (layer.type === 'video' || layer.type === 'image') out.add(layer.assetId);
      else if (layer.type === 'audio' && !layer.muted && !tracks.get(layer.trackId)?.muted) out.add(layer.assetId);
    }
  };
  visit(project.rootCompId);
  return out;
}
