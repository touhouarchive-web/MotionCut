// Builds small projects with the app's own factories and draws them with drawScene.
import * as F from '@/engine/factories';
import { compileScene } from '@/engine/compileScene';
import { drawScene } from '@/canvas/drawScene';

export { F, drawScene, compileScene };

/** Replaces drawScene for all labs; used by --worklets. */
let draw = drawScene;
export function useDrawScene(fn) {
  draw = fn;
}

let id = 0;
const next = (p) => `${p}${++id}`;

export function asset(kind, width, height, rotation = 0) {
  return { id: next('asset'), kind, name: kind, uri: '', width, height, duration: 10, hasAudio: false, rotation, beats: null };
}

/** Extra arguments for every drawScene; set by --rest and --quality. */
export const drawOptions = {};

/** Sets animatable or plain fields by dotted path: set(layer, { 'transform.x': 10, blendMode: 'add' }). */
export function set(target, values) {
  for (const key of Object.keys(values)) {
    const parts = key.split('.');
    let o = target;
    for (const p of parts.slice(0, -1)) o = o[p];
    const last = parts[parts.length - 1];
    const cur = o[last];
    const v = values[key];
    if (cur && typeof cur === 'object' && 'keyframes' in cur) cur.value = v;
    else o[last] = v;
  }
  return target;
}

export function effect(type, params = {}, preset = null) {
  const e = F.createEffect(type, preset);
  for (const k of Object.keys(params)) e.params[k].value = params[k];
  return e;
}

export function mask(kind, size, values = {}, path = null) {
  return set(F.createMask(kind, size, path), values);
}

/** One test picture: a project, the pictures it uses, and the time to draw. */
export class Lab {
  constructor(width, height, background = '#101014') {
    this.project = F.createProject({ fps: 30 });
    this.root = this.project.comps[this.project.rootCompId];
    set(this.root, { width, height, background });
    this.images = {};
    this.frames = {};
    this.time = 0.5;
  }

  comp(width, height, background = 'transparent') {
    const c = F.createComposition({ name: 'group', width, height, background });
    c.tracks = [];
    this.project.comps[c.id] = c;
    return c;
  }

  /** Adds a layer on a new track on top, or on `trackId`. */
  add(layer, values = {}, comp = this.root, trackId = null) {
    set(layer, values);
    if (trackId === null) {
      const track = F.createTrack('visual');
      comp.tracks.push(track);
      trackId = track.id;
    }
    layer.trackId = trackId;
    comp.layers[layer.id] = layer;
    return layer;
  }

  image(image, values = {}, comp, trackId) {
    const a = asset('image', image.width(), image.height());
    this.project.assets[a.id] = a;
    this.images[a.id] = image;
    return this.add(F.createImageLayer(a, 3), values, comp, trackId);
  }

  video(image, values = {}, comp, trackId, rotation = 0, key = '') {
    const turned = rotation % 180 !== 0;
    const a = asset('video', turned ? image.height() : image.width(), turned ? image.width() : image.height(), rotation);
    this.project.assets[a.id] = a;
    const layer = this.add(F.createVideoLayer(a, 30), values, comp, trackId);
    this.frames[key + layer.id] = { image, width: image.width(), height: image.height(), rotation };
    return layer;
  }

  text(style, values = {}, comp) {
    const layer = F.createTextLayer({}, 3, Math.min(this.root.width, this.root.height));
    set(layer.text, style);
    return this.add(layer, values, comp);
  }

  shape(kind, values = {}, path = null, comp) {
    const size = { width: this.root.width, height: this.root.height };
    return this.add(F.createShapeLayer(kind, path, 3, Math.min(size.width, size.height)), values, comp);
  }

  special(type, values = {}, comp) {
    return this.add(F.createSpecialLayer(type, 3), values, comp);
  }

  group(comp, values = {}, parent) {
    return this.add(F.createGroupLayer(comp.id, 3), values, parent);
  }

  draw(canvas, width, height, fonts, overrides = null) {
    draw({
      canvas, scene: compileScene(this.project), compId: this.project.rootCompId, time: this.time,
      width, height, frames: this.frames, images: this.images, fonts, overrides, ...drawOptions,
    });
  }
}
