/**
 * Every SkSL program of the compositor.
 *
 * Conventions, relied on by effects/backends.ts:
 * - Children are named `image`, `aux`, `mask`, in that order.
 * - All uniforms are float4, written u0, u1, ... and declared by `programSource`
 *   as one array `u`. So one flat number[] serves both
 *   `RuntimeEffect.makeShader` and `RuntimeShaderBuilder.setUniform`, and no
 *   packing rule can go wrong.
 * - A step that reads only its own pixel (`image.eval(p)`) can be compiled into
 *   the step before it: one pass over the picture instead of two.
 * - Coordinates are raster space: layer px times the raster scale. One unit is
 *   about one output pixel. Sizes arrive already scaled.
 * - Colours in and out are PREMULTIPLIED. A shader that changes colour divides
 *   by alpha first and multiplies again at the end.
 * - `rect` (u0) is the edge of an opaque picture, or all zeros. With a rect,
 *   samples stop at the picture's edge instead of picking up transparency, and
 *   nothing is drawn outside. A blurred full-frame clip then has no dark border.
 *
 * Coordinates and hashes stay in `float`: `half` is 16 bits on phones.
 */

import { CHROMA, COLOR, EDGE, HASH, program } from './program';
import type { ShaderSource } from './program';
import { LIGHT_SHADERS } from './packs/light';
import { COLOR_SHADERS } from './packs/color';
import { FOCUS_SHADERS } from './packs/focus';
import { DISTORT_SHADERS } from './packs/distort';
import { RETRO_SHADERS } from './packs/retro';
import { ART_SHADERS } from './packs/art';
import { PARTICLES_SHADERS } from './packs/particles';
import { MOTION_SHADERS } from './packs/motion';
import { REVEAL_SHADERS } from './packs/reveal';
import { TRANSITION_SHADERS } from './transitions';

const RING = (outer: number, inner: number) => `
uniform float4 u0; // radius
half4 main(float2 p) {
  float a = image.eval(p).a;
  for (int i = 0; i < ${outer}; i++) {
    float t = float(i) * ${(Math.PI * 2) / outer};
    a = max(a, image.eval(p + u0.x * float2(cos(t), sin(t))).a);
  }
  for (int i = 0; i < ${inner}; i++) {
    float t = (float(i) + 0.5) * ${(Math.PI * 2) / inner};
    a = max(a, image.eval(p + 0.5 * u0.x * float2(cos(t), sin(t))).a);
  }
  return half4(half(a));
}`;

const CORE = {
  /** Repeats an opaque picture's edge pixels outwards, for a blur that follows. */
  extend: program(`
uniform float4 u0; // rect
half4 main(float2 p) { return image.eval(edge(p, u0)); }`, 1, 1, EDGE),

  /** Cuts back to the picture's rectangle. */
  crop: program(`
uniform float4 u0; // rect
half4 main(float2 p) { return image.eval(p) * half(cover(p, u0)); }`, 1, 1, EDGE),

  /** 16 evenly spaced samples along a line. Run twice, the second time 16x finer, it is a 256-tap box. */
  directionalBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy
half4 main(float2 p) {
  float4 s = float4(0.0);
  for (int i = 0; i < 16; i++) {
    s += float4(image.eval(edge(p + u1.xy * (float(i) - 7.5), u0)));
  }
  return half4(s / 16.0) * half(cover(p, u0));
}`, 16, 1, EDGE),

  /** Same idea on a ray from the centre: scales multiply, so two passes combine exactly. */
  zoomBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, log-scale step
half4 main(float2 p) {
  float4 s = float4(0.0);
  float2 d = p - u1.xy;
  for (int i = 0; i < 16; i++) {
    s += float4(image.eval(edge(u1.xy + d * exp(u1.z * (float(i) - 7.5)), u0)));
  }
  return half4(s / 16.0) * half(cover(p, u0));
}`, 16, 1, EDGE),

  chromaticAberration: program(`
uniform float4 u0; // rect
uniform float4 u1; // offset.xy, radial px at the corner
uniform float4 u2; // centre.xy, 1 / half diagonal
half4 main(float2 p) {
  float2 v = u1.xy + (p - u2.xy) * u2.z * u1.z;
  half4 r = image.eval(edge(p + v, u0));
  half4 g = image.eval(edge(p, u0));
  half4 b = image.eval(edge(p - v, u0));
  return half4(r.r, g.g, b.b, max(r.a, max(g.a, b.a))) * half(cover(p, u0));
}`, 3, 1, EDGE),

  /** What glows: bright areas, tinted, premultiplied. */
  glowSource: program(`
uniform float4 u0; // threshold
uniform float4 u1; // tint.rgb
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = float3(c.rgb) / float(c.a);
  float l = 0.5 * luma(x) + 0.5 * max(x.r, max(x.g, x.b));
  // How far above the threshold it is, so a bright sky glows a little and a lamp a lot.
  float w = clamp((l - u0.x) / max(1.0 - u0.x, 0.05), 0.0, 1.0);
  return half4(half3(x * u1.rgb * w) * c.a, half(w) * c.a);
}`, 1, 1, COLOR),

  /** Adds a wide halo and a tight core. Light adds up less near white, so bright areas keep their detail. */
  glowMix: program(`
uniform float4 u0; // intensity
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float3 g = float3(aux.eval(p).rgb) * 0.8 + float3(mask.eval(p).rgb) * 0.5;
  // The blur has 256 steps; multiplied by the intensity they would show as rings.
  g = max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.002, max(g.r, max(g.g, g.b))), 0.0);
  g = 1.0 - exp(-1.6 * g * u0.x);
  float a = c.a + max(g.r, max(g.g, g.b)) * (1.0 - c.a);
  return half4(half3(min(c.rgb + g * (1.0 - 0.85 * c.rgb), a)), half(a));
}`, 1, 3, HASH),

  vignette: program(`
uniform float4 u0; // content rect
uniform float4 u1; // strength 0..1, start, end
uniform float4 u2; // colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / max(0.5 * (u0.zw - u0.xy), 1.0);
  // Between a circle and a rounded rectangle, 1 at the corner.
  float d = pow(pow(abs(q.x), 2.6) + pow(abs(q.y), 2.6), 1.0 / 2.6) / 1.3055;
  float m = smoothstep(u1.y, u1.z, d) * u1.x;
  return half4(mix(c.rgb, half3(u2.rgb) * c.a, half(m)), c.a);
}`),

  /** Grows the alpha by a disc. Rings only, so callers grow in steps; see growSteps(). */
  grow: program(RING(16, 8), 25),
  growWide: program(RING(32, 12), 45),

  /** The picture on top of its own grown silhouette (aux), filled with one colour. */
  outline: program(`
uniform float4 u0; // colour, straight alpha
half4 main(float2 p) {
  half4 c = image.eval(p);
  float a = max(float(aux.eval(p).a), float(c.a)) * u0.a;
  float k = a * (1.0 - float(c.a));
  return half4(c.rgb + half3(u0.rgb * k), c.a + half(k));
}`, 1, 2),

  /**
   * Keying in the CbCr plane, so brightness doesn't matter. Distances are
   * relative to how colourful the key is: grey is always 1 away from it, whether
   * the key is pure #00FF00 or a dull green picked from the footage.
   */
  chromaKey: program(`
uniform float4 u0; // key Cb, Cr, similarity, smoothness
uniform float4 u1; // spill, use RGB distance (grey keys), 1 / key chroma
uniform float4 u2; // key rgb
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = float3(c.rgb) / float(c.a);
  float d;
  if (u1.y > 0.5) {
    d = length(x - u2.rgb);
  } else {
    float2 uv = chroma(x);
    // Dark screen areas have weak chroma; judge them relative to their brightness.
    float lum = dot(x, float3(0.2126, 0.7152, 0.0722));
    float keyLum = max(dot(u2.rgb, float3(0.2126, 0.7152, 0.0722)), 0.05);
    float gain = clamp(keyLum / max(lum, 0.05), 1.0, 2.2);
    d = min(length(uv - u0.xy), length(uv * gain - u0.xy) + 0.02) * u1.z;
  }
  float m = smoothstep(u0.z, u0.z + u0.w, d);
  if (u1.y < 0.5 && u1.x > 0.0) {
    float2 dir = u0.xy / max(length(u0.xy), 1e-4);
    float2 uv = chroma(x);
    // Only the part that points at the key colour, and only where it dominates.
    float along = dot(uv, dir);
    float across = abs(dot(uv, float2(-dir.y, dir.x)));
    float s = max(0.0, along - across * 0.6) * u1.x;
    float2 k = dir * s;
    float y = dot(x, float3(0.2126, 0.7152, 0.0722));
    uv -= k;
    x = float3(y + 1.5748 * uv.y, y - 0.1873 * uv.x - 0.4681 * uv.y, y + 1.8556 * uv.x);
    x = clamp(x, 0.0, 1.0);
  }
  float a = float(c.a) * m;
  return half4(half3(x * a), half(a));
}`, 1, 1, CHROMA),

  /** Every slider of Colour Adjust in one pass. */
  colorAdjust: program(`
uniform float4 u0; // brightness, contrast, saturation, exposure   (-1..1)
uniform float4 u1; // temperature, tint, hue (radians), highlights
uniform float4 u2; // shadows, fade
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = clamp(float3(c.rgb) / float(c.a), 0.0, 1.0);

  // Light: exposure in stops and white balance, both on linear values.
  float3 wb = exp2(float3(0.55 * u1.x + 0.22 * u1.y, -0.42 * u1.y, -0.75 * u1.x + 0.22 * u1.y));
  wb /= dot(wb, LUMA);
  x = toLinear(x) * wb * exp2(u0.w * 2.5);
  // A soft shoulder keeps pushed highlights from turning into flat patches.
  float peak = max(x.r, max(x.g, x.b));
  if (peak > 0.8) {
    float t = 0.8 + 0.2 * (1.0 - exp(-(peak - 0.8) / 0.2));
    x *= mix(1.0, t / peak, clamp(abs(u0.w) + abs(u1.x) + abs(u1.y), 0.0, 1.0));
  }
  x = clamp(toGamma(x), 0.0, 1.0);

  // Tone: brightness bends the mid-tones and leaves black and white alone.
  x = pow(x, float3(exp2(-u0.x * 1.3)));
  float l = luma(x);
  x *= 1.0 + u2.x * 0.9 * (1.0 - smoothstep(0.0, 0.55, l));
  float hi = smoothstep(0.35, 0.95, l);
  x = u1.w > 0.0 ? x + (1.0 - x) * hi * u1.w * 0.6 : x * (1.0 + u1.w * 0.55 * max(l - 0.4, 0.0) / max(l, 0.01));
  x = (x - 0.46) * (u0.y > 0.0 ? 1.0 + 1.4 * u0.y : 1.0 + 0.85 * u0.y) + 0.46;
  x = clamp(x, 0.0, 1.0);

  // Colour.
  if (u1.z != 0.0) {
    float ch = cos(u1.z);
    float sh = sin(u1.z);
    float3 k = float3(0.57735);
    float y = luma(x);
    x = x * ch + cross(k, x) * sh + k * dot(k, x) * (1.0 - ch);
    x += y - luma(x);
  }
  float g = luma(x);
  x = mix(float3(g), x, u0.z > 0.0 ? 1.0 + 1.3 * u0.z : 1.0 + u0.z);
  x = mix(x, x * 0.74 + 0.17, u2.y);
  x = clamp(x, 0.0, 1.0);
  return half4(half3(x) * c.a, c.a);
}`, 1, 1, COLOR),

  /** A filter look: tone curve per channel, split toning, saturation. Numbers in colorMatrix.ts. */
  grade: program(`
uniform float4 u0; // intensity, saturation, contrast, fade
uniform float4 u1; // gain.rgb, vibrance
uniform float4 u2; // gamma.rgb, soft light
uniform float4 u3; // lift.rgb, highlight roll-off
uniform float4 u4; // shadow tint.rgb, amount
uniform float4 u5; // highlight tint.rgb, amount
uniform float4 u6; // skin and oranges: turn, saturation, light; how much of them keeps its own colour
uniform float4 u7; // greens: turn, saturation, light; density
uniform float4 u8; // blues: turn, saturation, light; how much of the picture's own colour is gone
uniform float4 u9; // grey weights.rgb, how far the tints reach into the mid-tones
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 src = clamp(float3(c.rgb) / float(c.a), 0.0, 1.0);
  // Families of colours, by their angle in the chroma plane. Greys have no angle, but nothing to turn either.
  float2 cc = chroma(src);
  float len = length(cc);
  float2 dir = cc / max(len, 0.0001);
  float3 band = float3(smoothstep(0.72, 0.96, dot(dir, float2(-0.6691, 0.7431))),
                       smoothstep(0.55, 0.94, dot(dir, float2(-0.8660, -0.5000))),
                       smoothstep(0.50, 0.94, dot(dir, float2(0.7431, -0.6691))));
  float turn = dot(band, float3(u6.x, u7.x, u8.x));
  float2 cs = float2(cos(turn), sin(turn));
  float2 d = float2(cc.x * cs.x - cc.y * cs.y, cc.x * cs.y + cc.y * cs.x) * (1.0 + dot(band, float3(u6.y, u7.y, u8.y))) - cc;
  float3 own = src + float3(1.5748 * d.y, -0.1873 * d.x - 0.4681 * d.y, 1.8556 * d.x);
  own = clamp(own * (1.0 + smoothstep(0.0, 0.2, len) * dot(band, float3(u6.z, u7.z, u8.z))), 0.0, 1.0);
  float3 x = own;
  float vivid = max(x.r, max(x.g, x.b)) - min(x.r, min(x.g, x.b));
  x = mix(float3(dot(x, u9.rgb)), x, u0.y + u1.w * (1.0 - vivid)) * (1.0 - u7.w * vivid);
  x = clamp(x, 0.0, 1.0);
  x = pow(x, u2.rgb) * u1.rgb + u3.rgb * (1.0 - x);
  x = (x - 0.46) * u0.z + 0.46;
  float knee = 1.0 - 0.5 * u3.w;
  x = mix(x, knee + (1.0 - knee) * (1.0 - exp(min((knee - x) / max(1.0 - knee, 0.001), 0.0))), step(knee, x));
  x = clamp(x, 0.0, 1.0);
  float l = luma(x);
  // Tints keep the brightness of what they colour.
  float3 st = u4.rgb * (l / max(luma(u4.rgb), 0.02));
  float3 ht = u5.rgb * (l / max(luma(u5.rgb), 0.02));
  x = mix(x, st, u4.w * (1.0 - smoothstep(0.1, 0.65 + 0.35 * u9.w, l)));
  x = mix(x, ht, u5.w * smoothstep(0.35 - 0.35 * u9.w, 0.95, l));
  x = mix(x, x * x * (3.0 - 2.0 * x), u2.w);
  x = mix(x, x * 0.76 + 0.15, u0.w);
  x = mix(x, own * ((luma(x) + 0.02) / (luma(own) + 0.02)), u6.w * band.x * smoothstep(0.03, 0.12, len));
  x = clamp(mix(mix(src, float3(luma(src)), u8.w), x, u0.x), 0.0, 1.0);
  return half4(half3(x) * c.a, c.a);
}`, 1, 1, COLOR, CHROMA),

  grain: program(`
uniform float4 u0; // origin.xy, 1 / grain size, amount
uniform float4 u1; // seed.xy
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = (p - u0.xy) * u0.z;
  float2 i = floor(q);
  float2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  i += u1.xy;
  float n = mix(mix(hash(i), hash(i + float2(1, 0)), f.x),
                mix(hash(i + float2(0, 1)), hash(i + float2(1, 1)), f.x), f.y);
  float3 x = float3(c.rgb) / float(c.a);
  // Film grain shows most in the mid-tones.
  float l = luma(x);
  float w = 0.35 + 0.65 * (1.0 - abs(2.0 * l - 1.0));
  x = clamp(x + (n - 0.5) * u0.w * w, 0.0, 1.0);
  return half4(half3(x) * c.a, c.a);
}`, 1, 1, COLOR, HASH),

  pixelate: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, block size
half4 main(float2 p) {
  float2 q = (floor((p - u1.xy) / u1.z) + 0.5) * u1.z + u1.xy;
  float s = u1.z / 3.0;
  float4 c = float4(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      c += float4(image.eval(edge(q + float2(float(x), float(y)) * s, u0)));
    }
  }
  return half4(c / 9.0) * half(cover(p, u0));
}`, 9, 1, EDGE),

  wave: program(`
uniform float4 u0; // rect
uniform float4 u1; // travel direction.xy, amplitude, 2 pi / wavelength
uniform float4 u2; // centre.xy, phase
half4 main(float2 p) {
  float s = sin(dot(p - u2.xy, u1.xy) * u1.w - u2.z) * u1.z;
  return image.eval(edge(p + float2(-u1.y, u1.x) * s, u0)) * half(cover(p, u0));
}`, 1, 1, EDGE),

  /** Rows of blocks jump sideways and their colours come apart. */
  glitch: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, block height, amount 0..1
uniform float4 u2; // seed, largest shift px, colour split px
half4 main(float2 p) {
  float row = floor((p.y - u1.y) / u1.z);
  // Half the rows are merged with a neighbour, so the bands differ in height.
  float band = hash(float2(row, u2.x + 3.0)) < 0.5 ? floor(row / 2.0) * 2.0 : row;
  float hit = hash(float2(band, u2.x));
  float on = step(1.0 - 0.75 * u1.w, hit);
  float shift = (hash(float2(band + 7.0, u2.x + 11.0)) * 2.0 - 1.0) * u2.y * on;
  float jitter = (hash(float2(u2.x, 5.0)) * 2.0 - 1.0) * u2.y * 0.06;
  float split = u2.z * (0.35 + on);
  float2 q = p + float2(shift + jitter, 0.0);
  half4 r = image.eval(edge(q + float2(split, 0.0), u0));
  half4 g = image.eval(edge(q, u0));
  half4 b = image.eval(edge(q - float2(split, 0.0), u0));
  half4 c = half4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
  // Now and then a block flashes.
  float col = floor((p.x - u1.x) / (u1.z * 4.0));
  float flash = step(1.0 - 0.10 * u1.w, hash(float2(col + 17.0 * band, u2.x + 23.0)));
  c.rgb = mix(c.rgb, half3(c.a) - c.brg, half(flash) * 0.85);
  return c * half(cover(p, u0));
}`, 3, 1, EDGE, HASH),

  mosaicTile: program(`
uniform float4 u0; // content rect
uniform float4 u1; // columns, rows, mirror
half4 main(float2 p) {
  float2 size = u0.zw - u0.xy;
  float4 c = float4(0.0);
  for (int k = 0; k < 16; k++) {
    // 4 x 4 samples per pixel: twelve columns shrink the picture a lot.
    float row = floor(float(k) / 4.0);
    float2 o = (float2(float(k) - row * 4.0, row) - 1.5) * 0.25;
    float2 uv = (p + o - u0.xy) / size * u1.xy;
    float2 cell = floor(uv);
    float2 f = uv - cell;
    if (u1.z > 0.5) { f = mix(f, 1.0 - f, step(1.0, mod(cell, 2.0))); }
    float inside = step(0.0, cell.x) * step(0.0, cell.y) * step(cell.x, u1.x - 1.0) * step(cell.y, u1.y - 1.0);
    c += float4(image.eval(clamp(u0.xy + f * size, u0.xy + 0.75, u0.zw - 0.75))) * inside;
  }
  return half4(c / 16.0);
}`, 16),

  /** image where `mask` is empty, aux where it is full. */
  mixMask: program(`
uniform float4 u0; // opacity
half4 main(float2 p) {
  return mix(image.eval(p), aux.eval(p), mask.eval(p).a * half(u0.x));
}`, 1, 3),

  mixAmount: program(`
uniform float4 u0; // opacity
half4 main(float2 p) { return mix(image.eval(p), aux.eval(p), half(u0.x)); }`, 1, 2),

  /** Mix towards a flat colour, keeping the shape. For dips to black and white. */
  tint: program(`
uniform float4 u0; // colour, amount
half4 main(float2 p) {
  half4 c = image.eval(p);
  return half4(mix(c.rgb, half3(u0.rgb) * c.a, half(u0.a)), c.a);
}`),
} satisfies Record<string, ShaderSource>;

/** Shaders of the effect packs. Names must be unique over all of them. */
const PACKS = {
  ...LIGHT_SHADERS,
  ...COLOR_SHADERS,
  ...FOCUS_SHADERS,
  ...DISTORT_SHADERS,
  ...RETRO_SHADERS,
  ...ART_SHADERS,
  ...PARTICLES_SHADERS,
  ...MOTION_SHADERS,
  ...REVEAL_SHADERS,
  ...TRANSITION_SHADERS,
};

export type ShaderKey = keyof typeof CORE | keyof typeof PACKS;

export const SHADERS: Record<ShaderKey, ShaderSource> = { ...CORE, ...PACKS };

/**
 * The SkSL of one step, or of several compiled into one. In a chain every step
 * but the first reads its picture from the step before.
 */
export function programSource(keys: ShaderKey[]): string {
  'worklet';
  const first = SHADERS[keys[0]!];
  let head = 'uniform shader image;\n';
  if (first.children > 1) head += 'uniform shader aux;\n';
  if (first.children > 2) head += 'uniform shader mask;\n';
  const helpers: string[] = [];
  let steps = '';
  let offset = 0;
  for (let i = 0; i < keys.length; i++) {
    const step = SHADERS[keys[i]!];
    for (let h = 0; h < step.helpers.length; h++) if (helpers.indexOf(step.helpers[h]!) < 0) helpers.push(step.helpers[h]!);
    let body = step.body;
    for (let u = 0; u < step.uniforms; u++) body = body.replace(new RegExp(`\\bu${u}\\b`, 'g'), `u[${offset + u}]`);
    if (i > 0) body = body.split('image.eval(').join(`step${i - 1}(`);
    if (i < keys.length - 1) body = body.replace('half4 main(', `half4 step${i}(`);
    steps += `${body}\n`;
    offset += step.uniforms;
  }
  return `${head}uniform float4 u[${offset}];\n${helpers.join('')}${steps}`;
}
