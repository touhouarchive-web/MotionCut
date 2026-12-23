import { Skia } from '@shopify/react-native-skia';
import type { BlendMode, SkCanvas, SkPaint } from '@shopify/react-native-skia';
import type { DrawLayer, ShapeLayer } from '@/engine/types';
import type { Box } from './effects/space';
import { shapePath } from './pathUtils';
import { hexColor, takePaint, track } from './shaders/runtime';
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

function fillPaint(c: ShapeContent, paint: SkPaint, alpha: number): void {
  'worklet';
  const fill = c.layer.fill;
  const color = str(c.values, 'fill.color', fill.color.value);
  if (fill.type === 'solid') {
    paint.setColor(hexColor(color, alpha));
    return;
  }
  const colors = [hexColor(color), hexColor(str(c.values, 'fill.color2', fill.color2.value))];
  if (alpha < 1) paint.setAlphaf(alpha);
  const w = Math.max(1, c.width);
  const h = Math.max(1, c.height);
  if (fill.type === 'linear') {
    // Like CSS: the line is long enough for the box's corners to get the pure colours.
    const a = (num(c.values, 'fill.angle', fill.angle.value) * Math.PI) / 180;
    const x = Math.cos(a);
    const y = Math.sin(a);
    const half = (Math.abs(x) * w + Math.abs(y) * h) / 2;
    paint.setShader(
      track(Skia.Shader.MakeLinearGradient({ x: -x * half, y: -y * half }, { x: x * half, y: y * half }, colors, null, TILE_CLAMP)),
    );
    return;
  }
  // A unit circle stretched to the box.
  const m = track(Skia.Matrix([w / 2, 0, 0, 0, h / 2, 0, 0, 0, 1]));
  paint.setShader(track(Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1, colors, null, TILE_CLAMP, m)));
}

/** Alpha and blend mode go on each part, so pass 1 and normal when there is both a fill and a stroke. */
export function drawShape(canvas: SkCanvas, c: ShapeContent, alpha: number, blend: BlendMode): void {
  'worklet';
  const s = c.layer.shape;
  const path = track(
    shapePath({
      kind: s.kind,
      width: c.width,
      height: c.height,
      cornerRadius: num(c.values, 'shape.cornerRadius', s.cornerRadius.value),
      points: num(c.values, 'shape.points', s.points.value),
      innerRadius: num(c.values, 'shape.innerRadius', s.innerRadius.value),
      path: s.path,
    }),
  );
  if (c.hasFill) {
    const paint = takePaint();
    fillPaint(c, paint, alpha);
    paint.setBlendMode(blend);
    canvas.drawPath(path, paint);
  }
  if (!c.hasStroke) return;
  const stroke = c.layer.stroke;
  const paint = takePaint();
  paint.setStyle(STYLE_STROKE);
  paint.setStrokeWidth(c.strokeWidth);
  paint.setStrokeCap(stroke.cap === 'round' ? CAP_ROUND : stroke.cap === 'square' ? CAP_SQUARE : CAP_BUTT);
  paint.setStrokeJoin(stroke.join === 'round' ? JOIN_ROUND : stroke.join === 'bevel' ? JOIN_BEVEL : JOIN_MITER);
  paint.setStrokeMiter(MITER_LIMIT);
  paint.setColor(hexColor(str(c.values, 'stroke.color', stroke.color.value), alpha));
  paint.setBlendMode(blend);
  if (c.trimStart <= 1e-4 && c.trimEnd >= 1 - 1e-4) {
    canvas.drawPath(path, paint);
    return;
  }
  const part = Skia.Path.Trim(path, c.trimStart, c.trimEnd, false);
  if (part) canvas.drawPath(track(part), paint);
}
