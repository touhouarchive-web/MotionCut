// Sheets for transitions and clip animations, made from the app's own lists: nothing to add when one is added.
//   node dev/render/run.mjs transitions-light                      one group, seven moments each (MC_AT=0.4,0.6: others)
//   MC_TRANSITION=burnAway,ink node dev/render/run.mjs transitions-pick    only those, larger, upright
//   node dev/render/run.mjs transitions-odd                        clips that don't fill the frame
//   node dev/render/run.mjs transitions-ends                       both ends must be the plain clips
//   node dev/render/run.mjs animations-in                          strips of frames
//   MC_ANIMATION=popIn node dev/render/run.mjs animations-pick     only those, on a photo and on text
import { ANIMATION_PRESETS } from '@/engine/animationPresets';
import { TRANSITION_GROUPS, TRANSITION_LIST } from '@/engine/transitionList';
import { Lab, F, effect } from './lab.mjs';
import { photo, sticker } from './pictures.mjs';

const list = (name) => (process.env[name] ?? '').split(',').filter(Boolean);
const MOMENTS = list('MC_AT').length ? list('MC_AT').map(Number) : [0, 0.15, 0.35, 0.5, 0.65, 0.85, 1];

/** Two clips on one track with a transition of 1 s, at `p` of it. */
function pair(Skia, type, p, { a, b, w = 1080, h = 810, background = '#101014', values = {}, second = values }) {
  const lab = new Lab(w, h, background);
  const first = lab.video(a, { start: 0, duration: 2, ...values });
  lab.video(b, { start: 2, duration: 2, ...second }, undefined, first.trackId);
  first.transition = { type, duration: 1 };
  lab.time = 1.5 + p;
  return lab;
}

const grid = (types, width, height, moments, make) => ({
  width, height, columns: moments.length,
  cases: (Skia) => types().flatMap((type) => moments.map((p) => ({ name: `${type} ${p}`, lab: make(Skia, type, p) }))),
});

const memo = new Map();
const once = (key, make) => {
  if (!memo.has(key)) memo.set(key, make());
  return memo.get(key);
};
const day = (Skia, w, h) => once(`day${w}x${h}`, () => photo(Skia, w, h));
const night = (Skia, w, h) => once(`night${w}x${h}`, () => photo(Skia, w, h, true));

const sheets = {};
for (const group of TRANSITION_GROUPS) {
  sheets[`transitions-${group.id}`] = grid(
    () => TRANSITION_LIST.filter((t) => t.group === group.id).map((t) => t.id), 200, 150, MOMENTS,
    (Skia, type, p) => pair(Skia, type, p, { a: day(Skia, 1080, 810), b: night(Skia, 1080, 810) }),
  );
}
sheets['transitions-pick'] = grid(
  () => list('MC_TRANSITION'), 270, 480, [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9],
  (Skia, type, p) => pair(Skia, type, p, { a: day(Skia, 1080, 1920), b: night(Skia, 1080, 1920), w: 1080, h: 1920 }),
);
const mixed = () => (list('MC_TRANSITION').length ? list('MC_TRANSITION') : TRANSITION_LIST.map((t) => t.id));
sheets['transitions-odd'] = {
  width: 108, height: 192, columns: 12,
  cases: (Skia) => mixed().flatMap((type) => {
    const wide = { a: day(Skia, 1280, 720), b: night(Skia, 1280, 720), w: 1080, h: 1920 };
    const other = { a: day(Skia, 1280, 720), b: night(Skia, 1080, 1920), w: 1080, h: 1920 };
    const small = {
      ...wide, values: { 'transform.scaleX': 0.5, 'transform.scaleY': 0.5, 'transform.x': 150, 'transform.y': -350, effects: [effect('border', { width: 12 }), effect('dropShadow')] },
      background: '#3a6a5a',
    };
    return [['wide', wide], ['wide/tall', other], ['small', small]].flatMap(([name, o]) =>
      [0.3, 0.5, 0.7, 0.9].map((p) => ({ name: `${type.slice(0, 9)} ${p}`, lab: pair(Skia, type, p, o), what: name })));
  }),
};
/** Just after the start and just before the end the picture may differ from the plain clip only slightly. */
sheets['transitions-ends'] = {
  width: 160, height: 120, columns: 8,
  cases: (Skia) => mixed().flatMap((type) => [0, 0.012, 0.988, 1].map((p) => {
    const o = { a: day(Skia, 1080, 810), b: night(Skia, 1080, 810) };
    return {
      name: `${type.slice(0, 13)} ${p}`,
      lab: pair(Skia, type, p, o),
      check: (at, w, h) => {
        const plain = new Lab(1080, 810);
        plain.video(p < 0.5 ? o.a : o.b);
        const s = Skia.Surface.Make(w, h);
        plain.draw(s.getCanvas(), w, h, {});
        s.flush();
        const px = s.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: 4, alphaType: 3 });
        let sum = 0;
        let most = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const c = at(x, y);
          const d = Math.max(...[0, 1, 2].map((i) => Math.abs(c[i] - px[(y * w + x) * 4 + i])));
          sum += d;
          most = Math.max(most, d);
        }
        const mean = sum / (w * h);
        const allowed = p === 0 || p === 1 ? 0.02 : 6;
        return mean > allowed ? `differs from the plain clip by ${mean.toFixed(2)} on average, ${most} at most` : null;
      },
    };
  })),
};

const STEPS = 10;
const strip = (types, { withText = false } = {}) => ({
  width: 150, height: 150, columns: STEPS,
  cases: (Skia) => types().flatMap((preset) => [false, ...(withText ? [true] : [])].flatMap((words) =>
    Array.from({ length: STEPS }, (_, i) => {
      const lab = new Lab(1080, 1080, '#2c3340');
      const layer = words
        ? lab.text({ content: 'Hello\nthere', fontFamily: 'Montserrat', bold: true, fontSize: 210 })
        : lab.image(day(Skia, 1080, 1080), { 'transform.scaleX': 0.6, 'transform.scaleY': 0.6 });
      layer.duration = 3;
      layer.animations[preset.slot] = { preset: preset.id, duration: 1 };
      // Moves happen early in an entrance, late in an exit: more frames there.
      const u = i / (STEPS - 1);
      const v = preset.slot === 'in' ? Math.pow(u, 1.4) : preset.slot === 'out' ? 1 - Math.pow(1 - u, 1.4) : i / STEPS;
      lab.time = preset.slot === 'out' ? 2 + v * 0.998 : v;
      return { name: `${preset.id} ${v.toFixed(2)}`, lab };
    }))),
});
for (const slot of ['in', 'out', 'combo']) sheets[`animations-${slot}`] = strip(() => ANIMATION_PRESETS.filter((p) => p.slot === slot));
sheets['animations-pick'] = strip(() => list('MC_ANIMATION').flatMap((id) => ANIMATION_PRESETS.find((p) => p.id === id) ?? []), { withText: true });

export const transitionSheets = sheets;
