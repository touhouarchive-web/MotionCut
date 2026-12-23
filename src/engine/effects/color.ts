import { angle, color, num, toggle, type PackEffect } from './define';

export type ColorEffect =
  | 'invert' | 'duotone' | 'gradientMap' | 'posterInks' | 'posterise' | 'threshold' | 'solarise' | 'acidColors' | 'hueCycle' | 'colorPulse'
  | 'levels' | 'richContrast' | 'vibrance' | 'colorBalance' | 'splitTone' | 'blackWhite' | 'channelSwap'
  | 'keepColor' | 'replaceColor' | 'tuneColor' | 'colorWipe' | 'colorOverlay' | 'gradientOverlay'
  | 'thermal' | 'nightVision' | 'infrared' | 'dayForNight' | 'bleachBypass' | 'crossProcess';

const amount = (def = 100) => num('amount', 'Amount', 0, 100, def, '%');

export const COLOR_EFFECTS: Record<ColorEffect, PackEffect> = {
  // Looks
  duotone: {
    label: 'Duotone', category: 'color', icon: 'lucide:blend',
    params: [color('dark', 'Dark colour', '#2A1275'), color('light', 'Light colour', '#5CF0B4'), num('contrast', 'Contrast', 0, 100, 30, '%'), amount()],
  },
  gradientMap: {
    label: 'Three-tone map', category: 'color', icon: 'lucide:swatch-book',
    params: [
      color('dark', 'Shadows', '#0B1F4B'), color('mid', 'Midtones', '#E23E78'), color('light', 'Highlights', '#FFEBB0'),
      num('balance', 'Balance', -100, 100, 0), amount(),
    ],
  },
  posterInks: {
    label: 'Four-ink poster', category: 'color', icon: 'lucide:layers',
    params: [
      color('ink1', 'Ink 1, darkest', '#17204D'), color('ink2', 'Ink 2', '#D8334A'), color('ink3', 'Ink 3', '#F6A13C'), color('ink4', 'Ink 4, lightest', '#FFF1D0'),
      num('balance', 'Balance', -100, 100, 0), num('smooth', 'Smoothing', 0, 40, 5, 'px', 0.5),
    ],
  },
  posterise: {
    label: 'Posterise', category: 'color', icon: 'lucide:chart-no-axes-column-increasing',
    params: [num('levels', 'Levels', 2, 16, 5), num('softness', 'Softness', 0, 100, 10, '%'), num('color', 'Colour', 0, 200, 110, '%'), amount()],
  },
  threshold: {
    label: 'Threshold', category: 'color', icon: 'lucide:circle-slash-2',
    params: [
      num('level', 'Level', 0, 100, 55, '%'), num('softness', 'Softness', 0, 100, 6, '%'),
      color('dark', 'Dark colour', '#000000'), color('light', 'Light colour', '#FFFFFF'), amount(),
    ],
  },
  solarise: {
    label: 'Solarise', category: 'color', icon: 'lucide:sun',
    params: [num('point', 'Turning point', 5, 95, 60, '%'), num('color', 'Colour', 0, 100, 75, '%'), amount()],
  },
  acidColors: {
    label: 'Acid colours', category: 'color', icon: 'lucide:waves',
    params: [
      num('bands', 'Bands', 0.5, 6, 1.6, '', 0.1), num('speed', 'Speed', 0, 4, 0.25, '', 0.05), angle('hue', 'Colour shift', 0),
      num('shading', 'Shading', 0, 100, 45, '%'), amount(),
    ],
  },
  hueCycle: {
    label: 'Hue cycle', category: 'color', icon: 'lucide:rainbow',
    params: [
      num('speed', 'Speed', 0, 4, 0.3, '', 0.05), num('spread', 'Spread', 0, 200, 60, '%'), angle('angle', 'Angle', 30),
      angle('hue', 'Colour shift', 0), num('color', 'Colour', 0, 200, 130, '%'), amount(),
    ],
  },
  colorPulse: {
    label: 'Two-light pulse', category: 'color', icon: 'lucide:activity',
    params: [
      color('first', 'First light', '#FF8A3C'), color('second', 'Second light', '#3C78FF'), num('speed', 'Speed', 0, 10, 1, '', 0.1),
      num('snap', 'Snap', 0, 100, 20, '%'), amount(75),
    ],
  },
  thermal: {
    label: 'Heat camera', category: 'color', icon: 'lucide:thermometer-sun',
    params: [
      num('heat', 'Heat', -100, 100, 0), num('contrast', 'Contrast', 0, 100, 40, '%'), num('warm', 'Warm colours', 0, 100, 60, '%'),
      num('rainbow', 'Rainbow', 0, 100, 0, '%'), num('smooth', 'Softness', 0, 60, 8, 'px', 0.5), amount(),
    ],
  },
  nightVision: {
    label: 'Night vision', category: 'color', icon: 'lucide:scan-eye',
    params: [
      color('color', 'Colour', '#4DFF6A'), num('gain', 'Brightness', 0, 100, 50, '%'), num('noise', 'Noise', 0, 100, 45, '%'),
      num('lines', 'Scan lines', 0, 100, 40, '%'), num('edges', 'Dark edges', 0, 100, 65, '%'), amount(),
    ],
  },
  infrared: {
    label: 'Infrared film', category: 'color', icon: 'lucide:trees',
    params: [
      color('leaves', 'Leaves', '#FF5C96'), num('bright', 'Leaf brightness', 0, 100, 50, '%'), num('sky', 'Dark sky', 0, 100, 50, '%'), amount(),
    ],
  },
  dayForNight: {
    label: 'Day for night', category: 'color', icon: 'lucide:moon-star',
    params: [
      num('darkness', 'Darkness', 0, 100, 50, '%'), color('moon', 'Moonlight', '#7FA0E8'), num('color', 'Colour left', 0, 100, 30, '%'),
      num('lights', 'Keep lights', 0, 100, 30, '%'), amount(),
    ],
  },
  bleachBypass: {
    label: 'Bleach bypass', category: 'color', icon: 'lucide:flask-conical',
    params: [num('silver', 'Silver', 0, 100, 60, '%'), num('contrast', 'Contrast', 0, 100, 70, '%'), amount()],
  },
  crossProcess: {
    label: 'Cross process', category: 'color', icon: 'lucide:test-tubes',
    params: [num('contrast', 'Contrast', 0, 100, 50, '%'), num('cast', 'Green or magenta', -100, 100, -25), amount(80)],
  },
  // Grading
  levels: {
    label: 'Levels', category: 'color', icon: 'lucide:sliders-vertical',
    params: [
      num('black', 'Black point', 0, 100, 10, '%'), num('white', 'White point', 0, 100, 88, '%'), num('mid', 'Midtones', -100, 100, 0),
      num('outBlack', 'Output black', 0, 100, 0, '%'), num('outWhite', 'Output white', 0, 100, 100, '%'),
    ],
  },
  richContrast: {
    label: 'Rich contrast', category: 'color', icon: 'lucide:contrast',
    params: [
      num('amount', 'Amount', 0, 100, 60, '%'), num('middle', 'Middle', 20, 80, 48, '%'), num('color', 'Colour', 0, 100, 25, '%'),
      num('highlights', 'Protect highlights', 0, 100, 50, '%'), num('skin', 'Protect skin', 0, 100, 60, '%'),
    ],
  },
  vibrance: {
    label: 'Vibrance', category: 'color', icon: 'lucide:droplets',
    params: [num('amount', 'Vibrance', -100, 100, 65), num('saturation', 'Saturation', -100, 100, 0), num('skin', 'Protect skin', 0, 100, 70, '%')],
  },
  colorBalance: {
    label: 'Colour balance', category: 'color', icon: 'lucide:scale',
    params: [
      num('shadowWarm', 'Shadows warmth', -100, 100, -45), num('shadowTint', 'Shadows tint', -100, 100, -10),
      num('midWarm', 'Midtones warmth', -100, 100, 10), num('midTint', 'Midtones tint', -100, 100, 0),
      num('lightWarm', 'Highlights warmth', -100, 100, 45), num('lightTint', 'Highlights tint', -100, 100, 5),
    ],
  },
  splitTone: {
    label: 'Split tone', category: 'color', icon: 'lucide:sun-moon',
    params: [
      color('dark', 'Shadows', '#5A2CA8'), color('light', 'Highlights', '#FFC458'), num('balance', 'Balance', -100, 100, 0), amount(60),
    ],
  },
  blackWhite: {
    label: 'Black and white', category: 'color', icon: 'lucide:eclipse',
    params: [
      num('reds', 'Reds', -50, 200, 60, '%'), num('yellows', 'Yellows', -50, 200, 85, '%'), num('greens', 'Greens', -50, 200, 45, '%'),
      num('cyans', 'Cyans', -50, 200, 40, '%'), num('blues', 'Blues', -50, 200, 5, '%'), num('magentas', 'Magentas', -50, 200, 60, '%'),
    ],
  },
  channelSwap: {
    label: 'Channel swap', category: 'color', icon: 'lucide:shuffle',
    params: [
      num('redBlue', 'Red and blue', 0, 100, 100, '%'), num('redGreen', 'Red and green', 0, 100, 0, '%'), num('greenBlue', 'Green and blue', 0, 100, 0, '%'),
      num('keep', 'Keep brightness', 0, 100, 50, '%'),
    ],
  },
  // One colour
  keepColor: {
    label: 'Keep one colour', category: 'color', icon: 'lucide:pipette',
    params: [
      color('color', 'Colour to keep', '#E02828'), num('range', 'Range', 0, 100, 8, '%'), num('softness', 'Softness', 0, 100, 15, '%'),
      num('boost', 'Colour boost', 0, 100, 20, '%'), num('rest', 'Colour elsewhere', 0, 100, 0, '%'),
    ],
  },
  replaceColor: {
    label: 'Replace a colour', category: 'color', icon: 'lucide:paint-bucket',
    params: [
      color('from', 'From', '#D03030'), color('to', 'To', '#1F6FE0'), num('range', 'Range', 0, 100, 8, '%'), num('softness', 'Softness', 0, 100, 15, '%'),
      num('match', 'Match brightness', 0, 100, 50, '%'), amount(),
    ],
  },
  tuneColor: {
    label: 'Tune one colour', category: 'color', icon: 'lucide:sliders-horizontal',
    params: [
      color('color', 'Colour', '#3F7FD0'), num('hue', 'Hue', -180, 180, -30, '°'), num('saturation', 'Saturation', -100, 100, 40),
      num('brightness', 'Brightness', -100, 100, -20), num('range', 'Range', 0, 100, 25, '%'), num('softness', 'Softness', 0, 100, 40, '%'),
    ],
  },
  // Over the picture
  colorWipe: {
    label: 'Colour reveal', category: 'color', icon: 'lucide:square-split-horizontal',
    params: [
      num('progress', 'Progress', 0, 100, 50, '%'), angle('angle', 'Angle', 0), num('softness', 'Softness', 0, 100, 25, '%'),
      toggle('round', 'From the centre'), num('grey', 'Grey', 0, 100, 100, '%'),
    ],
  },
  colorOverlay: {
    label: 'Colour overlay', category: 'color', icon: 'lucide:paint-roller',
    params: [
      color('color', 'Colour', '#FF4F2E'), num('light', 'Darker or lighter', -100, 100, -35), num('flat', 'Flatten', 0, 100, 0, '%'), amount(75),
    ],
  },
  gradientOverlay: {
    label: 'Gradient tint', category: 'color', icon: 'lucide:palette',
    params: [
      color('first', 'First colour', '#FF2E7E'), color('second', 'Second colour', '#2B6BFF'), angle('angle', 'Angle', 45),
      num('position', 'Position', -100, 100, 0), num('light', 'Darker or lighter', -100, 100, -20), amount(80),
    ],
  },
  invert: {
    label: 'Invert', category: 'color', icon: 'invert-colors',
    params: [amount()],
  },
};
