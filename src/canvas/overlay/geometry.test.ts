import { describe, expect, it } from 'vitest';

import { cameraView, cameraWorld, composeTransform, multiply4, neutralTransform, positionForAnchor, translate4 } from '@/engine/matrix';
import type { TransformValues } from '@/engine/matrix';
import type { Matrix4, Vec2 } from '@/engine/types';

import {
  angleTurn,
  applySimilarity,
  cornerFactor,
  handlePoint,
  inTurnZone,
  mapQuad,
  pickHandle,
  pickTransformHandle,
  pointInQuad,
  quadBounds,
  rectOfSize,
  rectQuad,
  scaleBy,
  scaleOrigin,
  sideFactor,
  similarity,
  transformHandles,
  unwrapDegrees,
  wrapDegrees,
  type Quad,
} from './gizmoMath';
import { invert3, multiply3, orientationAt, planeOf, project, unproject } from './homography';
import {
  clampWorkspace,
  compToScreen,
  FIT_VIEW,
  fitScale,
  pinchWorkspace,
  previewSize,
  screenToComp,
  viewMap,
} from './viewportMath';

const near = (a: Vec2, b: Vec2, digits = 6) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
};
const values = (v: Partial<TransformValues>): TransformValues => ({ ...neutralTransform(), ...v });

/** A 1080x1920 composition: camera · parent · layer, moved to the top-left origin. */
function world(layer: TransformValues, parent: TransformValues | null, camera: TransformValues | null): Matrix4 {
  let m = composeTransform(layer);
  if (parent) m = multiply4(composeTransform(parent), m);
  m = multiply4(cameraView(camera ? cameraWorld(camera, 1500) : null, 1, 1500), m);
  return multiply4(translate4(540, 960, 0), m);
}
/** Same as the engine's positionMatrix: parents and camera, at the layer's depth. */
function planeFor(layer: TransformValues, parent: TransformValues | null, camera: TransformValues | null) {
  return planeOf(world(values({ z: layer.z }), parent, camera));
}

describe('homography', () => {
  it('inverts', () => {
    const m = [1.2, 0.3, 40, -0.2, 0.9, -15, 0.0004, -0.0002, 1];
    const id = multiply3(m, invert3(m)!);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(id[i]).toBeCloseTo(v, 9));
    expect(invert3([1, 2, 0, 2, 4, 0, 0, 0, 1])).toBeNull();
  });

  const parent = values({ x: 120, y: -60, rotation: 35, scaleX: 1.6, scaleY: 0.7, skewX: 12 });
  const camera = values({ x: 60, y: 20, z: -200, rotation: 8, rotationY: 22, rotationX: -10 });
  const layer = values({ x: 90, y: 140, z: 30, rotation: 25, scaleX: 0.8, anchorX: 40, anchorY: -20, rotationX: 15 });

  it.each([
    ['no parent', null, null],
    ['rotated, scaled, skewed parent', parent, null],
    ['tilted camera', null, camera],
    ['parent and camera', parent, camera],
  ])('a dragged layer follows the finger: %s', (_name, p, c) => {
    const anchor = { x: layer.anchorX, y: layer.anchorY };
    const plane = planeFor(layer, p, c);
    const start = project(planeOf(world(layer, p, c)), anchor.x, anchor.y);
    near(project(plane, layer.x, layer.y), start, 5);
    const finger = { x: start.x + 137, y: start.y - 58 };
    const pos = unproject(invert3(plane), finger)!;
    const moved = world({ ...layer, ...pos }, p, c);
    near(project(planeOf(moved), anchor.x, anchor.y), finger, 5);
  });

  it('gives up on a layer seen edge-on instead of returning nonsense', () => {
    expect(unproject(invert3([0, 0, 5, 0, 0, 5, 0, 0, 1]), { x: 1, y: 1 })).toBeNull();
  });

  it('detects mirroring parents', () => {
    expect(orientationAt(planeFor(layer, parent, null), 0, 0)).toBe(1);
    expect(orientationAt(planeFor(layer, values({ scaleX: -1 }), null), 0, 0)).toBe(-1);
  });

  it('moving the anchor with positionForAnchor leaves the picture still', () => {
    const pos = positionForAnchor(layer, -120, 75);
    const before = planeOf(world(layer, parent, camera));
    const after = planeOf(world({ ...layer, ...pos, anchorX: -120, anchorY: 75 }, parent, camera));
    for (const p of [{ x: -50, y: -50 }, { x: 80, y: 10 }, { x: 0, y: 200 }]) {
      near(project(after, p.x, p.y), project(before, p.x, p.y), 5);
    }
  });

  it('a corner drag keeps the corner under the finger', () => {
    const plane = planeOf(world(layer, parent, camera));
    const inv = invert3(plane)!;
    const anchor = { x: layer.anchorX, y: layer.anchorY };
    const corner = { x: 150, y: 100 };
    // Drag along the diagonal through the anchor.
    const goal = { x: anchor.x + (corner.x - anchor.x) * 1.7, y: anchor.y + (corner.y - anchor.y) * 1.7 };
    const finger = project(plane, goal.x, goal.y);
    const factor = cornerFactor(anchor, corner, project(inv, finger.x, finger.y));
    expect(factor).toBeCloseTo(1.7, 6);
    const scaled = world({ ...layer, scaleX: layer.scaleX * factor, scaleY: layer.scaleY * factor }, parent, camera);
    near(project(planeOf(scaled), corner.x, corner.y), finger, 4);
  });
});

describe('fingers', () => {
  it('one finger is a pure move', () => {
    const s = similarity([{ x: 10, y: 10 }], [{ x: 30, y: 5 }]);
    expect(s.factor).toBe(1);
    near(applySimilarity(s, { x: 100, y: 100 }), { x: 120, y: 95 });
  });

  it('two fingers scale, turn and move at once', () => {
    const from = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const to = [{ x: 50, y: 20 }, { x: 50, y: 220 }];
    const s = similarity(from, to);
    expect(s.factor).toBeCloseTo(2);
    expect(s.rotation).toBeCloseTo(90);
    near(applySimilarity(s, from[0]!), to[0]!);
    near(applySimilarity(s, from[1]!), to[1]!);
  });

  it('survives two fingers on the same spot', () => {
    const s = similarity([{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 0, y: 0 }, { x: 40, y: 0 }]);
    expect(Number.isFinite(s.factor)).toBe(true);
  });

  it('counts turns past half a circle', () => {
    let total = 0;
    for (let deg = 0; deg <= 800; deg += 25) total = unwrapDegrees(total, wrapDegrees(deg));
    expect(total).toBeCloseTo(800);
    expect(angleTurn({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90);
  });
});

describe('handles', () => {
  const quad: Quad = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 250 }, { x: 100, y: 250 }];

  it('turns from just outside the corners, and only from there', () => {
    expect(inTurnZone(quad, { x: 325, y: 275 })).toBe(true);
    expect(inTurnZone(quad, { x: 80, y: 75 })).toBe(true);
    // On the corner itself, inside, straight beside a side, and far away.
    for (const p of [{ x: 304, y: 254 }, { x: 280, y: 230 }, { x: 330, y: 240 }, { x: 390, y: 340 }]) {
      expect(inTurnZone(quad, p)).toBe(false);
    }
    // A mirrored layer has its corners in the other order.
    const mirrored: Quad = [quad[1], quad[0], quad[3], quad[2]];
    expect(inTurnZone(mirrored, { x: 325, y: 275 })).toBe(true);
    expect(inTurnZone(mirrored, { x: 280, y: 230 })).toBe(false);
  });

  it('drops side handles on small layers and never hides the body behind the pivot', () => {
    const ids = transformHandles(quad, { x: 200, y: 175 }).map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining(['tl', 'br', 't', 'l']));
    expect(ids).not.toContain('pivot');
    const small = mapQuad(quad, 0.2, 100, 100);
    const smallIds = transformHandles(small, { x: 300, y: 300 }).map((h) => h.id);
    expect(smallIds).not.toContain('t');
    expect(smallIds).toContain('pivot');
  });

  it('leaves room to drag a tiny layer by its middle', () => {
    const tiny: Quad = [{ x: 100, y: 100 }, { x: 130, y: 100 }, { x: 130, y: 130 }, { x: 100, y: 130 }];
    const handles = transformHandles(tiny, { x: 115, y: 115 });
    expect(pickTransformHandle(tiny, handles, { x: 112, y: 118 })).toBeNull();
    expect(pickTransformHandle(tiny, handles, { x: 126, y: 127 })).toBe('br');
    expect(pickTransformHandle(tiny, handles, { x: 138, y: 136 })).toBe('br');
  });

  it('picks the nearest handle in reach', () => {
    const handles = transformHandles(quad, { x: 200, y: 175 });
    expect(pickHandle(handles, { x: 310, y: 262 })).toBe('br');
    expect(pickHandle(handles, { x: 200, y: 175 })).toBeNull();
  });

  it('hit-tests turned and mirrored quads', () => {
    const plane = planeOf(world(values({ rotation: 45, scaleX: -1 }), null, null));
    const q = rectQuad(plane, rectOfSize(200, 100));
    expect(pointInQuad(q, { x: 540, y: 960 })).toBe(true);
    expect(pointInQuad(q, { x: 540, y: 1100 })).toBe(false);
    expect(quadBounds(q).right - quadBounds(q).left).toBeCloseTo((300 / Math.SQRT2), 4);
  });

  it('scales on one axis and never through zero', () => {
    expect(sideFactor(0, 100, 150)).toBe(1.5);
    expect(sideFactor(100, 100, 150)).toBe(1);
    expect(scaleBy(-2, 1.5)).toBe(-3);
    expect(scaleBy(2, -4)).toBe(0.01);
    expect(scaleBy(1, NaN)).toBe(1);
  });

  it('measures from the opposite side when the anchor sits on the handle', () => {
    const r = rectOfSize(200, 100);
    const br = handlePoint(r, 'br');
    const tl = handlePoint(r, 'tl');
    expect(scaleOrigin({ x: 0, y: 0 }, br, tl)).toEqual({ x: 0, y: 0 });
    expect(scaleOrigin({ x: 100, y: 50 }, br, tl)).toEqual(tl);
  });
});

describe('viewport', () => {
  const view = { width: 400, height: 300 };
  const comp = { width: 1080, height: 1920 };

  it('letterboxes and round-trips', () => {
    const map = viewMap(view, comp, FIT_VIEW);
    expect(map.scale).toBeCloseTo(300 / 1920);
    near(compToScreen(map, { x: 540, y: 960 }), { x: 200, y: 150 });
    near(screenToComp(map, compToScreen(map, { x: 12, y: 1300 })), { x: 12, y: 1300 });
    expect(fitScale({ width: 0, height: 0 }, comp)).toBe(0);
  });

  it('pinching keeps the point between the fingers in place', () => {
    const before = viewMap(view, comp, FIT_VIEW);
    const p = screenToComp(before, { x: 250, y: 90 });
    const ws = pinchWorkspace(FIT_VIEW, view, { x: 250, y: 90 }, { x: 180, y: 120 }, 3);
    near(compToScreen(viewMap(view, comp, ws), p), { x: 180, y: 120 });
  });

  it('never lets the composition leave the view', () => {
    const ws = clampWorkspace({ zoom: 1, panX: 5000, panY: -5000 }, view, comp);
    const map = viewMap(view, comp, ws);
    expect(map.x).toBeCloseTo(view.width - 48);
    expect(map.y + comp.height * map.scale).toBeCloseTo(48);
  });

  it('caps the preview at the pixels on screen', () => {
    expect(previewSize(view, comp, 2.5)).toEqual({ width: 422, height: 750 });
  });
});
