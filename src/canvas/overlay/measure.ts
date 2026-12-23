import { sampleColor, sampleNumber } from '@/engine/interpolation';

import type { FontMap } from '../fonts';
import { measureText, resolvedTextStyle } from '../text';
import type { TextMeasure } from './layerInfo';

/** Text sizes from the compositor's own layout (cached there), so the gizmo fits what is drawn. */
export function textMeasure(fonts: FontMap | null): TextMeasure {
  'worklet';
  return (layer, localTime) => {
    'worklet';
    if (fonts === null) return { width: 0, height: 0 };
    const t = layer.text;
    const style = resolvedTextStyle(t, {
      'text.fontSize': sampleNumber(t.fontSize, localTime),
      'text.color': sampleColor(t.color, localTime),
      'text.letterSpacing': sampleNumber(t.letterSpacing, localTime),
      'text.strokeColor': sampleColor(t.strokeColor, localTime),
      'text.strokeWidth': sampleNumber(t.strokeWidth, localTime),
    });
    return measureText(style, fonts);
  };
}
