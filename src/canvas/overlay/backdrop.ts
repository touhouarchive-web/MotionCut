/** The checkerboard that stands for transparency. Preview only: it is drawn behind the composition, never by drawScene. */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkRuntimeEffect } from '@shopify/react-native-skia';

import { beginFrame, endFrame, takePaint, track } from '../shaders/runtime';
import type { ViewMap, Size } from './viewportMath';

/** dp, the same at any zoom. */
const CELL = 5;

/** #E5E5E5 and #CCCCCC. One shader instead of thousands of little squares. */
const CHECKER = `
uniform float2 origin;
uniform float cell;
half4 main(float2 p) {
  float2 at = floor((p - origin) / cell);
  float v = mod(at.x + at.y, 2.0) < 0.5 ? 0.898 : 0.8;
  return half4(v, v, v, 1.0);
}`;

/** Compiled once per runtime, like the compositor's shaders. */
function checkerEffect(): SkRuntimeEffect | null {
  'worklet';
  const g = globalThis as unknown as { __motionCutChecker?: SkRuntimeEffect | null };
  if (g.__motionCutChecker === undefined) g.__motionCutChecker = Skia.RuntimeEffect.Make(CHECKER);
  return g.__motionCutChecker;
}

export function drawChecker(canvas: SkCanvas, map: ViewMap, comp: Size): void {
  'worklet';
  const effect = checkerEffect();
  if (effect === null) return;
  beginFrame();
  try {
    const paint = takePaint();
    paint.setShader(track(effect.makeShader([map.x, map.y, CELL])));
    canvas.drawRect({ x: map.x, y: map.y, width: comp.width * map.scale, height: comp.height * map.scale }, paint);
  } finally {
    endFrame();
  }
}
