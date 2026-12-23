import { describe, expect, it } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { evaluateScene, hitTest, transformAt } from '@/engine/evaluate';
import { createProject, createShapeLayer, createSpecialLayer, createTextLayer, createTrack } from '@/engine/factories';
import type { CameraLayer, Layer, Project, Vec2 } from '@/engine/types';

import { quadBounds, rectQuad } from './gizmoMath';
import { invert3, planeOf, project as projectPoint, unproject } from './homography';
import {
  activeCamera,
  cameraPlane,
  cameraPositionPlane,
  followsLayer,
  layerInfo,
  layersAt,
  previewTime,
  snapNeighbours,
  worldPlane,
} from './layerInfo';

const measure = () => ({ width: 300, height: 80 });

function projectWith(layers: Layer[]): Project {
  const project = createProject({ aspect: '9:16' });
  const comp = project.comps[project.rootCompId]!;
  for (const layer of layers) {
    const track = createTrack('visual');
    comp.tracks.push(track);
    layer.trackId = track.id;
    comp.layers[layer.id] = layer;
  }
  return project;
}
const near = (a: Vec2, b: Vec2, digits = 4) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
};

describe('previewTime', () => {
  const scene = compileScene(projectWith([createShapeLayer('rectangle')]));
  const comp = scene.rootCompId;

  it('shows whole frames', () => {
    expect(previewTime(scene, comp, 1.0199)).toBeCloseTo(1);
    expect(previewTime(scene, comp, 31 / 30)).toBeCloseTo(31 / 30);
    expect(previewTime(scene, comp, -2)).toBe(0);
  });

  it('shows the last frame on the end, where the engine still has layers', () => {
    const t = previewTime(scene, comp, 3);
    expect(t).toBeCloseTo(89 / 30);
    expect(evaluateScene(scene, comp, t, null)).toHaveLength(1);
  });
});

describe('picking', () => {
  const below = createShapeLayer('rectangle');
  const above = createShapeLayer('ellipse');
  above.transform.rotation.value = 30;
  const text = createTextLayer();
  text.transform.y.value = 600;
  const locked = createShapeLayer('rectangle');
  locked.locked = true;
  const scene = compileScene(projectWith([below, above, text, locked]));
  const comp = scene.rootCompId;

  it('lists overlapping layers from the top, without locked ones', () => {
    expect(layersAt(scene, comp, 0, { x: 540, y: 960 }, measure)).toEqual([above.id, below.id]);
    expect(layersAt(scene, comp, 0, { x: 600, y: 1590 }, measure)).toEqual([text.id]);
    expect(layersAt(scene, comp, 0, { x: 20, y: 20 }, measure)).toEqual([]);
  });

  it('agrees with the engine about the topmost one', () => {
    for (let x = 0; x <= 1080; x += 90) {
      for (let y = 0; y <= 1920; y += 80) {
        expect(layersAt(scene, comp, 0, { x, y }, measure)[0] ?? null).toBe(hitTest(scene, comp, 0, { x, y }, measure));
      }
    }
  });

  it('knows nothing about layers that are not on screen', () => {
    expect(layerInfo(scene, comp, below.id, 0, null, measure)?.kind).toBe('transform');
    expect(layerInfo(scene, comp, below.id, 10, null, measure)).toBeNull();
    expect(layerInfo(scene, comp, 'gone', 0, null, measure)).toBeNull();
  });

  it('includes live values', () => {
    const info = layerInfo(scene, comp, text.id, 0, { [text.id]: { x: 100, scaleX: 2 } }, measure)!;
    expect(info.values.x).toBe(100);
    const box = quadBounds(rectQuad(info.plane, info.rect));
    expect(box.left).toBeCloseTo(540 + 100 - 300);
    expect(box.right).toBeCloseTo(540 + 100 + 300);
  });
});

describe('neighbours', () => {
  it('leaves out the moving layer and everything parented to it', () => {
    const parent = createShapeLayer('rectangle');
    const child = createShapeLayer('rectangle');
    const grandchild = createShapeLayer('rectangle');
    const other = createShapeLayer('rectangle');
    child.parentId = parent.id;
    grandchild.parentId = child.id;
    other.transform.x.value = 200;
    const scene = compileScene(projectWith([parent, child, grandchild, other]));
    const comp = scene.comps[scene.rootCompId]!;
    expect(followsLayer(comp, grandchild.id, parent.id)).toBe(true);
    expect(followsLayer(comp, parent.id, child.id)).toBe(false);
    const found = snapNeighbours(scene, comp.id, 0, [parent.id], measure);
    expect(found).toHaveLength(1);
    expect((found[0]!.left + found[0]!.right) / 2).toBeCloseTo(740);
  });
});

describe('camera', () => {
  const holder = createSpecialLayer('null');
  holder.transform.rotation.value = 20;
  holder.transform.x.value = 40;
  const camera = createSpecialLayer('camera') as CameraLayer;
  camera.parentId = holder.id;
  camera.transform.x.value = 120;
  camera.transform.rotation.value = 10;
  camera.transform.rotationY.value = 15;
  camera.zoom.value = 1.4;
  const shape = createShapeLayer('rectangle');
  shape.transform.x.value = -60;
  const scene = compileScene(projectWith([shape, holder, camera]));
  const id = scene.rootCompId;

  it('matches what the engine draws through it', () => {
    expect(activeCamera(scene.comps[id]!, 0)?.id).toBe(camera.id);
    const drawn = evaluateScene(scene, id, 0, null)[0]!;
    // The shape's centre is the world point (-60, 0).
    near(projectPoint(worldPlane(scene, id, 0, null), -60, 0), projectPoint(planeOf(drawn.matrix), 0, 0));
  });

  it('is the plain canvas without one', () => {
    const plain = compileScene(projectWith([createShapeLayer('rectangle')]));
    near(projectPoint(worldPlane(plain, plain.rootCompId, 0, null), 0, 0), { x: 540, y: 960 });
  });

  it('panning keeps the grabbed point under the finger', () => {
    const base = transformAt(camera, 0, null);
    const finger = { x: 300, y: 1400 };
    const world = unproject(invert3(worldPlane(scene, id, 0, null)), finger)!;
    const plane = cameraPositionPlane((x, y) => cameraPlane(scene, id, camera, 0, null, { ...base, x, y }, 1.4), world);
    const goal = { x: 420, y: 1210 };
    const pos = unproject(invert3(plane), goal)!;
    const after = worldPlane(scene, id, 0, { [camera.id]: pos });
    near(projectPoint(after, world.x, world.y), goal);
  });
});
