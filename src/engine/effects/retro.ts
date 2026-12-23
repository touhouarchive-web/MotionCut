import { angle, color, num, type PackEffect } from './define';

export type RetroEffect =
  | 'vhs' | 'tapeRewind' | 'crtScreen' | 'scanLines' | 'interlaced' | 'tvStatic' | 'badSignal'
  | 'oldFilm' | 'homeMovie' | 'filmBurn' | 'camcorder'
  | 'digitalGlitch' | 'rgbShake' | 'dataMosh' | 'pixelSort'
  | 'eightBit' | 'pocketConsole' | 'oneBitDither' | 'ledWall' | 'terminalScreen'
  | 'cmykPrint' | 'photocopy' | 'hologram' | 'raisedLines';

export const RETRO_EFFECTS: Record<RetroEffect, PackEffect> = {
  vhs: {
    label: 'VHS', category: 'retro', icon: 'lucide:cassette-tape',
    params: [
      num('amount', 'Amount', 0, 100, 85, '%'),
      num('bleed', 'Colour bleed', 0, 100, 55, '%'),
      num('noise', 'Tape noise', 0, 100, 45, '%'),
      num('tracking', 'Tracking error', 0, 100, 55, '%'),
      num('wobble', 'Wobble', 0, 100, 35, '%'),
    ],
  },
  tapeRewind: {
    label: 'Tape rewind', category: 'retro', icon: 'lucide:rewind',
    params: [
      num('amount', 'Amount', 0, 100, 100, '%'),
      num('bars', 'Noise bars', 1, 8, 3, '', 0.1),
      num('speed', 'Speed', -5, 5, 1.2, '', 0.1),
      num('slant', 'Slant', 0, 100, 50, '%'),
      num('noise', 'Tape noise', 0, 100, 50, '%'),
    ],
  },
  crtScreen: {
    label: 'CRT screen', category: 'retro', icon: 'lucide:tv',
    params: [
      num('size', 'Line height', 3, 40, 9, 'px', 0.5),
      num('lines', 'Lines', 0, 100, 60, '%'),
      num('dots', 'Colour stripes', 0, 100, 50, '%'),
      num('curve', 'Curve', 0, 100, 35, '%'),
      num('glow', 'Glow', 0, 100, 45, '%'),
      num('corners', 'Dark corners', 0, 100, 45, '%'),
    ],
    sample: { params: { size: 20, curve: 55 } },
  },
  scanLines: {
    label: 'Scan lines', category: 'retro', icon: 'lucide:align-justify',
    params: [
      num('amount', 'Amount', 0, 100, 60, '%'),
      num('size', 'Distance', 2, 80, 10, 'px', 0.5),
      num('width', 'Width', 5, 95, 50, '%'),
      num('speed', 'Speed', -20, 20, 2, '', 0.1),
      angle('angle', 'Angle', 0),
      color('color', 'Colour', '#000000'),
    ],
    sample: { params: { size: 34, amount: 75 } },
  },
  interlaced: {
    label: 'Interlacing', category: 'retro', icon: 'lucide:rows-4',
    params: [
      num('amount', 'Shift', 0, 120, 22, 'px'),
      num('size', 'Line height', 1, 40, 5, 'px', 0.5),
      num('speed', 'Speed', 0, 12, 2.5, '', 0.1),
      num('blend', 'Ghost', 0, 100, 20, '%'),
    ],
    sample: { params: { amount: 60, size: 16 } },
  },
  tvStatic: {
    label: 'TV static', category: 'retro', icon: 'lucide:tv-minimal',
    params: [
      num('amount', 'Amount', 0, 100, 55, '%'),
      num('size', 'Size', 1, 30, 4, 'px', 0.5),
      num('contrast', 'Contrast', 0, 100, 60, '%'),
      num('color', 'Colour', 0, 100, 0, '%'),
      num('speed', 'Speed', 0, 60, 24),
    ],
    sample: { params: { size: 8 } },
  },
  badSignal: {
    label: 'Bad signal', category: 'retro', icon: 'lucide:antenna',
    params: [
      num('amount', 'Amount', 0, 100, 80, '%'),
      num('tearing', 'Tearing', 0, 100, 50, '%'),
      num('rolling', 'Rolling', 0, 100, 40, '%'),
      num('ghost', 'Ghost picture', 0, 100, 50, '%'),
      num('snow', 'Snow', 0, 100, 45, '%'),
      num('speed', 'Speed', 0, 4, 1, '', 0.1),
    ],
  },
  oldFilm: {
    label: 'Old film', category: 'retro', icon: 'lucide:film',
    params: [
      num('amount', 'Amount', 0, 100, 100, '%'),
      num('sepia', 'Sepia', 0, 100, 45, '%'),
      num('scratches', 'Scratches', 0, 100, 55, '%'),
      num('dust', 'Dust', 0, 100, 55, '%'),
      num('flicker', 'Flicker', 0, 100, 45, '%'),
      num('shake', 'Shake', 0, 100, 35, '%'),
    ],
  },
  homeMovie: {
    label: 'Home movie', category: 'retro', icon: 'lucide:projector',
    params: [
      num('warmth', 'Faded colours', 0, 100, 80, '%'),
      num('grain', 'Grain', 0, 100, 50, '%'),
      num('shake', 'Shake', 0, 100, 40, '%'),
      num('flicker', 'Flicker', 0, 100, 40, '%'),
      num('flashes', 'Light flashes', 0, 100, 45, '%'),
      num('frame', 'Dark frame', 0, 100, 70, '%'),
    ],
  },
  filmBurn: {
    label: 'Film burn', category: 'retro', icon: 'lucide:flame',
    params: [
      num('amount', 'Burnt', 0, 100, 45, '%', 0.5),
      num('size', 'Blister size', 40, 900, 260, 'px'),
      num('speed', 'Speed', 0, 100, 35, '%'),
      num('centerX', 'Start X', 0, 100, 68, '%'),
      num('centerY', 'Start Y', 0, 100, 42, '%'),
      color('color', 'Lamp light', '#FFF1CF'),
    ],
  },
  camcorder: {
    label: 'Camcorder', category: 'retro', icon: 'lucide:camcorder',
    params: [
      num('opacity', 'Opacity', 0, 100, 95, '%'),
      num('inset', 'Inset', 0, 30, 6, '%', 0.5),
      num('size', 'Size', 40, 250, 100, '%'),
      num('blink', 'Blinks a second', 0, 5, 1, '', 0.1),
      color('color', 'Colour', '#FFFFFF'),
      color('lamp', 'Lamp', '#FF2E2E'),
    ],
    sample: { params: { size: 170 }, time: 0.2 },
  },
  digitalGlitch: {
    label: 'Digital glitch', category: 'retro', icon: 'lucide:binary',
    params: [
      num('amount', 'Amount', 0, 100, 60, '%'),
      num('size', 'Block size', 8, 240, 54, 'px'),
      num('rate', 'Bursts a second', 0, 8, 1.5, '', 0.1),
      num('length', 'Burst length', 5, 100, 50, '%'),
      num('split', 'Colour split', 0, 120, 16, 'px'),
      num('errors', 'Wrong colours', 0, 100, 55, '%'),
    ],
    sample: { time: 0.8 },
  },
  rgbShake: {
    label: 'RGB shake', category: 'retro', icon: 'lucide:vibrate',
    params: [
      num('distance', 'Distance', 0, 300, 55, 'px'),
      num('rate', 'Hits a second', 0, 10, 2, '', 0.1),
      num('fade', 'Fade', 0, 100, 50, '%'),
      num('zoom', 'Zoom', 0, 100, 25, '%'),
      num('trail', 'Streaks', 0, 100, 35, '%'),
    ],
    sample: { params: { distance: 80 } },
  },
  dataMosh: {
    label: 'Data mosh', category: 'retro', icon: 'lucide:blocks',
    params: [
      num('amount', 'Distance', 0, 800, 260, 'px'),
      num('size', 'Block size', 6, 160, 32, 'px'),
      num('speed', 'Cycles a second', 0, 4, 0.5, '', 0.05),
      angle('angle', 'Angle', -25),
      num('hold', 'Still blocks', 0, 90, 30, '%'),
      num('lag', 'Colour lag', 0, 100, 40, '%'),
    ],
    sample: { time: 1.5 },
  },
  pixelSort: {
    label: 'Pixel sort', category: 'retro', icon: 'lucide:arrow-down-wide-narrow',
    params: [
      num('amount', 'Amount', 0, 100, 80, '%'),
      num('threshold', 'Threshold', 0, 100, 45, '%'),
      num('size', 'Length', 20, 1500, 480, 'px'),
      num('width', 'Strip width', 1, 60, 4, 'px', 0.5),
      angle('angle', 'Angle', 90),
      num('speed', 'Speed', -3, 3, 0.3, '', 0.05),
    ],
    sample: { params: { width: 8 } },
  },
  eightBit: {
    label: '8-bit', category: 'retro', icon: 'lucide:gamepad-2',
    params: [
      num('size', 'Pixel size', 2, 120, 14, 'px'),
      num('steps', 'Shades', 2, 10, 4, '', 0.5),
      num('dither', 'Dither', 0, 100, 45, '%'),
      num('boost', 'Colour boost', 0, 100, 45, '%'),
    ],
    sample: { params: { size: 26 } },
  },
  pocketConsole: {
    label: 'Pocket console', category: 'retro', icon: 'lucide:gamepad',
    params: [
      num('size', 'Pixel size', 2, 80, 12, 'px'),
      num('contrast', 'Contrast', 0, 100, 40, '%'),
      num('dither', 'Dither', 0, 100, 70, '%'),
      num('grid', 'Pixel grid', 0, 100, 60, '%'),
      color('dark', 'Darkest', '#22302C'),
      color('light', 'Lightest', '#D3DC96'),
    ],
    sample: { params: { size: 26 } },
  },
  oneBitDither: {
    label: '1-bit dither', category: 'retro', icon: 'lucide:grid-3x3',
    params: [
      num('size', 'Dot size', 1, 60, 6, 'px', 0.5),
      num('brightness', 'Brightness', -100, 100, 0),
      num('contrast', 'Contrast', 0, 100, 30, '%'),
      color('dark', 'Dark', '#17152B'),
      color('light', 'Light', '#F6ECD8'),
    ],
    sample: { params: { size: 13 } },
  },
  ledWall: {
    label: 'LED wall', category: 'retro', icon: 'lucide:grip',
    params: [
      num('size', 'Lamp distance', 4, 120, 20, 'px'),
      num('fill', 'Lamp size', 20, 100, 80, '%'),
      num('brightness', 'Brightness', 0, 100, 55, '%'),
      num('glow', 'Glow', 0, 100, 50, '%'),
      num('three', 'Three-colour lamps', 0, 100, 0, '%'),
      num('refresh', 'Refresh bar', 0, 100, 20, '%'),
    ],
    sample: { params: { size: 38 } },
  },
  terminalScreen: {
    label: 'Terminal', category: 'retro', icon: 'lucide:terminal',
    params: [
      num('size', 'Character size', 8, 120, 27, 'px'),
      num('contrast', 'Contrast', 0, 100, 45, '%'),
      num('glow', 'Glow', 0, 100, 45, '%'),
      num('lines', 'Scan lines', 0, 100, 35, '%'),
      num('speed', 'Speed', 0, 30, 5),
      color('color', 'Colour', '#4DFF88'),
    ],
    sample: { params: { size: 54, glow: 70 } },
  },
  cmykPrint: {
    label: 'Halftone print', category: 'retro', icon: 'lucide:printer',
    params: [
      num('size', 'Dot size', 3, 100, 13, 'px', 0.5),
      num('ink', 'Ink', 20, 180, 100, '%'),
      num('misprint', 'Misprint', 0, 40, 3, 'px', 0.5),
      num('colored', 'Colour inks', 0, 100, 100, '%'),
      angle('angle', 'Angle', 0),
      color('paper', 'Paper', '#FBF5E6'),
    ],
    sample: { params: { size: 30, misprint: 6 } },
  },
  photocopy: {
    label: 'Photocopy', category: 'retro', icon: 'lucide:copy',
    params: [
      num('contrast', 'Contrast', 0, 100, 70, '%'),
      num('brightness', 'Brightness', -100, 100, 0),
      num('detail', 'Detail', 0, 100, 55, '%'),
      num('dirt', 'Dirt', 0, 100, 50, '%'),
      num('speed', 'Copies a second', 0, 24, 8),
      color('ink', 'Toner', '#1B1A1E'),
      color('paper', 'Paper', '#F3F0E8'),
    ],
  },
  hologram: {
    label: 'Hologram', category: 'retro', icon: 'lucide:scan-face',
    params: [
      num('amount', 'Amount', 0, 100, 100, '%'),
      color('color', 'Colour', '#3FD0FF'),
      num('lines', 'Lines', 0, 100, 60, '%'),
      num('size', 'Line height', 2, 60, 9, 'px', 0.5),
      num('clear', 'See-through', 0, 100, 65, '%'),
      num('glitch', 'Interference', 0, 100, 50, '%'),
    ],
    sample: { params: { size: 22 }, time: 0.8 },
  },
  raisedLines: {
    label: 'Raised lines', category: 'retro', icon: 'lucide:audio-lines',
    params: [
      num('size', 'Line distance', 5, 80, 18, 'px', 0.5),
      num('height', 'Height', 0, 600, 110, 'px'),
      num('width', 'Line width', 1, 20, 3.5, 'px', 0.5),
      color('color', 'Colour', '#74F2FF'),
      num('own', 'Picture colours', 0, 100, 30, '%'),
      num('background', 'Black behind', 0, 100, 100, '%'),
    ],
    sample: { params: { size: 34, width: 8, height: 150 } },
  },
};
