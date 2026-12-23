import { capcutTheme as theme } from '@/ui';

/** Colours and sizes of this skin, measured on the owner's reference screens (1 dp = 3 px there). */
export const look = {
  /** Top bar and canvas. */
  canvas: theme.bg,
  /** Timeline and the root dock: only the change of colour separates them from the canvas. */
  timeline: theme.surface,
  /** Panels, the dock one level deeper, and the "Add" rows. */
  panel: theme.surface2,
  /** Fields, tiles and pills on a panel. */
  field: theme.raised,
  back: '#3C3C3C',
  pill: '#292A2C',
  line: '#333335',
  /** Icons in the bars are not quite white, so that thin lines don't glare. */
  glyph: '#DCDCDC',
  glyphOff: '#5C5C5E',
} as const;
