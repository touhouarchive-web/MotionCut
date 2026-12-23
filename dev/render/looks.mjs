// Sheets for judging the filter looks: one row per look, over pictures that show what a grade does to skin, skies,
// foliage, food and neon.
//   node dev/render/run.mjs looks                          every look, one sheet per group (looks-cinema, looks-film ...)
//   MC_LOOKS=lowTide,noir node dev/render/run.mjs looks-some     only these
//   MC_PHOTOS=<folder> ...                                 your own photos in front of the drawn pictures
//   MC_TILE=500 MC_STRENGTH=100 ...                          larger pictures, full strength (both have defaults)
//   node dev/render/run.mjs grid-looks                     all looks as small tiles, as in the menu
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { FILTER_PRESETS } from '@/engine/effectRegistry';
import { Lab, effect } from './lab.mjs';

const TILE = Number(process.env.MC_TILE ?? 150);
const strength = Number(process.env.MC_STRENGTH ?? 80);

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x, y) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(0, 1, x - i);
  const v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};
const fbm = (x, y) => (noise(x, y) * 8 + noise(x * 2.1, y * 2.1) * 4 + noise(x * 4.3, y * 4.3) * 2 + noise(x * 8.7, y * 8.7)) / 15;

/** Four heads from pale to deep brown, lit from the upper left. */
function faces(x, y) {
  const col = x < 0.5 ? 0 : 1;
  const row = y < 0.5 ? 0 : 1;
  const tone = [['#f0c8ae', '#d9a07c'], ['#a56a45', '#5e3a28']][row][col];
  const u = (x * 2 - col - 0.5) * 2;
  const v = (y * 2 - row - 0.46) * 2;
  let c = mix(hex('#b9b4aa'), hex('#8d8f96'), x * 0.6 + y * 0.4);
  if (v > 0.62 && Math.abs(u) < 0.35 + (v - 0.62) * 1.2) c = mix(hex(['#e9e6e0', '#35506e', '#7a2f33', '#d2b04a'][row * 2 + col]), [0, 0, 0], clamp(u * 0.4 + 0.15));
  const lit = (nx, ny, base) => {
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const light = clamp((-0.55 * nx - 0.5 * ny + 0.67 * nz + 0.35) / 1.35);
    const shade = 0.3 + 0.8 * light;
    // Light through skin: shadows are redder, and there is a small shine.
    const shine = Math.pow(clamp(-0.35 * nx - 0.4 * ny + 0.85 * nz), 24) * 0.22;
    return base.map((b, i) => clamp(Math.pow(b, 1 + (1 - light) * [0.05, 0.35, 0.5][i]) * shade + shine));
  };
  const hair = hex(['#6b4425', '#2a1c14', '#1c1512', '#100d0d'][row * 2 + col]);
  if (u * u / 0.2 + (v + 0.12) ** 2 / 0.36 < 1) c = lit(u / 0.5, (v + 0.12) / 0.66, hair);
  if (Math.abs(u) < 0.15 && v > 0.3 && v < 0.72) c = lit(u / 0.3, 0.55, hex(tone));
  const ex = u / 0.36;
  const ey = v / 0.52;
  if (ex * ex + ey * ey < 1 && v > -0.34 + u * u) {
    c = lit(ex, ey, hex(tone));
    if (((Math.abs(u) - 0.14) / 0.055) ** 2 + ((v + 0.04) / 0.03) ** 2 < 1) c = hex('#1d1a1a');
    const lips = (u / 0.12) ** 2 + ((v - 0.27) / 0.04) ** 2;
    if (lips < 1) c = mix(c, hex('#b0414a'), 0.6);
    if (((Math.abs(u) - 0.2) / 0.1) ** 2 + ((v - 0.12) / 0.09) ** 2 < 1) c = mix(c, hex('#d8604f'), 0.12);
  }
  return c;
}

/** Blue sky with white clouds over fields. */
function meadow(x, y) {
  const horizon = 0.6 - 0.05 * Math.sin(x * 4 + 0.6);
  if (y < horizon) {
    const sky = mix(hex('#2f6fc4'), hex('#b9d9ee'), Math.pow(y / 0.62, 1.2));
    const cloud = smooth(0.5, 0.72, fbm(x * 3.2 + 3, y * 6 + 1)) * smooth(0.02, 0.2, y);
    return mix(sky, mix(hex('#aebccb'), hex('#fffdf8'), smooth(0.35, 0.65, fbm(x * 5 + 9, y * 8))), cloud);
  }
  const trees = horizon + 0.05 + 0.06 * noise(x * 14, 2);
  if (y < trees) return mix(hex('#23401f'), hex('#4b6f38'), noise(x * 60, y * 60));
  const field = mix(hex('#7ea046'), hex('#3f6b2a'), smooth(0.6, 1, y));
  return mix(field, hex('#c9c26a'), 0.45 * fbm(x * 8, y * 30)).map((v) => v * (0.75 + 0.5 * noise(x * 40, y * 90)));
}

/** Low sun over water. */
function sunset(x, y) {
  const sun = Math.hypot(x - 0.62, (y - 0.46) * 1.05);
  let sky = mix(hex('#2c3a6b'), hex('#c05a5e'), smooth(0, 0.36, y));
  sky = mix(sky, hex('#f7a24e'), smooth(0.24, 0.56, y));
  sky = mix(sky, hex('#ffe9b0'), Math.exp(-sun * 7));
  if (sun < 0.055) sky = hex('#fff8e0');
  if (y < 0.55) return sky;
  const ripple = noise(x * 18, y * 130);
  const sea = mix(hex('#8c5560'), hex('#141d38'), smooth(0.55, 0.95, y));
  return mix(sea, hex('#ffc070'), smooth(0.45, 0.9, ripple) * Math.exp(-Math.abs(x - 0.62) * (9 - 5 * y)) * 0.9);
}

/** Signs over a wet street. */
function neon(x, y) {
  const floor = y > 0.7;
  const v = floor ? 1.4 - y + (noise(x * 30, y * 60) - 0.5) * 0.06 : y;
  let c = mix(hex('#0b0d18'), hex('#1a1c2c'), noise(Math.floor(x * 12), Math.floor(v * 16)) * 0.9);
  const signs = [[0.2, 0.28, 0.06, 0.2, '#ff3aa0'], [0.52, 0.2, 0.16, 0.05, '#2fd8ff'], [0.82, 0.36, 0.05, 0.17, '#ffb040'], [0.52, 0.45, 0.1, 0.04, '#7cff6a'], [0.4, 0.56, 0.03, 0.03, '#ff4030']];
  for (const [sx, sy, w, h, color] of signs) {
    const dx = Math.max(0, Math.abs(x - sx) - w);
    const dy = Math.max(0, Math.abs(v - sy) - h);
    const d = Math.hypot(dx, dy);
    const glow = Math.exp(-d * 13) * (floor ? 0.45 : 0.75);
    c = c.map((b, i) => 1 - (1 - b) * (1 - hex(color)[i] * glow));
    if (d === 0 && !floor) c = mix(hex(color), [1, 1, 1], 0.45 * noise(x * 50, y * 50));
  }
  return c;
}

/** A plate on a wooden table. */
function food(x, y) {
  const wood = mix(hex('#8a5a34'), hex('#5b3620'), fbm(x * 2, y * 22));
  const r = Math.hypot(x - 0.5, y - 0.5);
  let c = wood.map((v) => v * (1 - 0.35 * smooth(0.52, 0.42, Math.hypot(x - 0.52, y - 0.53))));
  if (r < 0.44) c = mix(hex('#f4f1ea'), hex('#cfcac2'), smooth(0.3, 0.44, r) * 0.7 + (x + y - 1) * 0.3);
  const ball = (bx, by, br, color, spec) => {
    const d = Math.hypot(x - bx, y - by) / br;
    if (d >= 1) return;
    const light = clamp(0.55 - (x - bx + y - by) / br * 0.35 + 0.35 * Math.sqrt(1 - d * d));
    c = hex(color).map((b) => clamp(b * (0.45 + 0.7 * light) + spec * Math.pow(clamp(1 - Math.hypot(x - bx + br * 0.35, y - by + br * 0.35) / (br * 0.5)), 2)));
  };
  if (r < 0.34 && x < 0.52 + 0.1 * noise(y * 12, 1)) c = mix(hex('#3f7a24'), hex('#a9cf5e'), smooth(0.25, 0.75, fbm(x * 16, y * 16)));
  if (Math.abs(x - 0.66) < 0.13 && Math.abs(y - 0.34) < 0.1) c = mix(hex('#c98a45'), hex('#efd2a0'), fbm(x * 20, y * 20));
  ball(0.42, 0.62, 0.1, '#d5301f', 0.6);
  ball(0.6, 0.68, 0.085, '#e0452a', 0.6);
  ball(0.67, 0.53, 0.06, '#f4a81c', 0.5);
  ball(0.33, 0.4, 0.045, '#7a1f4a', 0.4);
  ball(0.42, 0.34, 0.04, '#3a3d74', 0.4);
  return c;
}

/** Leaves with light through them. */
function leaves(x, y) {
  const n = fbm(x * 9 + 2, y * 9);
  const light = smooth(0.35, 0.8, fbm(x * 3 + 7, y * 3 + 4));
  let c = mix(hex('#0f1f12'), hex('#3d6a2c'), smooth(0.25, 0.6, n));
  c = mix(c, hex('#a8c04a'), smooth(0.5, 0.8, n) * (0.3 + 0.7 * light));
  return mix(c, hex('#f3f1c4'), smooth(0.66, 0.9, n) * light);
}

/** Greys, all hues from dull to full, and dark to light. */
function chart(x, y) {
  if (y < 0.16) return [x, x, x];
  if (y < 0.28) return Array(3).fill(Math.floor(x * 9) / 8);
  const h = (x * 6) % 6;
  const hue = [0, 4, 2].map((o) => clamp(Math.abs(((h + o) % 6) - 3) - 1));
  if (y < 0.64) return mix([0.55, 0.55, 0.55], hue, (y - 0.28) / 0.36);
  return hue.map((v) => clamp((0.25 + 0.6 * v) * (1.5 - 1.5 * (y - 0.64) / 0.36)));
}

const DRAWN = process.env.MC_DRAWN === '0' ? [] : [faces, meadow, sunset, neon, food, leaves, chart];

/** A decoded picture of `size` px a side from a function of 0..1 coordinates. */
function drawn(Skia, paint, size) {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const c = paint((x + 0.5) / size, (y + 0.5) / size);
    for (let k = 0; k < 3; k++) px[i + k] = Math.round(clamp(c[k]) * 255);
    px[i + 3] = 255;
  }
  return Skia.Image.MakeImage({ width: size, height: size, colorType: 4, alphaType: 1 }, Skia.Data.fromBytes(px), size * 4);
}

let made = null;
function pictures(Skia) {
  if (made) return made;
  const folder = process.env.MC_PHOTOS;
  const photos = folder ? readdirSync(folder).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort() : [];
  made = [
    ...photos.map((f) => Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(new Uint8Array(readFileSync(path.join(folder, f)))))),
    ...DRAWN.map((paint) => drawn(Skia, paint, TILE * 2)),
  ];
  return made;
}

/** The pictures side by side, all with the same look. */
function strip(images, look) {
  const lab = new Lab(images.length * TILE, TILE);
  images.forEach((image, i) => {
    lab.image(image, {
      'transform.x': (i + 0.5 - images.length / 2) * TILE, 'transform.scaleX': 1 - 2 / TILE, 'transform.scaleY': 1 - 2 / TILE,
      effects: look ? [effect('filter', { intensity: strength }, look)] : [],
    });
  });
  return lab;
}

const photosGiven = process.env.MC_PHOTOS ? readdirSync(process.env.MC_PHOTOS).filter((f) => /\.(png|jpe?g)$/i.test(f)).length : 0;
const some = (process.env.MC_LOOKS ?? '').split(',').filter(Boolean);
const groups = [...new Set(FILTER_PRESETS.map((p) => p.group).filter(Boolean))];

function rows(name, presets) {
  return [name, {
    width: (DRAWN.length + photosGiven) * TILE, height: TILE, columns: 1,
    cases: (Skia) => [
      { name: 'as shot', lab: strip(pictures(Skia), null) },
      ...presets().map((p) => ({ name: `${p.label} (${p.id})`, lab: strip(pictures(Skia), p.id) })),
    ],
  }];
}

export const lookSheets = Object.fromEntries([
  ...groups.map((g) => rows(`looks-${g}`, () => FILTER_PRESETS.filter((p) => p.group === g))),
  ...(some.length ? [rows('looks-some', () => some.map((id) => FILTER_PRESETS.find((p) => p.id === id)))] : []),
  ...['meadow', 'faces', 'first'].map((kind) => [`grid-looks-${kind}`, {
    width: 120, height: 120, columns: 10,
    cases: (Skia) => {
      const all = pictures(Skia);
      const image = kind === 'first' ? all[0] : all[photosGiven + (kind === 'faces' ? 0 : 1)];
      return FILTER_PRESETS.map((p) => {
        const lab = new Lab(120, 120);
        lab.image(image, { effects: p.id === 'none' ? [] : [effect('filter', { intensity: strength }, p.id)] });
        return { name: p.label.slice(0, 16), lab };
      });
    },
  }]),
]);
