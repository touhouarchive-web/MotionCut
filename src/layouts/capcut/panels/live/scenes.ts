import { compileScene } from '@/engine/compileScene';
import { cloneJson, createImageLayer, createProject, createTextLayer } from '@/engine/factories';
import type { Effect, ID, Layer, LayerOf, MediaAsset, Scene } from '@/engine/types';

/**
 * One-layer projects behind the preview tiles. They go through the same
 * compile and draw steps as the real one, so a tile can't promise a look that
 * the preview and the export don't deliver.
 */
export const SAMPLE_ID: ID = 'sample';
/** As wide as a usual canvas, so that effects in px look as strong as they will. */
const SIDE = 1080;
export const SCENE_SECONDS = 4;

export type LiveTile = {
  id: string;
  label: string;
  /** null: a tile without a picture ("None"). */
  scene: Scene | null;
  /** The moment of the scene to show. */
  time: number;
};

function sceneOf(layer: Layer, asset: MediaAsset | null): Scene {
  const project = createProject({ aspect: '1:1', fps: 30 });
  const root = project.comps[project.rootCompId];
  const track = root?.tracks[0];
  if (!root || !track) throw new Error('A new project has a main track');
  root.width = SIDE;
  root.height = SIDE;
  root.background = 'transparent';
  layer.trackId = track.id;
  root.layers[layer.id] = layer;
  if (asset) project.assets[asset.id] = asset;
  return compileScene(project);
}

/**
 * The sample picture, filling the tile, after `change` has dressed it. `whole`:
 * the picture is a smaller square with room around it, for looks that change
 * its edge or move it.
 */
export function pictureScene(
  size: { width: number; height: number },
  change: (layer: Layer) => void,
  whole = false,
): Scene {
  const asset: MediaAsset = {
    id: SAMPLE_ID, kind: 'image', name: '', uri: '', width: size.width, height: size.height, duration: 0, hasAudio: false,
    rotation: 0, beats: null,
  };
  const layer = createImageLayer(asset, SCENE_SECONDS);
  layer.fit = 'cover';
  if (whole) {
    const short = Math.min(size.width, size.height);
    const x = (1 - short / size.width) / 2;
    const y = (1 - short / size.height) / 2;
    layer.crop = { left: x, right: x, top: y, bottom: y };
    layer.transform.scaleX.value = 0.76;
    layer.transform.scaleY.value = 0.76;
  }
  change(layer);
  return sceneOf(layer, asset);
}

export function textScene(change: (layer: Extract<Layer, { type: 'text' }>) => void): Scene {
  const layer = createTextLayer({ content: 'Abc' }, SCENE_SECONDS, SIDE);
  layer.text.fontSize.value = SIDE * 0.36;
  change(layer);
  return sceneOf(layer, null);
}

/** The first word of a title in its own style, as large as fits, wearing `effects`. */
export function titleScene(style: LayerOf<'text'>['text'], effects: Effect[]): Scene {
  const word = Array.from(style.content.trim().split(/\s+/)[0] ?? '').slice(0, 7).join('') || 'Abc';
  const layer = createTextLayer({ ...cloneJson(style), content: word, boxWidth: null, background: { ...style.background, enabled: false } }, SCENE_SECONDS, SIDE);
  const { text } = layer;
  for (const a of [text.fontSize, text.letterSpacing, text.strokeWidth, text.color, text.strokeColor]) a.keyframes = [];
  const size = Math.min(SIDE * 0.4, (SIDE * 0.8) / (0.62 * Math.max(2, Array.from(word).length)));
  const factor = size / Math.max(1, text.fontSize.value);
  text.fontSize.value = size;
  text.letterSpacing.value *= factor;
  text.strokeWidth.value *= factor;
  layer.effects = effects;
  return sceneOf(layer, null);
}
