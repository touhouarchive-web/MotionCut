import type { SkCanvas, SkImage } from '@shopify/react-native-skia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compileScene } from '@/engine/compileScene';
import {
  createComposition, createEffect, createGroupLayer, createImageLayer, createMask, createProject, createShapeLayer,
  createSpecialLayer, createTextLayer, createTrack, createVideoLayer,
} from '@/engine/factories';
import type { Composition, EffectType, ID, Layer, MediaAsset } from '@/engine/types';
import type { FrameMap, ImageMap } from '@/media/types';
import { FakeCanvas, FakeObject, fakeImage } from './effects/fakeSkia';
import { drawScene } from './drawScene';
import type { FontMap } from './fonts';

vi.mock('@shopify/react-native-skia', () => import('./effects/fakeSkia'));

const W = 1080;
const H = 1920;
const PLUS = 12;
const DST_IN = 6;

function stage() {
  const project = createProject({ fps: 30 });
  const root = project.comps[project.rootCompId]!;
  root.width = W;
  root.height = H;
  const frames: FrameMap = {};
  const images: ImageMap = {};
  let n = 0;
  const media = (kind: 'video' | 'image', width: number, height: number): MediaAsset => {
    const asset: MediaAsset = {
      id: `asset${++n}`, kind, name: kind, uri: '', width, height, duration: 10, hasAudio: false, rotation: 0, beats: null,
    };
    project.assets[asset.id] = asset;
    return asset;
  };
  const add = <T extends Layer>(layer: T, comp: Composition = root, trackId?: ID): T => {
    if (trackId === undefined) {
      const track = createTrack('visual');
      comp.tracks.push(track);
      layer.trackId = track.id;
    } else {
      layer.trackId = trackId;
    }
    comp.layers[layer.id] = layer;
    return layer;
  };
  const video = (comp?: Composition, trackId?: ID, prefix = '') => {
    const layer = add(createVideoLayer(media('video', W, H)), comp, trackId);
    frames[prefix + layer.id] = { image: fakeImage(W, H) as unknown as SkImage, width: W, height: H, rotation: 0 };
    return layer;
  };
  const image = (opaque = true) => {
    const asset = media('image', W, H);
    images[asset.id] = fakeImage(W, H, opaque) as unknown as SkImage;
    return add(createImageLayer(asset));
  };
  const text = (content: string) => {
    const layer = createTextLayer();
    layer.text.content = content;
    return add(layer);
  };
  const draw = (time = 0.5, scale = 0.5) => {
    const canvas = new FakeCanvas();
    drawScene({
      canvas: canvas as unknown as SkCanvas, scene: compileScene({ ...project }), compId: root.id, time,
      width: W * scale, height: H * scale, frames, images, fonts: { provider: {} } as FontMap, overrides: null,
    });
    expect(canvas.depth).toBe(1);
    return canvas;
  };
  return { project, root, frames, images, add, video, image, text, draw };
}

const effect = (type: EffectType, params: Record<string, number> = {}) => {
  const e = createEffect(type);
  for (const key of Object.keys(params)) e.params[key]!.value = params[key]!;
  return e;
};

describe('drawScene', () => {
  beforeEach(() => {
    delete (globalThis as { __motionCutCanvas?: unknown }).__motionCutCanvas;
  });

  it('draws a plain video with one call and no layer', () => {
    const s = stage();
    s.video();
    expect(s.draw().drawn()).toEqual(['drawPaint', 'drawImageRectOptions']);
  });

  it('merges colour effects into that one draw', () => {
    const s = stage();
    s.video().effects = [effect('colorAdjust', { contrast: 30 }), effect('vignette'), effect('grain')];
    const canvas = s.draw();
    expect(canvas.drawn()).toEqual(['drawPaint', 'drawRect']);
    expect(canvas.calls.find((c) => c.name === 'drawRect')!.paint!.shader).toBeTruthy();
  });

  it('skips effects that change nothing', () => {
    const s = stage();
    s.video().effects = [effect('colorAdjust'), effect('gaussianBlur', { radius: 0 }), effect('mosaicTile', { columns: 1, rows: 1 })];
    expect(s.draw().drawn()).toEqual(['drawPaint', 'drawImageRectOptions']);
  });

  it('uses one filtered layer for a blur', () => {
    const s = stage();
    s.video().effects = [effect('gaussianBlur', { radius: 40 }), effect('colorAdjust', { contrast: 30 })];
    const canvas = s.draw();
    expect(canvas.drawn()).toEqual(['drawPaint', 'saveLayer', 'drawImageRectOptions']);
    expect(canvas.calls.find((c) => c.name === 'saveLayer')!.paint!.filter).toBeTruthy();
  });

  it('draws nothing for a video frame that has not arrived', () => {
    const s = stage();
    const layer = s.video();
    layer.effects = [effect('glow')];
    delete s.frames[layer.id];
    expect(s.draw().drawn()).toEqual(['drawPaint']);
  });

  it('finds nested frames by full path and by the last group', () => {
    const s = stage();
    const comp = createComposition({ name: 'g', width: W, height: H });
    s.project.comps[comp.id] = comp;
    const group = s.add(createGroupLayer(comp.id, 3));
    const layer = s.video(comp, undefined, `${group.id}/`);
    expect(s.draw().drawn()).toContain('drawImageRectOptions');
    delete s.frames[`${group.id}/${layer.id}`];
    expect(s.draw().drawn()).toEqual(['drawPaint']);
  });

  it('never draws a matte source on its own, visible or hidden', () => {
    for (const visible of [true, false]) {
      const s = stage();
      const picture = s.image();
      const source = s.text('matte');
      source.visible = visible;
      picture.matte = { layerId: source.id, mode: 'alpha' };
      const canvas = s.draw();
      expect(canvas.drawn()).toEqual(['drawPaint', 'saveLayer', 'drawImageRectOptions', 'saveLayer', 'paragraph']);
      expect(canvas.calls.filter((c) => c.name === 'saveLayer')[1]!.paint!.blend).toBe(DST_IN);
    }
  });

  it('draws a matte source normally while the layer that uses it is not there', () => {
    const s = stage();
    const picture = s.image();
    const source = s.text('matte');
    picture.matte = { layerId: source.id, mode: 'alpha' };
    picture.start = 2;
    expect(s.draw().drawn()).toEqual(['drawPaint', 'paragraph']);
  });

  it('hides a layer whose matte is gone for now, and shows it with an inverted one', () => {
    const s = stage();
    const picture = s.image();
    const source = s.text('matte');
    source.start = 2;
    picture.matte = { layerId: source.id, mode: 'luma' };
    expect(s.draw().drawn()).toEqual(['drawPaint']);
    s.root.layers = { ...s.root.layers, [picture.id]: { ...picture, matte: { layerId: source.id, mode: 'lumaInverted' } } };
    expect(s.draw().drawn()).toEqual(['drawPaint', 'drawImageRectOptions']);
  });

  it('survives mattes that point at each other', () => {
    const s = stage();
    const a = s.image();
    const b = s.image();
    a.matte = { layerId: b.id, mode: 'alpha' };
    b.matte = { layerId: a.id, mode: 'alpha' };
    expect(() => s.draw()).not.toThrow();
  });

  it('puts what is below an adjustment into its layer, background included, and nothing above', () => {
    const s = stage();
    s.image();
    (s.add(createSpecialLayer('adjustment')) as Layer).effects = [effect('gaussianBlur')];
    s.text('above');
    const names = s.draw().calls.map((c) => c.name).filter((n) => /^(saveLayer|restore|drawPaint|drawImage.*|paragraph)$/.test(n));
    expect(names.slice(0, 3)).toEqual(['saveLayer', 'drawPaint', 'drawImageRectOptions']);
    expect(names.indexOf('restore')).toBeLessThan(names.indexOf('paragraph'));
  });

  it('opens stacked adjustments outermost first', () => {
    const s = stage();
    s.image();
    for (let i = 0; i < 2; i++) (s.add(createSpecialLayer('adjustment')) as Layer).effects = [effect('gaussianBlur')];
    expect(s.draw().drawn()).toEqual(['saveLayer', 'saveLayer', 'drawPaint', 'drawImageRectOptions']);
  });

  it('adds the two sides of a dissolve to full strength in a layer of their own', () => {
    const s = stage();
    const a = s.video();
    a.duration = 2;
    a.transition = { type: 'dissolve', duration: 1 };
    const b = s.video(s.root, a.trackId);
    b.start = 2;
    const canvas = s.draw(1.75);
    expect(canvas.drawn()).toEqual(['drawPaint', 'saveLayer', 'drawImageRectOptions', 'drawImageRectOptions']);
    const [out, into] = canvas.calls.filter((c) => c.name === 'drawImageRectOptions');
    expect((out!.paint!.alpha as number) + (into!.paint!.alpha as number)).toBeCloseTo(1);
    expect(into!.paint!.blend).toBe(PLUS);
  });

  it('shows the other clip in full when one side of a dissolve has no frame', () => {
    const s = stage();
    const a = s.video();
    a.duration = 2;
    a.transition = { type: 'dissolve', duration: 1 };
    const b = s.video(s.root, a.trackId);
    b.start = 2;
    delete s.frames[b.id];
    const canvas = s.draw(2);
    expect(canvas.calls.find((c) => c.name === 'drawImageRectOptions')!.paint!.alpha).toBeUndefined();
  });

  it('clips hard masks and uses a layer for soft ones', () => {
    const s = stage();
    const layer = s.image();
    const mask = createMask('ellipse', { width: W, height: H });
    layer.masks = [mask];
    expect(s.draw().drawn()).toEqual(['drawPaint', 'drawImageRectOptions']);
    const t = stage();
    const soft = t.image();
    soft.masks = [{ ...mask, feather: { value: 50, keyframes: [] } }];
    expect(t.draw().drawn()).toEqual(['drawPaint', 'saveLayer', 'drawImageRectOptions', 'saveLayer', 'drawPath']);
  });

  it('draws nothing for hidden, empty or off-screen layers', () => {
    const s = stage();
    s.image().transform.opacity.value = 0;
    s.image().transform.x.value = 5000;
    s.image().transform.scaleX.value = 0;
    s.text('   ');
    expect(s.draw().drawn()).toEqual(['drawPaint']);
  });

  it('releases every native object it makes for a frame', () => {
    const s = stage();
    s.video().effects = [effect('glow'), effect('border'), effect('colorAdjust', { hue: 20 })];
    const masked = s.image(false);
    masked.masks = [createMask('star', { width: W, height: H }), { ...createMask('linear', { width: W, height: H }), mode: 'subtract', feather: { value: 30, keyframes: [] } }];
    const shape = s.add(createShapeLayer('star'));
    shape.fill.type = 'radial';
    shape.stroke.enabled = true;
    shape.stroke.trimEnd.value = 0.5;
    const adjust = s.add(createSpecialLayer('adjustment')) as Layer;
    adjust.effects = [effect('zoomBlur')];
    adjust.masks = [createMask('heart', { width: W, height: H })];
    const text = s.text('growing');
    text.text.strokeWidth.value = 4;
    text.text.fontSize.keyframes = [
      { id: 'a', time: 0, value: 20, easing: { type: 'linear' } },
      { id: 'b', time: 3, value: 200, easing: { type: 'linear' } },
    ];
    // Compiled shaders, pooled paints and the text cache stay; they must stop growing.
    for (let i = 0; i < 60; i++) s.draw(i / 30);
    const settled = FakeObject.live;
    for (let i = 60; i < 89; i++) s.draw(i / 30);
    expect(FakeObject.live).toBeLessThanOrEqual(settled + 60);
    for (let i = 0; i < 89; i++) s.draw(i / 30);
    expect(FakeObject.live).toBeLessThanOrEqual(settled + 60);
  });

  it('releases them even when drawing fails', () => {
    const s = stage();
    const layer = s.image();
    layer.effects = [effect('gaussianBlur')];
    s.draw();
    const before = FakeObject.live;
    s.images[layer.assetId] = {
      ...s.images[layer.assetId]!, width: () => W, height: () => H, getImageInfo: () => { throw new Error('gone'); },
    } as unknown as SkImage;
    const shape = createShapeLayer('star');
    s.root.layers = { [shape.id]: shape, ...s.root.layers };
    expect(() => s.draw()).toThrow('gone');
    expect(FakeObject.live).toBeLessThanOrEqual(before);
  });
});
