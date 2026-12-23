// One sheet per effect pack, made from the pack's own definitions: nothing to add when an effect is added.
//   node dev/render/run.mjs pack-light            every effect of the pack
//   MC_EFFECT=lightLeak node dev/render/run.mjs pack-light    only that one, larger, at more times and settings
import { PACKS } from '@/engine/effects';
import { EFFECTS } from '@/engine/effectRegistry';
import { Lab, effect } from './lab.mjs';
import { photo, sticker } from './pictures.mjs';

const only = (process.env.MC_EFFECT ?? '').split(',').filter(Boolean);
const extreme = (type, side) => {
  const out = {};
  for (const p of EFFECTS[type].params) if (p.kind === 'number') out[p.key] = p[side];
  return out;
};

export const packSheets = Object.fromEntries(Object.keys(PACKS).map((pack) => [`pack-${pack}`, {
  width: only.length ? 480 : 300,
  height: only.length ? 360 : 225,
  columns: 6,
  cases: (Skia) => {
    const day = photo(Skia, 1080, 810);
    const logo = sticker(Skia, 700, 700);
    const out = [];
    const make = (name, type, params, { picture = 'photo', time = 0.5 } = {}) => {
      const lab = new Lab(1080, 810, '#5a6a8a');
      lab.time = time;
      const fx = effect(type, params);
      if (picture === 'photo') lab.image(day, { effects: [fx] });
      else if (picture === 'small') lab.image(day, { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6, 'transform.rotation': 8, effects: [fx] });
      else if (picture === 'text') lab.text({ content: 'Motion', fontFamily: 'Montserrat', bold: true, fontSize: 230 }, { effects: [fx] });
      else lab.image(logo, { effects: [fx] });
      out.push({ name: `${name}`, lab });
    };
    for (const type of Object.keys(PACKS[pack])) {
      if (only.length && !only.includes(type)) continue;
      const sample = EFFECTS[type].sample?.params ?? {};
      make(`${type}: default`, type, {});
      make('in the menu', type, sample);
      make('later (1.4 s)', type, {}, { time: 1.4 });
      make('on a cut-out', type, {}, { picture: 'cutout' });
      make('small, turned', type, {}, { picture: 'small' });
      make('all at maximum', type, extreme(type, 'max'));
      if (only.length) {
        make('all at minimum', type, extreme(type, 'min'));
        make('on text', type, {}, { picture: 'text' });
        for (const t of [0, 0.1, 0.2, 0.3]) make(`${t} s`, type, {}, { time: t });
      }
    }
    return out;
  },
}]));
