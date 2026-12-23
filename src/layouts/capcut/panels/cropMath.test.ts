import { describe, expect, it } from 'vitest';

import type { Crop } from '@/engine/types';

import { type CropHandle, dragCrop, fitCropRatio, MIN_CROP, NO_CROP, unitRatio } from './cropMath';

const size = (c: Crop) => ({ w: 1 - c.left - c.right, h: 1 - c.top - c.bottom });
const inBounds = (c: Crop) => Object.values(c).every((v) => v >= 0 && v <= 1);

describe('crop', () => {
  it('moves one edge or one corner', () => {
    expect(dragCrop(NO_CROP, 'w', 0.2, 0.5, null)).toEqual({ ...NO_CROP, left: 0.2 });
    expect(dragCrop(NO_CROP, 'se', -0.1, -0.3, null)).toEqual({ ...NO_CROP, right: 0.1, bottom: 0.3 });
  });

  it('moves the whole box and stops at the picture edges', () => {
    const box = { left: 0.2, right: 0.2, top: 0.1, bottom: 0.1 };
    expect(dragCrop(box, 'move', 0.5, 0, null)).toEqual({ left: 0.4, right: 0, top: 0.1, bottom: 0.1 });
  });

  it('never gets smaller than the minimum or leaves the picture', () => {
    const c = dragCrop(NO_CROP, 'nw', 5, 5, null);
    expect(size(c).w).toBeCloseTo(MIN_CROP, 4);
    expect(size(c).h).toBeCloseTo(MIN_CROP, 4);
  });

  it('keeps a locked shape for every handle and any drag', () => {
    const start = { left: 0.2, right: 0.3, top: 0.25, bottom: 0.25 };
    const handles: CropHandle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    for (const ratio of [0.5, 1, 1.7]) {
      const locked = fitCropRatio(start, ratio);
      for (const handle of handles) {
        for (const [dx, dy] of [[0.1, 0.05], [-0.4, 0.3], [2, -2], [-2, 2], [0, 0]] as const) {
          const c = dragCrop(locked, handle, dx, dy, ratio);
          const { w, h } = size(c);
          expect(w / h).toBeCloseTo(ratio, 2);
          expect(inBounds(c)).toBe(true);
          expect(w).toBeGreaterThan(MIN_CROP - 1e-3);
        }
      }
    }
  });

  it('converts an output shape to picture space', () => {
    // A square out of a 1920x1080 frame uses 9/16 of its width and all of its height.
    const ratio = unitRatio(1, 1920, 1080);
    const { w, h } = size(fitCropRatio(NO_CROP, ratio));
    expect(w).toBeCloseTo(0.5625, 4);
    expect(h).toBeCloseTo(1, 4);
  });
});
