/**
 * Runs a filter graph on whatever Skia we have.
 *
 * Android/iOS: `saveLayer` with an image filter. Runtime-shader filters go
 * through MakeRuntimeShaderWithChildren, because only that one takes the sample
 * radius; without it Skia renders just the visible part of the input, and
 * anything that samples sideways picks up transparency at the screen's edge.
 *
 * Browser: CanvasKit has no runtime-shader image filters. The layer is drawn to
 * a raster surface and every step to another one. Slower, same picture. It
 * serves UI screenshots and the render harness, never the app on a phone.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkImage, SkImageFilter, SkPaint, SkShader, SkSurface } from '@shopify/react-native-skia';
import { getBuilder, getEffect, release, takePaint, track } from '../shaders/runtime';
import { FILTER_LINEAR, MIPMAP_NONE, TILE_CLAMP, TILE_DECAL } from '../shaders/skConst';
import { SHADERS } from '../shaders/sksl';
import { shaderNode } from './graph';
import type { FilterInput, FilterNode } from './graph';
import { boxRect, growBox } from './space';
import type { Box } from './space';

/** Names for one, two and three inputs. */
const CHILDREN = [['image'], ['image', 'aux'], ['image', 'aux', 'mask']];
/** Largest raster surface side in the browser path. */
const MAX_SIDE = 4096;

export function isCanvasKit(): boolean {
  'worklet';
  return (globalThis as unknown as { CanvasKit?: unknown }).CanvasKit !== undefined;
}

function isAligned(b: Box): boolean {
  'worklet';
  for (let i = 0; i < 4; i++) if (Math.abs(b[i]! - Math.round(b[i]!)) > 0.02) return false;
  return true;
}

/** A clamped blur written out: repeat the edge, blur, cut back to the rectangle. */
function clampedBlur(sigma: number, rect: Box, input: FilterInput): FilterNode {
  'worklet';
  const u = [rect[0], rect[1], rect[2], rect[3]];
  const extended = shaderNode('extend', u, sigma * 3 + 2, [input]);
  return shaderNode('crop', u, 0, [{ op: 'blur', sigma, rect: null, input: extended }]);
}

type Made = { nodes: FilterNode[]; filters: SkImageFilter[] };

function doNothing(made: Made): SkImageFilter {
  'worklet';
  const filter = Skia.ImageFilter.MakeOffset(0, 0, null);
  made.filters.push(filter);
  return filter;
}

/** Native filter for a node; notes in `made` what has to be let go of afterwards. */
function buildFilter(node: FilterNode, made: Made): SkImageFilter {
  'worklet';
  if (node.built) return node.built as SkImageFilter;
  const F = Skia.ImageFilter;
  let filter: SkImageFilter;
  switch (node.op) {
    case 'shader': {
      const inputs: (SkImageFilter | null)[] = [];
      for (let i = 0; i < node.inputs.length; i++) {
        const input = node.inputs[i];
        inputs.push(input ? buildFilter(input, made) : null);
      }
      const builder = getBuilder(node.keys);
      builder.setUniform('u', node.uniforms);
      filter = F.MakeRuntimeShaderWithChildren(builder, node.reach, CHILDREN[inputs.length - 1]!, inputs);
      if (node.bounds) {
        made.filters.push(filter);
        filter = F.MakeCrop(boxRect(node.bounds), TILE_DECAL, filter);
      }
      break;
    }
    case 'blur': {
      if (node.rect && !isAligned(node.rect)) {
        // Skia would clamp to a half-covered row of pixels and smear it.
        const written = buildFilter(clampedBlur(node.sigma, node.rect, node.input), made);
        node.built = written;
        made.nodes.push(node);
        return written;
      }
      const input = node.input ? buildFilter(node.input, made) : null;
      filter = node.rect
        ? F.MakeBlur(node.sigma, node.sigma, TILE_CLAMP, input, boxRect(node.rect))
        : F.MakeBlur(node.sigma, node.sigma, TILE_DECAL, input);
      break;
    }
    case 'shadow':
      filter = F.MakeDropShadow(
        node.dx, node.dy, node.sigma, node.sigma, node.color, node.input ? buildFilter(node.input, made) : null,
      );
      break;
    case 'blend':
      filter = F.MakeBlend(
        node.mode,
        // The background can't be null here, so the source goes in as a filter that does nothing.
        node.back ? buildFilter(node.back, made) : doNothing(made),
        node.front ? buildFilter(node.front, made) : null,
      );
      break;
    case 'picture':
      filter = F.MakePicture(node.picture, boxRect(node.box));
      break;
  }
  node.built = filter;
  made.nodes.push(node);
  made.filters.push(filter);
  return filter;
}

/** Graph → native image filter. The caller owns it; it keeps hold of its parts by itself. */
export function makeImageFilter(node: FilterNode): SkImageFilter {
  'worklet';
  const made: Made = { nodes: [], filters: [] };
  const root = buildFilter(node, made);
  for (let i = 0; i < made.nodes.length; i++) made.nodes[i]!.built = undefined;
  for (let i = 0; i < made.filters.length; i++) if (made.filters[i] !== root) release(made.filters[i]);
  return root;
}

/** Region of a layer in the browser path: integer origin and size, raster px. */
type Region = { x: number; y: number; w: number; h: number };

function newSurface(region: Region): SkSurface {
  'worklet';
  const surface = Skia.Surface.Make(region.w, region.h);
  if (!surface) throw new Error('No memory for an effect surface');
  surface.getCanvas().translate(-region.x, -region.y);
  return track(surface);
}

function imageShader(image: SkImage, region: Region): SkShader {
  'worklet';
  const m = track(Skia.Matrix([1, 0, region.x, 0, 1, region.y, 0, 0, 1]));
  return track(image.makeShaderOptions(TILE_DECAL, TILE_DECAL, FILTER_LINEAR, MIPMAP_NONE, m));
}

/**
 * CanvasKit's raster surfaces hold unpremultiplied colours, and a filter applied
 * straight to such an image blurs black in from its transparent parts. A layer
 * is always premultiplied.
 */
function drawFiltered(canvas: SkCanvas, image: SkImage, region: Region, paint: SkPaint): void {
  'worklet';
  canvas.saveLayer(paint);
  canvas.drawImage(image, region.x, region.y);
  canvas.restore();
}

/** Graph → image, one raster surface per step. */
function rasterise(node: FilterNode, source: SkImage, region: Region): SkImage {
  'worklet';
  if (node.built) return node.built as SkImage;
  if (node.op === 'blur' && node.rect) {
    const clamped = rasterise(clampedBlur(node.sigma, node.rect, node.input), source, region);
    node.built = clamped;
    return clamped;
  }
  // Inputs first: they take surfaces and paints of their own.
  const inputs: SkImage[] = [];
  if (node.op === 'shader') {
    for (let i = 0; i < node.inputs.length; i++) {
      const input = node.inputs[i];
      inputs.push(input ? rasterise(input, source, region) : source);
    }
  } else if (node.op === 'blend') {
    inputs.push(node.back ? rasterise(node.back, source, region) : source);
    inputs.push(node.front ? rasterise(node.front, source, region) : source);
  } else if (node.op !== 'picture') {
    inputs.push(node.input ? rasterise(node.input, source, region) : source);
  }

  const surface = newSurface(region);
  const canvas = surface.getCanvas();
  const paint = takePaint();
  switch (node.op) {
    case 'shader': {
      const children: SkShader[] = [];
      for (let i = 0; i < inputs.length; i++) children.push(imageShader(inputs[i]!, region));
      paint.setShader(track(getEffect(node.keys).makeShaderWithChildren(node.uniforms, children)));
      canvas.drawRect({ x: region.x, y: region.y, width: region.w, height: region.h }, paint);
      break;
    }
    case 'blur':
      paint.setImageFilter(track(Skia.ImageFilter.MakeBlur(node.sigma, node.sigma, TILE_DECAL, null)));
      drawFiltered(canvas, inputs[0]!, region, paint);
      break;
    case 'shadow':
      paint.setImageFilter(
        track(Skia.ImageFilter.MakeDropShadow(node.dx, node.dy, node.sigma, node.sigma, node.color, null)),
      );
      drawFiltered(canvas, inputs[0]!, region, paint);
      break;
    case 'blend':
      canvas.drawImage(inputs[0]!, region.x, region.y);
      paint.setBlendMode(node.mode);
      canvas.drawImage(inputs[1]!, region.x, region.y, paint);
      break;
    case 'picture':
      canvas.drawPicture(node.picture);
      break;
  }
  surface.flush();
  const image = track(surface.makeImageSnapshot());
  node.built = image;
  return image;
}

/** Room a blur that repeats the picture's edge needs outside of it. Skia's own filters find this out themselves. */
function edgeRoom(node: FilterInput, seen: FilterNode[]): number {
  'worklet';
  // Inputs are shared between steps; once is enough.
  if (!node || node.op === 'picture' || seen.indexOf(node) >= 0) return 0;
  seen.push(node);
  if (node.op === 'blend') return Math.max(edgeRoom(node.back, seen), edgeRoom(node.front, seen));
  if (node.op === 'shader') {
    let room = 0;
    for (let i = 0; i < node.inputs.length; i++) room = Math.max(room, edgeRoom(node.inputs[i] ?? null, seen));
    return room;
  }
  return Math.max(node.op === 'blur' && node.rect ? node.sigma * 3 : 0, edgeRoom(node.input, seen));
}

/** The browser path keeps pictures in the graph's nodes; they end with the frame, a graph may not. */
function forgetBuilt(node: FilterInput): void {
  'worklet';
  if (!node || !node.built) return;
  node.built = undefined;
  if (node.op === 'shader') for (let i = 0; i < node.inputs.length; i++) forgetBuilt(node.inputs[i]!);
  else if (node.op === 'blend') {
    forgetBuilt(node.back);
    forgetBuilt(node.front);
  } else if (node.op !== 'picture') forgetBuilt(node.input);
}

/** A layer in the browser path whose content will go through a graph. */
export type RasterLayer = {
  /** Draw the layer's content here. */
  canvas: SkCanvas;
  parent: SkCanvas;
  node: FilterNode;
  paint: SkPaint;
  surface: SkSurface;
  region: Region;
};

/**
 * Browser only: starts a layer whose content will go through `node`. The canvas
 * must be in raster space already, and nothing outside `visible` is worth
 * computing. `output` bounds the result, `paint` puts it on `canvas`.
 */
export function openRaster(canvas: SkCanvas, node: FilterNode, output: Box, visible: Box | null, paint: SkPaint): RasterLayer {
  'worklet';
  const region: Region = { x: 0, y: 0, w: 0, h: 0 };
  const b = growBox(output, 2 + edgeRoom(node, []));
  if (visible) {
    // Keep some of what is off screen: blurs still pull it in.
    const margin = Math.max(output[2] - output[0], output[3] - output[1]) * 0.25 + 64;
    b[0] = Math.max(b[0], visible[0] - margin);
    b[1] = Math.max(b[1], visible[1] - margin);
    b[2] = Math.min(b[2], visible[2] + margin);
    b[3] = Math.min(b[3], visible[3] + margin);
  }
  region.x = Math.floor(b[0]);
  region.y = Math.floor(b[1]);
  region.w = Math.max(1, Math.min(MAX_SIDE, Math.ceil(b[2]) - region.x));
  region.h = Math.max(1, Math.min(MAX_SIDE, Math.ceil(b[3]) - region.y));
  const surface = newSurface(region);
  return { canvas: surface.getCanvas(), parent: canvas, node, paint, surface, region };
}

export function closeRaster(layer: RasterLayer): void {
  'worklet';
  layer.surface.flush();
  const source = track(layer.surface.makeImageSnapshot());
  const result = rasterise(layer.node, source, layer.region);
  layer.parent.drawImageOptions(result, layer.region.x, layer.region.y, FILTER_LINEAR, MIPMAP_NONE, layer.paint);
  forgetBuilt(layer.node);
}

/**
 * A chain of shader steps as one shader over `source`. Only for graphs where
 * every step has a single input; `EffectGraph.taps` tells if that is worth it.
 */
export function toShader(node: FilterNode, source: SkShader): SkShader {
  'worklet';
  if (node.op !== 'shader' || SHADERS[node.keys[0]!].children !== 1) throw new Error('Not a single shader chain');
  const input = node.inputs[0];
  const child = input ? toShader(input, source) : source;
  return track(getEffect(node.keys).makeShaderWithChildren(node.uniforms, [child]));
}
