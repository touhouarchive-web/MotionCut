import type { PathNode, VectorPath } from '@/engine/types';

import type { ShapePreset } from '../../Dock/addContent';

/** Basic shapes and simple stickers, drawn for this app. Paths sit in a box of side 1 around (0, 0). */
const corner = (x: number, y: number): PathNode => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
const node = (x: number, y: number, inX: number, inY: number, outX: number, outY: number): PathNode => ({ x, y, inX, inY, outX, outY });
const closed = (nodes: PathNode[]): VectorPath => ({ nodes, closed: true });
const poly = (points: [number, number][]): VectorPath => closed(points.map(([x, y]) => corner(x, y)));

const HEART = closed([
  node(0, -0.24, 0.06, -0.14, -0.06, -0.14),
  node(-0.27, -0.42, 0.14, 0, -0.14, 0),
  node(-0.5, -0.17, 0, -0.15, 0, 0.24),
  corner(0, 0.45),
  node(0.5, -0.17, 0, 0.24, 0, -0.15),
  node(0.27, -0.42, 0.14, 0, -0.14, 0),
]);

const ARROW = poly([[-0.5, -0.13], [0.08, -0.13], [0.08, -0.36], [0.5, 0], [0.08, 0.36], [0.08, 0.13], [-0.5, 0.13]]);
const BOLT = poly([[0.1, -0.5], [-0.3, 0.08], [-0.04, 0.08], [-0.12, 0.5], [0.3, -0.12], [0.04, -0.12]]);
const CHECK = poly([[-0.5, 0.04], [-0.36, -0.1], [-0.14, 0.12], [0.36, -0.36], [0.5, -0.22], [-0.14, 0.4]]);
const CROSS = poly([
  [-0.3, -0.44], [0, -0.14], [0.3, -0.44], [0.44, -0.3], [0.14, 0], [0.44, 0.3], [0.3, 0.44], [0, 0.14], [-0.3, 0.44],
  [-0.44, 0.3], [-0.14, 0], [-0.44, -0.3],
]);
const BUBBLE = closed([
  node(-0.38, -0.4, -0.07, 0, 0, 0),
  node(0.38, -0.4, 0, 0, 0.07, 0),
  node(0.5, -0.28, 0, -0.07, 0, 0),
  node(0.5, 0.1, 0, 0, 0, 0.07),
  node(0.38, 0.22, 0.07, 0, 0, 0),
  corner(-0.08, 0.22),
  corner(-0.3, 0.44),
  corner(-0.27, 0.22),
  node(-0.38, 0.22, 0, 0, -0.07, 0),
  node(-0.5, 0.1, 0, 0.07, 0, 0),
  node(-0.5, -0.28, 0, 0, 0, -0.07),
]);
const MOON = closed([
  node(0.06, -0.49, -0.31, -0.01, -0.24, 0.3),
  node(0.46, 0.2, -0.42, 0.13, -0.07, 0.17),
  node(-0.02, 0.5, 0.2, 0, -0.27, 0),
  node(-0.5, 0, 0, 0.27, 0, -0.27),
]);
const DROP = closed([
  node(0, -0.5, 0.05, 0.12, -0.05, 0.12),
  node(-0.33, 0.16, 0, -0.18, 0, 0.19),
  node(0, 0.5, -0.19, 0, 0.19, 0),
  node(0.33, 0.16, 0, 0.19, 0, -0.18),
]);
const CLOUD = closed([
  node(-0.32, 0.26, 0, 0, -0.12, 0),
  node(-0.5, 0.08, 0, 0.1, 0, -0.1),
  node(-0.33, -0.1, -0.1, 0, 0.02, -0.14),
  node(-0.06, -0.3, -0.13, 0, 0.12, 0),
  node(0.17, -0.14, -0.05, -0.1, 0.18, -0.05),
  node(0.5, 0.08, 0, -0.15, 0, 0.1),
  node(0.32, 0.26, 0.12, 0, 0, 0),
]);
const TAG = poly([[-0.5, -0.24], [0.24, -0.24], [0.5, 0], [0.24, 0.24], [-0.5, 0.24]]);

/** `icon` is only the button's picture. */
export type ShapeChoice = ShapePreset & { icon: string };

export const SHAPE_CHOICES: ShapeChoice[] = [
  { kind: 'rectangle', name: 'Square', icon: 'square', fill: '#FFFFFF', width: 0.4, height: 0.4 },
  { kind: 'rectangle', name: 'Rounded', icon: 'square-rounded', fill: '#FFFFFF', width: 0.4, height: 0.4, cornerRadius: 0.07 },
  { kind: 'rectangle', name: 'Bar', icon: 'minus-thick', fill: '#FFFFFF', width: 0.7, height: 0.1, cornerRadius: 0.05 },
  { kind: 'ellipse', name: 'Circle', icon: 'circle', fill: '#FFFFFF', width: 0.4, height: 0.4 },
  { kind: 'ellipse', name: 'Ring', icon: 'circle-outline', fill: '#FFFFFF', width: 0.4, height: 0.4, outline: true },
  { kind: 'polygon', name: 'Triangle', icon: 'triangle', fill: '#FFFFFF', width: 0.4, height: 0.4, points: 3 },
  { kind: 'polygon', name: 'Hexagon', icon: 'hexagon', fill: '#FFFFFF', width: 0.4, height: 0.4, points: 6 },
  { kind: 'star', name: 'Star', icon: 'star', fill: '#FFD23F', width: 0.42, height: 0.42, points: 5, innerRadius: 0.45 },
];

export const STICKER_CHOICES: ShapeChoice[] = [
  { kind: 'path', name: 'Heart', icon: 'heart', fill: '#FF4D6D', path: HEART },
  { kind: 'path', name: 'Arrow', icon: 'arrow-right-bold', fill: '#FFD23F', path: ARROW },
  { kind: 'path', name: 'Bolt', icon: 'lightning-bolt', fill: '#FFC31F', path: BOLT },
  { kind: 'path', name: 'Speech', icon: 'message', fill: '#FFFFFF', path: BUBBLE },
  { kind: 'path', name: 'Tick', icon: 'check-bold', fill: '#3ED598', path: CHECK },
  { kind: 'path', name: 'Cross', icon: 'close-thick', fill: '#FF5A5F', path: CROSS },
  { kind: 'star', name: 'Sparkle', icon: 'star-four-points', fill: '#FFE58A', width: 0.36, height: 0.36, points: 4, innerRadius: 0.32 },
  { kind: 'star', name: 'Burst', icon: 'decagram', fill: '#FF7A3D', width: 0.44, height: 0.44, points: 14, innerRadius: 0.8 },
  { kind: 'path', name: 'Moon', icon: 'moon-waning-crescent', fill: '#B9C6FF', path: MOON },
  { kind: 'path', name: 'Drop', icon: 'water', fill: '#4CC9F0', path: DROP },
  { kind: 'path', name: 'Cloud', icon: 'cloud', fill: '#FFFFFF', path: CLOUD },
  { kind: 'path', name: 'Tag', icon: 'label', fill: '#22E1E6', path: TAG },
];
