// The test sheets. Each case builds a small project; `check` may probe pixels.
import { Lab, F, effect, mask, set } from './lab.mjs';
import { measureText, resolvedTextStyle } from '@/canvas/text';
import { lookSheets } from './looks.mjs';
import { packSheets } from './packs.mjs';
import { greenScreen, photo, sticker } from './pictures.mjs';
import { transitionSheets } from './transitions.mjs';

const W = 1080;
const H = 810;

function base(Skia, options = {}) {
  const lab = new Lab(options.w ?? W, options.h ?? H, options.background ?? '#101014');
  return lab;
}

const EFFECT_CASES = [
  ['gaussianBlur 20', 'gaussianBlur', {}],
  ['gaussianBlur 200', 'gaussianBlur', { radius: 200 }],
  ['motion blur 40 / 0', 'directionalBlur', {}],
  ['motion blur 300 / 45', 'directionalBlur', { distance: 300, angle: 45 }],
  ['zoom blur 25', 'zoomBlur', {}],
  ['zoom blur 100 at 20,80', 'zoomBlur', { amount: 100, centerX: 20, centerY: 80 }],
  ['chromatic 12', 'chromaticAberration', {}],
  ['chromatic 60 radial 100', 'chromaticAberration', { amount: 60, radial: 100 }],
  ['glow default', 'glow', {}],
  ['glow 200 / 300% pink', 'glow', { radius: 200, intensity: 300, threshold: 20, color: '#FF66CC' }],
  ['vignette default', 'vignette', {}],
  ['vignette 100 small blue', 'vignette', { amount: 100, size: 10, feather: 30, color: '#0000AA' }],
  ['vignette -100', 'vignette', { amount: -100 }],
  ['shadow default', 'dropShadow', {}],
  ['shadow 120 px 90° blue', 'dropShadow', { distance: 120, angle: 90, blur: 60, opacity: 100, color: '#0044FF' }],
  ['border 8', 'border', {}],
  ['border 60 red', 'border', { width: 60, color: '#FF2244' }],
  ['grain 25', 'grain', {}],
  ['grain 100 size 10', 'grain', { amount: 100, size: 10 }],
  ['pixelate 20', 'pixelate', {}],
  ['pixelate 100', 'pixelate', { size: 100 }],
  ['wave default', 'wave', {}],
  ['wave 60 / 90°', 'wave', { amplitude: 60, angle: 90, wavelength: 300 }],
  ['glitch 40', 'glitch', {}],
  ['glitch 100', 'glitch', { amount: 100, blockSize: 80 }],
  ['tile 2x2', 'mosaicTile', {}],
  ['tile 5x3 mirror', 'mosaicTile', { columns: 5, rows: 3, mirror: 1 }],
];

const ADJUST = [
  ['untouched', {}],
  ['exposure +50', { exposure: 50 }], ['exposure -50', { exposure: -50 }],
  ['brightness +50', { brightness: 50 }], ['brightness -50', { brightness: -50 }],
  ['contrast +50', { contrast: 50 }], ['contrast -50', { contrast: -50 }],
  ['saturation +100', { saturation: 100 }], ['saturation -100', { saturation: -100 }],
  ['temperature +60', { temperature: 60 }], ['temperature -60', { temperature: -60 }],
  ['tint +60', { tint: 60 }], ['tint -60', { tint: -60 }],
  ['hue +90', { hue: 90 }], ['hue 180', { hue: 180 }],
  ['highlights +100', { highlights: 100 }], ['highlights -100', { highlights: -100 }],
  ['shadows +100', { shadows: 100 }], ['shadows -100', { shadows: -100 }],
  ['fade 100', { fade: 100 }],
];

export const sheets = {
  ...packSheets,
  ...transitionSheets,
  ...lookSheets,
  /** What a real edit looks like, at the size a phone previews it. */
  demo: {
    width: 540, height: 960, columns: 3,
    cases: (Skia) => {
      const day = photo(Skia, 1080, 1920);
      const night = photo(Skia, 1600, 900, true);
      const logo = sticker(Skia, 500, 500);
      const make = (name, fill) => {
        const lab = base(Skia, { w: 1080, h: 1920 });
        fill(lab);
        return { name, lab };
      };
      return [
        make('caption, picture in picture', (lab) => {
          lab.video(day, { effects: [effect('filter', { intensity: 80 }, 'tealOrange')] });
          lab.video(night, { 'transform.scaleX': 0.62, 'transform.scaleY': 0.62, 'transform.x': 160, 'transform.y': -560, 'transform.rotation': 6,
            effects: [effect('border', { width: 14 }), effect('dropShadow', { distance: 24, blur: 50 })] });
          lab.image(logo, { 'transform.scaleX': 0.25, 'transform.scaleY': 0.25, 'transform.x': -330, 'transform.y': -200, effects: [effect('glow', { radius: 90, intensity: 180, threshold: 10 })] });
          lab.text({ content: 'NO WAY THIS\nACTUALLY WORKED', fontFamily: 'Montserrat', bold: true, fontSize: 104, strokeWidth: 10, strokeColor: '#101010' }, { 'transform.y': 420 });
          lab.text({ content: 'day 12 of the challenge', fontFamily: 'Caveat', fontSize: 84, background: { enabled: true, color: '#ffd23f', radius: 30, padding: 26 }, color: '#202020' }, { 'transform.y': 690, 'transform.rotation': -3 });
        }),
        make('neon title over a blurred clip', (lab) => {
          lab.video(night, { fit: 'cover', effects: [effect('gaussianBlur', { radius: 40 }), effect('colorAdjust', { brightness: -25, saturation: 20 })] });
          lab.video(night, { effects: [effect('chromaticAberration', { amount: 10 })] });
          lab.text({ content: 'Neon', fontFamily: 'Pacifico', fontSize: 300, color: '#ff7ad9' }, { 'transform.y': -560, effects: [effect('glow', { radius: 120, intensity: 200, threshold: 0, color: '#ff40c0' })] });
          lab.shape('star', { 'transform.y': 600, 'shape.width': 420, 'shape.height': 420, 'fill.type': 'none', 'stroke.enabled': true, 'stroke.width': 14, 'stroke.color': '#60f0ff', 'stroke.join': 'round', effects: [effect('glow', { radius: 80, intensity: 200, threshold: 0 })] });
        }),
        make('masked pictures, film look on top', (lab) => {
          lab.shape('rectangle', { 'shape.width': 1080, 'shape.height': 1920, 'fill.type': 'linear', 'fill.color': '#f6d8c0', 'fill.color2': '#c86a5a', 'fill.angle': 70, 'stroke.enabled': false });
          lab.image(day, { 'transform.y': -300, masks: [mask('heart', { width: 1080, height: 1920 }, { width: 820, height: 780 })], effects: [effect('border', { width: 40 }), effect('dropShadow', { blur: 60, distance: 20 })] });
          lab.text({ content: 'summer', fontFamily: 'Playfair Display', italic: true, fontSize: 250, color: '#40201c' }, { 'transform.y': 420 });
          lab.special('adjustment', { effects: [effect('filter', { intensity: 90 }, 'faded'), effect('grain', { amount: 30, size: 2.5 }), effect('vignette', { amount: 55 })] });
        }),
      ];
    },
  },
  effectsPhoto: {
    width: 360, height: 270, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      return EFFECT_CASES.map(([name, type, params]) => {
        const lab = base(Skia);
        lab.image(img, { effects: [effect(type, params)] });
        return { name, lab };
      });
    },
  },
  effectsSmall: {
    width: 360, height: 270, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      return EFFECT_CASES.map(([name, type, params]) => {
        const lab = base(Skia, { background: '#d8d4c8' });
        lab.video(img, { 'transform.scaleX': 0.55, 'transform.scaleY': 0.55, 'transform.rotation': 12, effects: [effect(type, params)] });
        return { name, lab };
      });
    },
  },
  effectsText: {
    width: 360, height: 270, columns: 5,
    cases: (Skia) => {
      const img = sticker(Skia, 400, 400);
      return EFFECT_CASES.map(([name, type, params]) => {
        const lab = base(Skia, { background: '#4a5a78' });
        lab.text({ content: 'Glow Ág', fontFamily: 'Montserrat', bold: true, fontSize: 170, color: '#ffe680' }, { 'transform.y': -150, effects: [effect(type, params)] });
        lab.image(img, { 'transform.scaleX': 0.5, 'transform.scaleY': 0.5, 'transform.y': 180, effects: [effect(type, params)] });
        return { name, lab };
      });
    },
  },
  colorAdjust: {
    width: 320, height: 240, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      return ADJUST.map(([name, params]) => {
        const lab = base(Skia);
        lab.image(img, { effects: [effect('colorAdjust', params)] });
        return { name, lab };
      });
    },
  },
  filters: {
    width: 320, height: 240, columns: 4,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const night = photo(Skia, 1080, 810, true);
      const looks = ['none', 'vivid', 'warmFilm', 'coolFilm', 'tealOrange', 'noir', 'silver', 'sepia', 'faded', 'dream', 'night', 'cyber'];
      const make = (picture, look, intensity, name) => {
        const lab = base(Skia);
        lab.image(picture, { effects: [effect('filter', { intensity }, look)] });
        return { name, lab };
      };
      return [...looks.map((l) => make(img, l, 100, `${l} 100`)), ...looks.map((l) => make(night, l, 80, `${l} 80`))];
    },
  },
  chromaKey: {
    width: 360, height: 270, columns: 4,
    cases: (Skia) => {
      const img = greenScreen(Skia, 1080, 810);
      const back = photo(Skia, 1080, 810);
      const make = (name, params, over = true) => {
        const lab = base(Skia, { background: '#c04080' });
        if (over) lab.image(back);
        lab.video(img, { effects: [effect('chromaKey', params)] });
        return { name, lab };
      };
      const plain = base(Skia);
      plain.video(img);
      return [
        { name: 'source', lab: plain },
        make('defaults (#00FF00)', {}),
        make('picked colour', { color: '#2ebc46' }),
        make('picked, on magenta', { color: '#2ebc46' }, false),
        make('strength 15', { color: '#2ebc46', similarity: 15 }),
        make('strength 70', { color: '#2ebc46', similarity: 70 }),
        make('softness 60', { color: '#2ebc46', smoothness: 60 }),
        make('spill 0', { color: '#2ebc46', spill: 0 }),
        make('spill 100', { color: '#2ebc46', spill: 100 }),
        make('grey key', { color: '#e8e4dc', similarity: 15 }),
      ];
    },
  },
  blend: {
    width: 300, height: 225, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const modes = ['normal', 'multiply', 'screen', 'overlay', 'add', 'difference', 'darken', 'lighten', 'colorDodge', 'colorBurn',
        'hardLight', 'softLight', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
      return modes.map((m) => {
        const lab = base(Skia);
        lab.image(img);
        const s = lab.shape('rectangle', { 'shape.width': 560, 'shape.height': 700, 'transform.x': -230, blendMode: m, 'fill.type': 'linear', 'fill.color': '#ff8800', 'fill.color2': '#0066ff', 'fill.angle': 90 });
        s.stroke.enabled = false;
        lab.text({ content: 'Aa', fontSize: 300, color: '#40c0a0', strokeWidth: 16, strokeColor: '#802060' }, { 'transform.x': 280, blendMode: m, 'transform.opacity': 0.8 });
        return { name: m, lab };
      });
    },
  },
  masks: {
    width: 300, height: 225, columns: 6,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const size = { width: W, height: H };
      const loop = { closed: true, nodes: [
        { x: -300, y: 0, inX: 0, inY: 160, outX: 0, outY: -260 }, { x: 100, y: -250, inX: -160, inY: 0, outX: 200, outY: 0 },
        { x: 330, y: 200, inX: 0, inY: -120, outX: -60, outY: 120 }, { x: -120, y: 260, inX: 120, inY: 60, outX: -120, outY: -20 }] };
      const one = (name, masks, extra = {}) => {
        const lab = base(Skia, { background: '#e8e0d0' });
        lab.image(img, { masks, ...extra });
        return { name, lab };
      };
      const kinds = ['rectangle', 'ellipse', 'linear', 'mirror', 'star', 'heart', 'path'];
      const list = [];
      for (const k of kinds) {
        const p = k === 'path' ? loop : null;
        list.push(one(k, [mask(k, size, k === 'rectangle' ? { cornerRadius: 60 } : {}, p)]));
        list.push(one(`${k} turned 30 soft`, [mask(k, size, { rotation: 30, feather: 80, x: 60 }, p)]));
        list.push(one(`${k} inverted soft`, [mask(k, size, { feather: 40, inverted: true }, p)]));
      }
      const a = () => mask('ellipse', size, { x: -150, width: 560, height: 560 });
      const b = (mode, v = {}) => mask('rectangle', size, { mode, x: 180, width: 500, height: 420, ...v });
      list.push(one('add + add', [a(), b('add')]), one('add - subtract', [a(), b('subtract')]), one('add x intersect', [a(), b('intersect')]));
      list.push(one('soft add + add', [set(a(), { feather: 60 }), b('add', { feather: 60 })]));
      list.push(one('soft add - subtract', [set(a(), { feather: 60 }), b('subtract', { feather: 60 })]));
      list.push(one('soft add x intersect', [set(a(), { feather: 60 }), b('intersect', { feather: 60 })]));
      list.push(one('only subtract', [b('subtract')]), one('only intersect inverted', [b('intersect', { inverted: true })]));
      list.push(one('opacity 50%', [set(a(), { opacity: 0.5 }), b('add')]));
      list.push(one('subtract 50%', [b('subtract', { opacity: 0.5 })]));
      list.push(one('mask + border + shadow', [mask('heart', size, { width: 600, height: 560 })], { effects: [effect('border', { width: 16 }), effect('dropShadow', { distance: 40, blur: 40 })] }));
      list.push(one('mask + colour (one draw)', [mask('star', size, { width: 700, height: 700 })], { effects: [effect('colorAdjust', { saturation: -100 })] }));
      return list;
    },
  },
  mattes: {
    width: 300, height: 225, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const list = [];
      for (const mode of ['alpha', 'alphaInverted', 'luma', 'lumaInverted']) {
        const lab = base(Skia, { background: '#205060' });
        const pic = lab.image(img);
        const t = lab.text({ content: 'MATTE', fontFamily: 'Anton', fontSize: 340, color: '#ffffff' }, { visible: mode !== 'alpha' });
        pic.matte = { layerId: t.id, mode };
        list.push({ name: `text ${mode}${mode === 'alpha' ? ' (hidden source)' : ''}`, lab });
      }
      for (const mode of ['alpha', 'luma']) {
        const lab = base(Skia, { background: '#205060' });
        const pic = lab.image(img, { 'transform.opacity': 0.8, effects: [effect('dropShadow', { distance: 30 })], 'transform.scaleX': 0.9, 'transform.scaleY': 0.9 });
        const s = lab.shape('star', { 'shape.width': 760, 'shape.height': 760, 'fill.type': 'linear', 'fill.color': '#000000', 'fill.color2': '#ffffff', 'transform.rotation': 15 });
        s.stroke.enabled = false;
        pic.matte = { layerId: s.id, mode };
        list.push({ name: `gradient star ${mode}`, lab });
      }
      {
        const lab = base(Skia, { background: '#205060' });
        const pic = lab.image(img);
        const t = lab.shape('ellipse', { 'shape.width': 500, 'shape.height': 500, effects: [effect('gaussianBlur', { radius: 80 })] });
        t.stroke.enabled = false;
        pic.matte = { layerId: t.id, mode: 'alpha' };
        pic.blendMode = 'screen';
        list.push({ name: 'blurred matte, screen', lab });
      }
      {
        const lab = base(Skia, { background: '#205060' });
        const pic = lab.image(img);
        const t = lab.text({ content: 'later', fontSize: 300 }, { start: 2 });
        pic.matte = { layerId: t.id, mode: 'alphaInverted' };
        list.push({ name: 'inactive source, inverted', lab });
      }
      return list;
    },
  },
  adjustments: {
    width: 300, height: 225, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const logo = sticker(Skia, 400, 400);
      const size = { width: W, height: H };
      const bw = () => effect('colorAdjust', { saturation: -100 });
      const blur = (radius = 60) => effect('gaussianBlur', { radius });
      const make = (name, adjust, above = false) => {
        const lab = base(Skia);
        lab.image(img);
        lab.special('adjustment', adjust);
        if (above) lab.text({ content: 'above', fontSize: 200 });
        return { name, lab };
      };
      const list = [
        make('b&w, text above', { effects: [bw()] }, true),
        make('blur', { effects: [blur()] }),
        make('blur at 50%', { effects: [blur()], 'transform.opacity': 0.5 }),
        make('b&w in a soft ellipse', { effects: [bw()], masks: [mask('ellipse', size, { feather: 60 })] }),
        make('blur outside a heart', { effects: [blur()], masks: [mask('heart', size, { inverted: true })] }),
        make('pixelate band, turned', { effects: [effect('pixelate', { size: 40 })], masks: [mask('mirror', size)], 'transform.rotation': 20 }),
        make('blur, screen', { effects: [blur()], blendMode: 'screen' }),
        make('no effects, multiply', { blendMode: 'multiply' }),
        make('noir + vignette + grain', { effects: [effect('filter', { intensity: 100 }, 'noir'), effect('vignette'), effect('grain')] }),
      ];
      {
        const lab = base(Skia);
        lab.image(img);
        const a = lab.special('adjustment', { effects: [bw()] });
        const t = lab.text({ content: 'MATTE', fontFamily: 'Anton', fontSize: 340 });
        a.matte = { layerId: t.id, mode: 'alpha' };
        list.push({ name: 'b&w inside a text matte', lab });
      }
      {
        const lab = base(Skia);
        lab.image(img);
        lab.special('adjustment', { effects: [bw()], masks: [mask('linear', size, { rotation: 90 })] });
        lab.image(logo, { 'transform.scaleX': 0.5, 'transform.scaleY': 0.5 });
        lab.special('adjustment', { effects: [blur(30)], masks: [mask('linear', size)] });
        list.push({ name: 'two stacked: b&w right, blur top', lab });
      }
      for (const [name, bg] of [['in a transparent group', 'transparent'], ['in a solid group', '#604020']]) {
        const lab = base(Skia, { background: '#d0c8b8' });
        const g = lab.comp(W, H, bg);
        lab.image(logo, { 'transform.x': -200 }, g);
        lab.special('adjustment', { effects: [bw(), effect('dropShadow', { distance: 40, blur: 20 })] }, g);
        lab.image(logo, { 'transform.x': 250, 'transform.scaleX': 0.6, 'transform.scaleY': 0.6 }, g);
        lab.group(g, { 'transform.rotation': 15, 'transform.scaleX': 0.7, 'transform.scaleY': 0.7 });
        list.push({ name, lab });
      }
      {
        const lab = base(Skia, { background: '#d0c8b8' });
        const g = lab.comp(W, H);
        lab.image(logo, {}, g);
        lab.special('adjustment', { effects: [bw()], 'transform.opacity': 0.5 }, g);
        lab.group(g, { effects: [effect('border', { width: 20 })], 'transform.rotationY': 45 });
        list.push({ name: 'half b&w in a tilted, bordered group', lab });
      }
      return list;
    },
  },
  groups: {
    width: 300, height: 225, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const logo = sticker(Skia, 400, 400);
      const size = { width: W, height: H };
      const make = (name, values, fill = () => {}, bg = 'transparent') => {
        const lab = base(Skia, { background: '#2c5a70' });
        const g = lab.comp(W, H, bg);
        fill(lab, g);
        lab.group(g, values);
        return { name, lab };
      };
      const two = (lab, g) => {
        const s = lab.shape('rectangle', { 'shape.width': 500, 'shape.height': 400, 'transform.x': -100, 'fill.color': '#ff8040' }, null, g);
        s.stroke.enabled = false;
        lab.image(logo, { 'transform.x': 120 }, g);
      };
      const list = [
        make('plain', {}, two),
        make('opacity 50% (no see-through overlap)', { 'transform.opacity': 0.5 }, two),
        make('scaled, turned', { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6, 'transform.rotation': 30 }, two),
        make('multiply', { blendMode: 'multiply' }, two),
        make('masked + glow', { masks: [mask('ellipse', size, { width: 500, height: 500 })], effects: [effect('glow', { threshold: 0, radius: 80 })] }, two),
        make('child blend stays inside', {}, (lab, g) => { two(lab, g); lab.shape('ellipse', { blendMode: 'difference', 'fill.color': '#ffffff', 'shape.width': 500, 'shape.height': 500 }, null, g); }),
        make('own background, clipped child', { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6 }, (lab, g) => { lab.image(img, { 'transform.x': 500 }, g); }, '#ffffff'),
      ];
      {
        const lab = base(Skia);
        const inner = lab.comp(W, H);
        const outer = lab.comp(W, H);
        const g1 = F.createGroupLayer(outer.id, 3);
        const g2 = F.createGroupLayer(inner.id, 3);
        lab.video(img, { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6, 'transform.rotation': -10 }, inner, null, 0, `${g1.id}/${g2.id}/`);
        lab.video(img, { 'transform.scaleX': 0.3, 'transform.scaleY': 0.3, 'transform.x': 330, 'transform.y': 250 }, inner, null, 0, `${g2.id}/`);
        lab.add(g2, { 'transform.rotation': 10, effects: [effect('dropShadow', { distance: 30 })] }, outer);
        lab.add(g1, { 'transform.scaleX': 0.9, 'transform.scaleY': 0.9 });
        list.push({ name: 'video in a group in a group', lab });
      }
      return list;
    },
  },
  transforms: {
    width: 300, height: 225, columns: 5,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      const make = (name, values, camera = null) => {
        const lab = base(Skia, { background: '#e0d8c8' });
        lab.image(img, { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6, ...values });
        if (camera) lab.special('camera', camera);
        return { name, lab };
      };
      const list = [
        make('tilt Y 50', { 'transform.rotationY': 50 }),
        make('tilt X -50 + shadow', { 'transform.rotationX': -50, effects: [effect('dropShadow', { distance: 40 })] }),
        make('tilt X 60 Z 20 + border', { 'transform.rotationX': 60, 'transform.rotation': 20, effects: [effect('border', { width: 20 })] }),
        make('skew X 30', { 'transform.skewX': 30 }),
        make('mirrored', { 'transform.scaleX': -0.6 }),
        make('squashed + blur', { 'transform.scaleX': 0.9, 'transform.scaleY': 0.2, effects: [effect('gaussianBlur', { radius: 40 })] }),
        make('camera tilt + colour', { effects: [effect('colorAdjust', { saturation: 80 })] }, { 'transform.rotationY': 30, 'transform.x': 100 }),
        make('masked tilt', { 'transform.rotationY': 45, masks: [mask('ellipse', { width: W, height: H }, { feather: 30 })] }),
      ];
      for (const rotation of [0, 90, 180, 270]) {
        // The texture of a turned video is stored lying down; the picture must come out upright.
        const up = photo(Skia, 600, 800);
        const w = rotation % 180 ? 800 : 600;
        const h = rotation % 180 ? 600 : 800;
        const s = Skia.Surface.Make(w, h);
        const c = s.getCanvas();
        c.translate(w / 2, h / 2);
        c.rotate(-rotation, 0, 0);
        c.drawImage(up, -300, -400);
        const lab = base(Skia, { background: '#e0d8c8' });
        const v = lab.video(s.makeImageSnapshot(), {}, undefined, null, rotation);
        if (rotation === 90) v.crop = { left: 0.2, top: 0, right: 0, bottom: 0.4 };
        if (rotation === 270) v.effects = [effect('colorAdjust', { saturation: -100 })];
        list.push({ name: `video turned ${rotation}${rotation === 90 ? ', cropped' : rotation === 270 ? ', b&w' : ''}`, lab });
      }
      for (const fit of ['contain', 'cover', 'fill']) {
        const lab = base(Skia, { background: '#e0d8c8' });
        lab.image(photo(Skia, 500, 800), { fit });
        list.push({ name: `portrait, ${fit}`, lab });
      }
      return list;
    },
  },
  wipes: {
    width: 240, height: 180, columns: 6,
    cases: (Skia) => {
      const img = photo(Skia, 1080, 810);
      return [0, 0.25, 0.5, 0.75].flatMap((t) => ['wipeIn', 'blurIn', 'slideLeftIn'].map((preset) => {
        const lab = base(Skia);
        const v = lab.image(img, { 'transform.scaleX': 0.7, 'transform.scaleY': 0.7, effects: [effect('dropShadow', { distance: 30, color: '#ff0000' })] });
        v.animations.in = { preset, duration: 1 };
        lab.time = t;
        return { name: `${preset} ${t}`, lab };
      }));
    },
  },
  transitions: {
    width: 220, height: 165, columns: 7,
    cases: (Skia) => {
      const a = photo(Skia, 1080, 810);
      const b = photo(Skia, 1080, 810, true);
      const types = ['dissolve', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'wipeLeft', 'wipeRight',
        'zoomIn', 'zoomOut', 'spin', 'blur'];
      const make = (type, p, one, two, background) => {
        const lab = base(Skia, { background });
        const first = lab.video(one, { start: 0, duration: 2 });
        lab.video(two, { start: 2, duration: 2 }, undefined, first.trackId);
        first.transition = { type, duration: 1 };
        lab.time = 1.5 + p;
        return lab;
      };
      const list = types.flatMap((type) => [0.02, 0.2, 0.4, 0.5, 0.6, 0.8, 0.98].map((p) => ({ name: `${type} ${p}`, lab: make(type, p, a, b, '#ff00ff') })));
      const flat = (color) => {
        const s = Skia.Surface.Make(108, 81);
        s.getCanvas().clear(Skia.Color(color));
        return s.makeImageSnapshot();
      };
      for (const type of ['dissolve', 'blur', 'zoomIn', 'zoomOut', 'spin']) {
        // Two identical clips over magenta: any other colour halfway is background shining through.
        list.push({
          name: `${type}: no dip`, lab: make(type, 0.5, flat('#80a0c0'), flat('#80a0c0'), '#ff00ff'),
          check: (at, w, h) => {
            const px = at(w >> 1, h >> 1);
            return Math.abs(px[0] - 128) > 1 || Math.abs(px[1] - 160) > 1 || Math.abs(px[2] - 192) > 1 ? `centre is ${px}` : null;
          },
        });
      }
      return list;
    },
  },
  shapes: {
    width: 260, height: 195, columns: 6,
    cases: (Skia) => {
      const s = (name, kind, values, path = null) => {
        const lab = base(Skia, { background: '#20242c' });
        lab.shape(kind, { 'fill.color': '#40a0ff', 'shape.width': 600, 'shape.height': 500, 'stroke.enabled': false, ...values }, path);
        return { name, lab };
      };
      const stroke = { 'stroke.enabled': true, 'stroke.width': 40, 'stroke.color': '#ffcc33' };
      const curve = { closed: false, nodes: [
        { x: -300, y: 150, inX: 0, inY: 0, outX: 100, outY: -400 }, { x: 0, y: 0, inX: -100, inY: 200, outX: 100, outY: -200 }, { x: 300, y: -150, inX: -100, inY: 300, outX: 0, outY: 0 }] };
      return [
        s('rectangle', 'rectangle', {}), s('radius 80', 'rectangle', { 'shape.cornerRadius': 80, ...stroke }),
        s('ellipse', 'ellipse', stroke), s('hexagon', 'polygon', stroke), s('triangle r60', 'polygon', { 'shape.points': 3, 'shape.cornerRadius': 60 }),
        s('star', 'star', { ...stroke, 'stroke.width': 16 }), s('star 12 / .8 r20', 'star', { 'shape.points': 12, 'shape.innerRadius': 0.8, 'shape.cornerRadius': 20 }),
        s('linear 0°', 'rectangle', { 'fill.type': 'linear', 'fill.color2': '#ff4080', 'fill.angle': 0 }),
        s('linear 45°', 'rectangle', { 'fill.type': 'linear', 'fill.color2': '#ff4080', 'fill.angle': 45 }),
        s('radial', 'ellipse', { 'fill.type': 'radial', 'fill.color2': '#ff4080' }),
        s('no fill, round join', 'star', { 'fill.type': 'none', ...stroke, 'stroke.join': 'round' }),
        s('bevel join', 'star', { 'fill.type': 'none', ...stroke, 'stroke.join': 'bevel' }),
        s('open path round cap', 'path', { ...stroke, 'stroke.cap': 'round' }, curve), s('open path butt cap', 'path', { ...stroke, 'stroke.cap': 'butt' }, curve),
        s('trim .25-.75', 'ellipse', { ...stroke, 'stroke.trimStart': 0.25, 'stroke.trimEnd': 0.75, 'stroke.cap': 'round' }),
        s('trim path 0-.5 square', 'path', { ...stroke, 'stroke.trimEnd': 0.5, 'stroke.cap': 'square' }, curve),
        s('fill + stroke at 50%', 'rectangle', { ...stroke, 'transform.opacity': 0.5 }),
        s('see-through colours', 'rectangle', { 'fill.color': '#40a0ff80', ...stroke, 'stroke.color': '#ffcc3380' }),
      ];
    },
  },
  text: {
    width: 330, height: 220, columns: 5,
    cases: (Skia, fonts) => {
      const list = [];
      const t = (name, style, values = {}, box = false) => {
        const lab = base(Skia, { background: '#30384a', w: 1080, h: 720 });
        const layer = lab.text({ fontSize: 110, ...style }, values);
        if (box) {
          // The measured box, to compare with what is drawn.
          const m = measureText(resolvedTextStyle(layer.text, {}), fonts);
          lab.shape('rectangle', { 'shape.width': m.width, 'shape.height': m.height, 'fill.type': 'none', 'stroke.enabled': true, 'stroke.width': 3, 'stroke.color': '#ff5050' });
        }
        list.push({ name, lab });
      };
      for (const f of ['Inter', 'Montserrat', 'Fredoka', 'Anton', 'Bebas Neue', 'Playfair Display', 'Pacifico', 'Caveat', 'Permanent Marker', 'Bangers', 'JetBrains Mono', 'Press Start 2P']) {
        t(f, { content: 'Caption 123\nÇa va? Žlutý', fontFamily: f, fontSize: f === 'Press Start 2P' ? 66 : 110 });
        t(`${f} bold italic`, { content: 'Bold & Italic', fontFamily: f, bold: true, italic: true, fontSize: f === 'Press Start 2P' ? 66 : 110 }, {}, true);
      }
      const lorem = 'The quick brown fox jumps over the lazy dog';
      for (const align of ['left', 'center', 'right']) t(`wrap 700, ${align}`, { content: lorem, align, boxWidth: 700, fontSize: 90 }, {}, true);
      for (const align of ['left', 'center', 'right']) t(`two lines, ${align}`, { content: 'Long first line\nshort', align }, {}, true);
      t('spacing 30', { content: 'SPACED\nOUT', letterSpacing: 30 }, {}, true);
      t('spacing -8', { content: 'Tight text', letterSpacing: -8 }, {}, true);
      t('line height 0.8', { content: 'Two\nlines', lineHeight: 0.8 }, {}, true);
      t('line height 2', { content: 'Two\nlines', lineHeight: 2 }, {}, true);
      t('stroke 12', { content: 'Outline', strokeWidth: 12, strokeColor: '#e02060', bold: true });
      t('background', { content: 'In a box\nof its own', background: { enabled: true, color: '#e0b020cc', radius: 40, padding: 40 }, color: '#202020' }, {}, true);
      t('opacity 50% + stroke', { content: 'Outline', strokeWidth: 20, strokeColor: '#e02060', bold: true }, { 'transform.opacity': 0.5 });
      t('long word, box 300', { content: 'Supercalifragilistic', boxWidth: 300, fontSize: 80 }, {}, true);
      t('Greek, Cyrillic', { content: 'Ελλάδα\nПривет' }, {}, true);
      return list;
    },
  },
};
