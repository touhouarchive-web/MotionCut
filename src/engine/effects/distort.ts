import { angle, color, num, toggle, type PackEffect } from './define';

export type DistortEffect =
  | 'bulge' | 'twirl' | 'nudge' | 'stretch' | 'fisheye' | 'lensDistortion' | 'ripple' | 'shockwave'
  | 'turbulence' | 'liquid' | 'heatHaze' | 'lineBoil' | 'zigzag' | 'sway' | 'flag' | 'bend' | 'cornerPin'
  | 'glassTiles' | 'ribbedGlass' | 'glassBall' | 'globe' | 'tinyPlanet' | 'tunnel' | 'blackHole'
  | 'slices' | 'pixelStretch' | 'paperFold' | 'pageCurl' | 'shatter' | 'melt' | 'waterMirror';

const centre = (x = 50, y = 50) => [num('centerX', 'Centre X', 0, 100, x, '%'), num('centerY', 'Centre Y', 0, 100, y, '%')];

export const DISTORT_EFFECTS: Record<DistortEffect, PackEffect> = {
  bulge: {
    label: 'Bulge and pinch', category: 'distort', icon: 'lucide:circle-dot-dashed',
    params: [num('amount', 'Amount', -100, 100, 70, '%'), num('radius', 'Size', 5, 200, 80, '%'), ...centre()],
  },
  twirl: {
    label: 'Twirl', category: 'distort', icon: 'lucide:tornado',
    params: [num('angle', 'Twist', -1080, 1080, 220, '°'), num('radius', 'Size', 5, 200, 90, '%'), ...centre()],
  },
  nudge: {
    label: 'Nudge', category: 'distort', icon: 'lucide:hand-grab',
    params: [
      num('moveX', 'Push sideways', -100, 100, 70, '%'), num('moveY', 'Push up or down', -100, 100, -45, '%'),
      num('radius', 'Size', 5, 150, 60, '%'), ...centre(),
    ],
  },
  stretch: {
    label: 'Squeeze', category: 'distort', icon: 'lucide:unfold-horizontal',
    params: [
      num('amount', 'Amount', -100, 100, 75, '%'), num('position', 'Position', 0, 100, 50, '%'),
      toggle('vertical', 'Up and down'),
    ],
  },
  fisheye: {
    label: 'Fisheye', category: 'distort', icon: 'lucide:eye',
    params: [
      num('amount', 'Amount', 0, 100, 75, '%'), num('zoom', 'Zoom', 50, 200, 100, '%'),
      num('round', 'Round picture', 0, 100, 0, '%'), num('rim', 'Dark rim', 0, 100, 35, '%'),
    ],
    sample: { params: { amount: 90, round: 70, rim: 50 } },
  },
  lensDistortion: {
    label: 'Lens distortion', category: 'distort', icon: 'lucide:aperture',
    params: [
      num('amount', 'Amount', -100, 100, 60, '%'), num('fringe', 'Colour fringe', 0, 100, 40, '%'),
      num('zoom', 'Zoom', 50, 200, 100, '%'),
    ],
    sample: { params: { amount: 80, fringe: 70 } },
  },
  ripple: {
    label: 'Ripple', category: 'distort', icon: 'lucide:droplet',
    params: [
      num('amount', 'Amount', 0, 100, 55, '%'), num('size', 'Ring size', 20, 600, 130, 'px'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      num('fade', 'Fade out', 0, 100, 35, '%'), num('light', 'Light', 0, 100, 45, '%'), ...centre(),
    ],
  },
  shockwave: {
    label: 'Shockwave', category: 'distort', icon: 'lucide:radio',
    params: [
      num('progress', 'Progress', 0, 100, 45, '%'), num('amount', 'Strength', 0, 100, 60, '%'), num('width', 'Width', 2, 100, 35, '%'),
      num('fringe', 'Colour fringe', 0, 100, 40, '%'), ...centre(),
    ],
  },
  turbulence: {
    label: 'Turbulence', category: 'distort', icon: 'lucide:wind',
    params: [
      num('amount', 'Amount', 0, 100, 50, '%'), num('size', 'Size', 10, 800, 240, 'px'), num('detail', 'Detail', 0, 100, 45, '%'),
      num('speed', 'Speed', 0, 5, 1, '', 0.1), num('seed', 'Variation', 0, 100, 0),
    ],
  },
  liquid: {
    label: 'Liquid', category: 'distort', icon: 'lucide:droplets',
    params: [
      num('amount', 'Amount', 0, 100, 50, '%'), num('size', 'Size', 40, 1200, 480, 'px'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      num('light', 'Gloss', 0, 100, 35, '%'),
    ],
  },
  heatHaze: {
    label: 'Heat haze', category: 'distort', icon: 'lucide:thermometer-sun',
    params: [
      num('amount', 'Amount', 0, 100, 50, '%'), num('size', 'Size', 10, 300, 70, 'px'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      num('height', 'Height', 5, 100, 100, '%'),
    ],
    sample: { params: { amount: 90, size: 90 } },
  },
  lineBoil: {
    label: 'Boiling lines', category: 'distort', icon: 'lucide:signature',
    params: [
      num('amount', 'Amount', 0, 100, 35, '%'), num('size', 'Size', 5, 300, 60, 'px'), num('rate', 'Changes per second', 1, 30, 8),
    ],
    sample: { subject: 'text', params: { amount: 55, size: 80 } },
  },
  zigzag: {
    label: 'Zigzag', category: 'distort', icon: 'lucide:activity',
    params: [
      num('amount', 'Amount', 0, 100, 45, '%'), num('size', 'Size', 10, 600, 130, 'px'), angle('angle', 'Angle', 0),
      num('speed', 'Speed', -5, 5, 0.5, '', 0.1),
    ],
  },
  sway: {
    label: 'Sway', category: 'distort', icon: 'lucide:tree-palm',
    params: [
      num('amount', 'Amount', 0, 100, 50, '%'), num('speed', 'Speed', 0, 5, 0.5, '', 0.1), num('soft', 'Softness', 0, 100, 60, '%'),
      toggle('top', 'Hang from the top'),
    ],
    sample: { subject: 'text', params: { amount: 80 }, time: 0.5 },
  },
  flag: {
    label: 'Flag', category: 'distort', icon: 'lucide:flag',
    params: [
      num('amount', 'Amount', 0, 100, 55, '%'), num('size', 'Wave size', 5, 200, 55, '%'), num('speed', 'Speed', 0, 5, 0.8, '', 0.1),
      num('light', 'Folds', 0, 100, 60, '%'), num('hold', 'Hold left side', 0, 100, 70, '%'), toggle('edges', 'Wave the edges'),
    ],
    sample: { params: { edges: 1 } },
  },
  bend: {
    label: 'Bend', category: 'distort', icon: 'lucide:rainbow',
    params: [num('amount', 'Bend', -360, 360, 120, '°'), angle('direction', 'Direction', 0)],
    sample: { subject: 'text', params: { amount: 150 } },
  },
  cornerPin: {
    label: 'Corner pin', category: 'distort', icon: 'lucide:vector-square',
    params: [
      num('topLeftX', 'Top left X', -100, 200, 6, '%'), num('topLeftY', 'Top left Y', -100, 200, 20, '%'),
      num('topRightX', 'Top right X', -100, 200, 94, '%'), num('topRightY', 'Top right Y', -100, 200, 0, '%'),
      num('bottomRightX', 'Bottom right X', -100, 200, 94, '%'), num('bottomRightY', 'Bottom right Y', -100, 200, 100, '%'),
      num('bottomLeftX', 'Bottom left X', -100, 200, 6, '%'), num('bottomLeftY', 'Bottom left Y', -100, 200, 80, '%'),
    ],
  },
  glassTiles: {
    label: 'Glass tiles', category: 'distort', icon: 'lucide:grid-3x3',
    params: [
      num('amount', 'Refraction', 0, 100, 60, '%'), num('size', 'Tile size', 20, 600, 180, 'px'), num('bevel', 'Edge width', 5, 100, 40, '%'),
      num('light', 'Light', 0, 100, 50, '%'), angle('angle', 'Angle', 0),
    ],
  },
  ribbedGlass: {
    label: 'Ribbed glass', category: 'distort', icon: 'lucide:columns-4',
    params: [
      num('amount', 'Refraction', 0, 100, 55, '%'), num('size', 'Rib width', 6, 400, 72, 'px'), num('soft', 'Blur along ribs', 0, 100, 35, '%'),
      num('light', 'Edge light', 0, 100, 55, '%'), angle('angle', 'Angle', 0),
      num('position', 'Glass position', -50, 150, 50, '%'), num('width', 'Glass width', 0, 100, 100, '%'),
    ],
  },
  glassBall: {
    label: 'Glass ball', category: 'distort', icon: 'lucide:orbit',
    params: [
      num('amount', 'Refraction', 0, 100, 60, '%'), num('radius', 'Size', 5, 150, 60, '%'), num('light', 'Shine', 0, 100, 70, '%'),
      ...centre(),
    ],
  },
  globe: {
    label: 'Globe', category: 'distort', icon: 'lucide:globe',
    params: [
      num('size', 'Size', 10, 150, 95, '%'), num('speed', 'Turns per second', -2, 2, 0.1, '', 0.05), angle('turn', 'Turn', 0),
      angle('tilt', 'Tilt', 15), num('light', 'Light', 0, 100, 70, '%'),
    ],
  },
  tinyPlanet: {
    label: 'Tiny planet', category: 'distort', icon: 'lucide:earth',
    params: [
      num('amount', 'Amount', 0, 100, 100, '%'), num('zoom', 'Zoom', 20, 300, 100, '%'), angle('turn', 'Turn', 0),
      toggle('inside', 'Inside out'), toggle('mirror', 'Hide the seam', true),
    ],
  },
  tunnel: {
    label: 'Spiral tunnel', category: 'distort', icon: 'lucide:shell',
    params: [
      num('speed', 'Speed', -5, 5, 0.5, '', 0.1), num('twist', 'Twist', -3, 3, 1, ''), num('repeats', 'Repeats', 1, 6, 2),
      num('depth', 'Dark middle', 0, 100, 60, '%'), ...centre(),
    ],
  },
  blackHole: {
    label: 'Black hole', category: 'distort', icon: 'lucide:eclipse',
    params: [
      num('size', 'Size', 0, 100, 32, '%'), num('pull', 'Pull', 0, 100, 60, '%'), num('spin', 'Spin', -100, 100, 40, '%'),
      num('light', 'Light', 0, 100, 80, '%'), color('color', 'Colour', '#FFB066'), ...centre(),
    ],
  },
  slices: {
    label: 'Slices', category: 'distort', icon: 'lucide:rows-4',
    params: [
      num('amount', 'Amount', 0, 100, 35, '%'), num('count', 'Slices', 2, 60, 9), angle('angle', 'Angle', 0),
      num('stagger', 'Stagger', 0, 100, 22, '%'), num('random', 'Random', 0, 100, 0, '%'), num('speed', 'Speed', 0, 5, 0.4, '', 0.1),
    ],
  },
  pixelStretch: {
    label: 'Pixel stretch', category: 'distort', icon: 'lucide:align-horizontal-justify-end',
    params: [
      num('length', 'Length', 0, 200, 45, '%'), num('position', 'Position', 0, 100, 50, '%'), angle('angle', 'Direction', 0),
      num('drift', 'Drift', -100, 100, 0, '%'),
    ],
    sample: { params: { position: 34, length: 60 } },
  },
  paperFold: {
    label: 'Folded paper', category: 'distort', icon: 'lucide:origami',
    params: [
      num('amount', 'Depth', 0, 100, 60, '%'), num('count', 'Folds', 1, 24, 6), angle('angle', 'Angle', 0),
      num('light', 'Light', 0, 100, 60, '%'),
    ],
  },
  pageCurl: {
    label: 'Page curl', category: 'distort', icon: 'lucide:sticky-note',
    params: [
      num('progress', 'Progress', 0, 100, 40, '%'), angle('angle', 'Direction', 215), num('radius', 'Roll size', 2, 100, 30, '%'),
      num('light', 'Shadow', 0, 100, 60, '%'), color('color', 'Back', '#F4F1EA'),
    ],
  },
  shatter: {
    label: 'Shatter', category: 'distort', icon: 'lucide:bone-fracture',
    params: [
      num('progress', 'Progress', 0, 100, 30, '%'), num('size', 'Piece size', 30, 600, 190, 'px'), num('spread', 'Spread', 0, 100, 55, '%'),
      num('spin', 'Tumble', 0, 100, 60, '%'), num('fall', 'Fall', -100, 100, 35, '%'), ...centre(),
    ],
  },
  melt: {
    label: 'Melt', category: 'distort', icon: 'lucide:popsicle',
    params: [
      num('progress', 'Progress', 0, 100, 50, '%'), num('size', 'Drip width', 10, 400, 70, 'px'), num('uneven', 'Uneven', 0, 100, 75, '%'),
      num('slide', 'Run off', 0, 100, 0, '%'), num('seed', 'Variation', 0, 100, 0),
    ],
  },
  waterMirror: {
    label: 'Water mirror', category: 'distort', icon: 'lucide:waves',
    params: [
      num('level', 'Water line', 0, 100, 58, '%'), num('amount', 'Ripples', 0, 100, 45, '%'), num('size', 'Ripple size', 10, 400, 90, 'px'),
      num('speed', 'Speed', 0, 5, 1, '', 0.1), num('depth', 'Deep water', 0, 100, 45, '%'), color('color', 'Water', '#0B3A52'),
    ],
  },
};
