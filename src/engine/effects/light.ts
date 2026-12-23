import { angle, color, num, type PackEffect } from './define';

export type LightEffect =
  | 'lightLeak' | 'sunRays' | 'lensFlare' | 'anamorphicStreak' | 'starGlints' | 'softBloom' | 'halation' | 'neonEdges'
  | 'shineSweep' | 'spotlight' | 'windowLight' | 'rainbowLight' | 'colorWash' | 'bokehLights' | 'waterLight' | 'aurora'
  | 'prism' | 'beatFlash' | 'clubStrobe' | 'discoBall' | 'lightFlicker' | 'rgbPulse';

export const LIGHT_EFFECTS: Record<LightEffect, PackEffect> = {
  lightLeak: {
    label: 'Light leak', category: 'light', icon: 'lucide:film',
    params: [
      num('amount', 'Amount', 0, 100, 75, '%'), num('size', 'Size', 10, 100, 50, '%'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      angle('angle', 'Angle', 20), color('color', 'Colour', '#FF8A2B'), color('color2', 'Edge colour', '#FF2E63'),
    ],
  },
  sunRays: {
    label: 'Sun rays', category: 'light', icon: 'lucide:sun',
    params: [
      num('amount', 'Amount', 0, 200, 100, '%'), num('length', 'Length', 0, 100, 60, '%'), num('threshold', 'Threshold', 0, 95, 60, '%'),
      num('centerX', 'Centre X', 0, 100, 70, '%'), num('centerY', 'Centre Y', 0, 100, 25, '%'), color('color', 'Colour', '#FFE3A8'),
    ],
  },
  lensFlare: {
    label: 'Lens flare', category: 'light', icon: 'lucide:sun-medium',
    params: [
      num('amount', 'Amount', 0, 100, 80, '%'), num('centerX', 'Position X', -20, 120, 72, '%'), num('centerY', 'Position Y', -20, 120, 28, '%'),
      num('size', 'Size', 10, 200, 100, '%'), num('ghosts', 'Reflections', 0, 100, 70, '%'), color('color', 'Colour', '#FFC27A'),
    ],
  },
  anamorphicStreak: {
    label: 'Light streaks', category: 'light', icon: 'lucide:move-horizontal',
    params: [
      num('amount', 'Amount', 0, 200, 100, '%'), num('length', 'Length', 1, 100, 45, '%'), num('threshold', 'Threshold', 0, 95, 70, '%'),
      angle('angle', 'Angle', 0), color('color', 'Colour', '#4C9DFF'),
    ],
    sample: { subject: 'dark' },
  },
  starGlints: {
    label: 'Star glints', category: 'light', icon: 'lucide:sparkle',
    params: [
      num('amount', 'Amount', 0, 200, 100, '%'), num('length', 'Length', 1, 100, 32, '%'), num('threshold', 'Threshold', 0, 95, 75, '%'),
      angle('angle', 'Angle', 45), color('color', 'Colour', '#FFF1D6'),
    ],
    sample: { subject: 'dark' },
  },
  softBloom: {
    label: 'Soft bloom', category: 'light', icon: 'lucide:cloud-sun',
    params: [
      num('amount', 'Amount', 0, 100, 60, '%'), num('size', 'Size', 1, 200, 60, 'px'), num('threshold', 'Threshold', 0, 95, 30, '%'),
      num('warmth', 'Warmth', -100, 100, 20),
    ],
  },
  halation: {
    label: 'Halation', category: 'light', icon: 'lucide:clapperboard',
    params: [
      num('amount', 'Amount', 0, 200, 100, '%'), num('size', 'Size', 1, 100, 28, 'px'), num('threshold', 'Threshold', 0, 95, 60, '%'),
      color('color', 'Colour', '#FF3A14'),
    ],
  },
  neonEdges: {
    label: 'Neon edges', category: 'light', icon: 'lucide:zap',
    params: [
      num('amount', 'Amount', 0, 100, 100, '%'), num('width', 'Thickness', 1, 20, 4, 'px', 0.5), num('glow', 'Glow', 0, 100, 40, 'px'),
      num('dark', 'Darken rest', 0, 100, 88, '%'), color('color', 'Colour', '#FF2BD6'), color('color2', 'Second colour', '#22D3FF'),
    ],
  },
  shineSweep: {
    label: 'Shine sweep', category: 'light', icon: 'lucide:sparkles',
    params: [
      num('amount', 'Amount', 0, 100, 90, '%'), num('width', 'Width', 2, 100, 22, '%'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      num('pause', 'Pause', 0, 90, 35, '%'), angle('angle', 'Angle', 20), color('color', 'Colour', '#FFFFFF'),
    ],
    sample: { subject: 'text', time: 0.62 },
  },
  spotlight: {
    label: 'Spotlight', category: 'light', icon: 'lucide:spotlight',
    params: [
      num('amount', 'Amount', 0, 100, 85, '%'), num('centerX', 'Position X', 0, 100, 50, '%'), num('centerY', 'Position Y', 0, 100, 58, '%'),
      num('size', 'Size', 5, 100, 42, '%'), num('speed', 'Sway', 0, 5, 1, '', 0.1), color('color', 'Colour', '#FFF0CF'),
    ],
  },
  windowLight: {
    label: 'Window light', category: 'light', icon: 'lucide:grid-2x2',
    params: [
      num('amount', 'Amount', 0, 100, 75, '%'), num('size', 'Size', 20, 200, 100, '%'), num('soft', 'Softness', 0, 100, 30, '%'),
      angle('angle', 'Angle', -18), num('speed', 'Leaves', 0, 5, 1, '', 0.1), color('color', 'Colour', '#FFC98A'),
    ],
  },
  rainbowLight: {
    label: 'Rainbow light', category: 'light', icon: 'lucide:rainbow',
    params: [
      num('amount', 'Amount', 0, 100, 70, '%'), num('width', 'Width', 5, 100, 35, '%'), num('position', 'Position', 0, 100, 50, '%'),
      angle('angle', 'Angle', 30), num('speed', 'Speed', 0, 5, 1, '', 0.1),
    ],
  },
  colorWash: {
    label: 'Colour wash', category: 'light', icon: 'lucide:blend',
    params: [
      num('amount', 'Amount', 0, 100, 75, '%'), color('color', 'Colour', '#FF2E88'), color('color2', 'Second colour', '#1E6BFF'),
      angle('angle', 'Angle', 0), num('soft', 'Softness', 5, 100, 60, '%'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
    ],
  },
  bokehLights: {
    label: 'Bokeh lights', category: 'light', icon: 'lucide:bubbles',
    params: [
      num('amount', 'Amount', 0, 100, 70, '%'), num('size', 'Size', 10, 100, 45, '%'), num('density', 'Density', 5, 100, 55, '%'),
      num('speed', 'Speed', 0, 5, 1, '', 0.1), color('color', 'Colour', '#FFB347'), color('color2', 'Second colour', '#FF5F8F'),
    ],
  },
  waterLight: {
    label: 'Water light', category: 'light', icon: 'lucide:waves',
    params: [
      num('amount', 'Amount', 0, 100, 70, '%'), num('size', 'Size', 10, 100, 40, '%'), num('speed', 'Speed', 0, 5, 1, '', 0.1),
      num('tint', 'Water tint', 0, 100, 45, '%'), color('color', 'Colour', '#BDF6FF'),
    ],
  },
  aurora: {
    label: 'Aurora', category: 'light', icon: 'lucide:mountain',
    params: [
      num('amount', 'Amount', 0, 100, 85, '%'), num('position', 'Height', 0, 100, 60, '%'), num('dark', 'Darken picture', 0, 100, 55, '%'),
      num('speed', 'Speed', 0, 5, 1, '', 0.1), color('color', 'Colour', '#2BFFA0'), color('color2', 'Second colour', '#9A4DFF'),
    ],
  },
  prism: {
    label: 'Prism', category: 'light', icon: 'lucide:pyramid',
    params: [
      num('amount', 'Amount', 0, 100, 70, '%'), num('distance', 'Distance', 0, 400, 90, 'px'), num('spread', 'Rainbow', 0, 100, 50, '%'),
      angle('angle', 'Angle', -30), num('speed', 'Spin', -5, 5, 0, '', 0.1),
    ],
  },
  beatFlash: {
    label: 'Beat flash', category: 'light', icon: 'lucide:zap',
    params: [
      num('amount', 'Amount', 0, 100, 80, '%'), num('bpm', 'Beats per minute', 20, 600, 120), num('decay', 'Fade', 5, 100, 45, '%'),
      color('color', 'Colour', '#FFFFFF'),
    ],
    sample: { time: 0.07 },
  },
  clubStrobe: {
    label: 'Club strobe', category: 'light', icon: 'lucide:siren',
    params: [
      num('amount', 'Amount', 0, 100, 90, '%'), num('bpm', 'Beats per minute', 20, 600, 128), num('dark', 'Darken between', 0, 100, 75, '%'),
      color('color', 'Colour', '#FF1F6B'), color('color2', 'Second colour', '#1F5BFF'), color('color3', 'Third colour', '#18E0A0'),
    ],
    sample: { time: 0.05 },
  },
  discoBall: {
    label: 'Disco ball', category: 'light', icon: 'lucide:disc-3',
    params: [
      num('amount', 'Amount', 0, 100, 90, '%'), num('size', 'Size', 10, 100, 40, '%'), num('speed', 'Speed', -5, 5, 1, '', 0.1),
      num('colors', 'Colours', 0, 100, 75, '%'), num('dark', 'Darken rest', 0, 100, 55, '%'),
    ],
  },
  lightFlicker: {
    label: 'Flicker', category: 'light', icon: 'lucide:lightbulb',
    params: [
      num('amount', 'Amount', 0, 100, 65, '%'), num('speed', 'Speed', 0.5, 30, 12, '', 0.5), num('uneven', 'Uneven', 0, 100, 60, '%'),
      num('warmth', 'Warmth', 0, 100, 45, '%'),
    ],
  },
  rgbPulse: {
    label: 'RGB pulse', category: 'light', icon: 'lucide:heart-pulse',
    params: [
      num('amount', 'Amount', 0, 200, 50, 'px'), num('bpm', 'Beats per minute', 20, 600, 120), num('decay', 'Fade', 5, 100, 55, '%'),
      num('zoom', 'Punch', 0, 100, 35, '%'), angle('angle', 'Angle', 0),
    ],
    sample: { time: 0.05 },
  },
};
