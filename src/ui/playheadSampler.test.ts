import { expect, it } from 'vitest';

import { createPlayheadSampler } from './playheadSampler';

it('computes a changed question with the newest time, even if the old answer never changed', () => {
  // Nothing selected at 0 s, playhead moved to 2 s, then a layer with a keyframe at 0 s is selected.
  const sampler = createPlayheadSampler<boolean>(0);
  const nothingSelected = () => false;
  sampler.shown(nothingSelected, nothingSelected());
  expect(sampler.sample(1)).toBe(false);
  expect(sampler.sample(2)).toBe(false);

  const keyframeHere = (time: number) => time === 0;
  expect(keyframeHere(sampler.newest())).toBe(false);
});

it('asks for a render only when the answer changes', () => {
  const sampler = createPlayheadSampler<number>(0);
  const second = (time: number) => Math.floor(time);
  sampler.shown(second, second(sampler.newest()));
  expect(sampler.sample(0.4)).toBe(false);
  expect(sampler.sample(1.1)).toBe(true);
  sampler.shown(second, second(sampler.newest()));
  expect(sampler.sample(1.9)).toBe(false);
  // Going back to an answer that was shown before counts as a change too.
  expect(sampler.sample(0.2)).toBe(true);
});
