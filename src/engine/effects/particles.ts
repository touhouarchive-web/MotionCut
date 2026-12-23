import { angle, color, num, toggle, type PackEffect } from './define';

export type ParticlesEffect =
  | 'focusLines'
  | 'rushLines'
  | 'impactBurst'
  | 'electricOutline'
  | 'powerAura'
  | 'lightningStrike'
  | 'twinkles'
  | 'glitter'
  | 'confetti'
  | 'fireworks'
  | 'risingHearts'
  | 'petals'
  | 'autumnLeaves'
  | 'snowfall'
  | 'rainfall'
  | 'rainOnGlass'
  | 'fogDrift'
  | 'smokeRise'
  | 'cloudBank'
  | 'fireWall'
  | 'embers'
  | 'fireflies'
  | 'dustMotes'
  | 'bubbles'
  | 'starFlight'
  | 'shootingStars'
  | 'glyphRain'
  | 'scanGrid';

const amount = (def: number, label = 'Amount') => num('amount', label, 0, 100, def, '%');
const size = (def = 100, min = 25, max = 300) => num('size', 'Size', min, max, def, '%');
const speed = (def = 100, max = 300) => num('speed', 'Speed', 0, max, def, '%');
const wind = (def: number) => num('wind', 'Wind', -80, 80, def, '°');

/** Sizes are relative to the picture: 100 % suits it whatever its resolution. */
export const PARTICLES_EFFECTS: Record<ParticlesEffect, PackEffect> = {
  focusLines: {
    label: 'Speed lines', category: 'particles', icon: 'lucide:focus',
    params: [
      amount(65), num('opening', 'Clear centre', 0, 100, 45, '%'), num('width', 'Thickness', 20, 300, 100, '%'),
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'), color('color', 'Colour', '#FFFFFF'),
    ],
    sample: { params: { width: 160 } },
  },
  rushLines: {
    label: 'Rushing lines', category: 'particles', icon: 'lucide:wind',
    params: [
      amount(55), num('width', 'Thickness', 25, 300, 100, '%'), speed(), angle('angle', 'Angle', 0),
      num('clear', 'Clear middle', 0, 100, 60, '%'), color('color', 'Colour', '#FFFFFF'),
    ],
    sample: { params: { width: 220 } },
  },
  impactBurst: {
    label: 'Impact burst', category: 'particles', icon: 'lucide:bomb',
    params: [
      size(100, 20, 250), num('spikes', 'Spikes', 6, 40, 18), num('rate', 'Bursts per second', 0.2, 4, 1, '', 0.1),
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'), color('color', 'Colour', '#FFD21F'),
    ],
    sample: { time: 0.12 },
  },
  electricOutline: {
    label: 'Electric outline', category: 'particles', icon: 'lucide:zap',
    params: [
      amount(70), num('reach', 'Reach', 4, 80, 22, 'px'), num('width', 'Thickness', 25, 300, 100, '%'), speed(),
      color('color', 'Colour', '#46A6FF'),
    ],
    sample: { params: { reach: 40, width: 220 }, subject: 'shape' },
  },
  powerAura: {
    label: 'Power aura', category: 'particles', icon: 'lucide:flame',
    params: [amount(85, 'Strength'), num('reach', 'Size', 10, 200, 60, 'px'), speed(), color('color', 'Colour', '#FFB21A'), color('core', 'Core colour', '#FFF6D0')],
    sample: { params: { reach: 90 }, subject: 'shape' },
  },
  lightningStrike: {
    label: 'Lightning', category: 'particles', icon: 'lucide:cloud-lightning',
    params: [
      amount(100, 'Brightness'), num('rate', 'Strikes per second', 0.2, 4, 1.2, '', 0.1), num('branches', 'Branches', 0, 100, 65, '%'),
      num('width', 'Thickness', 25, 300, 100, '%'), num('flash', 'Flash', 0, 100, 60, '%'), color('color', 'Colour', '#9DB8FF'),
    ],
    sample: { params: { width: 220 }, subject: 'dark', time: 0.03 },
  },
  twinkles: {
    label: 'Twinkling stars', category: 'particles', icon: 'lucide:sparkles',
    params: [
      amount(55), size(), speed(), angle('angle', 'Angle', 0), color('color', 'Colour', '#FFE9A8'), toggle('outside', 'Outside the shape'),
    ],
    sample: { params: { size: 260 } },
  },
  glitter: {
    label: 'Glitter', category: 'particles', icon: 'lucide:gem',
    params: [
      amount(55), size(), speed(), num('highlights', 'Bright areas only', 0, 100, 0, '%'), num('rainbow', 'Rainbow', 0, 100, 25, '%'),
      color('color', 'Colour', '#FFE6B0'),
    ],
    sample: { params: { size: 260 } },
  },
  confetti: {
    label: 'Confetti', category: 'particles', icon: 'lucide:party-popper',
    params: [
      amount(65), size(), speed(), color('color1', 'Colour 1', '#FF3D7F'), color('color2', 'Colour 2', '#FFC42E'), color('color3', 'Colour 3', '#2FA8FF'),
    ],
    sample: { params: { size: 230 } },
  },
  fireworks: {
    label: 'Fireworks', category: 'particles', icon: 'lucide:rocket',
    params: [amount(70), size(), speed(), num('mix', 'Many colours', 0, 100, 80, '%'), color('color', 'Colour', '#FFB84A')],
    sample: { params: { size: 160 }, subject: 'dark' },
  },
  risingHearts: {
    label: 'Rising hearts', category: 'particles', icon: 'lucide:heart',
    params: [amount(55), size(), speed(), color('color', 'Colour', '#FF3B6B'), toggle('outside', 'Outside the shape')],
    sample: { params: { size: 260 } },
  },
  petals: {
    label: 'Falling petals', category: 'particles', icon: 'lucide:flower',
    params: [amount(60), size(), speed(), wind(25), color('color', 'Colour', '#FF9EC0')],
    sample: { params: { size: 230, amount: 80 } },
  },
  autumnLeaves: {
    label: 'Autumn leaves', category: 'particles', icon: 'lucide:leaf',
    params: [amount(55), size(), speed(), wind(20), color('color', 'Colour', '#E8742A')],
    sample: { params: { size: 200, amount: 75 } },
  },
  snowfall: {
    label: 'Snow', category: 'particles', icon: 'lucide:snowflake',
    params: [amount(60), size(), speed(), wind(12), num('softness', 'Softness', 0, 100, 55, '%'), color('color', 'Colour', '#FFFFFF')],
    sample: { params: { size: 260, amount: 75 } },
  },
  rainfall: {
    label: 'Rain', category: 'particles', icon: 'lucide:cloud-rain-wind',
    params: [
      amount(70), size(), speed(), wind(10), num('splashes', 'Splashes', 0, 100, 0, '%'),
      color('color', 'Colour', '#DCE8F5'),
    ],
    sample: { params: { size: 260, amount: 100, splashes: 70 }, subject: 'dark' },
  },
  rainOnGlass: {
    label: 'Rain on glass', category: 'particles', icon: 'lucide:droplets',
    params: [amount(65), size(), speed(), num('bend', 'Refraction', 0, 100, 55, '%'), num('mist', 'Misted glass', 0, 100, 60, '%')],
    sample: { params: { size: 280, amount: 85 } },
  },
  fogDrift: {
    label: 'Drifting fog', category: 'particles', icon: 'lucide:cloud-fog',
    params: [amount(65), size(), speed(), num('height', 'Height', 0, 100, 65, '%'), angle('angle', 'Direction', 0), color('color', 'Colour', '#E6ECF2')],
  },
  smokeRise: {
    label: 'Smoke', category: 'particles', icon: 'lucide:waves',
    params: [amount(65), size(), speed(), num('height', 'Height', 0, 100, 80, '%'), wind(8), color('color', 'Colour', '#C9CCD2')],
  },
  cloudBank: {
    label: 'Clouds', category: 'particles', icon: 'lucide:cloud',
    params: [amount(36), size(), speed(), angle('angle', 'Direction', 0), num('shade', 'Shading', 0, 100, 70, '%'), color('color', 'Colour', '#FFFFFF')],
  },
  fireWall: {
    label: 'Fire', category: 'particles', icon: 'lucide:brick-wall-fire',
    params: [amount(100, 'Strength'), num('height', 'Height', 5, 100, 45, '%'), size(), speed(), color('color', 'Colour', '#FF7A1E')],
  },
  embers: {
    label: 'Embers', category: 'particles', icon: 'lucide:flame-kindling',
    params: [amount(65), size(), speed(), wind(10), num('glow', 'Glow from below', 0, 100, 45, '%'), color('color', 'Colour', '#FF6A1A')],
    sample: { params: { size: 260, amount: 90 }, subject: 'dark' },
  },
  fireflies: {
    label: 'Fireflies', category: 'particles', icon: 'lucide:bug',
    params: [amount(60), size(), speed(), num('glow', 'Glow', 0, 100, 60, '%'), color('color', 'Colour', '#D8F24A')],
    sample: { params: { size: 200, amount: 80 }, subject: 'dark' },
  },
  dustMotes: {
    label: 'Dust in light', category: 'particles', icon: 'lucide:sun-dim',
    params: [
      amount(65), size(), speed(), num('beams', 'Light beams', 0, 100, 60, '%'), angle('angle', 'Direction', 55), color('color', 'Colour', '#FFE8C2'),
    ],
    sample: { params: { size: 220, beams: 90 } },
  },
  bubbles: {
    label: 'Bubbles', category: 'particles', icon: 'lucide:bubbles',
    params: [amount(60), size(), speed(), num('rainbow', 'Rainbow', 0, 100, 60, '%'), color('color', 'Colour', '#E4F6FF')],
    sample: { params: { size: 200 } },
  },
  starFlight: {
    label: 'Star flight', category: 'particles', icon: 'lucide:orbit',
    params: [
      amount(75), speed(), num('streaks', 'Streaks', 0, 100, 40, '%'),
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'), color('color', 'Colour', '#FFFFFF'),
    ],
    sample: { params: { amount: 100, streaks: 70 }, subject: 'dark' },
  },
  shootingStars: {
    label: 'Shooting stars', category: 'particles', icon: 'lucide:star',
    params: [
      amount(60), num('length', 'Length', 10, 200, 100, '%'), num('width', 'Thickness', 25, 300, 100, '%'), speed(), angle('angle', 'Angle', 35),
      color('color', 'Colour', '#BFD9FF'),
    ],
    sample: { params: { width: 260, amount: 100 }, subject: 'dark' },
  },
  glyphRain: {
    label: 'Falling signs', category: 'particles', icon: 'lucide:binary',
    params: [amount(80), size(), speed(), num('darken', 'Darken picture', 0, 100, 45, '%'), color('color', 'Colour', '#3CFF7A')],
    sample: { params: { size: 280, amount: 100, darken: 75 } },
  },
  scanGrid: {
    label: 'Scanning grid', category: 'particles', icon: 'lucide:scan-line',
    params: [
      amount(85, 'Brightness'), num('size', 'Squares', 15, 200, 60, 'px'), speed(), angle('angle', 'Angle', 0), num('relief', 'Relief', 0, 100, 45, '%'),
      color('color', 'Colour', '#35E6FF'),
    ],
    sample: { params: { size: 120 }, subject: 'dark' },
  },
};
