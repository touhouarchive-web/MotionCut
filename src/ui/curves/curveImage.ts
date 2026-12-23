import { PaintStyle, Skia, StrokeCap, StrokeJoin } from '@shopify/react-native-skia';
import { PixelRatio } from 'react-native';

import type { Vec2 } from '@/engine/types';

const cache = new Map<string, string | null>();
const LIMIT = 200;

/**
 * A white polyline as a small PNG, tinted by the <Image> that shows it. A strip
 * of 30 presets would otherwise need 30 live Skia views.
 */
export function curveImage(key: string, points: readonly Vec2[], width: number, height: number, stroke: number): string | null {
  const id = `${key}|${width}x${height}|${stroke}`;
  const known = cache.get(id);
  if (known !== undefined) return known;
  const uri = render(points, width, height, stroke);
  if (cache.size >= LIMIT) cache.clear();
  cache.set(id, uri);
  return uri;
}

function render(points: readonly Vec2[], width: number, height: number, stroke: number): string | null {
  const first = points[0];
  const scale = Math.min(3, PixelRatio.get());
  const surface = Skia.Surface.Make(Math.ceil(width * scale), Math.ceil(height * scale));
  if (!surface || !first) return null;
  const canvas = surface.getCanvas();
  canvas.scale(scale, scale);

  const path = Skia.PathBuilder.Make();
  path.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p) path.lineTo(p.x, p.y);
  }
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeWidth(stroke);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  paint.setColor(Skia.Color('#FFFFFF'));
  canvas.drawPath(path.build(), paint);
  surface.flush();
  return `data:image/png;base64,${surface.makeImageSnapshot().encodeToBase64()}`;
}
