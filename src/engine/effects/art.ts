import { angle, color, num, type PackEffect } from './define';

export type ArtEffect =
  | 'lineArt' | 'pencilSketch' | 'mangaInk' | 'crosshatch' | 'engraving' | 'chalkboard' | 'blueprint' | 'neonSketch'
  | 'cartoon' | 'celShade' | 'popArt' | 'paperCut'
  | 'oilPaint' | 'brushStrokes' | 'watercolor' | 'dotPainting'
  | 'emboss' | 'clay'
  | 'stainedGlass' | 'lowPoly' | 'hexMosaic' | 'crossStitch' | 'knit' | 'toyBricks';

/** Draws the hand-made part anew a few times a second. */
const boil = (def: number) => num('boil', 'Line boil', 0, 100, def, '%');
const weight = (max: number, def: number, min = 0.5) => num('weight', 'Line weight', min, max, def, 'px', 0.5);

export const ART_EFFECTS: Record<ArtEffect, PackEffect> = {
  lineArt: {
    label: 'Line art', category: 'art', icon: 'lucide:pen-line',
    params: [
      weight(16, 5), num('detail', 'Detail', 0, 100, 60, '%'), num('keep', 'Keep colour', 0, 100, 0, '%'), boil(30),
      color('ink', 'Line colour', '#1B1B22'), color('paper', 'Paper', '#F7F2E8'),
    ],
    sample: { params: { weight: 10 } },
  },
  pencilSketch: {
    label: 'Pencil sketch', category: 'art', icon: 'lucide:pencil',
    params: [
      num('lines', 'Lines', 0, 200, 100, '%'), num('shading', 'Shading', 0, 100, 65, '%'), num('size', 'Stroke size', 2, 14, 4, 'px', 0.5),
      num('color', 'Coloured pencils', 0, 100, 0, '%'), boil(30), color('paper', 'Paper', '#F5F2EA'),
    ],
    sample: { params: { size: 6, shading: 80 } },
  },
  mangaInk: {
    label: 'Manga ink', category: 'art', icon: 'lucide:pen-tool',
    params: [
      num('blacks', 'Black areas', 0, 100, 40, '%'), num('hatching', 'Hatching', 0, 100, 45, '%'), num('spacing', 'Line spacing', 5, 40, 11, 'px'),
      weight(16, 4.5, 0), angle('angle', 'Angle', 45), boil(0),
    ],
    sample: { params: { spacing: 24, weight: 10 } },
  },
  crosshatch: {
    label: 'Crosshatch', category: 'art', icon: 'lucide:hash',
    params: [
      num('darkness', 'Darkness', 0, 200, 115, '%'), num('spacing', 'Line spacing', 5, 40, 10, 'px'), angle('angle', 'Angle', 40),
      num('keep', 'Keep colour', 0, 100, 0, '%'), color('ink', 'Ink', '#1C2A4F'), color('paper', 'Paper', '#F6EFDF'),
    ],
    sample: { params: { spacing: 20 } },
  },
  engraving: {
    label: 'Engraving', category: 'art', icon: 'lucide:stamp',
    params: [
      num('spacing', 'Line spacing', 5, 40, 9, 'px'), num('contrast', 'Contrast', 50, 250, 130, '%'), num('relief', 'Relief', 0, 100, 45, '%'),
      angle('angle', 'Angle', 20), color('ink', 'Ink', '#17352C'), color('paper', 'Paper', '#EFEBD8'),
    ],
    sample: { params: { spacing: 15 } },
  },
  chalkboard: {
    label: 'Chalkboard', category: 'art', icon: 'lucide:presentation',
    params: [
      weight(20, 7), num('shading', 'Shading', 0, 100, 40, '%'), num('color', 'Coloured chalk', 0, 100, 70, '%'), boil(30),
      color('board', 'Board', '#24372F'), color('chalk', 'Chalk', '#F4F1E6'),
    ],
    sample: { params: { weight: 14 } },
  },
  blueprint: {
    label: 'Blueprint', category: 'art', icon: 'lucide:drafting-compass',
    params: [
      weight(14, 4.5), num('detail', 'Detail', 0, 100, 60, '%'), num('grid', 'Grid', 0, 100, 70, '%'), num('gridSize', 'Grid size', 16, 160, 45, 'px'),
      color('paper', 'Paper', '#1D4FA3'), color('ink', 'Line colour', '#EAF3FF'),
    ],
    sample: { params: { weight: 9, gridSize: 90 } },
  },
  neonSketch: {
    label: 'Neon sketch', category: 'art', icon: 'lucide:spline',
    params: [
      weight(16, 5), num('glow', 'Glow', 0, 200, 100, '%'), num('picture', 'Picture behind', 0, 100, 20, '%'), num('speed', 'Colour speed', 0, 100, 25, '%'),
      color('color', 'Colour', '#FF2BD6'), color('color2', 'Second colour', '#19E3FF'),
    ],
    sample: { params: { weight: 11 } },
  },
  cartoon: {
    label: 'Cartoon', category: 'art', icon: 'lucide:smile',
    params: [
      num('steps', 'Colour steps', 2, 12, 4, '', 0.5), num('smooth', 'Smoothing', 2, 30, 12, 'px'), weight(16, 5.5, 0),
      num('saturation', 'Saturation', 0, 200, 135, '%'), color('ink', 'Outline', '#15121C'),
    ],
    sample: { params: { weight: 11 } },
  },
  celShade: {
    label: 'Cel shading', category: 'art', icon: 'lucide:contrast',
    params: [
      num('shadow', 'Shadow level', 0, 100, 48, '%'), num('strength', 'Shadow strength', 0, 100, 65, '%'), num('highlight', 'Highlights', 0, 100, 45, '%'),
      num('soft', 'Softness', 0, 100, 2, '%'), weight(12, 3, 0), color('color', 'Shadow colour', '#7A6CC8'),
    ],
    sample: { params: { weight: 7 } },
  },
  popArt: {
    label: 'Pop-art print', category: 'art', icon: 'lucide:swatch-book',
    params: [
      color('dark', 'Dark areas', '#2A1FA8'), color('middle', 'Middle', '#FF2D6F'), color('light', 'Light areas', '#FFD21F'),
      weight(20, 7, 0), num('offset', 'Misprint', 0, 40, 9, 'px'), num('brightness', 'Brightness', -50, 50, 0),
    ],
    sample: { params: { weight: 13 } },
  },
  paperCut: {
    label: 'Paper cut-out', category: 'art', icon: 'lucide:layers',
    params: [
      num('layers', 'Layers', 2, 10, 5), num('depth', 'Depth', 0, 60, 16, 'px'), angle('angle', 'Light angle', -125),
      num('keep', 'Keep colour', 0, 100, 0, '%'), color('front', 'Front paper', '#35195C'), color('back', 'Back paper', '#FFC98A'),
    ],
    sample: { params: { depth: 30 } },
  },
  oilPaint: {
    label: 'Oil paint', category: 'art', icon: 'lucide:paintbrush',
    params: [num('size', 'Brush size', 2, 40, 24, 'px'), num('relief', 'Relief', 0, 100, 75, '%'), num('saturation', 'Saturation', 0, 200, 120, '%')],
    sample: { params: { size: 40, relief: 100 } },
  },
  brushStrokes: {
    label: 'Brush strokes', category: 'art', icon: 'lucide:brush',
    params: [
      num('size', 'Stroke size', 10, 90, 32, 'px'), num('length', 'Length', 0, 100, 55, '%'), num('variety', 'Colour variety', 0, 100, 40, '%'),
      num('relief', 'Relief', 0, 100, 60, '%'), angle('turn', 'Turn', 0), boil(0),
    ],
    sample: { params: { size: 64 } },
  },
  watercolor: {
    label: 'Watercolour', category: 'art', icon: 'lucide:droplets',
    params: [
      num('bleed', 'Bleeding', 0, 80, 16, 'px'), num('rims', 'Dark rims', 0, 100, 60, '%'), num('paper', 'Paper', 0, 100, 60, '%'),
      num('pigment', 'Pigment', 10, 100, 85, '%'), boil(0),
    ],
    sample: { params: { bleed: 30, rims: 100 } },
  },
  dotPainting: {
    label: 'Dot painting', category: 'art', icon: 'lucide:palette',
    params: [
      num('size', 'Dab size', 6, 60, 18, 'px'), num('variety', 'Colour variety', 0, 100, 35, '%'), num('relief', 'Relief', 0, 100, 30, '%'),
      color('canvas', 'Canvas', '#EFE6D2'),
    ],
    sample: { params: { size: 38 } },
  },
  emboss: {
    label: 'Emboss', category: 'art', icon: 'lucide:square-stack',
    params: [
      num('strength', 'Strength', 0, 300, 180, '%'), num('depth', 'Depth', 1, 20, 6, 'px', 0.5), angle('angle', 'Light angle', -135),
      num('keep', 'Keep colour', 0, 100, 0, '%'), color('material', 'Material', '#8E8E93'),
    ],
    sample: { params: { depth: 12, strength: 240 } },
  },
  clay: {
    label: 'Clay', category: 'art', icon: 'lucide:shapes',
    params: [
      num('depth', 'Depth', 0, 100, 55, '%'), num('soft', 'Softness', 4, 60, 18, 'px'), num('shine', 'Shine', 0, 100, 35, '%'),
      num('marks', 'Finger marks', 0, 100, 35, '%'), angle('angle', 'Light angle', -125), boil(0),
    ],
    sample: { params: { depth: 80, soft: 36 } },
  },
  stainedGlass: {
    label: 'Stained glass', category: 'art', icon: 'lucide:gem',
    params: [
      num('size', 'Pane size', 20, 240, 52, 'px'), num('lead', 'Lead', 0, 24, 6, 'px', 0.5), num('glow', 'Light', 0, 100, 60, '%'),
      num('variety', 'Uneven glass', 0, 100, 50, '%'), color('color', 'Lead colour', '#1C1C22'),
    ],
    sample: { params: { size: 110, lead: 12 } },
  },
  lowPoly: {
    label: 'Low poly', category: 'art', icon: 'lucide:triangle',
    params: [
      num('size', 'Triangle size', 12, 240, 46, 'px'), num('irregular', 'Irregularity', 0, 100, 75, '%'), num('facets', 'Facets', 0, 100, 35, '%'),
      num('lines', 'Edge lines', 0, 100, 0, '%'),
    ],
    sample: { params: { size: 100 } },
  },
  hexMosaic: {
    label: 'Hexagon tiles', category: 'art', icon: 'lucide:hexagon',
    params: [
      num('size', 'Tile size', 10, 200, 36, 'px'), num('gap', 'Gap', 0, 24, 3, 'px', 0.5), num('relief', 'Relief', 0, 100, 60, '%'),
      num('variety', 'Colour variety', 0, 100, 30, '%'), color('grout', 'Grout', '#2A2A30'),
    ],
    sample: { params: { size: 76, gap: 6 } },
  },
  crossStitch: {
    label: 'Cross-stitch', category: 'art', icon: 'lucide:x',
    params: [
      num('size', 'Stitch size', 8, 80, 20, 'px'), num('thread', 'Thread', 20, 100, 85, '%'), num('tones', 'Tones', 2, 16, 7),
      num('relief', 'Relief', 0, 100, 80, '%'), color('cloth', 'Cloth', '#EDE4D0'),
    ],
    sample: { params: { size: 52 } },
  },
  knit: {
    label: 'Knitted wool', category: 'art', icon: 'lucide:shirt',
    params: [num('size', 'Stitch size', 8, 90, 24, 'px'), num('relief', 'Relief', 0, 100, 85, '%'), num('fuzz', 'Fuzz', 0, 100, 40, '%')],
    sample: { params: { size: 60 } },
  },
  toyBricks: {
    label: 'Toy bricks', category: 'art', icon: 'lucide:toy-brick',
    params: [
      num('size', 'Brick size', 10, 120, 36, 'px'), num('tones', 'Tones', 2, 16, 6), num('relief', 'Relief', 0, 100, 80, '%'),
      num('shine', 'Shine', 0, 100, 50, '%'), num('gap', 'Gap', 0, 12, 1.5, 'px', 0.5),
    ],
    sample: { params: { size: 76, gap: 3 } },
  },
};
