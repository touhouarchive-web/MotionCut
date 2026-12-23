import { describe, expect, it } from 'vitest';

import { jumpLabel, nextTarget, previousTarget } from './jumpTargets';

const layer = { start: 2, duration: 4, keyframeTimes: [0.5, 1.5] };
const at = (time: number, withLayer = true) => ({ time, fps: 30, end: 10, layer: withLayer ? layer : null });

describe('transport jumps', () => {
  it('walks back over keyframes, then the layer start, then the project start', () => {
    const stops: (number | undefined)[] = [];
    let time = 9;
    for (;;) {
      const jump = previousTarget(at(time));
      if (!jump) break;
      stops.push(jump.time);
      time = jump.time;
    }
    expect(stops).toEqual([3.5, 2.5, 2, 0]);
  });

  it('walks forward over keyframes, then the last frame, then the project end', () => {
    const kinds: string[] = [];
    let time = 0;
    for (;;) {
      const jump = nextTarget(at(time));
      if (!jump) break;
      kinds.push(jump.kind);
      time = jump.time;
    }
    expect(kinds).toEqual(['keyframe', 'keyframe', 'layerEdge', 'compEdge']);
    expect(time).toBe(10);
  });

  it('uses the project ends without a selection', () => {
    expect(previousTarget(at(5, false))).toEqual({ time: 0, kind: 'compEdge' });
    expect(nextTarget(at(5, false))).toEqual({ time: 10, kind: 'compEdge' });
    expect(previousTarget(at(0, false))).toBeNull();
    expect(nextTarget(at(10, false))).toBeNull();
  });

  it('does not get stuck on the keyframe under the playhead', () => {
    expect(previousTarget(at(3.5))).toEqual({ time: 2.5, kind: 'keyframe' });
    expect(nextTarget(at(2.5))).toEqual({ time: 3.5, kind: 'keyframe' });
  });

  it('names the target for screen readers', () => {
    expect(jumpLabel('previous', 'keyframe')).toBe('Previous keyframe');
    expect(jumpLabel('next', null)).toBe('At the end of the project');
  });
});
