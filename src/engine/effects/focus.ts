import { angle, num, type PackEffect } from './define';

export type FocusEffect =
  | 'lensBlur' | 'irisBlur' | 'tiltShift' | 'progressiveBlur' | 'focusPull'
  | 'spinBlur' | 'prismBlur' | 'starBlur' | 'rushBlur' | 'shakeBlur' | 'doubleVision'
  | 'frostedGlass' | 'softFocus' | 'smoothSkin'
  | 'sharpen' | 'clarity' | 'censorBlur' | 'censorMosaic';

const centre = (x = 50, y = 50) => [num('centerX', 'Centre X', 0, 100, x, '%'), num('centerY', 'Centre Y', 0, 100, y, '%')];

export const FOCUS_EFFECTS: Record<FocusEffect, PackEffect> = {
  lensBlur: {
    label: 'Lens blur', category: 'blur', icon: 'lucide:aperture',
    params: [
      num('size', 'Size', 0, 100, 24, 'px'), num('highlights', 'Highlights', 0, 100, 70, '%'),
      num('hexagon', 'Hexagon', 0, 100, 100, '%'), angle('angle', 'Angle', 0),
    ],
    sample: { subject: 'dark', params: { size: 40, highlights: 80 } },
  },
  irisBlur: {
    label: 'Iris blur', category: 'blur', icon: 'lucide:focus',
    params: [
      num('radius', 'Blur', 0, 200, 70, 'px'), ...centre(), num('size', 'Size', 1, 100, 32, '%'),
      num('shape', 'Tall or wide', -100, 100, 0), num('softness', 'Soft edge', 0, 100, 50, '%'),
    ],
  },
  tiltShift: {
    label: 'Tilt-shift', category: 'blur', icon: 'lucide:rows-3',
    params: [
      num('radius', 'Blur', 0, 200, 40, 'px'), num('position', 'Position', 0, 100, 60, '%'), num('width', 'Sharp width', 0, 100, 18, '%'),
      num('softness', 'Soft edge', 0, 100, 40, '%'), angle('angle', 'Angle', 0), num('miniature', 'Toy colours', 0, 100, 50, '%'),
    ],
  },
  progressiveBlur: {
    label: 'Progressive blur', category: 'blur', icon: 'lucide:gallery-vertical-end',
    params: [
      num('radius', 'Blur', 0, 200, 70, 'px'), angle('angle', 'Direction', 90), num('start', 'Start', 0, 100, 35, '%'),
      num('end', 'End', 0, 100, 85, '%'), num('shade', 'Darken', 0, 100, 0, '%'),
    ],
  },
  focusPull: {
    label: 'Focus pull', category: 'blur', icon: 'lucide:camera',
    params: [
      num('size', 'Blur', 0, 100, 28, 'px'), num('speed', 'Speed', 0, 4, 0.5, '', 0.05), num('hold', 'Stay sharp', 0, 90, 30, '%'),
      num('breathing', 'Zoom', 0, 100, 30, '%'), num('highlights', 'Highlights', 0, 100, 50, '%'),
    ],
    sample: { time: 1 },
  },
  spinBlur: {
    label: 'Spin blur', category: 'blur', icon: 'lucide:loader-pinwheel',
    params: [num('amount', 'Amount', 0, 100, 25, '%'), ...centre(), num('sharp', 'Sharp centre', 0, 100, 20, '%')],
  },
  prismBlur: {
    label: 'Prism blur', category: 'blur', icon: 'lucide:rainbow',
    params: [num('amount', 'Amount', 0, 100, 30, '%'), ...centre(), num('sharp', 'Sharp centre', 0, 100, 25, '%'), num('colour', 'Colour', 0, 100, 100, '%')],
  },
  starBlur: {
    label: 'Star blur', category: 'blur', icon: 'lucide:astroid',
    params: [num('length', 'Length', 0, 300, 90, 'px'), angle('angle', 'Angle', 45), num('highlights', 'Highlights', 0, 100, 70, '%')],
    sample: { subject: 'dark' },
  },
  rushBlur: {
    label: 'Rush blur', category: 'blur', icon: 'lucide:fast-forward',
    params: [
      num('length', 'Length', 0, 600, 260, 'px'), angle('angle', 'Angle', 0), num('speed', 'Speed', 0, 8, 1, '', 0.1),
      num('snap', 'Snap', 0, 100, 50, '%'),
    ],
    sample: { time: 0.18 },
  },
  shakeBlur: {
    label: 'Shake blur', category: 'blur', icon: 'lucide:vibrate',
    params: [
      num('amount', 'Amount', 0, 200, 40, 'px'), num('speed', 'Speed', 0, 10, 3, '', 0.1), num('trails', 'Trails', 0, 150, 100, '%'),
      num('roll', 'Tilt', 0, 20, 3, '°', 0.5),
    ],
  },
  doubleVision: {
    label: 'Double vision', category: 'blur', icon: 'lucide:glasses',
    params: [
      num('distance', 'Distance', 0, 300, 50, 'px'), num('ghost', 'Second image', 0, 100, 90, '%'), num('radius', 'Blur', 0, 100, 10, 'px'),
      num('speed', 'Speed', 0, 4, 0.4, '', 0.05), angle('angle', 'Angle', 0),
    ],
  },
  frostedGlass: {
    label: 'Frosted glass', category: 'blur', icon: 'lucide:snowflake',
    params: [
      num('amount', 'Amount', 0, 100, 18, 'px'), num('grain', 'Grain size', 1, 30, 4, 'px', 0.5), num('radius', 'Blur', 0, 100, 30, 'px'),
      num('frost', 'Frost', 0, 100, 25, '%'),
    ],
  },
  softFocus: {
    label: 'Soft focus', category: 'blur', icon: 'lucide:cloud-fog',
    params: [
      num('amount', 'Amount', 0, 100, 60, '%'), num('radius', 'Blur', 1, 200, 50, 'px'), num('glow', 'Brightness', 0, 100, 45, '%'),
      num('warmth', 'Warmth', -100, 100, 20),
    ],
  },
  smoothSkin: {
    label: 'Smooth skin', category: 'blur', icon: 'lucide:smile',
    params: [
      num('amount', 'Amount', 0, 100, 80, '%'), num('size', 'Size', 1, 40, 20, 'px', 0.5), num('edges', 'Keep edges', 0, 100, 35, '%'),
      num('skinOnly', 'Skin only', 0, 100, 100, '%'),
    ],
    sample: { params: { amount: 100, size: 40, edges: 0, skinOnly: 0 } },
  },
  sharpen: {
    label: 'Sharpen', category: 'blur', icon: 'lucide:triangle',
    params: [
      num('amount', 'Amount', 0, 100, 50, '%'), num('radius', 'Radius', 0.5, 10, 2, 'px', 0.1), num('guard', 'Ignore noise', 0, 100, 20, '%'),
    ],
    sample: { params: { amount: 100, radius: 6, guard: 0 } },
  },
  clarity: {
    label: 'Clarity', category: 'blur', icon: 'lucide:gem',
    params: [
      num('amount', 'Amount', -100, 100, 50), num('size', 'Size', 5, 200, 60, 'px'), num('texture', 'Texture', -100, 100, 25),
    ],
    sample: { params: { amount: 100, texture: 60 } },
  },
  censorBlur: {
    label: 'Censor blur', category: 'blur', icon: 'lucide:venetian-mask',
    params: [
      num('radius', 'Blur', 0, 200, 70, 'px'), ...centre(), num('width', 'Width', 0, 100, 34, '%'), num('height', 'Height', 0, 100, 46, '%'),
      num('softness', 'Soft edge', 0, 100, 25, '%'),
    ],
  },
  censorMosaic: {
    label: 'Censor mosaic', category: 'blur', icon: 'lucide:scan-face',
    params: [
      num('size', 'Block size', 1, 200, 36, 'px'), ...centre(), num('width', 'Width', 0, 100, 40, '%'), num('height', 'Height', 0, 100, 40, '%'),
      num('softness', 'Soft edge', 0, 100, 0, '%'),
    ],
  },
};
