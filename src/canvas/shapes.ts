import { Skia } from '@shopify/react-native-skia';
import type { BlendMode, SkCanvas, SkPaint, SkPath } from '@shopify/react-native-skia';
import type { DrawLayer, ShapeLayer } from '@/engine/types';
import type { Box } from './effects/space';
import { keptPaint, setFlat, setPlacement } from './layerCache';
import type { LayerCache } from './layerCache';
import { shapePath } from './pathUtils';
import { hexColor, release, track } from './shaders/runtime';
import {
  CAP_BUTT,
  CAP_ROUND,
  CAP_SQUARE,
  JOIN_BEVEL,
  JOIN_MITER,
  JOIN_ROUND,
  STYLE_STROKE,
  TILE_CLAMP,
} from './shaders/skConst';

const MITER_LIMIT = 6;

export type ShapeContent = {
  layer: ShapeLayer;
  values: DrawLayer['values'];
  width: number;
  height: number;
  hasFill: boolean;
  hasStroke: boolean;
  strokeWidth: number;
  trimStart: number;
  trimEnd: number;
};

function num(values: DrawLayer['values'], key: string, fallback: number): number {
  'worklet';
  const v = values[key];
  return typeof v === 'number' && v === v ? v : fallback;
}

function str(values: DrawLayer['values'], key: string, fallback: string): string {
  'worklet';
  const v = values[key];
  return typeof v === 'string' ? v : fallback;
}

/** What there is to draw, or null for an empty shape. */
export function shapeContent(draw: DrawLayer, layer: ShapeLayer): ShapeContent | null {
  'worklet';
  const v = draw.values;
  const strokeWidth = num(v, 'stroke.width', layer.stroke.width.value);
  const a = Math.min(1, Math.max(0, num(v, 'stroke.trimStart', 0)));
  const b = Math.min(1, Math.max(0, num(v, 'stroke.trimEnd', 1)));
  const open = layer.shape.kind === 'path' && !(layer.shape.path && layer.shape.path.closed);
  const content: ShapeContent = {
    layer,
    values: v,
    width: draw.width,
    height: draw.height,
    // An open line has no inside to fill.
    hasFill: layer.fill.type !== 'none' && !open,
    hasStroke: layer.stroke.enabled && strokeWidth > 0.01 && Math.abs(b - a) > 1e-4,
    strokeWidth,
    trimStart: Math.min(a, b),
    trimEnd: Math.max(a, b),
  };
  return content.hasFill || content.hasStroke ? content : null;
}

/** Everything the shape can paint on, stroke included. */
export function shapeBox(c: ShapeContent): Box {
  'worklet';
  const pointed = c.layer.stroke.join === 'miter' && c.layer.shape.kind !== 'ellipse' && c.layer.shape.kind !== 'rectangle';
  const out = c.hasStroke ? (c.strokeWidth / 2) * (pointed ? MITER_LIMIT : 1.5) : 0;
  return [-c.width / 2 - out, -c.height / 2 - out, c.width / 2 + out, c.height / 2 + out];
}

function fillPaint(c: ShapeContent, cache: LayerCache, alpha: number, blend: BlendMode): SkPaint {
  'worklet';
  const fill = c.layer.fill;
  const kept = cache.fill ?? keptPaint();
  cache.fill = kept;
  if (fill.type === 'solid') return setFlat(kept, str(c.values, 'fill.color', fill.color.value), alpha, blend);
  setPlacement(kept, alpha, blend);
  if (kept.values === c.values) return kept.paint;
  kept.values = c.values;
  const from = str(c.values, 'fill.color', fill.color.value);
  const to = str(c.values, 'fill.color2', fill.color2.value);
  const angle = num(c.values, 'fill.angle', fill.angle.value);
  const w = Math.max(1, c.width);
  const h = Math.max(1, c.height);
  const look = `${from} ${to} ${angle} ${w} ${h}`;
  if (kept.look === look) return kept.paint;
  kept.look = look;
  const colors = [hexColor(from), hexColor(to)];
  if (fill.type === 'linear') {
    // Like CSS: the line is long enough for the box's corners to get the pure colours.
    const a = (angle * Math.PI) / 180;
    const x = Math.cos(a);
    const y = Math.sin(a);
    const half = (Math.abs(x) * w + Math.abs(y) * h) / 2;
    kept.paint.setShader(
      track(Skia.Shader.MakeLinearGradient({ x: -x * half, y: -y * half }, { x: x * half, y: y * half }, colors, null, TILE_CLAMP)),
    );
    return kept.paint;
  }
  // A unit circle stretched to the box.
  const m = track(Skia.Matrix([w / 2, 0, 0, 0, h / 2, 0, 0, 0, 1]));
  kept.paint.setShader(track(Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1, colors, null, TILE_CLAMP, m)));
  return kept.paint;
}

function strokePaint(c: ShapeContent, cache: LayerCache, alpha: number, blend: BlendMode): SkPaint {
  'worklet';
  const stroke = c.layer.stroke;
  let kept = cache.stroke;
  if (!kept) {
    kept = keptPaint();
    cache.stroke = kept;
    const paint = kept.paint;
    paint.setStyle(STYLE_STROKE);
    paint.setStrokeCap(stroke.cap === 'round' ? CAP_ROUND : stroke.cap === 'square' ? CAP_SQUARE : CAP_BUTT);
    paint.setStrokeJoin(stroke.join === 'round' ? JOIN_ROUND : stroke.join === 'bevel' ? JOIN_BEVEL : JOIN_MITER);
    paint.setStrokeMiter(MITER_LIMIT);
  }
  if (kept.size !== c.strokeWidth) {
    kept.size = c.strokeWidth;
    kept.paint.setStrokeWidth(c.strokeWidth);
  }
  return setFlat(kept, str(c.values, 'stroke.color', stroke.color.value), alpha, blend);
}

/** The outline, made again only when one of its numbers changes. */
function outline(c: ShapeContent, cache: LayerCache): SkPath {
  'worklet';
  if (cache.path && cache.pathValues === c.values) return cache.path;
  const s = c.layer.shape;
  const cornerRadius = num(c.values, 'shape.cornerRadius', s.cornerRadius.value);
  const points = num(c.values, 'shape.points', s.points.value);
  const innerRadius = num(c.values, 'shape.innerRadius', s.innerRadius.value);
  const k = cache.pathKey;
  cache.pathValues = c.values;
  if (
    cache.path && k[0] === c.width && k[1] === c.height && k[2] === cornerRadius && k[3] === points && k[4] === innerRadius
  ) {
    return cache.path;
  }
  release(cache.path);
  cache.path = null;
  const path = shapePath({ kind: s.kind, width: c.width, height: c.height, cornerRadius, points, innerRadius, path: s.path });
  cache.path = path;
  cache.pathKey = [c.width, c.height, cornerRadius, points, innerRadius];
  return path;
}

/** Alpha and blend mode go on each part, so pass 1 and normal when there is both a fill and a stroke. */
export function drawShape(canvas: SkCanvas, c: ShapeContent, cache: LayerCache, alpha: number, blend: BlendMode): void {
  'worklet';
  const path = outline(c, cache);
  if (c.hasFill) canvas.drawPath(path, fillPaint(c, cache, alpha, blend));
  if (!c.hasStroke) return;
  const paint = strokePaint(c, cache, alpha, blend);
  if (c.trimStart <= 1e-4 && c.trimEnd >= 1 - 1e-4) {
    canvas.drawPath(path, paint);
    return;
  }
  const part = Skia.Path.Trim(path, c.trimStart, c.trimEnd, false);
  if (part) canvas.drawPath(track(part), paint);
}
