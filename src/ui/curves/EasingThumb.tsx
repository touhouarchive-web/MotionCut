import { memo, useMemo } from 'react';
import { Image } from 'react-native';

import { easingToSvgSamples } from '@/engine/bezierMath';

import type { EasingThumbProps } from '../props';
import { useTheme } from '../theme';
import { fitSamples } from './curveGeometry';
import { curveImage } from './curveImage';

/** Mini curve icon. */
export const EasingThumb = memo(function EasingThumb({
  easing,
  width = 40,
  height = 28,
  color,
  strokeWidth = 2,
}: EasingThumbProps) {
  const theme = useTheme();
  const uri = useMemo(
    () =>
      curveImage(
        JSON.stringify(easing),
        fitSamples(easingToSvgSamples(easing, 48), width, height, strokeWidth + 1),
        width,
        height,
        strokeWidth,
      ),
    [easing, width, height, strokeWidth],
  );
  if (!uri) return null;
  return (
    <Image
      source={{ uri, width, height }}
      style={{ width, height, tintColor: color ?? theme.text }}
      fadeDuration={0}
      accessible={false}
      importantForAccessibility="no"
    />
  );
});
