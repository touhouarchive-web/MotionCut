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
  const fonts = { provider: {} } as FontMap;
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
  const draw = (time = 0.5, scale = 0.5, options: { quality?: number; keepPixels?: number; moving?: boolean } = {}) => {
    const canvas = new FakeCanvas();
    drawScene({
      canvas: canvas as unknown as SkCanvas, scene: compileScene({ ...project }), compId: root.id, time,
      width: W * scale, height: H * scale, frames, images, fonts, overrides: null, ...options,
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
    delete (globalThis as { __motionCutLayers?: unknown }).__motionCutLayers;
  });

  it('draws a plain video with one call and no layer', () => {
    const s = stage();
    s.video();
    expect(s.draw().drawn()).toEqual(['drawColor', 'drawImageRectOptions']);
  });

  it('gives pictures shown much smaller mipmaps, videos in a running preview only when tiny', () => {
    const s = stage();
    s.video();
    s.image();
    const draws = (scale: number, options = {}) => s.draw(0.5, scale, options).calls.map((c) => c.name).filter((n) => n.startsWith('drawImage'));
    expect(draws(0.5)).toEqual(['drawImageRectOptions', 'drawImageOptions']);
    expect(draws(0.3)).toEqual(['drawImageOptions', 'drawImageOptions']);
    expect(draws(0.31, { moving: true })[0]).toBe('drawImageRectOptions');
    expect(draws(0.15, { moving: true })[0]).toBe('drawImageOptions');
    expect(draws(0.16, { moving: true, quality: 0.75 })[0]).toBe('drawImageRectOptions');
  });

  it('draws borders and shadows of a plain picture as shapes beneath it', () => {
    const s = stage();
    const layer = s.video();
    layer.transform.scaleX.value = layer.transform.scaleY.value = 0.5;
    layer.effects = [effect('border'), effect('dropShadow')];
    const canvas = s.draw(0.5, 1);
    expect(canvas.drawn()).toEqual(['drawColor', 'drawRRect', 'drawRRect', 'drawImageRectOptions']);
    const [shadow, border] = canvas.calls.filter((c) => c.name === 'drawRRect');
    expect((shadow!.paint!.maskFilter as FakeObject).kind).toBe('maskBlur');
    expect(border!.paint!.maskFilter).toBeFalsy();
    // Colours of the picture come first; anything else needs the filters.
    layer.effects = [effect('colorAdjust', { contrast: 20 }), effect('border')];
    s.root.layers = { ...s.root.layers, [layer.id]: { ...layer } };
    expect(s.draw(0.5, 1).drawn()).toEqual(['drawColor', 'drawRRect', 'drawRect']);
    s.root.layers = { ...s.root.layers, [layer.id]: { ...layer, effects: [effect('glow'), effect('border')] } };
    expect(s.draw(0.5, 1).drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions']);
    s.root.layers = { ...s.root.layers, [layer.id]: { ...layer, effects: [effect('chromaKey'), effect('border')] } };
    expect(s.draw(0.5, 1).drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions']);
  });

  it('merges colour effects into that one draw', () => {
    const s = stage();
    s.video().effects = [effect('colorAdjust', { contrast: 30 }), effect('vignette'), effect('grain')];
    const canvas = s.draw();
    expect(canvas.drawn()).toEqual(['drawColor', 'drawRect']);
    expect(canvas.calls.find((c) => c.name === 'drawRect')!.paint!.shader).toBeTruthy();
  });

  it('skips effects that change nothing', () => {
    const s = stage();
    s.video().effects = [effect('colorAdjust'), effect('gaussianBlur', { radius: 0 }), effect('mosaicTile', { columns: 1, rows: 1 })];
    expect(s.draw().drawn()).toEqual(['drawColor', 'drawImageRectOptions']);
  });

  it('uses one filtered layer for a blur', () => {
    const s = stage();
    s.video().effects = [effect('gaussianBlur', { radius: 40 }), effect('colorAdjust', { contrast: 30 })];
    const canvas = s.draw();
    expect(canvas.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions']);
    expect(canvas.calls.find((c) => c.name === 'saveLayer')!.paint!.filter).toBeTruthy();
  });

  it('draws nothing for a video frame that has not arrived', () => {
    const s = stage();
    const layer = s.video();
    layer.effects = [effect('glow')];
    delete s.frames[layer.id];
    expect(s.draw().drawn()).toEqual(['drawColor']);
  });

  it('finds nested frames by full path and by the last group', () => {
    const s = stage();
    const comp = createComposition({ name: 'g', width: W, height: H });
    s.project.comps[comp.id] = comp;
    const group = s.add(createGroupLayer(comp.id, 3));
    const layer = s.video(comp, undefined, `${group.id}/`);
    expect(s.draw().drawn()).toContain('drawImageRectOptions');
    delete s.frames[`${group.id}/${layer.id}`];
    expect(s.draw().drawn()).toEqual(['drawColor']);
  });

  it('never draws a matte source on its own, visible or hidden', () => {
    for (const visible of [true, false]) {
      const s = stage();
      const picture = s.image();
      const source = s.text('matte');
      source.visible = visible;
      picture.matte = { layerId: source.id, mode: 'alpha' };
      const canvas = s.draw();
      expect(canvas.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageOptions', 'saveLayer', 'paragraph']);
      expect(canvas.calls.filter((c) => c.name === 'saveLayer')[1]!.paint!.blend).toBe(DST_IN);
    }
  });

  it('draws a matte source normally while the layer that uses it is not there', () => {
    const s = stage();
    const picture = s.image();
    const source = s.text('matte');
    picture.matte = { layerId: source.id, mode: 'alpha' };
    picture.start = 2;
    expect(s.draw().drawn()).toEqual(['drawColor', 'paragraph']);
  });

  it('hides a layer whose matte is gone for now, and shows it with an inverted one', () => {
    const s = stage();
    const picture = s.image();
    const source = s.text('matte');
    source.start = 2;
    picture.matte = { layerId: source.id, mode: 'luma' };
    expect(s.draw().drawn()).toEqual(['drawColor']);
    s.root.layers = { ...s.root.layers, [picture.id]: { ...picture, matte: { layerId: source.id, mode: 'lumaInverted' } } };
    expect(s.draw().drawn()).toEqual(['drawColor', 'drawImageOptions']);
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
    const names = s.draw().calls.map((c) => c.name).filter((n) => /^(saveLayer|restore|drawColor|drawImage.*|paragraph)$/.test(n));
    expect(names.slice(0, 3)).toEqual(['saveLayer', 'drawColor', 'drawImageOptions']);
    expect(names.indexOf('restore')).toBeLessThan(names.indexOf('paragraph'));
  });

  it('opens stacked adjustments outermost first', () => {
    const s = stage();
    s.image();
    for (let i = 0; i < 2; i++) (s.add(createSpecialLayer('adjustment')) as Layer).effects = [effect('gaussianBlur')];
    expect(s.draw().drawn()).toEqual(['saveLayer', 'saveLayer', 'drawColor', 'drawImageOptions']);
  });

  it('adds the two sides of a dissolve to full strength in a layer of their own', () => {
    const s = stage();
    const a = s.video();
    a.duration = 2;
    a.transition = { type: 'dissolve', duration: 1 };
    const b = s.video(s.root, a.trackId);
    b.start = 2;
    const canvas = s.draw(1.75);
    expect(canvas.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions', 'drawImageRectOptions']);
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

  describe('a transition that needs both pictures', () => {
    const cut = () => {
      const s = stage();
      const a = s.video();
      a.duration = 2;
      a.transition = { type: 'ripple', duration: 1 };
      const b = s.video(s.root, a.trackId);
      b.start = 2;
      return { ...s, a, b };
    };

    it('takes one filtered layer, and shows the plain clips at both ends', () => {
      const s = cut();
      expect(s.draw(1.5).drawn()).toEqual(['drawColor', 'drawImageRectOptions']);
      const canvas = s.draw(1.75);
      // The other clip is in the picture that goes into the filter.
      expect(canvas.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions']);
      expect(canvas.calls.find((c) => c.name === 'saveLayer')!.paint!.filter).toBeTruthy();
      expect(s.draw(2.4999999).drawn()).toEqual(['drawColor', 'drawImageRectOptions']);
    });

    it('shows the other clip when one has no frame yet', () => {
      for (const missing of ['a', 'b'] as const) {
        const s = cut();
        delete s.frames[s[missing].id];
        expect(s.draw(1.9).drawn()).toEqual(['drawColor', 'drawImageRectOptions']);
      }
    });

    it('leaves nothing behind', () => {
      const s = cut();
      s.draw(1.7);
      s.draw(1.8);
      const live = FakeObject.live;
      for (let i = 0; i < 20; i++) s.draw(1.8 + i / 100, 0.5, { quality: 0.6 });
      expect(FakeObject.live).toBeLessThanOrEqual(live + 4);
    });

    it('moves clips that fill a part of the frame within that part', () => {
      const s = cut();
      for (const l of [s.a, s.b]) {
        l.transform.scaleX.value = l.transform.scaleY.value = 0.4;
      }
      s.a.transition = { type: 'slideLeft', duration: 1 };
      expect(s.draw(1.9, 1).drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions']);
    });
  });

  it('clips hard masks and uses a layer for soft ones', () => {
    const s = stage();
    const layer = s.image();
    const mask = createMask('ellipse', { width: W, height: H });
    layer.masks = [mask];
    expect(s.draw().drawn()).toEqual(['drawColor', 'drawImageOptions']);
    const t = stage();
    const soft = t.image();
    soft.masks = [{ ...mask, feather: { value: 50, keyframes: [] } }];
    expect(t.draw().drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageOptions', 'saveLayer', 'drawPath']);
  });

  it('draws nothing for hidden, empty or off-screen layers', () => {
    const s = stage();
    s.image().transform.opacity.value = 0;
    s.image().transform.x.value = 5000;
    s.image().transform.scaleX.value = 0;
    s.text('   ');
    expect(s.draw().drawn()).toEqual(['drawColor']);
  });

  const SHOWN = { keepPixels: 1 };
  /** Everything a frame draws, recorded pictures played. */
  const flat = (canvas: FakeCanvas): string[] =>
    canvas.calls.flatMap((c) =>
      c.name === 'drawPicture' ? ((c.args[0] as FakeObject).info.calls as { name: string }[]).map((x) => x.name) : [c.name],
    );

  it('records a layer at rest once, and then replays it with a single call', () => {
    const s = stage();
    s.video();
    s.text('title').text.background.enabled = true;
    const shape = s.add(createShapeLayer('star'));
    shape.stroke.enabled = true;
    const first = s.draw(0.5);
    const second = s.draw(0.6);
    const third = s.draw(0.7);
    expect(third.drawn()).toEqual(['drawColor', 'drawImageRectOptions', 'drawPicture', 'drawPicture']);
    const drawing = (names: string[]) => names.filter((n) => n.startsWith('draw') || n === 'paragraph');
    expect(drawing(flat(third))).toEqual(drawing(flat(first)));
    const pictures = (c: FakeCanvas) => c.calls.filter((x) => x.name === 'drawPicture').map((x) => x.args[0]);
    expect(pictures(third)).toEqual(pictures(second));
  });

  it('draws a layer again as soon as it moves, and when the picture has another size', () => {
    const s = stage();
    const layer = s.text('title');
    layer.transform.x.keyframes = [
      { id: 'a', time: 1, value: 0, easing: { type: 'linear' } },
      { id: 'b', time: 2, value: 100, easing: { type: 'linear' } },
    ];
    s.draw(0.5);
    expect(s.draw(0.6).drawn()).toEqual(['drawColor', 'drawPicture']);
    expect(s.draw(1.5).drawn()).toEqual(['drawColor', 'paragraph']);
    expect(s.draw(1.6).drawn()).toEqual(['drawColor', 'paragraph']);
    s.draw(2.5);
    expect(s.draw(2.6).drawn()).toEqual(['drawColor', 'drawPicture']);
    expect(s.draw(2.7, 0.4).drawn()).toEqual(['drawColor', 'paragraph']);
  });

  it('keeps the pixels of a resting layer with a costly effect, but not of one that changes by itself', () => {
    const s = stage();
    s.text('glowing').effects = [effect('glow')];
    s.text('noisy').effects = [effect('glow'), effect('grain')];
    expect(s.draw(0.5, 0.5, SHOWN).drawn()).toEqual(['drawColor', 'saveLayer', 'paragraph', 'saveLayer', 'paragraph']);
    s.draw(0.6, 0.5, SHOWN);
    const canvas = s.draw(0.7, 0.5, SHOWN);
    expect(canvas.drawn()).toEqual(['drawColor', 'drawRect', 'saveLayer', 'paragraph']);
    expect((canvas.calls.find((c) => c.name === 'drawRect')!.paint!.shader as FakeObject).kind).toBe('pictureShader');
    // Without a fixed scale (an export, a pinch) the effect runs every time.
    s.draw(0.8);
    expect(s.draw(0.9).drawn()).toEqual(['drawColor', 'drawPicture', 'saveLayer', 'paragraph']);
  });

  it('keeps the pixels of a feathered mask on a video', () => {
    const s = stage();
    const layer = s.video();
    layer.masks = [{ ...createMask('ellipse', { width: W, height: H }), feather: { value: 50, keyframes: [] } }];
    const first = s.draw(0.5, 0.5, SHOWN);
    expect(first.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions', 'saveLayer', 'drawPath']);
    s.draw(0.6, 0.5, SHOWN);
    const canvas = s.draw(0.7, 0.5, SHOWN);
    expect(canvas.drawn()).toEqual(['drawColor', 'saveLayer', 'drawImageRectOptions', 'drawRect']);
    expect(canvas.calls.find((c) => c.name === 'drawRect')!.paint!.blend).toBe(DST_IN);
    expect(s.draw(0.8).drawn()).toEqual(first.drawn());
  });

  it('computes costly effects at a lower resolution when asked to, and nothing else', () => {
    const s = stage();
    s.video().effects = [effect('colorAdjust', { contrast: 30 })];
    s.text('plain');
    const glowing = s.text('glowing');
    glowing.effects = [effect('glow')];
    glowing.transform.rotation.keyframes = [
      { id: 'a', time: 0, value: 0, easing: { type: 'linear' } },
      { id: 'b', time: 3, value: 90, easing: { type: 'linear' } },
    ];
    const scales = (canvas: FakeCanvas) => {
      const after = canvas.calls.slice(canvas.calls.findIndex((c) => c.name === 'saveLayer'));
      return (after.find((c) => c.name === 'concat')!.args[0] as number[])[0]!;
    };
    const full = s.draw(0.5, 0.5);
    const half = s.draw(0.5, 0.5, { quality: 0.5 });
    expect(scales(half)).toBeCloseTo(scales(full) / 2);
    const before = (c: FakeCanvas) => c.calls.slice(0, c.calls.findIndex((x) => x.name === 'saveLayer') - 3).map((x) => x.name).filter((n) => n.startsWith('draw'));
    expect(before(half)[1]).toBe('drawRect');
  });

  it('makes nothing new for frames in which nothing changes', () => {
    const s = stage();
    s.image().effects = [effect('glow'), effect('border')];
    const masked = s.image();
    masked.masks = [{ ...createMask('ellipse', { width: W, height: H }), feather: { value: 30, keyframes: [] } }];
    s.text('title').effects = [effect('dropShadow')];
    (s.add(createSpecialLayer('adjustment')) as Layer).effects = [effect('gaussianBlur')];
    for (let i = 0; i < 4; i++) s.draw(0.5 + i / 30, 0.5, SHOWN);
    const made = FakeObject.made;
    const live = FakeObject.live;
    for (let i = 4; i < 40; i++) s.draw(0.5 + i / 30, 0.5, SHOWN);
    expect(FakeObject.made).toBe(made);
    expect(FakeObject.live).toBe(live);
  });

  it('lets go of everything a layer kept once it is gone', () => {
    const s = stage();
    const clock = vi.spyOn(Date, 'now');
    let now = 1e6;
    clock.mockImplementation(() => now);
    s.video();
    for (let i = 0; i < 3; i++) s.draw(0.5 + i / 30, 0.5, SHOWN);
    const bare = FakeObject.live;
    const shape = s.add(createShapeLayer('star'));
    shape.fill.type = 'radial';
    shape.effects = [effect('glow')];
    s.root.layers = { ...s.root.layers };
    for (let i = 0; i < 3; i++) s.draw(0.5 + i / 30, 0.5, SHOWN);
    expect(FakeObject.live).toBeGreaterThan(bare + 4);
    s.root.layers = Object.fromEntries(Object.entries(s.root.layers).filter(([id]) => id !== shape.id));
    now += 10000;
    s.draw(0.7, 0.5, SHOWN);
    // Compiled programs and pooled paints stay: at most a handful.
    expect(FakeObject.live).toBeLessThanOrEqual(bare + 8);
    clock.mockRestore();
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
