/**
 * Which media files play when, for one composition, with nested groups
 * flattened into its time. Pure: preview and export both build on it, so a
 * clip is heard and seen in the same place in both.
 */
import { clampedSourceTime, type TimedLayer } from '@/engine/timeMap';
import type {
  AudioLayer,
  Composition,
  ID,
  Layer,
  MediaAsset,
  Project,
  Scene,
  SceneComp,
  VideoLayer,
} from '@/engine/types';

/** What to open for a video layer. */
export type VideoSource = {
  uri: string;
  /** File times shown at the clip's first and last instant when it plays at 1x. */
  srcIn: number;
  srcOut: number;
  /** Length of the file, seconds. */
  fileDuration: number;
  /** Upright display size, and the rotation stored in the file. */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  /**
   * Set while no 1x file exists for a retimed or reversed clip: `uri` is then
   * the original, and this maps clip time to its time.
   */
  retime: TimedLayer | null;
};

export type VideoClip = VideoSource & {
  /** Key(s) in `playback.frames`. */
  keys: string[];
  layerId: ID;
  assetId: ID;
  /** Track, including the path of groups it is in. */
  lane: string;
  /** Stacking order, 0 = bottom. */
  z: number;
  /** Visible in [from, to): wider than [start, end) during transitions. */
  from: number;
  to: number;
  /** The clip's own time range; the picture moves only inside it. */
  start: number;
  end: number;
  /** Composition time of clip-local 0. Differs from `start` when a group cuts off the clip's beginning. */
  origin: number;
};

/** What to open for the sound of a video or audio layer. `volume` is 0..1. */
export type AudioSource = { uri: string; srcIn: number; srcOut: number; volume: number };

export type AudioClip = AudioSource & {
  /** Layers heard in it, first to last. More than one after a split that changed nothing. */
  layerIds: ID[];
  start: number;
  end: number;
};

export type VideoResolver = (layer: VideoLayer, asset: MediaAsset) => VideoSource | null;
export type AudioResolver = (layer: VideoLayer | AudioLayer, asset: MediaAsset) => AudioSource | null;

const EPS = 1e-4;
/** Two pieces of one file are the same stream if they join within this many seconds. */
const JOIN_EPS = 0.0015;
const MAX_DEPTH = 8;

/** File time to show at composition time `t`. */
export function clipSourceTime(clip: VideoClip, t: number): number {
  'worklet';
  const inside = t < clip.start ? clip.start : t > clip.end ? clip.end : t;
  const local = inside - clip.origin;
  if (clip.retime) return clampedSourceTime(clip.retime, local);
  const last = clip.srcOut - Math.min(1 / 120, (clip.srcOut - clip.srcIn) / 2);
  const s = clip.srcIn + local;
  return s > last ? last : s > clip.srcIn ? s : clip.srcIn;
}

/** The end of a composition shows its last frame (as in evaluateScene), so decode that one. */
export function shownTime(time: number, duration: number, fps: number): number {
  'worklet';
  return time >= duration - EPS ? Math.max(0, duration - 0.5 / fps) : Math.max(0, time);
}

type Span = { from: number; to: number };

type Nesting = {
  /** Ids of the groups we are inside, outermost first. */
  path: ID[];
  /** Added to nested times to get times in the outer composition. */
  shift: number;
  /** Where the enclosing groups are visible, and where they move. */
  visible: Span;
  moving: Span;
};

const ROOT: Nesting = {
  path: [],
  shift: 0,
  visible: { from: 0, to: Number.POSITIVE_INFINITY },
  moving: { from: 0, to: Number.POSITIVE_INFINITY },
};

function matteSources(comp: SceneComp): Set<ID> {
  const out = new Set<ID>();
  for (const id of comp.order) {
    const matte = comp.layers[id]?.matte;
    if (matte) out.add(matte.layerId);
  }
  return out;
}

/** Video layers of a composition, bottom to top, including hidden ones that serve as a matte. */
export function collectVideoClips(scene: Scene, compId: ID, resolve: VideoResolver): VideoClip[] {
  const out: VideoClip[] = [];

  const visit = (id: ID, nest: Nesting): void => {
    const comp = scene.comps[id];
    if (!comp || nest.path.length > MAX_DEPTH) return;
    const mattes = matteSources(comp);
    const ids = comp.order.slice();
    for (const matteId of mattes) if (!comp.layers[matteId]) ids.push(matteId);

    for (const layerId of ids) {
      const layer: Layer | undefined = comp.layers[layerId] ?? comp.parents[layerId];
      const range = comp.ranges[layerId];
      if (!layer || !range || (layer.type !== 'video' && layer.type !== 'group')) continue;
      const from = Math.max(range.start + nest.shift, nest.visible.from);
      const to = Math.min(range.end + nest.shift, nest.visible.to);
      const start = Math.max(layer.start + nest.shift, nest.moving.from);
      const end = Math.min(layer.start + layer.duration + nest.shift, nest.moving.to);
      if (to - from < EPS || end - start < EPS) continue;

      if (layer.type === 'group') {
        visit(layer.compId, {
          path: [...nest.path, layer.id],
          shift: layer.start + nest.shift - layer.compOffset,
          visible: { from, to },
          moving: { from: start, to: end },
        });
        continue;
      }
      const asset = scene.assets[layer.assetId];
      const source = asset ? resolve(layer, asset) : null;
      if (!source) continue;
      out.push({
        ...source,
        keys: frameKeys(nest.path, layer.id),
        layerId: layer.id,
        assetId: layer.assetId,
        lane: [...nest.path, layer.trackId].join('/'),
        z: out.length,
        from,
        to,
        start,
        end,
        origin: layer.start + nest.shift,
      });
    }
  };

  visit(compId, ROOT);
  return out;
}

/** The layer's id, or `${groupId}/${layerId}`; deeper nesting is listed under its full path too. */
export function frameKeys(path: ID[], layerId: ID): string[] {
  const parent = path[path.length - 1];
  if (parent === undefined) return [layerId];
  const near = `${parent}/${layerId}`;
  return path.length > 1 ? [near, [...path, layerId].join('/')] : [near];
}

/** Everything audible in a composition: audio layers and the sound of video clips. */
export function collectAudioClips(project: Project, compId: ID, resolve: AudioResolver): AudioClip[] {
  const out: AudioClip[] = [];

  const visit = (id: ID, nest: Nesting): void => {
    const comp: Composition | undefined = project.comps[id];
    if (!comp || nest.path.length > MAX_DEPTH) return;
    const silent = new Set<ID>();
    for (const track of comp.tracks) {
      const primaryOff = project.primaryMuted && track.kind === 'primary' && id === project.rootCompId;
      if (track.muted || track.hidden || primaryOff) silent.add(track.id);
    }
    for (const layer of Object.values(comp.layers)) {
      if (!layer.visible || silent.has(layer.trackId)) continue;
      const origin = layer.start + nest.shift;
      const start = Math.max(origin, nest.moving.from);
      const end = Math.min(origin + layer.duration, nest.moving.to);
      if (end - start < 0.005) continue;
      if (layer.type === 'group') {
        // A group holding itself (pasted into its own contents) never ends.
        if (nest.path.includes(layer.id)) continue;
        visit(layer.compId, {
          path: [...nest.path, layer.id],
          shift: origin - layer.compOffset,
          visible: ROOT.visible,
          moving: { from: start, to: end },
        });
        continue;
      }
      if ((layer.type !== 'video' && layer.type !== 'audio') || layer.muted) continue;
      const asset = project.assets[layer.assetId];
      if (!asset || (layer.type === 'video' && !asset.hasAudio)) continue;
      const source = resolve(layer, asset);
      if (!source || source.volume <= 0) continue;
      const srcIn = source.srcIn + (start - origin);
      const srcOut = Math.min(source.srcOut, srcIn + (end - start));
      if (srcOut - srcIn < 0.005) continue;
      out.push({ uri: source.uri, volume: Math.min(1, source.volume), srcIn, srcOut, layerIds: [layer.id], start, end: start + (srcOut - srcIn) });
    }
  };

  visit(compId, ROOT);
  return joinAudio(out);
}

/** Joins clips that continue each other exactly, so a split makes no gap or click. */
export function joinAudio(clips: AudioClip[]): AudioClip[] {
  const sorted = clips.slice().sort((a, b) => a.start - b.start || a.srcIn - b.srcIn);
  const out: AudioClip[] = [];
  for (const clip of sorted) {
    const before = out.find(
      (c) =>
        c.uri === clip.uri &&
        c.volume === clip.volume &&
        Math.abs(c.end - clip.start) < JOIN_EPS &&
        Math.abs(c.srcOut - clip.srcIn) < JOIN_EPS,
    );
    if (before) {
      before.end = clip.end;
      before.srcOut = clip.srcOut;
      before.layerIds = [...before.layerIds, ...clip.layerIds];
    } else {
      out.push({ ...clip });
    }
  }
  return out;
}

/** Clips of one file that one decoder can play through without a seek. */
export type VideoRun = {
  id: string;
  clips: VideoClip[];
  uri: string;
  from: number;
  to: number;
  z: number;
};

/**
 * Groups clips into runs. A clip joins the run before it when both the file
 * position and the timeline continue (a split), and they aren't on screen
 * together (a transition between them needs two different frames).
 */
export function buildRuns(clips: VideoClip[]): VideoRun[] {
  const runs: VideoRun[] = [];
  const openByLane = new Map<string, VideoRun>();
  for (const clip of clips.slice().sort((a, b) => a.from - b.from || a.z - b.z)) {
    const run = openByLane.get(clip.lane);
    const last = run?.clips[run.clips.length - 1];
    if (
      run &&
      last &&
      last.uri === clip.uri &&
      !last.retime &&
      !clip.retime &&
      last.to <= clip.from + EPS &&
      Math.abs(last.end - clip.start) < JOIN_EPS &&
      Math.abs(last.srcOut - clip.srcIn) < JOIN_EPS
    ) {
      run.clips.push(clip);
      run.to = clip.to;
      continue;
    }
    const next: VideoRun = {
      id: clip.keys[clip.keys.length - 1]!,
      clips: [clip],
      uri: clip.uri,
      from: clip.from,
      to: clip.to,
      z: clip.z,
    };
    runs.push(next);
    openByLane.set(clip.lane, next);
  }
  return runs;
}

/** The clip of a run at time `t`; the first before it, the last after it. */
export function clipInRun(run: VideoRun, t: number): VideoClip {
  'worklet';
  const clips = run.clips;
  let i = 0;
  while (i < clips.length - 1 && t >= clips[i + 1]!.from - EPS) i++;
  return clips[i]!;
}
