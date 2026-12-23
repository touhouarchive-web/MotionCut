import { expect, it } from 'vitest';

import { HANDLE_HIT, handleInset } from '@/ui/timeline/layout';

import { ADD_MARGIN, ADD_SIZE, ADD_SLOP, addButtonShift } from './addButtonPlace';

const VIEW = 360;
const place = (clips: { from: number; to: number }[]) => {
  const left = VIEW - ADD_MARGIN - ADD_SIZE + addButtonShift(VIEW, clips);
  return { from: left - ADD_SLOP, to: left + ADD_SIZE + ADD_SLOP };
};
const handles = ({ from, to }: { from: number; to: number }) => {
  const inside = handleInset(to - from);
  return [
    { from: from + inside - HANDLE_HIT, to: from + inside },
    { from: to - inside, to: to - inside + HANDLE_HIT },
  ];
};

it('stays at the edge while no handle is near', () => {
  expect(addButtonShift(VIEW, [])).toBe(0);
  expect(addButtonShift(VIEW, [{ from: 20, to: 200 }])).toBe(0);
  expect(addButtonShift(VIEW, [{ from: -500, to: 900 }])).toBe(0);
});

it('makes way for the end of a 3 s clip at 0:00 on a 360 dp phone', () => {
  const clip = { from: 180, to: 180 + 3 * 48 };
  expect(addButtonShift(VIEW, [clip])).toBeLessThan(0);
});

it('never lies on a handle, wherever the clips are and however short', () => {
  for (const width of [1, 12, 40, 90, 144, 700]) {
    for (let from = -720; from < 420; from += 1) {
      const clips = [{ from, to: from + width }, { from: from + width, to: from + width + 60 }];
      const button = place(clips);
      for (const h of clips.flatMap(handles)) expect(button.to <= h.from + 1e-6 || button.from >= h.to - 1e-6).toBe(true);
    }
  }
});

it('starts to move without a jump when a handle scrolls in from the right', () => {
  let before = 0;
  for (let to = 460; to > 300; to -= 1) {
    const now = addButtonShift(VIEW, [{ from: to - 400, to }]);
    expect(before - now).toBeLessThan(1.001);
    before = now;
  }
});
