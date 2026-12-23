import { angle, color, num, toggle, type PackEffect } from './define';

export type RevealEffect =
  // Show and hide
  | 'linearWipe' | 'clockWipe' | 'irisReveal' | 'blindsReveal' | 'burnDissolve' | 'blockDissolve' | 'checkerWipe'
  | 'rowReveal' | 'dotReveal' | 'brushReveal' | 'scanReveal' | 'blink' | 'gradientFade'
  // Edges
  | 'outerGlow' | 'innerGlow' | 'innerShadow' | 'longShadow' | 'extrude' | 'bevel' | 'sticker' | 'doubleOutline'
  | 'hollowOutline' | 'neonTube' | 'gradientFill' | 'roughEdges' | 'softEdges' | 'roundCorners'
  // Mattes
  | 'lumaKey' | 'colorRangeKey' | 'spillRemover' | 'matteCleaner' | 'invertAlpha' | 'cropEdges';

const progress = (def = 50) => num('progress', 'Progress', 0, 100, def, '%', 0.5);
const softness = (def: number) => num('softness', 'Softness', 0, 100, def, '%');
const percent = (key: string, label: string, def: number, max = 100) => num(key, label, 0, max, def, '%');

export const REVEAL_EFFECTS: Record<RevealEffect, PackEffect> = {
  linearWipe: {
    label: 'Linear wipe', category: 'reveal', icon: 'lucide:arrow-right-from-line',
    params: [progress(), angle('angle', 'Angle', 0), softness(15)],
    sample: { params: { angle: 20, softness: 30 } },
  },
  clockWipe: {
    label: 'Clock wipe', category: 'reveal', icon: 'lucide:clock-4',
    params: [
      progress(65), angle('angle', 'Start angle', 0), num('hands', 'Hands', 1, 8, 1), softness(0),
      percent('centerX', 'Centre X', 50), percent('centerY', 'Centre Y', 50),
    ],
  },
  irisReveal: {
    label: 'Iris shape', category: 'reveal', icon: 'lucide:aperture',
    params: [
      progress(), num('shape', 'Shape', 1, 5, 1), angle('angle', 'Angle', 0), softness(0),
      percent('centerX', 'Centre X', 50), percent('centerY', 'Centre Y', 50),
    ],
    sample: { params: { shape: 4 } },
  },
  blindsReveal: {
    label: 'Blinds', category: 'reveal', icon: 'lucide:blinds',
    params: [
      progress(), num('count', 'Slats', 2, 40, 9), angle('angle', 'Angle', 90), percent('stagger', 'One by one', 15), softness(0),
    ],
  },
  burnDissolve: {
    label: 'Burn dissolve', category: 'reveal', icon: 'lucide:flame',
    params: [
      progress(), num('size', 'Size', 5, 100, 34, '%'), percent('edge', 'Burning edge', 40), color('color', 'Fire colour', '#FF6A14'),
      percent('sweep', 'One direction', 0), angle('angle', 'Angle', -90),
    ],
  },
  blockDissolve: {
    label: 'Block dissolve', category: 'reveal', icon: 'lucide:grid-2x2-x',
    params: [
      progress(), num('size', 'Block size', 8, 300, 54, 'px'), percent('sweep', 'One direction', 55), angle('angle', 'Angle', 0),
      percent('fade', 'Fade', 15),
    ],
  },
  checkerWipe: {
    label: 'Checker wipe', category: 'reveal', icon: 'lucide:grid-3x3',
    params: [progress(35), num('columns', 'Columns', 2, 24, 8), angle('angle', 'Angle', 0), softness(0)],
  },
  rowReveal: {
    label: 'Line by line', category: 'reveal', icon: 'lucide:text-cursor',
    params: [
      progress(60), num('rows', 'Lines', 1, 20, 4), percent('overlap', 'Overlap', 0), softness(6),
      num('steps', 'Steps per line', 0, 60, 0), toggle('reverse', 'From the right'),
    ],
    sample: { params: { overlap: 55 } },
  },
  dotReveal: {
    label: 'Dot reveal', category: 'reveal', icon: 'lucide:layout-grid-circles',
    params: [progress(), num('size', 'Dot size', 12, 300, 60, 'px'), percent('sweep', 'One direction', 70), angle('angle', 'Angle', 0), softness(0)],
  },
  brushReveal: {
    label: 'Brush strokes', category: 'reveal', icon: 'lucide:paintbrush',
    params: [progress(62), num('strokes', 'Strokes', 1, 12, 4), percent('rough', 'Dry brush', 50), angle('angle', 'Angle', -8)],
  },
  scanReveal: {
    label: 'Scan line', category: 'reveal', icon: 'lucide:scan-line',
    params: [
      progress(), angle('angle', 'Angle', 90), color('color', 'Light colour', '#34E1FF'), num('glow', 'Glow size', 0, 400, 110, 'px'),
      num('width', 'Line width', 0, 40, 5, 'px'),
    ],
  },
  blink: {
    label: 'Blink', category: 'reveal', icon: 'lucide:eye-off',
    params: [
      num('rate', 'Speed', 0.2, 15, 2, '', 0.1), percent('on', 'Time visible', 50), percent('fade', 'Fade', 0),
      percent('amount', 'Amount', 100),
    ],
    sample: { params: { amount: 65 }, time: 0.4 },
  },
  gradientFade: {
    label: 'Gradient fade', category: 'reveal', icon: 'lucide:blend',
    params: [
      percent('amount', 'Amount', 100), angle('angle', 'Angle', 90), percent('position', 'Position', 60), percent('length', 'Length', 70),
      toggle('both', 'Both ends'),
    ],
  },

  outerGlow: {
    label: 'Outer glow', category: 'edge', icon: 'lucide:sun',
    params: [color('color', 'Colour', '#FFC83D'), num('size', 'Size', 0, 300, 70, 'px'), percent('strength', 'Strength', 120, 300)],
    sample: { subject: 'shape', params: { size: 60 } },
  },
  innerGlow: {
    label: 'Inner glow', category: 'edge', icon: 'lucide:square-dot',
    params: [color('color', 'Colour', '#7DF3FF'), num('size', 'Size', 0, 300, 60, 'px'), percent('strength', 'Strength', 100, 200)],
    sample: { subject: 'shape', params: { size: 40, color: '#FFF3A0', strength: 140 } },
  },
  innerShadow: {
    label: 'Inner shadow', category: 'edge', icon: 'lucide:square-square',
    params: [
      color('color', 'Colour', '#000000'), percent('opacity', 'Opacity', 75), num('distance', 'Distance', 0, 200, 18, 'px'),
      angle('angle', 'Angle', 45), num('softness', 'Softness', 0, 200, 30, 'px'),
    ],
    sample: { subject: 'shape', params: { distance: 14, softness: 18 } },
  },
  longShadow: {
    label: 'Long shadow', category: 'edge', icon: 'lucide:arrow-down-right',
    params: [
      color('color', 'Colour', '#10131F'), percent('opacity', 'Opacity', 70), num('length', 'Length', 0, 800, 260, 'px'),
      angle('angle', 'Angle', 45), percent('fade', 'Fade', 100),
    ],
    sample: { subject: 'shape', params: { fade: 60 } },
  },
  extrude: {
    label: '3D block', category: 'edge', icon: 'lucide:box',
    params: [
      color('color', 'Side colour', '#D8432F'), num('depth', 'Depth', 0, 300, 45, 'px'), angle('angle', 'Angle', 60),
      percent('shading', 'Shading', 60),
    ],
    sample: { subject: 'shape', params: { color: '#3B6BFF', depth: 34 } },
  },
  bevel: {
    label: 'Bevel', category: 'edge', icon: 'lucide:frame',
    params: [
      num('size', 'Size', 0, 120, 24, 'px'), percent('strength', 'Strength', 85), angle('angle', 'Light angle', -120),
      percent('softness', 'Softness', 25),
    ],
    sample: { subject: 'shape', params: { size: 20, strength: 100 } },
  },
  sticker: {
    label: 'Sticker', category: 'edge', icon: 'lucide:sticker',
    params: [
      color('color', 'Border colour', '#FFFFFF'), num('width', 'Border', 0, 80, 18, 'px'), percent('shadow', 'Shadow', 45),
      percent('sheen', 'Sheen', 28),
    ],
    sample: { subject: 'shape', params: { width: 14 } },
  },
  doubleOutline: {
    label: 'Double outline', category: 'edge', icon: 'lucide:circle-dot',
    params: [
      color('color', 'Inner colour', '#14172B'), num('width', 'Inner width', 0, 60, 10, 'px'),
      color('color2', 'Outer colour', '#FF2E7E'), num('width2', 'Outer width', 0, 60, 12, 'px'),
    ],
    sample: { subject: 'shape', params: { color: '#12162B', color2: '#FFD23F', width: 9, width2: 9 } },
  },
  hollowOutline: {
    label: 'Hollow outline', category: 'edge', icon: 'lucide:type-outline',
    params: [color('color', 'Colour', '#FFFFFF'), num('width', 'Width', 0, 60, 7, 'px'), percent('fill', 'Picture inside', 0)],
    sample: { subject: 'shape', params: { color: '#FF7A59', width: 9 } },
  },
  neonTube: {
    label: 'Neon tube', category: 'edge', icon: 'lucide:lightbulb',
    params: [
      color('color', 'Colour', '#FF2FA0'), num('width', 'Tube width', 2, 40, 12, 'px'), num('glow', 'Glow size', 0, 300, 70, 'px'),
      percent('strength', 'Glow strength', 100, 200), percent('flicker', 'Flicker', 25), percent('fill', 'Picture inside', 0),
    ],
    sample: { subject: 'shape', params: { width: 9, glow: 70, flicker: 0 } },
  },
  gradientFill: {
    label: 'Gradient fill', category: 'edge', icon: 'lucide:paint-bucket',
    params: [
      percent('amount', 'Amount', 100), color('color', 'First colour', '#FF3D81'), color('color2', 'Second colour', '#FFC23D'),
      angle('angle', 'Angle', 60), percent('length', 'Length', 80, 200), percent('detail', 'Keep detail', 60),
    ],
    sample: { subject: 'shape', params: { color: '#5B3BFF', color2: '#2FF0C8' } },
  },
  roughEdges: {
    label: 'Torn edges', category: 'edge', icon: 'lucide:scroll',
    params: [
      num('amount', 'Roughness', 0, 120, 26, 'px'), num('size', 'Detail size', 10, 300, 90, 'px'), num('paper', 'Paper edge', 0, 40, 9, 'px'),
      color('color', 'Paper colour', '#F7F2E8'), num('redraw', 'Redraw speed', 0, 15, 0),
    ],
  },
  softEdges: {
    label: 'Soft edges', category: 'edge', icon: 'lucide:square-dashed',
    params: [num('size', 'Size', 0, 400, 130, 'px'), percent('amount', 'Amount', 100)],
    sample: { subject: 'shape', params: { size: 50 } },
  },
  roundCorners: {
    label: 'Rounded corners', category: 'edge', icon: 'lucide:square-round-corner',
    params: [
      num('radius', 'Radius', 0, 540, 90, 'px'), percent('smooth', 'Smooth curve', 30), num('inset', 'Inset', 0, 300, 0, 'px'),
      num('softness', 'Softness', 0, 200, 0, 'px'),
    ],
    sample: { params: { radius: 90, inset: 14 } },
  },

  lumaKey: {
    label: 'Luma key', category: 'key', icon: 'lucide:sun-moon',
    params: [percent('strength', 'Strength', 40), softness(15), toggle('light', 'Remove the light')],
    sample: { subject: 'dark', params: { strength: 20 } },
  },
  colorRangeKey: {
    label: 'Colour range key', category: 'key', icon: 'lucide:pipette',
    params: [color('color', 'Key colour', '#5B92D6'), percent('range', 'Range', 30), softness(15), toggle('keep', 'Keep only this')],
  },
  spillRemover: {
    label: 'Spill remover', category: 'key', icon: 'lucide:droplet-off',
    params: [color('color', 'Spill colour', '#00FF00'), percent('amount', 'Amount', 100), percent('range', 'Range', 50)],
  },
  matteCleaner: {
    label: 'Matte cleaner', category: 'key', icon: 'lucide:brush-cleaning',
    params: [num('choke', 'Choke', -40, 40, 6, 'px', 0.5), num('soften', 'Soften', 0, 60, 4, 'px', 0.5)],
    sample: { subject: 'shape', params: { choke: 14, soften: 16 } },
  },
  invertAlpha: {
    label: 'Invert alpha', category: 'key', icon: 'lucide:squares-subtract',
    params: [color('color', 'Colour', '#FFFFFF'), num('margin', 'Margin', 0, 400, 24, 'px'), num('radius', 'Corner radius', 0, 300, 20, 'px')],
    sample: { subject: 'text' },
  },
  cropEdges: {
    label: 'Crop edges', category: 'key', icon: 'lucide:crop',
    params: [
      percent('left', 'Left', 12), percent('top', 'Top', 12), percent('right', 'Right', 12), percent('bottom', 'Bottom', 12),
      num('feather', 'Feather', 0, 300, 0, 'px'),
    ],
  },
};
