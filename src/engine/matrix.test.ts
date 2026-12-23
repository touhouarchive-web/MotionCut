import { processTransform3d } from '@shopify/react-native-skia/lib/commonjs/skia/types/Matrix4';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOCAL_LENGTH,
  cameraView,
  cameraWorld,
  composeTransform,
  cosDeg,
  identity4,
  invert4,
  isInFront,
  matrixScale,
  matrixToCorners,
  multiply4,
  neutralTransform,
  positionForAnchor,
  projectPoint,
  sinDeg,
  translate4,
  unprojectPoint,
} from './matrix';
import type { TransformValues } from './matrix';

const T = (v: Partial<TransformValues>): TransformValues => ({ ...neutralTransform(), ...v });
const rad = (d: number) => (d * Math.PI) / 180;
const close = (a: readonly number[], b: readonly number[], digits = 9) => {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
};
const messy = T({
  x: 30, y: -70, z: 25, scaleX: 1.4, scaleY: 0.6, rotation: 33, rotationX: 20, rotationY: -15,
  anchorX: 12, anchorY: -9, skewX: 14, skewY: -6,
});

describe('conventions', () => {
  it('builds the same matrices as Skia', () => {
    close(
      composeTransform(T({ x: 10, y: 20, z: 30, rotation: 25, rotationY: 40, rotationX: -35, scaleX: 2, scaleY: 0.5 })),
      processTransform3d([
        { translate: [10, 20, 30] },
        { rotateZ: rad(25) },
        { rotateY: rad(40) },
        { rotateX: rad(-35) },
        { scaleX: 2 },
        { scaleY: 0.5 },
      ]),
    );
    close(cameraView(null, 1, 800), processTransform3d([{ perspective: 800 }]));
    close(translate4(1, 2, 3), processTransform3d([{ translate: [1, 2, 3] }]));
  });

  it('turns clockwise on a y-down canvas and tips the top edge away', () => {
    const p = projectPoint(composeTransform(T({ rotation: 90 })), 10, 0);
    expect(p.x).toBe(0);
    expect(p.y).toBe(10);
    // Seen in perspective, the far (top) edge is shorter.
    const [tl, tr, br, bl] = matrixToCorners(
      multiply4(cameraView(null, 1, 1000), composeTransform(T({ rotationX: 40 }))),
      200,
      200,
    );
    expect(tr.x - tl.x).toBeLessThan(br.x - bl.x);
  });

  it('is exact at quarter turns', () => {
    for (let k = -8; k <= 8; k++) {
      expect(Math.abs(sinDeg(k * 90))).toBe(k % 2 === 0 ? 0 : 1);
      expect(cosDeg(k * 90)).toBeCloseTo(Math.cos((k * Math.PI) / 2), 12);
      expect(sinDeg(k * 90)).toBeCloseTo(Math.sin((k * Math.PI) / 2), 12);
    }
    expect(sinDeg(1234.5)).toBeCloseTo(Math.sin(rad(1234.5)), 9);
  });

  it('skew: positive x skew pushes the bottom right', () => {
    expect(projectPoint(composeTransform(T({ skewX: 45 })), 0, 10).x).toBeCloseTo(10, 9);
    expect(projectPoint(composeTransform(T({ skewY: 45 })), 10, 0).y).toBeCloseTo(10, 9);
    expect(composeTransform(T({ skewX: 90 })).every(Number.isFinite)).toBe(true);
  });
});

describe('algebra', () => {
  it('a neutral transform is the identity', () => {
    close(composeTransform(neutralTransform()), identity4(), 15);
  });
  it('inverts', () => {
    const m = multiply4(cameraView(cameraWorld(T({ x: 50, rotationY: 20, z: -100 }), 900), 1.5, 900), composeTransform(messy));
    close(multiply4(m, invert4(m)!), identity4(), 9);
    close(multiply4(invert4(m)!, m), identity4(), 9);
    expect(invert4(composeTransform(T({ scaleX: 0 })))).toBeNull();
  });
  it('multiplication is associative and applies right to left', () => {
    const a = composeTransform(messy);
    const b = composeTransform(T({ x: 5, rotation: 10 }));
    const c = cameraView(null, 2, 500);
    close(multiply4(multiply4(a, b), c), multiply4(a, multiply4(b, c)), 9);
    const p = projectPoint(b, 3, 4);
    const viaSteps = projectPoint(composeTransform(T({ x: 100, scaleX: 2, scaleY: 2 })), p.x, p.y);
    const direct = projectPoint(multiply4(composeTransform(T({ x: 100, scaleX: 2, scaleY: 2 })), b), 3, 4);
    expect(direct.x).toBeCloseTo(viaSteps.x, 9);
    expect(direct.y).toBeCloseTo(viaSteps.y, 9);
  });
});

describe('anchor', () => {
  it('the anchor point stays on the position whatever the rotation and scale', () => {
    for (const rotation of [0, 30, 90, 200]) {
      const m = composeTransform(T({ x: 40, y: 60, anchorX: 25, anchorY: -10, rotation, scaleX: 3, skewX: 20 }));
      const p = projectPoint(m, 25, -10);
      expect(p.x).toBeCloseTo(40, 9);
      expect(p.y).toBeCloseTo(60, 9);
    }
  });
  it('positionForAnchor moves the pivot without moving the picture', () => {
    const next = positionForAnchor(messy, 80, 45);
    close(composeTransform({ ...messy, ...next, anchorX: 80, anchorY: 45 }), composeTransform(messy), 9);
  });
});

describe('points', () => {
  it('unproject undoes project, also in perspective', () => {
    const m = multiply4(translate4(540, 960, 0), multiply4(cameraView(null, 1.2, 1100), composeTransform(messy)));
    for (const [x, y] of [[0, 0], [120, -80], [-300, 210]] as const) {
      const p = projectPoint(m, x, y);
      const q = unprojectPoint(m, p.x, p.y)!;
      expect(q.x).toBeCloseTo(x, 6);
      expect(q.y).toBeCloseTo(y, 6);
    }
    expect(unprojectPoint(composeTransform(T({ scaleX: 0 })), 1, 1)).toBeNull();
    expect(unprojectPoint(composeTransform(T({ rotationY: 90 })), 1, 1)).toBeNull();
  });
  it('knows what is behind the eye', () => {
    const view = cameraView(null, 1, 500);
    expect(isInFront(multiply4(view, translate4(0, 0, 499)), 0, 0)).toBe(false);
    expect(isInFront(multiply4(view, translate4(0, 0, 400)), 100, 100)).toBe(true);
    expect(isInFront(multiply4(view, translate4(0, 0, 800)), 100, 100)).toBe(false);
  });
  it('reports the scale of a matrix', () => {
    expect(matrixScale(composeTransform(T({ scaleX: 4, scaleY: 1, rotation: 20 })))).toBeCloseTo(2, 9);
    expect(matrixScale(multiply4(cameraView(null, 1, 1000), translate4(300, 0, 500)))).toBeCloseTo(2, 9);
  });
});

describe('camera', () => {
  it('a neutral camera equals no camera, for flat and for 3D layers', () => {
    const neutral = cameraView(cameraWorld(neutralTransform(), DEFAULT_FOCAL_LENGTH), 1, DEFAULT_FOCAL_LENGTH);
    expect(neutral.map((v) => v + 0)).toEqual(cameraView(null, 1, DEFAULT_FOCAL_LENGTH).map((v) => v + 0));
  });
  it('leaves the z = 0 plane pixel-exact', () => {
    const m = multiply4(cameraView(null, 1, DEFAULT_FOCAL_LENGTH), translate4(37, -12, 0));
    expect(projectPoint(m, 100, 50)).toEqual({ x: 137, y: 38, w: 1 });
  });
  it('panning right moves the picture left, zoom enlarges, dollying in enlarges', () => {
    const at = (v: Partial<TransformValues>, zoom = 1) =>
      projectPoint(cameraView(cameraWorld(T(v), 1000), zoom, 1000), 100, 0);
    expect(at({ x: 30 }).x).toBeCloseTo(70, 9);
    expect(at({}, 2).x).toBeCloseTo(200, 9);
    expect(at({ z: -500 }).x).toBeCloseTo(200, 9);
    expect(at({ z: 1000 }).x).toBeCloseTo(50, 9);
  });
  it('rolling clockwise turns the picture counter-clockwise', () => {
    const p = projectPoint(cameraView(cameraWorld(T({ rotation: 90 }), 1000), 1, 1000), 100, 0);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(-100, 9);
  });
  it('tilting turns about the eye: the centre moves by f·tan(angle)', () => {
    const p = projectPoint(cameraView(cameraWorld(T({ rotationY: 20 }), 1000), 1, 1000), 0, 0);
    expect(Math.abs(p.x)).toBeCloseTo(1000 * Math.tan(rad(20)), 6);
    expect(p.y).toBeCloseTo(0, 9);
  });
  it('gives nearer layers more parallax', () => {
    const view = cameraView(cameraWorld(T({ x: 100 }), 1000), 1, 1000);
    const near = projectPoint(view, 0, 0, 300).x;
    const mid = projectPoint(view, 0, 0, 0).x;
    const far = projectPoint(view, 0, 0, -500).x;
    expect(near).toBeLessThan(mid);
    expect(mid).toBeLessThan(far);
  });
});
