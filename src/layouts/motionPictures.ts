import { PixelRatio } from 'react-native';

import type { AnimationPreset } from '@/engine/animationPresets';
import { compileScene } from '@/engine/compileScene';
import { createComposition, createGroupLayer, createProject, createShapeLayer, createTrack } from '@/engine/factories';
import type { TransitionInfo } from '@/engine/transitionList';
import type { ID, Layer, Project, VectorPath } from '@/engine/types';

import type { PictureRequest } from './effects/pictures/pictures';

/**
 * Pictures for the transition and animation menus of both skins: two little
 * landscapes made of shapes, drawn by the compositor while the move is on. They
 * are kept as files, so raise this when they change.
 */
const VERSION = 1;
const SIDE = 1080;
const BACKGROUND = '#16161A';

const DAY = { sky: '#3F86E0', low: '#FFD9A0', sun: '#FFFBE6', x: 230, y: -190, far: '#6FA06A', near: '#23683F', accent: '#F0603C' };
const NIGHT = { sky: '#1A1B4B', low: '#E0567A', sun: '#FFE9B8', x: -230, y: -120, far: '#6A3E86', near: '#2A1C52', accent: '#35D0C8' };

/** A hill line across the picture, y down from the middle. */
function hills(points: [x: number, y: number][]): VectorPath {
  const nodes = points.map(([x, y], i) => {
    const before = points[i - 1] ?? [x, y];
    const after = points[i + 1] ?? [x, y];
    const reach = (after[0] - before[0]) * 0.22;
    return { x, y, inX: -reach, inY: 0, outX: reach, outY: 0 };
  });
  const flat = { inX: 0, inY: 0, outX: 0, outY: 0 };
  return { closed: true, nodes: [...nodes, { x: SIDE / 2, y: SIDE / 2, ...flat }, { x: -SIDE / 2, y: SIDE / 2, ...flat }] };
}

/** Adds one of the landscapes to the project and returns a layer that shows it. */
function landscape(project: Project, look: typeof DAY, seconds: number, mirrored: boolean): Layer {
  const comp = createComposition({ name: 'Sample', width: SIDE, height: SIDE, background: look.sky });
  comp.tracks = [];
  const add = (layer: Layer) => {
    const track = createTrack('visual');
    comp.tracks.push(track);
    layer.trackId = track.id;
    comp.layers[layer.id] = layer;
  };
  const shape = (kind: 'rectangle' | 'ellipse' | 'path', color: string, path: VectorPath | null = null) => {
    const layer = createShapeLayer(kind, path, seconds);
    layer.stroke.enabled = false;
    layer.fill.color.value = color;
    return layer;
  };
  const flip = mirrored ? -1 : 1;
  const sky = shape('rectangle', look.sky);
  sky.shape.width.value = sky.shape.height.value = SIDE;
  sky.fill.type = 'linear';
  sky.fill.color2.value = look.low;
  sky.fill.angle.value = 90;
  add(sky);
  const sun = shape('ellipse', look.sun);
  sun.shape.width.value = sun.shape.height.value = 210;
  sun.transform.x.value = look.x;
  sun.transform.y.value = look.y;
  add(sun);
  const line = (points: [number, number][]) => {
    const placed = points.map(([x, y]): [number, number] => [x * flip, y]);
    return hills(mirrored ? placed.reverse() : placed);
  };
  add(shape('path', look.far, line([[-540, 60], [-250, -90], [40, 130], [300, 10], [540, 120]])));
  add(shape('path', look.near, line([[-540, 330], [-200, 210], [120, 330], [540, 190]])));
  const house = shape('rectangle', look.accent);
  house.shape.width.value = 170;
  house.shape.height.value = 210;
  house.shape.cornerRadius.value = 26;
  house.transform.x.value = -200 * flip;
  house.transform.y.value = 170;
  add(house);
  project.comps[comp.id] = comp;
  return createGroupLayer(comp.id, seconds);
}

function stage(fill: (project: Project) => Layer[]) {
  const project = createProject({ fps: 30 });
  const root = project.comps[project.rootCompId]!;
  root.width = root.height = SIDE;
  root.background = BACKGROUND;
  const track: ID = root.tracks[0]!.id;
  for (const layer of fill(project)) {
    layer.trackId = track;
    root.layers[layer.id] = layer;
  }
  return { scene: compileScene(project), compId: project.rootCompId, background: BACKGROUND, images: {} };
}

const request = (key: string, side: number, build: (px: number) => ReturnType<PictureRequest['build']>): PictureRequest => {
  const px = Math.round(side * PixelRatio.get());
  return { key: `${key}-v${VERSION}@${px}`, keep: true, build: () => build(px) };
};

/** `side` dp square. */
export function transitionPicture(info: TransitionInfo, side: number): PictureRequest {
  return request(`transition-${info.id}`, side, (px) => ({
    ...stage((project) => {
      const from = landscape(project, DAY, 2, false);
      const to = landscape(project, NIGHT, 2, true);
      from.transition = { type: info.id, duration: 1 };
      to.start = 2;
      return [from, to];
    }),
    time: 1.5 + info.moment,
    width: px,
    height: px,
  }));
}

/** Part of the way through: the move is well under way and the picture still easy to make out. */
const MOMENT = { in: 0.24, out: 0.72, combo: 0.2 };
const SECONDS = 3;

export function animationPicture(preset: AnimationPreset, side: number): PictureRequest {
  const { id, slot } = preset;
  return request(`animation-${id}`, side, (px) => ({
    ...stage((project) => {
      const layer = landscape(project, DAY, SECONDS, false);
      layer.transform.scaleX.value = layer.transform.scaleY.value = 0.62;
      layer.animations[slot] = { preset: id, duration: 1 };
      return [layer];
    }),
    time: slot === 'out' ? SECONDS - 1 + MOMENT.out : MOMENT[slot],
    width: px,
    height: px,
  }));
}
