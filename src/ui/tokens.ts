/** Sizes shared by both skins. Colours and corner radii are in the theme. */
export const tokens = {
  space: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  font: { xs: 10, sm: 11, md: 13, lg: 15, xl: 18, xxl: 22 },
  weight: { regular: '400', medium: '500', semibold: '600', bold: '700' },
  radius: { xs: 4, sm: 6, md: 10, lg: 14, xl: 20, pill: 999 },
  /** Milliseconds. */
  motion: { fast: 120, base: 200, slow: 320 },
  /** Smallest touch target, dp. */
  hit: 40,
  icon: { sm: 16, md: 20, lg: 22, xl: 28 },
  /** Lines and playheads. */
  line: { hair: 0.5, thin: 1, thick: 2 },
} as const;
