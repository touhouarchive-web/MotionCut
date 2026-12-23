import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { memo } from 'react';

import { isIconName, LucideIcons, lucideName } from './iconFont';
import type { IconProps } from './props';
import { useTheme } from './theme';

/**
 * 'lucide:scissors' draws a thin Lucide outline; any other name is a
 * MaterialCommunityIcons one. Decorative by itself: the control around it
 * carries the accessible name.
 */
export const Icon = memo(function Icon({ name, size = 22, color, style }: IconProps) {
  const theme = useTheme();
  const shared = {
    size,
    color: color ?? theme.text,
    style,
    allowFontScaling: false,
    accessible: false,
    importantForAccessibility: 'no',
    accessibilityElementsHidden: true,
  } as const;
  const lucide = lucideName(name);
  if (lucide) return <LucideIcons name={lucide} {...shared} />;
  return <MaterialCommunityIcons name={isIconName(name) ? name : 'shape-outline'} {...shared} />;
});
