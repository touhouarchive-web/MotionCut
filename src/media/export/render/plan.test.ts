import { describe, expect, it } from 'vitest';
import { compileScene } from '@/engine/compileScene';
import { evaluateScene } from '@/engine/evaluate';
import { createComposition, createGroupLayer, createImageLayer, createProject, createTrack, createVideoLayer } from '@/engine/factories';
import type { Composition, ID, Layer, MediaAsset, Project } from '@/engine/types';
import { clipInRun, clipSourceTime, type VideoResolver } from '../../playback/clips';
import { decoderLimit, frameAt, nextChange, openRange, planRender, stillSide, usedAssets, type RenderRun } from './plan';

const FPS = 30;

const media = (id: ID, kind: 'video' | 'image', duration = 20): MediaAsset => ({
  id, kind, name: id, uri: `file:///${id}`, width: 1920, height: 1080, duration: kind === 'video' ? duration : 0,
  hasAudio: false, rotation: 0, beats: null,
});

const resolve: VideoResolver = (layer, asset) => ({
  uri: asset.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, fileDuration: asset.duration,
  width: asset.width, height: asset.height, rotation: 0, retime: null,
});

function setup(): { project: Project; root: Composition } {
  const project = createProject({ fps: FPS });
  for (const a of [media('v1', 'video'), media('v2', 'video'), media('i1', 'image')]) project.assets[a.id] = a;
  return { project, root: project.comps[project.rootCompId]! };
}

function put(comp: Composition, layer: Layer, trackId: ID, start: number, duration: number, extra: object = {}): Layer {
  const placed = { ...layer, trackId, start, duration, ...extra } as Layer;
  if (placed.type === 'video') placed.sourceOut = placed.sourceIn + duration;
  comp.layers[placed.id] = placed;
  return placed;
}

const video = (project: Project, id: ID) => createVideoLayer(project.assets[id]!);

describe('planRender', () => {
  it('opens a split clip once and overlapping ones side by side', () => {
    const { project, root } = setup();
    const main = root.tracks[0]!.id;
    const a = put(root, video(project, 'v1'), main, 0, 2);
    const b = put(root, video(project, 'v1'), main, 2, 1, { sourceIn: 2 });
    put(root, video(project, 'v2'), main, 3, 2);
    const over = createTrack('visual');
    root.tracks.push(over);
    put(root, video(project, 'v2'), over.id, 1, 1, { sourceIn: 5 });
    const plan = planRender(compileScene(project), root.id, FPS, resolve);
    expect(plan.frameCount).toBe(150);
    expect(plan.runs.map((r) => [r.firstFrame, r.endFrame, r.clips.length])).toEqual([[0, 90, 2], [30, 60, 1], [90, 150, 1]]);
    expect(plan.runs[0]!.clips.map((c) => c.layerId)).toEqual([a.id, b.id]);
    expect(plan.runs[0]!.fileFrom).toBe(0);
    expect(plan.runs[0]!.fileTo).toBeCloseTo(89 / 30, 6);
  });

  it('has a picture for exactly the frames in which the engine draws a video', () => {
    const { project, root } = setup();
    const main = root.tracks[0]!.id;
    put(root, video(project, 'v1'), main, 0, 2, { transition: { type: 'dissolve', duration: 0.5 } });
    put(root, video(project, 'v2'), main, 2, 1.5, { sourceIn: 3 });
    const inner = createComposition({ name: 'g', width: 500, height: 500, background: 'transparent', tracks: [createTrack('visual')] });
    project.comps[inner.id] = inner;
    put(inner, video(project, 'v2'), inner.tracks[0]!.id, 0.4, 1, { sourceIn: 8 });
    const over = createTrack('visual');
    root.tracks.push(over);
    const group = put(root, createGroupLayer(inner.id, 2), over.id, 1.1, 1.2, { compOffset: 0.3 });

    const scene = compileScene(project);
    const plan = planRender(scene, root.id, FPS, resolve);
    for (let f = 0; f < plan.frameCount; f++) {
      const time = f / FPS;
      const drawn = new Map<string, number>();
      for (const d of evaluateScene(scene, root.id, time, null)) {
        if (d.layer.type === 'video') drawn.set(d.id, d.sourceTime);
        // For one frame after its end, evaluateScene repeats a composition's last frame. That is
        // meant for a resting playhead; inside a group it has no picture, in the preview either.
        if (d.id === group.id && d.sourceTime < scene.comps[inner.id]!.duration - 1e-4) {
          for (const n of evaluateScene(scene, inner.id, d.sourceTime, null)) drawn.set(`${group.id}/${n.id}`, n.sourceTime);
        }
      }
      const decoded = new Map<string, number>();
      for (const r of plan.runs) {
        if (f < r.firstFrame || f >= r.endFrame) continue;
        const clip = clipInRun(r, time);
        for (const key of clip.keys) decoded.set(key, clipSourceTime(clip, time));
      }
      for (const [key, t] of drawn) {
        expect(decoded.has(key), `${key} at frame ${f}`).toBe(true);
        expect(Math.abs(decoded.get(key)! - t)).toBeLessThan(1 / 60);
      }
    }
  });

  it('includes hidden layers that are a matte, and images in groups', () => {
    const { project, root } = setup();
    const main = root.tracks[0]!.id;
    const over = createTrack('visual');
    root.tracks.push(over);
    const matte = put(root, video(project, 'v2'), over.id, 0, 3, { visible: false });
    put(root, createImageLayer(project.assets.i1!), main, 0, 3, { matte: { layerId: matte.id, mode: 'alpha' } });
    const plan = planRender(compileScene(project), root.id, FPS, resolve);
    expect(plan.runs.map((r) => r.id)).toEqual([matte.id]);
    expect(plan.images).toEqual([{ assetId: 'i1', firstFrame: 0, endFrame: 90 }]);
  });

  it('keeps an image that is used again soon, and drops one that is not', () => {
    const { project, root } = setup();
    const main = root.tracks[0]!.id;
    const image = () => createImageLayer(project.assets.i1!);
    put(root, image(), main, 0, 1);
    put(root, image(), main, 5, 1);
    put(root, image(), main, 40, 1);
    const plan = planRender(compileScene(project), root.id, FPS, resolve);
    expect(plan.images.map((u) => [u.firstFrame, u.endFrame])).toEqual([[0, 180], [1200, 1230]]);
    expect(nextChange(plan, 0)).toBe(180);
  });

  it('counts frames without rounding errors', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (let f = 0; f < 5000; f += 7) expect(frameAt(f / fps, fps)).toBe(f);
    }
  });
});

describe('openRange', () => {
  const still = { firstTime: 0, lastTime: 20, pauses: [{ from: 7, to: 12 }] };

  it('starts a little early and ends a little late', () => {
    expect(openRange(5, 8, 20, 0.35, null)).toEqual({ start: 4.65, end: 8.25 });
    expect(openRange(0.1, 3, 20, 0.35, still).start).toBe(0);
  });

  it('goes back to the frame that is still on screen in a recording where nothing moves', () => {
    expect(openRange(11, 11.5, 20, 0.35, still).start).toBeCloseTo(6.65, 6);
    expect(openRange(12, 13, 20, 0.35, still).start).toBeCloseTo(11.65, 6);
  });

  it('always contains a frame, also past the last and before the first one', () => {
    const late = { firstTime: 0.8, lastTime: 4, pauses: [] };
    // The sound of this file goes on until 9 s.
    expect(openRange(8, 8.5, 9, 0.35, late).start).toBeCloseTo(3.65, 6);
    expect(openRange(0, 0.3, 9, 0.35, late).end).toBeGreaterThan(0.8);
  });
});

describe('limits', () => {
  const runs = (...sizes: [number, number][]) => sizes.map(([width, height]) => ({ clips: [{ width, height }] }) as unknown as RenderRun);

  it('opens fewer decoders for larger videos', () => {
    expect(decoderLimit(runs([1920, 1080], [1080, 1920]))).toBe(8);
    expect(decoderLimit(runs([1920, 1080], [3840, 2160]))).toBe(2);
    expect(decoderLimit(runs([7680, 4320]))).toBe(2);
    expect(decoderLimit([])).toBe(8);
  });

  it('loads photos in full, and smaller when many are on screen together', () => {
    const image = (assetId: string, firstFrame: number, endFrame: number) => ({ assetId, firstFrame, endFrame });
    const slides = Array.from({ length: 40 }, (_, i) => image(`s${i}`, i * 90, i * 90 + 90));
    expect(stillSide(slides, 3840)).toBe(3840);
    const collage = Array.from({ length: 40 }, (_, i) => image(`c${i}`, i, 500));
    const side = stillSide(collage, 3840);
    expect(side).toBeLessThan(2000);
    expect(side).toBeGreaterThan(1500);
  });
});

describe('usedAssets', () => {
  it('finds what is seen or heard, in groups and as a hidden matte too', () => {
    const { project, root } = setup();
    for (const id of ['v3', 'v4', 'v5']) project.assets[id] = media(id, 'video');
    const main = root.tracks[0]!.id;
    const hidden = { ...createTrack('visual'), hidden: true };
    const over = createTrack('visual');
    root.tracks.push(over, hidden);
    const matte = put(root, video(project, 'v2'), over.id, 0, 3, { visible: false });
    put(root, video(project, 'v1'), main, 0, 3, { matte: { layerId: matte.id, mode: 'alpha' } });
    put(root, video(project, 'v4'), hidden.id, 0, 3);
    put(root, video(project, 'v5'), over.id, 5, 3, { visible: false });
    const inner = createComposition({ name: 'g', width: 500, height: 500, background: 'transparent', tracks: [createTrack('visual')] });
    project.comps[inner.id] = inner;
    put(inner, video(project, 'v3'), inner.tracks[0]!.id, 0, 1);
    put(root, createGroupLayer(inner.id, 2), over.id, 8, 1);
    expect([...usedAssets(project)].sort()).toEqual(['v1', 'v2', 'v3']);
  });
});
