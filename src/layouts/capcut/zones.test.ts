import { describe, expect, it } from 'vitest';

import { zones } from './zones';

describe('zones', () => {
  it('follows the shares of the reference screens', () => {
    // 796 dp tall with 30 dp of status bar and 23 dp of gesture bar.
    for (const height of [743, 800, 860]) {
      const z = zones(height);
      expect((z.top + z.canvas) / height).toBeCloseTo(0.575, 2);
      expect(z.timeline / height).toBeCloseTo(0.34, 1);
      expect(z.dock / height).toBeCloseTo(0.08, 1);
      expect(z.top + z.canvas + z.timeline + z.dock).toBe(height);
    }
  });
  it('keeps bars usable and room for three rows on a small phone', () => {
    const z = zones(568);
    expect(z.top).toBeGreaterThanOrEqual(40);
    expect(z.dock).toBeGreaterThanOrEqual(60);
    // Ruler, main strip, "Add audio" and "Add text".
    expect(z.timeline).toBeGreaterThan(24 + 14 + 46 + 13 + 28 + 8 + 28 - 1);
  });
});
