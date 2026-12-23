import { beforeEach, describe, expect, it } from 'vitest';

import { compileScene } from './compileScene';
import { layerMatrix } from './evaluate';
import type { Matrix4 } from './types';
import { useProjectStore } from './useProjectStore';

const store = () => useProjectStore.getState();
/** Where the layer's point (x, y) lands, as a fraction of the canvas. */
function landing(id: string, x: number, y: number): [number, number] {
  const project = store().project!;
  const comp = project.comps[project.rootCompId]!;
  const m: Matrix4 = layerMatrix(compileScene(project), comp.id, id, 0.5, null);
  const at = (row: number) => m[row * 4]! * x + m[row * 4 + 1]! * y + m[row * 4 + 3]!;
  return [at(0) / at(3) / comp.width, at(1) / at(3) / comp.height];
}

describe('neutral perspective', () => {
  let id = '';
  beforeEach(() => {
    store().newProject({ aspect: '9:16', fps: 30 });
    id = store().addShapeLayer('rectangle', null, { start: 0, duration: 2 });
    store().setProperties(id, { 'transform.rotationY': 40, 'transform.z': 200, 'transform.x': 120 }, 0);
  });

  it('looks the same after a change of resolution', () => {
    const before = landing(id, 100, 60);
    store().setCanvasSize(2160, 3840);
    const after = landing(id, 200, 120);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
  });

  it.each([[1080, 1920], [2160, 3840], [720, 1280]])('a new camera changes nothing at %ix%i', (w, h) => {
    store().setCanvasSize(w, h);
    const before = landing(id, 50, 50);
    store().addSpecialLayer('camera');
    const after = landing(id, 50, 50);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
  });
});
