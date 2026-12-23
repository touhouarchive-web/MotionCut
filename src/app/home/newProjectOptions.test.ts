import { describe, expect, it } from 'vitest';

import { canvasSize, defaultProjectName, MAX_SIDE, MIN_SIDE, RATIO_OPTIONS, RESOLUTION_OPTIONS } from './newProjectOptions';

const custom = { width: 1000, height: 1000 };

describe('defaultProjectName', () => {
  it('fills the first free number', () => {
    expect(defaultProjectName([])).toBe('Project 1');
    expect(defaultProjectName(['project 1 ', 'Holiday', 'Project 3'])).toBe('Project 2');
  });
});

describe('canvasSize', () => {
  it('puts the resolution on the short side', () => {
    expect(canvasSize('9:16', 1080, custom)).toEqual({ width: 1080, height: 1920 });
    expect(canvasSize('16:9', 2160, custom)).toEqual({ width: 3840, height: 2160 });
    expect(canvasSize('1:1', 720, custom)).toEqual({ width: 720, height: 720 });
  });

  it('gives even sides for every choice', () => {
    for (const { id } of RATIO_OPTIONS) {
      for (const { value } of RESOLUTION_OPTIONS) {
        const { width, height } = canvasSize(id, value, custom);
        expect([id, value, width % 2, height % 2]).toEqual([id, value, 0, 0]);
      }
    }
  });

  it('keeps a typed size even and within limits, whatever the resolution', () => {
    expect(canvasSize('custom', 1080, { width: 801, height: 333 })).toEqual({ width: 802, height: 334 });
    expect(canvasSize('custom', 1080, { width: 9, height: 99999 })).toEqual({ width: MIN_SIDE, height: MAX_SIDE });
  });
});
