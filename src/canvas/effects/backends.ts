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
import type { BlendMode, SkCanvas, SkImage, SkImageFilter, SkPaint, SkShader, SkSurface } from '@shopify/react-native-skia';
import { getEffect, layerBounds, takePaint, track } from '../shaders/runtime';
import { BM_SRC_OVER, FILTER_LINEAR, MIPMAP_NONE, TILE_CLAMP, TILE_DECAL } from '../shaders/skConst';
import { SHADERS } from '../shaders/sksl';
import { shaderNode } from './graph';
import type { FilterInput, FilterNode } from './graph';
import { boxRect, growBox } from './space';
import type { Box } from './space';

const CHILDREN = ['image', 'aux', 'mask'];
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

/** Graph → native image filter. */
export function toImageFilter(node: FilterNode): SkImageFilter {
  'worklet';
  if (node.built) return node.built as SkImageFilter;
  const F = Skia.ImageFilter;
  let made: SkImageFilter;
  switch (node.op) {
    case 'shader': {
      const builder = track(Skia.RuntimeShaderBuilder(getEffect(node.key)));
      for (let i = 0; i * 4 < node.uniforms.length; i++) {
        builder.setUniform(`u${i}`, node.uniforms.slice(i * 4, i * 4 + 4));
      }
      const inputs: (SkImageFilter | null)[] = [];
      for (let i = 0; i < node.inputs.length; i++) {
        const input = node.inputs[i];
        inputs.push(input ? toImageFilter(input) : null);
      }
      made = F.MakeRuntimeShaderWithChildren(builder, node.reach, CHILDREN.slice(0, inputs.length), inputs);
      break;
    }
    case 'blur': {
      if (node.rect && !isAligned(node.rect)) {
        // Skia would clamp to a half-covered row of pixels and smear it.
        const written = toImageFilter(clampedBlur(node.sigma, node.rect, node.input));
        node.built = written;
        return written;
      }
      const input = node.input ? toImageFilter(node.input) : null;
      made = node.rect
        ? F.MakeBlur(node.sigma, node.sigma, TILE_CLAMP, input, boxRect(node.rect))
        : F.MakeBlur(node.sigma, node.sigma, TILE_DECAL, input);
      break;
    }
    case 'shadow':
      made = F.MakeDropShadow(
        node.dx, node.dy, node.sigma, node.sigma, node.color, node.input ? toImageFilter(node.input) : null,
      );
      break;
    case 'blend':
      made = F.MakeBlend(
        node.mode,
        // The background can't be null here, so the source goes in as a filter that does nothing.
        node.back ? toImageFilter(node.back) : track(F.MakeOffset(0, 0, null)),
        node.front ? toImageFilter(node.front) : null,
      );
      break;
    case 'picture':
      made = F.MakePicture(node.picture, boxRect(node.box));
      break;
  }
  node.built = made;
  return track(made);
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
      paint.setShader(track(getEffect(node.key).makeShaderWithChildren(node.uniforms, children)));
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
function edgeRoom(node: FilterInput): number {
  'worklet';
  if (!node || node.op === 'picture') return 0;
  if (node.op === 'blend') return Math.max(edgeRoom(node.back), edgeRoom(node.front));
  if (node.op === 'shader') {
    let room = 0;
    for (let i = 0; i < node.inputs.length; i++) room = Math.max(room, edgeRoom(node.inputs[i] ?? null));
    return room;
  }
  return Math.max(node.op === 'blur' && node.rect ? node.sigma * 3 : 0, edgeRoom(node.input));
}

export type FilterLayer = {
  /** Draw the layer's content here. */
  canvas: SkCanvas;
  parent: SkCanvas;
  node: FilterNode;
  paint: SkPaint;
  surface: SkSurface | null;
  region: Region;
};

/**
 * Starts a layer whose content will go through `node`. The canvas must be in
 * raster space already, and nothing outside `visible` is worth computing.
 * `content` bounds the drawing (a size hint); `output` bounds the result.
 */
export function openFilter(
  canvas: SkCanvas,
  node: FilterNode,
  content: Box,
  output: Box,
  visible: Box | null,
  alpha: number,
  blend: BlendMode,
): FilterLayer {
  'worklet';
  const paint = takePaint();
  if (alpha < 1) paint.setAlphaf(alpha);
  if (blend !== BM_SRC_OVER) paint.setBlendMode(blend);
  const region: Region = { x: 0, y: 0, w: 0, h: 0 };
  if (!isCanvasKit()) {
    paint.setImageFilter(toImageFilter(node));
    canvas.saveLayer(paint, layerBounds(content[0] - 2, content[1] - 2, content[2] + 2, content[3] + 2));
    return { canvas, parent: canvas, node, paint, surface: null, region };
  }
  const b = growBox(output, 2 + edgeRoom(node));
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

export function closeFilter(layer: FilterLayer): void {
  'worklet';
  const surface = layer.surface;
  if (!surface) {
    layer.canvas.restore();
    return;
  }
  surface.flush();
  const source = track(surface.makeImageSnapshot());
  const result = rasterise(layer.node, source, layer.region);
  layer.parent.drawImageOptions(result, layer.region.x, layer.region.y, FILTER_LINEAR, MIPMAP_NONE, layer.paint);
}

/**
 * A chain of shader steps as one shader over `source`. Only for graphs where
 * every step has a single input; `EffectGraph.taps` tells if that is worth it.
 */
export function toShader(node: FilterNode, source: SkShader): SkShader {
  'worklet';
  if (node.op !== 'shader' || SHADERS[node.key].children !== 1) throw new Error('Not a single shader chain');
  const input = node.inputs[0];
  const child = input ? toShader(input, source) : source;
  return track(getEffect(node.key).makeShaderWithChildren(node.uniforms, [child]));
}
