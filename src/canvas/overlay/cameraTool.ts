/** Dragging with the camera layer selected: the picture follows the fingers. */
import { scheduleOnRN } from 'react-native-worklets';

import { sampleNumber } from '@/engine/interpolation';
import type { TransformValues } from '@/engine/matrix';
import type { ID, Vec2 } from '@/engine/types';

import { inComp, patchOverride, showSnap, type Ctx, type Finger, type Frame } from './frame';
import { roundTo, similarity, unwrapDegrees } from './gizmoMath';
import { invert3, unproject } from './homography';
import { cameraPlane, cameraPositionPlane, type LayerInfo } from './layerInfo';
import { snapRotation } from './snapMath';
import { PINCH_SNAP_DEGREES } from './transformTool';

export type CameraTool = {
  kind: 'camera';
  id: ID;
  base: TransformValues;
  zoom: number;
  world: Vec2;
  from: Vec2[];
  turn: number;
  pinched: boolean;
  shown: { x: number; y: number; rotation: number; zoom: number };
};

export function startCamera(c: Ctx, f: Frame, info: LayerInfo, fingers: Finger[]): CameraTool | null {
  'worklet';
  if (info.layer.type !== 'camera') return null;
  const from = inComp(f, fingers, true);
  const zoom = sampleNumber(info.layer.zoom, info.localTime);
  const view = invert3(cameraPlane(f.scene, f.compId, info.layer, f.time, c.m.overrides.value, info.values, zoom));
  const world = unproject(view, similarity(from, from).from);
  if (world === null) return null;
  c.m.busy.value = [info.id];
  scheduleOnRN(c.js.beginEdit);
  const { x, y, rotation } = info.values;
  return {
    kind: 'camera',
    id: info.id,
    base: info.values,
    zoom,
    world,
    from,
    turn: 0,
    pinched: false,
    shown: { x, y, rotation, zoom },
  };
}

export function moveCamera(c: Ctx, f: Frame, tool: CameraTool, fingers: Finger[]): void {
  'worklet';
  const camera = f.comp.layers[tool.id];
  if (camera === undefined || camera.type !== 'camera') return;
  const s = similarity(tool.from, inComp(f, fingers, false));
  if (tool.from.length > 1) {
    tool.pinched = true;
    tool.turn = unwrapDegrees(tool.turn, s.rotation);
  }
  const zoom = Math.min(50, Math.max(0.05, tool.zoom * s.factor));
  // Turning the camera one way turns the picture the other way.
  const raw = tool.base.rotation - tool.turn;
  const r = tool.pinched && c.m.snapping.value ? snapRotation(raw, PINCH_SNAP_DEGREES) : { value: raw, snapped: false };
  showSnap(c, [], r.snapped ? `r${Math.round(r.value)}` : '');
  const place = (at: number): Vec2 | null => {
    const plane = cameraPositionPlane(
      (x, y) => cameraPlane(f.scene, f.compId, camera, f.time, null, { ...tool.base, x, y, rotation: r.value }, at),
      tool.world,
    );
    return unproject(invert3(plane), s.to);
  };
  const end = place(zoom);
  if (end === null) return;
  tool.shown = {
    x: roundTo(end.x, 2),
    y: roundTo(end.y, 2),
    rotation: roundTo(r.value, 2),
    zoom: roundTo(zoom, 4),
  };
  if (!tool.pinched) {
    patchOverride(c.m, tool.id, { x: tool.shown.x, y: tool.shown.y });
    return;
  }
  // Zoom can't be overridden, so it lags by a store round trip. Position is
  // solved for the zoom on screen, which keeps the fingers' point in place.
  const now = place(sampleNumber(camera.zoom, f.time - camera.start)) ?? end;
  patchOverride(c.m, tool.id, { x: roundTo(now.x, 2), y: roundTo(now.y, 2), rotation: tool.shown.rotation });
  scheduleOnRN(c.js.liveEdit, {
    compId: f.compId,
    time: f.time,
    props: [{ layerId: tool.id, values: { zoom: tool.shown.zoom } }],
    path: null,
  });
}

export function rebaseCamera(f: Frame, tool: CameraTool, fingers: Finger[]): void {
  'worklet';
  const camera = f.comp.layers[tool.id];
  if (camera === undefined || camera.type !== 'camera') return;
  tool.from = inComp(f, fingers, false);
  tool.turn = 0;
  tool.base = { ...tool.base, x: tool.shown.x, y: tool.shown.y, rotation: tool.shown.rotation };
  tool.zoom = tool.shown.zoom;
  const inv = invert3(cameraPlane(f.scene, f.compId, camera, f.time, null, tool.base, tool.zoom));
  tool.world = unproject(inv, similarity(tool.from, tool.from).from) ?? tool.world;
}
