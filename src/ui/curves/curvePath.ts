import type { SkPath } from '@shopify/react-native-skia';
import { Skia } from '@shopify/react-native-skia';

import type { Vec2 } from '@/engine/types';

import type { Plot, YRange } from './curveGeometry';
import { toPlotX, toPlotY } from './curveGeometry';

/** The curve in canvas pixels: through `samples`, or the exact bezier when there are none. */
export function curvePath(plot: Plot, range: YRange, handles: readonly number[], samples: readonly Vec2[] | null): SkPath {
  'worklet';
  const path = Skia.PathBuilder.Make();
  path.moveTo(plot.x, toPlotY(plot, range, 0));
  if (samples) {
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (s) path.lineTo(toPlotX(plot, s.x), toPlotY(plot, range, s.y));
    }
  } else {
    path.cubicTo(
      toPlotX(plot, handles[0] ?? 0), toPlotY(plot, range, handles[1] ?? 0),
      toPlotX(plot, handles[2] ?? 1), toPlotY(plot, range, handles[3] ?? 1),
      toPlotX(plot, 1), toPlotY(plot, range, 1),
    );
  }
  return path.build();
}
