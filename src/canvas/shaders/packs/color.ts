import { CHROMA, COLOR, HASH, ownPixel, program, type ShaderSource } from '../program';

/** Colour helpers of this pack. */
const TONES = `
// The same hue and brightness, no more colourful than 0..1 can show. Clipping would shift hues and flatten areas.
float3 colorFit(float3 c) {
  float y = luma(c);
  float3 d = c - y;
  y = clamp(y, 0.0, 1.0);
  float lo = -min(d.r, min(d.g, d.b));
  float hi = max(d.r, max(d.g, d.b));
  float s = min(1.0, min(y / max(lo, 1e-4), (1.0 - y) / max(hi, 1e-4)));
  return clamp(y + d * s, 0.0, 1.0);
}
// S-curve: steeper around the middle, black and white stay.
float colorCurve(float v, float middle, float power) {
  return v < middle ? middle * pow(max(v, 0.0) / middle, power)
                    : 1.0 - (1.0 - middle) * pow(max(1.0 - v, 0.0) / (1.0 - middle), power);
}
// OKLab, where colours mix without turning grey or dark halfway.
float3 colorUnlab(float3 v) {
  float3 m = float3(v.x + 0.39634 * v.y + 0.21580 * v.z, v.x - 0.10556 * v.y - 0.06385 * v.z, v.x - 0.08948 * v.y - 1.29149 * v.z);
  m = m * m * m;
  return toGamma(clamp(float3(4.07674 * m.x - 3.30771 * m.y + 0.23097 * m.z,
                              -1.26844 * m.x + 2.60976 * m.y - 0.34132 * m.z,
                              -0.00420 * m.x - 0.70342 * m.y + 1.70761 * m.z), 0.0, 1.0));
}
// Half a step of noise, against rings where 256 greys are spread over many colours.
float colorGrit(float2 p) { return (hash(floor(p) + 311.0) - 0.5) / 255.0; }
`;

/** Picking colours out of a picture by their hue, so light and shade on a thing don't matter. */
const PICK = `
float3 colorFrom(float y, float2 v) { return float3(y + 1.5748 * v.y, y - 0.1873 * v.x - 0.4681 * v.y, y + 1.8556 * v.x); }
// hue: direction.xy, cosines of the outer and inner angle. grey: rgb and outer distance, if the wanted colour has no hue.
float colorPick(float3 x, float2 v, float4 hue, float4 grey, float inner) {
  if (grey.w > 0.0) { return 1.0 - smoothstep(inner, grey.w, length(x - grey.rgb)); }
  float l = length(v);
  return smoothstep(hue.z, hue.w, dot(v, hue.xy) / max(l, 1e-4)) * smoothstep(0.008, 0.045, l);
}
// Skin of any shade sits on one line of the vectorscope; bright reds and oranges lie further out.
float colorSkin(float2 v) {
  float l = length(v);
  return smoothstep(0.82, 0.96, dot(v, float2(-0.643, 0.766)) / max(l, 1e-4)) * smoothstep(0.02, 0.06, l) * (1.0 - smoothstep(0.2, 0.3, l));
}
`;

const PALETTE = `
float colorBump(float a, float b, float v) { return clamp((v - a) / (b - a), 0.0, 1.0); }
float3 colorHeat(float t) {
  float3 c = mix(float3(0.01, 0.01, 0.10), float3(0.17, 0.05, 0.56), colorBump(0.0, 0.2, t));
  c = mix(c, float3(0.66, 0.08, 0.60), colorBump(0.2, 0.42, t));
  c = mix(c, float3(0.95, 0.30, 0.20), colorBump(0.42, 0.62, t));
  c = mix(c, float3(1.0, 0.70, 0.10), colorBump(0.62, 0.82, t));
  return mix(c, float3(1.0, 0.98, 0.82), colorBump(0.82, 1.0, t));
}
float3 colorRainbow(float t) {
  float3 c = mix(float3(0.03, 0.02, 0.30), float3(0.05, 0.30, 0.95), colorBump(0.0, 0.22, t));
  c = mix(c, float3(0.05, 0.82, 0.70), colorBump(0.22, 0.42, t));
  c = mix(c, float3(0.55, 0.90, 0.15), colorBump(0.42, 0.56, t));
  c = mix(c, float3(1.0, 0.82, 0.10), colorBump(0.56, 0.7, t));
  c = mix(c, float3(0.95, 0.16, 0.08), colorBump(0.7, 0.88, t));
  return mix(c, float3(1.0, 0.88, 0.84), colorBump(0.88, 1.0, t));
}
`;

const TINT = `
// Colours x with c. side -1: like coloured glass, 0: the same brightness, 1: like coloured light.
float3 colorTint(float3 x, float3 c, float side) {
  float3 t = colorFit(c - luma(c) + luma(x));
  return side < 0.0 ? mix(t, x * c, -side) : mix(t, 1.0 - (1.0 - x) * (1.0 - c), side);
}
`;

const uniformsOf = (count: number) => Array.from({ length: count }, (_, i) => `uniform float4 u${i};`).join('\n');
const main = (code: string) => `
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 src = clamp(float3(c.rgb) / float(c.a), 0.0, 1.0);
  float3 x = src;
  ${code.trim()}
  return half4(half3(clamp(x, 0.0, 1.0)) * c.a, c.a);
}`;

/** A step that turns the straight colour `src` of a pixel into `x`. */
const recolor = (uniforms: number, code: string, ...helpers: string[]): ShaderSource =>
  ownPixel(uniformsOf(uniforms) + main(code), COLOR, HASH, TONES, ...helpers);

/** The same with a softened copy of the picture in `aux`, read as `soft`. The outline stays that of the picture. */
const recolorSoft = (uniforms: number, code: string, ...helpers: string[]): ShaderSource =>
  program(
    uniformsOf(uniforms) + main(`
  float4 blurred = float4(aux.eval(p));
  float3 soft = blurred.a > 0.01 ? clamp(blurred.rgb / blurred.a, 0.0, 1.0) : src;
  ${code.trim()}`),
    1, 2, COLOR, HASH, TONES, ...helpers,
  );

export const COLOR_SHADERS = {
  invert: ownPixel(`
uniform float4 u0; // amount
half4 main(float2 p) {
  half4 c = image.eval(p);
  return half4(mix(c.rgb, c.a - c.rgb, half(u0.x)), c.a);
}`),

  // u0 dark OKLab, S-curve power. u1 light OKLab, amount.
  duotone: recolor(2, `
  float t = colorCurve(luma(x), 0.5, u0.w);
  x = mix(src, colorUnlab(mix(u0.xyz, u1.xyz, t)), u1.w);`),

  // u0-u2 OKLab of the three colours; u0.w where the middle one sits, u1.w amount.
  gradientMap: recolor(3, `
  float t = luma(x) - u0.w;
  // Two ramps with a rounded corner: a sharp one shows as a line in a sky.
  float up = t / (1.0 - u0.w);
  float down = -t / u0.w;
  up = clamp(0.5 * (up + sqrt(up * up + 0.02)), 0.0, 1.0);
  down = clamp(0.5 * (down + sqrt(down * down + 0.02)), 0.0, 1.0);
  x = mix(src, colorUnlab(u1.xyz + (u0.xyz - u1.xyz) * down + (u2.xyz - u1.xyz) * up), u1.w);`),

  // u0-u3 OKLab of the inks; u0.w gamma of the brightness, u1.w half width of the steps.
  posterInks: recolorSoft(4, `
  float t = pow(luma(soft), u0.w) + colorGrit(p);
  float3 ink = mix(u0.xyz, u1.xyz, smoothstep(0.26 - u1.w, 0.26 + u1.w, t));
  ink = mix(ink, u2.xyz, smoothstep(0.53 - u1.w, 0.53 + u1.w, t));
  ink = mix(ink, u3.xyz, smoothstep(0.76 - u1.w, 0.76 + u1.w, t));
  x = colorUnlab(ink);`),

  // u0 levels (whole), part of the next whole number, softness, amount. u1 saturation.
  posterise: recolor(2, `
  x = colorFit(luma(x) + (x - luma(x)) * u1.x);
  float hi = max(x.r, max(x.g, x.b));
  float sat = 1.0 - min(x.r, min(x.g, x.b)) / max(hi, 1e-3);
  // Steps of brightness and of colourfulness. Channel by channel, greys would fall apart into pink and green.
  float2 v = float2(hi, sat) + colorGrit(p);
  v = mix(colorSteps(v, u0.x, u0.z), colorSteps(v, u0.x + 1.0, u0.z), u0.y);
  x = v.x * (1.0 - (1.0 - x / max(hi, 1e-3)) * v.y / max(sat, 1e-3));
  x = mix(src, x, u0.w);`, `
float2 colorSteps(float2 x, float n, float w) {
  float2 b = x * n - 0.5;
  float2 i = floor(b);
  return clamp(i + smoothstep(float2(0.5 - w), float2(0.5 + w), b - i), 0.0, n - 1.0) / (n - 1.0);
}
`),

  // u0 dark OKLab, start of the edge. u1 light OKLab, end of the edge. u2 amount.
  threshold: recolor(3, `
  x = mix(src, colorUnlab(mix(u0.xyz, u1.xyz, smoothstep(u0.w, u1.w, luma(x) + colorGrit(p)))), u2.x);`),

  // u0 turning point, colour, amount.
  solarise: recolor(1, `
  x = mix(float3(luma(x)), x, u0.y);
  // Rises to the turning point and falls again; the top is rounded.
  float3 t = (x - u0.x) / mix(float3(1.0 - u0.x), float3(u0.x), step(x, float3(u0.x)));
  x = (1.0198 - sqrt(t * t + 0.04)) / 0.8198;
  x = mix(src, x, u0.z);`),

  // u0 bands, phase in turns, shading, amount.
  acidColors: recolor(1, `
  float y = luma(x) + colorGrit(p) * 2.0;
  float3 w = 0.5 - 0.5 * cos(6.283185 * (y * u0.x + u0.y + float3(0.0, 0.33, 0.67)));
  w = w * w * (3.0 - 2.0 * w);
  x = mix(src, mix(w, colorFit(w - luma(w) + y), u0.z), u0.w);`),

  // u0 centre.xy, turns per px.xy. u1 phase in turns, amount, saturation.
  hueCycle: recolor(2, `
  float a = 6.283185 * fract(u1.x + dot(p - u0.xy, u0.zw));
  float y = luma(x);
  float3 d = x - y;
  float3 k = float3(0.57735);
  d = d * cos(a) + cross(k, d) * sin(a) + k * dot(k, d) * (1.0 - cos(a));
  x = mix(src, colorFit((d - luma(d)) * u1.z + y), u1.y);`),

  // u0 colour of the light on linear values.
  colorPulse: recolor(1, `
  x = toLinear(x) * u0.rgb;
  float peak = max(x.r, max(x.g, x.b));
  if (peak > 0.7) { x *= (0.7 + 0.3 * (1.0 - exp((0.7 - peak) / 0.3))) / peak; }
  x = toGamma(x);`),

  // u0 cold to hot: offset, S-curve power, weight of warm colours, rainbow. u1 amount.
  thermal: recolorSoft(2, `
  // Skin, fire and lamps are warm in colour, skies and leaves are not.
  float warm = clamp((soft.r - soft.b) * 1.3 + (soft.r - soft.g) * 0.9, -0.6, 1.0);
  float t = clamp(luma(soft) * mix(1.0, 0.62, u0.z) + u0.z * (0.12 + 0.55 * warm) + u0.x + colorGrit(p), 0.0, 1.0);
  t = colorCurve(t, 0.5, u0.y);
  x = mix(src, mix(colorHeat(t), colorRainbow(t), u0.w), u1.x);`, PALETTE),

  // u0 colour, gain. u1 centre.xy, 1 / half size.xy. u2 noise, 1 / noise size, seed.xy. u3 lines, their contrast, radians per px, top.
  // u4 dark edges, position of the rolling bar, amount.
  nightVision: recolor(5, `
  float y = dot(toLinear(x), float3(0.3, 0.55, 0.15));
  y = 1.0 - exp(-y * u0.w);
  y = 1.12 * pow(y, 0.72);
  float2 q = (p - u1.xy) * u1.zw;
  float2 g = floor((p - u1.xy) * u2.y) + u2.zw;
  float n = hash(g) + hash(g + 57.0) - 1.0;
  y += n * u2.x * (0.22 - 0.1 * y);
  y *= 1.0 - u3.x * (0.25 + 0.25 * u3.y * cos((p.y - u3.w) * u3.z));
  float bar = fract(0.5 * q.y + 0.5 - u4.y);
  y += u3.x * 0.09 * smoothstep(0.75, 1.0, bar) * smoothstep(1.0, 0.985, bar);
  y *= 1.0 - u4.x * smoothstep(0.55, 1.4, length(q));
  y = clamp(y, 0.0, 1.0);
  x = u0.rgb * y * 1.05 + (1.0 - u0.rgb) * y * y * y * y * 0.55 + u0.rgb * 0.015;
  x = mix(src, x, u4.z);`),

  // u0 colour of leaves without its brightness, leaf brightness. u1 dark sky, amount.
  infrared: recolor(2, `
  float2 v = chroma(x);
  float y = luma(x);
  float l = max(length(v), 1e-4);
  float some = smoothstep(0.015, 0.075, l);
  float leaf = smoothstep(0.55, 0.93, dot(v, float2(-0.848, -0.530)) / l) * some;
  float sky = smoothstep(0.35, 0.9, dot(v, float2(0.8, -0.6)) / l) * some;
  // Leaves reflect infrared like snow; a clear sky reflects none.
  float bright = 1.0 - pow(1.0 - y, 1.0 + 2.2 * u0.w);
  float3 leaves = colorFit(bright + u0.rgb * min(1.0, 0.35 + 1.1 * bright));
  float deep = y * (1.0 - 0.62 * u1.x * smoothstep(0.0, 0.18, l));
  float3 heaven = colorFit(deep + (x - y) * float3(1.25, 0.75, 1.0) * (1.0 - 0.25 * u1.x));
  x = mix(mix(x, heaven, sky), leaves, leaf);
  y = luma(x);
  x = colorFit(x - y + colorCurve(y, 0.45, 1.15));
  x = mix(src, x, u1.y);`, CHROMA),

  // u0 moonlight on linear values, exposure. u1 colour left, amount, lights.
  dayForNight: recolor(2, `
  float3 l = toLinear(x);
  // Eyes in the dark see blue as bright and red as black.
  float y = dot(l, float3(0.08, 0.42, 0.50));
  float3 night = mix(u0.rgb * y, l * mix(float3(1.0), u0.rgb, 0.5), u1.x) * u0.w;
  // Bright skies give in more than the rest, lamps and the moon don't.
  night /= 1.0 + 5.0 * max(night.r, max(night.g, night.b));
  float lamp = clamp((dot(l, LUMA) - 0.4) / 0.6, 0.0, 1.0);
  lamp *= lamp * lamp;
  night = mix(night, l * mix(float3(1.0), u0.rgb, 0.35), u1.z * lamp);
  x = toGamma(night);
  y = luma(x);
  x = colorFit(x - y + colorCurve(y, 0.3, 1.12) + u0.rgb * 0.012);
  x = mix(src, x, u1.y);`),

  // u0 silver, contrast, amount.
  bleachBypass: recolor(1, `
  float y = luma(x);
  float3 base = mix(x, float3(y), u0.x);
  // The silver left in the film lies over the picture as a black and white copy of it.
  float3 dark = 2.0 * base * y;
  float3 light = 1.0 - 2.0 * (1.0 - base) * (1.0 - y);
  x = mix(base, mix(dark, light, smoothstep(0.35, 0.65, y)), u0.y);
  x = mix(src, x, u0.z);`),

  // u0 S-curve powers of red and green, how flat blue gets, amount. u1 cast.rgb.
  crossProcess: recolor(2, `
  x.r = colorCurve(x.r, 0.45, u0.x);
  x.g = colorCurve(x.g, 0.44, u0.y);
  x.b = mix(x.b, 0.2 + 0.56 * x.b, u0.z);
  float y = luma(x);
  x += u1.rgb * 4.0 * y * (1.0 - y);
  x = mix(src, clamp(x, 0.0, 1.0), u0.w);`),

  // u0 black point, 1 / range, gamma, noise. u1 output black, output range.
  levels: recolor(2, `
  x = clamp((x + colorGrit(p) * u0.w - u0.x) * u0.y, 0.0, 1.0);
  x = u1.x + pow(x, float3(u0.z)) * u1.y;`),

  // u0 S-curve power, middle, saturation, protect highlights. u1 protect skin.
  richContrast: recolor(2, `
  float y = luma(x);
  float t = colorCurve(y, u0.y, u0.x);
  t = mix(t, y, u0.w * smoothstep(u0.y, 1.0, y));
  float guard = 1.0 - u1.x * colorSkin(chroma(x));
  t = mix(y, t, mix(1.0, guard, 0.6));
  // Colours grow with the light they carry, and don't wash out where it falls.
  float gain = mix(1.0, clamp(t / max(y, 0.02), 0.6, 1.6), 0.7) * (1.0 + u0.z * guard);
  x = colorFit(t + (x - y) * gain);`, CHROMA, PICK),

  // u0 vibrance, saturation, protect skin.
  vibrance: recolor(1, `
  float y = luma(x);
  float hi = max(x.r, max(x.g, x.b));
  float sat = (hi - min(x.r, min(x.g, x.b))) / max(hi, 0.05);
  // The paler a colour is, the more it gains.
  float room = (1.0 - sat) * (1.0 - sat * 0.4);
  float a = u0.x * (1.0 - u0.z * colorSkin(chroma(x)));
  float gain = a > 0.0 ? 1.0 + 1.9 * a * room : 1.0 + a * mix(0.55, 1.0, room);
  x = colorFit(y + (x - y) * gain * u0.y);`, CHROMA, PICK),

  // u0 shift of the shadows, u1 of the midtones, u2 of the highlights.
  colorBalance: recolor(3, `
  float y = luma(x);
  float n = 1.0 - y;
  x += u0.rgb * n * n * n + u1.rgb * 3.0 * n * y + u2.rgb * y * y * y;
  x = colorFit(x - luma(x) + y);`),

  // u0 shadow tint, where shadows end. u1 highlight tint.
  splitTone: recolor(2, `
  float y = luma(x);
  float t = smoothstep(u0.w - 0.45, u0.w + 0.45, y);
  float n = 1.0 - t;
  // Greys take the most of it; strong colours keep their own.
  float3 d = x - y;
  float room = 1.0 - 0.6 * smoothstep(0.1, 0.6, length(d));
  x = colorFit(y + d + (u0.rgb * n * n + u1.rgb * t * t) * room);`),

  // u0 reds, yellows, greens. u1 cyans, blues, magentas.
  blackWhite: recolor(2, `
  float base = min(x.r, min(x.g, x.b));
  // Every colour is a grey, a primary and the secondary next to it, each with a weight of its own.
  float3 one = max(x.rgb - max(x.gbr, x.brg), 0.0);
  float3 two = max(min(x.rgb, x.gbr) - x.brg, 0.0);
  x = float3(clamp(base + dot(one, float3(u0.x, u0.z, u1.y)) + dot(two, float3(u0.y, u1.x, u1.z)), 0.0, 1.0));`),

  // u0-u2 rows of the mix; u0.w keep brightness.
  channelSwap: recolor(3, `
  x = float3(dot(src, u0.rgb), dot(src, u1.rgb), dot(src, u2.rgb));
  x = mix(x, colorFit(x - luma(x) + luma(src)), u0.w);`),

  // u0 hue, u1 grey: see colorPick. u2 boost, colour elsewhere, inner distance.
  keepColor: recolor(3, `
  float y = luma(x);
  float m = colorPick(x, chroma(x), u0, u1, u2.z);
  x = colorFit(y + (x - y) * mix(u2.y, u2.x, m));`, CHROMA, PICK),

  // u0 hue, u1 grey: see colorPick. u2 turn: cosine, sine; times as colourful; brightness exponent. u3 inner distance, amount, colour for greys.xy.
  replaceColor: recolor(4, `
  float y = luma(x);
  float2 v = chroma(x);
  float m = colorPick(x, v, u0, u1, u3.x) * u3.y;
  float t = pow(y, u2.w);
  v = float2(v.x * u2.x - v.y * u2.y, v.x * u2.y + v.y * u2.x) * u2.z + u3.zw * t;
  x = mix(x, colorFit(colorFrom(t, v)), m);`, CHROMA, PICK),

  // u0 hue, u1 grey: see colorPick. u2 turn: cosine, sine; times as colourful; brightness exponent. u3 inner distance.
  tuneColor: recolor(4, `
  float y = luma(x);
  float2 v = chroma(x);
  float m = colorPick(x, v, u0, u1, u3.x);
  v = float2(v.x * u2.x - v.y * u2.y, v.x * u2.y + v.y * u2.x) * u2.z;
  x = mix(x, colorFit(colorFrom(pow(y, u2.w), v)), m);`, CHROMA, PICK),

  // u0 centre.xy, direction / half the way.xy. u1 start and end of the edge, round, 1 / half diagonal. u2 grey.
  colorWipe: recolor(3, `
  float2 q = p - u0.xy;
  float d = mix(0.5 + 0.5 * dot(q, u0.zw), length(q) * u1.w, u1.z);
  float y = luma(x);
  x = mix(x, float3(colorCurve(y, 0.5, 1.15)), smoothstep(u1.x, u1.y, d) * u2.x);`),

  // u0 colour, amount. u1 darker or lighter, flat.
  colorOverlay: recolor(2, `
  x = mix(src, mix(colorTint(x, u0.rgb, u1.x), u0.rgb, u1.y), u0.w);`, TINT),

  // u0 first colour OKLab, darker or lighter. u1 second colour OKLab, amount. u2 centre.xy, direction / way.xy. u3 position.
  gradientOverlay: recolor(4, `
  float t = smoothstep(0.0, 1.0, 0.5 + dot(p - u2.xy, u2.zw) - u3.x);
  x = mix(src, colorTint(x, colorUnlab(mix(u0.xyz, u1.xyz, t)), u0.w), u1.w);`, TINT),
} satisfies Record<string, ShaderSource>;
