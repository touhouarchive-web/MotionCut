/** Tape, tube, film and pixels. Sizes come in raster px; what repeats is worked out in retro.ts of the effects. */
import { COLOR, EDGE, HASH, HSV, NOISE, ownPixel, program, TURN, type ShaderSource } from '../program';

/** Brightness and two colour differences, the way broadcast and tape carry a picture. */
const YIQ = `
float3 rtYiq(float3 c) {
  return float3(dot(c, float3(0.299, 0.587, 0.114)), dot(c, float3(0.5959, -0.2746, -0.3213)), dot(c, float3(0.2115, -0.5227, 0.3112)));
}
float3 rtRgb(float3 c) {
  return float3(c.x + 0.956 * c.y + 0.619 * c.z, c.x - 0.272 * c.y - 0.647 * c.z, c.x - 1.106 * c.y + 1.703 * c.z);
}
float rtPeak(float3 c) { return max(c.r, max(c.g, c.b)); }
`;

/** Smooth noise along a line; every whole \`row\` has its own. Needs HASH. */
const ROW = `
float rtRow(float x, float row) {
  float i = floor(x);
  float f = x - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(float2(i, row)), hash(float2(i + 1.0, row)), f);
}
`;

/** Share of a stretch \`fw\` long that is covered by bars of width \`w\`, one bar after every whole number. */
const BARS = `
float rtBars(float x, float w, float fw) {
  float a = x - 0.5 * fw;
  float b = x + 0.5 * fw;
  return clamp((floor(b) * w + min(fract(b), w) - floor(a) * w - min(fract(a), w)) / fw, 0.0, 1.0);
}
`;

/** Cover of a line \`w\` px wide at distance \`d\`; thinner than a pixel, it gets fainter instead of breaking up. */
const LINE = `
float rtLine(float d, float w) { return clamp(0.5 * w + 0.5 - d, 0.0, 1.0) * min(w, 1.0); }
`;

/** Ordered 8 x 8 thresholds, 0..1, for whole numbers. */
const BAYER = `
float rtBayer2(float2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float rtBayer(float2 a) {
  return (rtBayer2(0.25 * a) * 0.25 + rtBayer2(0.5 * a)) * 0.25 + rtBayer2(a) + 0.0078;
}
`;

/** The mean colour of a square of side \`s\` around \`q\`. */
const CELL = `
float4 rtCell(float2 q, float s) {
  return 0.25 * (float4(image.eval(edge(q + float2(-0.25, -0.25) * s, u0))) + float4(image.eval(edge(q + float2(0.25, -0.25) * s, u0)))
    + float4(image.eval(edge(q + float2(-0.25, 0.25) * s, u0))) + float4(image.eval(edge(q + float2(0.25, 0.25) * s, u0))));
}`;

export const RETRO_SHADERS = {
  /** Soft brightness with ringing, colour that is far softer and arrives late, and everything a worn tape adds. */
  vhs: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // line height, colour bleed, wobble, softness
uniform float4 u3; // seed, two wobble phases, wear 0..1
uniform float4 u4; // tracking band: top and height (share of the picture), strength, sideways px
uniform float4 u5; // noise, height of the torn bottom (share), its sideways px, unit px
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float v = s.y / u1.w;
  float row = floor(s.y / u2.x);
  float jit = hash(float2(row, u3.x)) - 0.5;

  // Lines don't start exactly below each other, and the band tears them apart.
  float dx = u2.z * (0.6 * sin(v * 6.0 + u3.y) + 0.3 * sin(v * 21.0 + u3.z) + 0.45 * jit);
  float b = (v - u4.x) / u4.y;
  float ragged = b + (rtRow(row * 0.21, u3.x + 31.0) - 0.5) * 0.35;
  float band = smoothstep(0.0, 0.35, ragged) * (1.0 - smoothstep(0.7, 1.0, ragged)) * u4.z;
  dx += band * u4.w * (0.7 * sin(b * 3.4) + 0.9 * jit);
  // Just above the bottom edge the machine switches heads.
  float low = clamp((v - 1.0) / u5.y + 1.0, 0.0, 1.0) * step(0.001, u5.z);
  dx += u5.z * low * (0.25 + 0.75 * low + 0.5 * jit);

  float2 q = p + float2(dx, 0.0);
  float4 mid = float4(image.eval(edge(q, u0)));
  float4 soft = 0.36 * mid + 0.32 * (float4(image.eval(edge(q - float2(u2.w, 0.0), u0))) + float4(image.eval(edge(q + float2(u2.w, 0.0), u0))));
  float4 far = float4(image.eval(edge(q - float2(3.4 * u2.w, 0.0), u0)));
  float y = rtYiq(soft.rgb).x;
  y += 0.45 * u3.w * (y - rtYiq(far.rgb).x);

  float2 iq = float2(0.0);
  float sum = 0.0;
  for (int i = 0; i < 10; i++) {
    float t = (float(i) + 0.5) / 10.0;
    float w = 1.0 - 0.75 * t;
    iq += w * rtYiq(float3(image.eval(edge(q + float2((0.15 - t) * u2.y, -1.5 * u2.x * u3.w), u0)).rgb)).yz;
    sum += w;
  }
  iq /= sum;

  // Noise runs along the lines.
  float x = s.x / u5.w;
  float n = 0.6 * rtRow(x / 2.4, row + u3.x) + 0.4 * rtRow(x / 13.0, row + u3.x + 217.0) - 0.5;
  float2 cn = float2(rtRow(x / 46.0, floor(row * 0.5) + u3.x + 71.0), rtRow(x / 38.0, floor(row * 0.5) + u3.x + 503.0)) - 0.5;
  float a = soft.a;
  float torn = max(band, 0.85 * low * step(0.001, u5.z));
  y += a * (n * (0.34 * u5.x + 0.75 * torn) + 0.10 * torn);
  iq = iq * (1.0 - 0.8 * torn) + a * cn * (0.24 * u5.x + 0.07 * torn);

  // Dropouts: where the coating is gone, a line flashes white and fades out.
  float c = x / 170.0 + hash(float2(row, u3.x + 3.0)) * 9.0;
  float hit = hash(float2(floor(c) + 40.0, row + u3.x));
  float f = fract(c);
  float drop = step(1.0 - 0.012 * u5.x - 0.75 * torn, hit) * smoothstep(0.0, 0.015, f) * exp(-f * (5.0 + 16.0 * hash(float2(hit * 91.0, row))));
  y = mix(y, a, clamp(drop * (0.55 + 0.45 * torn), 0.0, 1.0));
  iq *= 1.0 - drop;

  // Milky blacks, dull whites, a little too much colour.
  y = mix(y, a * 0.055 + y * 0.9, u3.w);
  iq = iq * (1.0 + 0.18 * u3.w) + a * float2(0.004, 0.012) * u3.w;
  float3 rgb = clamp(rtRgb(float3(y, iq)), 0.0, 1.0);
  return half4(half3(rgb), half(max(a, rtPeak(rgb)))) * half(cover(p, u0));
}`, 14, 1, EDGE, HASH, YIQ, ROW),

  /** Picture search: the tape runs past the heads too fast, so bars of noise cut the picture into slanted pieces. */
  tapeRewind: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // line height, bars, phase, slant px
uniform float4 u3; // seed, noise, share of a bar, amount
uniform float4 u4; // unit px, vertical shake px, colour bleed px
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float row = floor(s.y / u2.x);
  float jit = hash(float2(row, u3.x)) - 0.5;
  float x = s.y / u1.w * u2.y + u2.z;
  float f = fract(x + (rtRow(row * 0.3, u3.x + 9.0) - 0.5) * 0.09);
  float bar = smoothstep(0.0, 0.07, f) * (1.0 - smoothstep(u3.z - 0.09, u3.z, f)) * u3.w;
  float piece = (fract(x) - 0.5 - 0.5 * u3.z);
  float dx = u2.w * (1.5 * piece * abs(piece) * 2.0 + 0.10 * jit + bar * (1.1 * jit + 0.6));
  float2 q = p + float2(dx, u4.y);
  float4 c = float4(image.eval(edge(q, u0)));
  float3 k = rtYiq(0.5 * (c.rgb + float3(image.eval(edge(q - float2(2.5 * u4.x * u3.w, 0.0), u0)).rgb)));
  float2 iq = float2(0.0);
  for (int i = 0; i < 5; i++) {
    iq += 0.2 * rtYiq(float3(image.eval(edge(q - float2(float(i) * 0.25 * u4.z, 0.0), u0)).rgb)).yz;
  }
  float y = k.x;
  float x1 = s.x / u4.x;
  float n = 0.55 * rtRow(x1 / 2.6, row + u3.x) + 0.45 * rtRow(x1 / 17.0, row + u3.x + 217.0) - 0.5;
  y += c.a * n * (0.32 * u3.y * u3.w + 0.7 * bar);
  float d = x1 / 240.0 + hash(float2(row, u3.x + 3.0)) * 9.0;
  float hit = hash(float2(floor(d) + 40.0, row + u3.x));
  float g = fract(d);
  float drop = step(1.0 - 0.02 * u3.y * u3.w - 0.85 * bar, hit) * smoothstep(0.0, 0.01, g) * exp(-g * (1.5 + 9.0 * hash(float2(hit * 91.0, row))));
  y = mix(y, 0.96 * c.a, clamp(drop, 0.0, 1.0));
  iq *= (1.0 - 0.45 * u3.w) * (1.0 - bar) * (1.0 - drop);
  y = mix(y, c.a * 0.05 + 0.92 * y, u3.w);
  float3 rgb = clamp(rtRgb(float3(y, iq)), 0.0, 1.0);
  return half4(half3(rgb), half(max(c.a, rtPeak(rgb)))) * half(cover(p, u0));
}`, 7, 1, EDGE, HASH, YIQ, ROW),

  /** aux is the picture blurred, for the light inside the glass. */
  crtScreen: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, half size.xy
uniform float4 u2; // curve, corner radius px, line strength, dot strength
uniform float4 u3; // 1 / line height, 1 / dot width, glow, dark corners
uniform float4 u4; // colour split, phase of the rolling light, its strength, black around the tube (1) or nothing (0)
half4 main(float2 p) {
  float2 d = (p - u1.xy) / u1.zw;
  float2 b = d * (1.0 + u2.x * d.yx * d.yx);
  float2 e = abs(b * u1.zw) - u1.zw + u2.y;
  float inside = clamp(0.5 - length(max(e, 0.0)) - min(max(e.x, e.y), 0.0) + u2.y, 0.0, 1.0);
  float2 q = u1.xy + b * u1.zw;
  float2 split = float2(u4.x * (0.4 + 0.6 * abs(b.x)), 0.0);
  float4 mid = float4(image.eval(edge(q, u0)));
  float4 l = float4(image.eval(edge(q - split, u0)));
  float4 r = float4(image.eval(edge(q + split, u0)));
  float a = max(mid.a, max(l.a, r.a));
  float3 x = float3(l.r, mid.g, r.b);
  float3 halo = float3(aux.eval(edge(q, u0)).rgb);
  // Light adds up on linear values; squares are close enough.
  x *= x;
  float lum = dot(x, float3(0.3, 0.6, 0.1));
  // A brighter beam is wider and closes the gaps between the lines.
  float lines = 1.0 - u2.z * (0.5 - 0.5 * cos(6.2831853 * (q.y - u1.y) * u3.x)) * (1.0 - 0.30 * sqrt(lum));
  float3 dots = 1.0 + u2.w * cos(6.2831853 * ((q.x - u1.x) * u3.y - float3(0.0, 0.33333, 0.66667)));
  x *= lines * dots * (1.0 + 0.62 * u2.z + 0.15 * u2.w);
  x += halo * halo * u3.z * 0.55 + halo * 0.03 * u3.z;
  x *= 1.0 + u4.z * sin(3.1415927 * b.y - u4.y);
  float2 m = b * b;
  x *= mix(1.0, clamp((1.0 - m.x * m.x) * (1.0 - m.y * m.y) * 1.35 + 0.08, 0.0, 1.0), u3.w);
  // Bright parts roll off instead of clipping.
  x = x / (1.0 + max(x - 0.75, 0.0));
  a = max(a, u4.w);
  x = min(sqrt(max(x, 0.0)), a);
  return mix(half4(0.0, 0.0, 0.0, half(u4.w)), half4(half3(x), half(a)), half(inside)) * half(cover(p, u0));
}`, 3, 2, EDGE),

  scanLines: ownPixel(`
uniform float4 u0; // centre.xy, across the lines.xy
uniform float4 u1; // 1 / line height, share that is dark, edge softness (in lines), phase
uniform float4 u2; // colour, strength
half4 main(float2 p) {
  half4 c = image.eval(p);
  float m = rtBars(dot(p - u0.xy, u0.zw) * u1.x + u1.w, u1.y, u1.z) * u2.w;
  // Bright parts glow a little over the lines, so the picture keeps its punch.
  float l = dot(float3(c.rgb), float3(0.3, 0.59, 0.11));
  float3 x = float3(c.rgb) * (1.0 + 0.35 * u2.w * u1.y);
  x = mix(min(x, float(c.a)), u2.rgb * float(c.a), m * (1.0 - 0.25 * l));
  return half4(half3(x), c.a);
}`, BARS),

  /** Two half pictures from different moments, woven line by line. */
  interlaced: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / (two lines), one pixel in that measure
uniform float4 u2; // shift.xy of one half, ghost
half4 main(float2 p) {
  float m = rtBars((p.y - u1.y) * u1.z, 0.5, u1.w);
  float4 a = float4(image.eval(edge(p + u2.xy, u0)));
  float4 b = float4(image.eval(edge(p - u2.xy, u0)));
  return half4(mix(mix(b, a, u2.z), mix(a, b, u2.z), m)) * half(cover(p, u0));
}`, 2, 1, EDGE, BARS),

  oldFilm: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // weave.xy, exposure, amount
uniform float4 u3; // sepia, 1 / grain size, seed, dust
uniform float4 u4; // scratches: position (share of the width)
uniform float4 u5; // scratches: strength, below zero is dark
uniform float4 u6; // hair: centre.xy (share), cosine and sine
uniform float4 u7; // hair: half length, bend, strength; unit px
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float2 uv = s / u1.zw;
  float4 c = float4(image.eval(edge(p + u2.xy, u0)));
  float a = max(c.a, 1e-4);
  float3 x = c.rgb / a;
  // Early film hardly saw red, and its highlights burn out.
  float y = dot(x, float3(0.18, 0.60, 0.22));
  y = clamp((y - 0.5) * 1.35 + 0.53, 0.0, 1.2);
  // The emulsion is uneven, differently on every frame.
  y *= u2.z * (0.9 + 0.2 * noise(uv * float2(2.5, 3.5) + u3.z * 0.37));
  float2 q = (uv - 0.5) * 2.0;
  y *= 1.0 - 0.42 * smoothstep(0.35, 1.5, dot(q * q, float2(0.75)));
  float2 g = s * u3.y;
  // Two sizes of grain, turned against each other: one alone looks like a woven grid.
  float grain = 0.55 * noise(g + u3.z) + 0.45 * noise(turn(g, float2(0.8, 0.6)) * 1.7 - u3.z) - 0.5;
  y += grain * 0.36 * (1.0 - 0.5 * abs(2.0 * y - 1.0));

  float4 d = abs(uv.x - u4 - 0.0012 * sin(uv.y * 5.0 + u4 * 60.0)) * u1.z;
  float w = 1.5 * u7.w;
  float4 lines = float4(rtLine(d.x, w), rtLine(d.y, w * 0.7), rtLine(d.z, w * 1.6), rtLine(d.w, w * 0.7));
  float4 gone = float4(rtRow(uv.y * 5.0, u3.z), rtRow(uv.y * 9.0, u3.z + 5.0), rtRow(uv.y * 4.0, u3.z + 9.0), rtRow(uv.y * 7.0, u3.z + 13.0));
  lines *= u5 * smoothstep(0.2, 0.55, gone);
  y += lines.x + lines.y + lines.z + lines.w;

  // Specks, each inside its own cell, gone in the next frame.
  for (int i = 0; i < 2; i++) {
    float size = (i == 0 ? 150.0 : 58.0) * u7.w;
    float2 h = s / size + float(i) * 7.3;
    float2 cell = floor(h);
    float2 k = cell + float2(u3.z, 3.0 * u3.z + 40.0 * float(i));
    float on = hash(k);
    if (on < u3.w * 0.13) {
      float2 o = h - cell - 0.3 - 0.4 * float2(hash(k + 11.0), hash(k + 23.0));
      float r = 0.035 + 0.075 * hash(k + 31.0);
      float dist = length(o) * (0.55 + 0.9 * noise(o * 16.0 + k));
      float m = clamp((r - dist) * size + 0.5, 0.0, 1.0);
      y = mix(y, hash(k + 47.0) < 0.62 ? 0.04 : 1.05, 0.85 * m);
    }
  }
  float2 o = (uv - u6.xy) * u1.zw;
  o = float2(o.x * u6.z + o.y * u6.w, o.y * u6.z - o.x * u6.w) / u7.x;
  float hair = rtLine(abs(o.y - u7.y * (o.x * o.x - 0.5) - 0.12 * sin(o.x * 5.0)) * u7.x / (1.0 + 1.4 * abs(u7.y * o.x)), 1.9 * u7.w);
  y = mix(y, 0.05, hair * u7.z * step(abs(o.x), 1.0));

  y = clamp(y, 0.0, 1.0);
  float3 sepia = float3(pow(y, 0.82) * 1.0, pow(y, 1.02) * 0.90, pow(y, 1.28) * 0.72) + float3(0.03, 0.012, 0.0);
  float3 made = mix(float3(y), sepia, u3.x);
  return half4(half3(clamp(mix(x, made, u2.w), 0.0, 1.0) * c.a), half(c.a)) * half(cover(p, u0));
}`, 1, 1, EDGE, HASH, NOISE, ROW, LINE, TURN),

  /** Small-gauge colour film in a projector: a soft gate, warm dyes, coarse coloured grain. */
  homeMovie: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, half size.xy
uniform float4 u2; // jitter.xy, exposure, warmth
uniform float4 u3; // 1 / grain size, seed, grain, border 0..1
uniform float4 u4; // flash: strength, side (-1 or 1), softness px, unit px
half4 main(float2 p) {
  float2 q = p + u2.xy;
  float2 o = u4.z * float2(0.7071, 0.7071);
  float4 c = 0.4 * float4(image.eval(edge(q, u0))) + 0.15 * (float4(image.eval(edge(q + o, u0))) + float4(image.eval(edge(q - o, u0)))
    + float4(image.eval(edge(q + float2(o.x, -o.y), u0))) + float4(image.eval(edge(q + float2(-o.x, o.y), u0))));
  float a = max(c.a, 1e-4);
  float3 x = c.rgb / a;
  float2 b = (p - u1.xy) / u1.zw;

  x *= u2.z;
  float l = luma(x);
  float3 warm = mix(float3(l), x, 0.86) * float3(1.10, 1.0, 0.80) + float3(0.055, 0.028, 0.030);
  // Shadows go blue-green, highlights to cream.
  warm = mix(warm, warm * float3(0.86, 1.02, 1.08), 1.0 - smoothstep(0.0, 0.45, l));
  warm = mix(warm, float3(1.0, 0.95, 0.80), 0.35 * smoothstep(0.65, 1.0, l));
  x = mix(x, warm, u2.w);

  float2 g = p * u3.x - u1.xy * u3.x;
  float2 g2 = turn(g, float2(0.8, 0.6)) * 1.6;
  float3 n = float3(noise(g + u3.y), noise(g2 - u3.y), noise(g2 + u3.y + 177.0)) - 0.5;
  x += (0.4 * (n.r + n.g) + 0.4 * n) * u3.z * 0.45 * (1.0 - 0.6 * smoothstep(0.5, 1.0, l));

  // Light that got into the camera at the end of a roll.
  float leak = smoothstep(0.1, 1.5, b.x * u4.y + 0.35 * noise(b * 1.7 + u3.y) + 0.35) * u4.x;
  x = 1.0 - (1.0 - clamp(x, 0.0, 1.0)) * (1.0 - leak * float3(1.0, 0.52, 0.16));
  x += 0.25 * u4.x;

  // The gate: rounded, a bit furry, darker towards the corners.
  float2 e = abs(b);
  x *= 1.0 - 0.5 * u3.w * smoothstep(0.55, 1.65, dot(e * e, float2(1.0)));
  float r = 0.13 * min(u1.z, u1.w);
  float2 k = abs(p - u1.xy) - u1.zw + r + 0.035 * min(u1.z, u1.w) * u3.w;
  float out_ = length(max(k, 0.0)) + min(max(k.x, k.y), 0.0) - r + (noise((p - u1.xy) / (9.0 * u4.w) + 3.0) - 0.5) * 3.5 * u4.w;
  x = mix(x, float3(0.02, 0.014, 0.012), smoothstep(-2.2 * u4.w, 2.2 * u4.w, out_) * clamp(u3.w * 4.0, 0.0, 1.0));
  return half4(half3(clamp(x, 0.0, 1.0) * c.a), half(c.a)) * half(cover(p, u0));
}`, 5, 1, EDGE, COLOR, HASH, NOISE, TURN),

  /** A frame stuck in front of the lamp: it browns, blisters, chars and melts through. */
  filmBurn: ownPixel(`
uniform float4 u0; // centre.xy, 1 / blister size, 1 / farthest corner
uniform float4 u1; // how far it has burnt, boil.xy, flicker
uniform float4 u2; // colour of the light
half4 main(float2 p) {
  half4 c = image.eval(p);
  float a = max(float(c.a), 1e-4);
  float3 x = float3(c.rgb) / a;
  float2 g = (p - u0.xy) * u0.z;
  // Bent, so that the square lattice of the noise doesn't show.
  g += 0.55 * float2(noise(g * 1.3 + 7.0), noise(g.yx * 1.3 + 31.0));
  float n = fbm(g + u1.yz);
  float m = noise(turn(g, float2(0.8, 0.6)) * 3.3 - 1.7 * u1.yz);
  float t = noise(g * 9.0 + 2.3 * u1.zy);
  float b = u1.x - length(p - u0.xy) * u0.w - (n - 0.5) * 0.95 - (m - 0.5) * 0.13 - (t - 0.5) * 0.025;
  float heat = smoothstep(-0.42, -0.03, b);
  // Dyes give up one after the other: blue first, red last.
  float3 brown = pow(max(x, 0.0), float3(1.0, 1.5, 2.2)) * float3(1.12, 0.70, 0.34) + float3(0.05, 0.015, 0.0);
  x = mix(x, brown, heat);
  x *= 1.0 - 0.45 * heat * smoothstep(0.52, 0.72, m) * smoothstep(-0.25, -0.05, b);
  x = mix(x, float3(0.055, 0.018, 0.008), smoothstep(-0.13, -0.025, b));
  float3 fire = mix(float3(1.0, 0.30, 0.03), float3(1.0, 0.72, 0.22), smoothstep(0.015, 0.10, b));
  fire = mix(fire, u2.rgb, smoothstep(0.07, 0.24, b));
  x = mix(x, fire * u1.w, smoothstep(0.0, 0.018, b));
  x += float3(1.0, 0.36, 0.07) * (0.75 * exp(-abs(b) * 34.0) + 0.16 * exp(-abs(b) * 7.0)) * u1.w;
  return half4(half3(clamp(x, 0.0, 1.0) * float(c.a)), c.a);
}`, HASH, NOISE, TURN),

  tvStatic: ownPixel(`
uniform float4 u0; // origin.xy, 1 / dash width, 1 / line height
uniform float4 u1; // amount, seed, position of the hum bar, colour
uniform float4 u2; // 1 / height, contrast
half4 main(float2 p) {
  half4 c = image.eval(p);
  float a = max(float(c.a), 1e-4);
  float3 x = float3(c.rgb) / a;
  float2 q = (p - u0.xy) * u0.zw;
  float row = floor(q.y);
  float3 n = float3(rtRow(q.x, row + u1.y), rtRow(q.x * 0.31 + 5.0, row + u1.y + 311.0), rtRow(q.x * 0.06, floor(row * 0.2) + u1.y + 97.0));
  float snow = smoothstep(0.5 - u2.y, 0.5 + u2.y, 0.62 * n.x + 0.38 * n.y) * (0.72 + 0.4 * n.z) + 0.03;
  float3 tint = 1.0 + u1.w * 1.5 * (float3(n.y, rtRow(q.x * 0.31, row + u1.y + 57.0), rtRow(q.x * 0.31, row + u1.y + 83.0)) - 0.5);
  float bar = abs(fract((p.y - u0.y) * u2.x - u1.z) - 0.5) * 2.0;
  float hum = 1.0 + 0.22 * smoothstep(0.45, 1.0, bar) - 0.14 * smoothstep(0.8, 0.2, bar);
  // The picture sinks into the noise: grey first, then gone.
  float l = dot(x, float3(0.3, 0.59, 0.11));
  x = mix(x, float3(l), 0.8 * smoothstep(0.1, 0.7, u1.x));
  x = mix(x, snow * tint * hum, u1.x);
  return half4(half3(clamp(x, 0.0, 1.0) * float(c.a)), c.a);
}`, HASH, ROW),

  /** An aerial in the wind: lines slip sideways, the picture rolls, a pale copy follows. */
  badSignal: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // roll (in pictures), height of the bar between two pictures, tearing px, ghost
uniform float4 u3; // seed, slow noise offset, line height, snow
uniform float4 u4; // ghost distance px, colour 0..1, unit px, amount
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float row = floor(s.y / u3.z);
  float v = s.y / u1.w;
  float period = 1.0 + u2.y;
  float t = fract((v + u2.x) / period) * period;
  float gap = smoothstep(1.0, 1.0 + 0.004, t) * step(0.0001, u2.y);
  float big = rtRow(v * 3.0 + u3.y, 11.0) - 0.5;
  float mid = rtRow(v * 13.0 - 2.1 * u3.y, 23.0) - 0.5;
  float jit = hash(float2(row, u3.x)) - 0.5;
  // Mostly small, now and then a whole stretch lets go.
  float pull = 9.0 * big * big * big + 0.5 * mid * smoothstep(0.1, 0.4, abs(big) + 0.12) + 0.06 * jit;
  pull += 0.55 * exp(-t * 16.0) * (0.6 + 0.4 * jit);
  float2 q = float2(p.x + pull * u2.z, u1.y + min(t, 1.0) * u1.w);
  float4 c = float4(image.eval(edge(q, u0)));
  float4 g = float4(image.eval(edge(q - float2(u4.x, 0.0), u0)));
  float4 g2 = float4(image.eval(edge(q - float2(2.3 * u4.x, 0.0), u0)));
  float3 k = rtYiq(c.rgb);
  float a = max(c.a, g.a * 0.5 * u2.w);
  k.x += u2.w * (0.62 * (rtYiq(g.rgb).x - k.x) * 0.8 - 0.30 * (rtYiq(g2.rgb).x - k.x));
  // Colour locks and unlocks along the lines.
  float lock = mix(1.0, smoothstep(0.25, 0.6, rtRow(v * 5.0 + 1.3 * u3.y, 37.0)), u4.y);
  k.yz *= lock;
  float x = s.x / u4.z;
  float n = 0.65 * rtRow(x / 2.6, row + u3.x) + 0.35 * rtRow(x / 15.0, row + u3.x + 217.0) - 0.5;
  float loud = smoothstep(0.02, 0.16, abs(big * big * big) * 9.0);
  k.x += a * n * u3.w * (0.55 + 0.9 * loud);
  float dash = x / 60.0 + 9.0 * jit;
  k.x += a * u3.w * step(0.997 - 0.16 * loud, hash(float2(floor(dash), row + u3.x))) * exp(-4.0 * fract(dash)) * 0.8;
  k = mix(k, float3(0.09 * a + 0.12 * a * n, 0.0, 0.0), gap);
  float3 rgb = clamp(rtRgb(k), 0.0, 1.0);
  a = max(a, rtPeak(rgb));
  return half4(half3(rgb), half(a)) * half(cover(p, u0));
}`, 3, 1, EDGE, HASH, YIQ, ROW),

  /** A damaged stream: runs of blocks hold the wrong piece of the picture. */
  digitalGlitch: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, block px, how much is damaged 0..1
uniform float4 u2; // seed, colour split px, colour errors 0..1
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 cell = floor(g);
  float2 f = g - cell;
  // Errors last until the end of a slice, so damage lies in runs along the rows, and runs lie in clusters.
  float len = 2.0 + floor(7.0 * hash(float2(cell.y, u2.x + 1.0)));
  float start = floor((cell.x + 40.0 * hash(float2(cell.y + 5.0, u2.x))) / len);
  float2 key = float2(start, cell.y + 3.0 * u2.x);
  float zone = noise(float2(cell.x * 0.10, cell.y * 0.33) + u2.x * 1.37);
  float bad = step(0.95 - 0.70 * u1.w, 0.55 * zone + 0.45 * hash(key));
  float kind = hash(key + 19.0);
  float2 q = p;
  // A few whole rows lose their place.
  float loose = step(0.97 - 0.22 * u1.w, hash(float2(floor(cell.y / 2.0), u2.x + 61.0)));
  q.x += loose * u1.z * (hash(float2(floor(cell.y / 2.0), u2.x + 67.0)) - 0.5) * 5.0;
  if (bad > 0.5) {
    if (kind < 0.42) {
      q += u1.z * float2(floor(hash(key + 3.0) * 9.0 - 4.0), floor(hash(key + 7.0) * 5.0 - 2.0));
    } else if (kind < 0.68) {
      // The last good column is repeated.
      q.x = u1.x + (floor(cell.x / 5.0) * 5.0 + 0.5) * u1.z;
    } else {
      q = u1.xy + (cell + (floor(f * 4.0) + 0.5) / 4.0) * u1.z;
    }
  }
  float split = u2.y * (0.3 + 0.9 * bad * hash(key + 29.0)) * (hash(float2(cell.y, u2.x + 77.0)) < 0.5 ? -1.0 : 1.0);
  float4 l = float4(image.eval(edge(q - float2(split, 0.0), u0)));
  float4 m = float4(image.eval(edge(q, u0)));
  float4 r = float4(image.eval(edge(q + float2(split, 0.0), u0)));
  float a = max(m.a, max(l.a, r.a));
  float3 x = float3(l.r, m.g, r.b);
  // Lost colour blocks: green or magenta, or ripples of one frequency.
  float wrong = bad * u2.z * step(0.55, hash(key + 41.0));
  float3 k = rtYiq(x);
  k.yz = mix(k.yz, a * (hash(key + 43.0) < 0.5 ? float2(0.28, 0.32) : float2(-0.20, -0.36)), wrong * 0.85);
  float freq = floor(1.0 + 4.0 * hash(key + 53.0));
  k.x += a * bad * u2.z * step(0.74, hash(key + 59.0)) * 0.22 * cos(3.1415927 * freq * (floor(f.x * 8.0) + 0.5) / 4.0);
  float3 rgb = clamp(rtRgb(k), 0.0, 1.0);
  return half4(half3(min(rgb, a)), half(a)) * half(cover(p, u0));
}`, 3, 1, EDGE, HASH, NOISE, YIQ),

  /** Each colour jumps its own way, with a small zoom. */
  rgbShake: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, zoom, trail
uniform float4 u2; // red.xy, green.xy
uniform float4 u3; // blue.xy
half4 main(float2 p) {
  float2 q = u1.xy + (p - u1.xy) * u1.z;
  float4 r = float4(image.eval(edge(q + u2.xy, u0)));
  float4 g = float4(image.eval(edge(q + u2.zw, u0)));
  float4 b = float4(image.eval(edge(q + u3.xy, u0)));
  // Half-way copies turn the hard second outline into a streak.
  float4 r2 = float4(image.eval(edge(q + 0.55 * u2.xy, u0)));
  float4 b2 = float4(image.eval(edge(q + 0.55 * u3.xy, u0)));
  r = mix(r, r2, u1.w);
  b = mix(b, b2, u1.w);
  return half4(half4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)))) * half(cover(p, u0));
}`, 5, 1, EDGE),

  /** Blocks keep moving while the picture they belong to is long gone. */
  dataMosh: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, block px, distance px
uniform float4 u2; // direction.xy, seed, share of blocks that stand still
uniform float4 u3; // colour lag, drift.xy
float2 moshFlow(float2 cell) {
  float2 w = float2(noise(cell * 0.21 + u2.z), noise(cell * 0.21 + u2.z + 57.0)) - 0.5;
  float hold = step(u2.w, 0.55 * noise(cell * 0.34 + u2.z + 90.0) + 0.45 * hash(cell + u2.z));
  return (u2.xy * (1.0 + 1.6 * w.x) + 1.9 * w) * hold;
}
half4 main(float2 p) {
  float2 q = p;
  for (int i = 0; i < 4; i++) {
    q -= 0.25 * u1.w * moshFlow(floor((q - u1.xy + 0.25 * float(i) * u3.yz) / u1.z));
  }
  float2 d = (p - q) * u3.x;
  float4 c = float4(image.eval(edge(q, u0)));
  float4 late = 0.5 * (float4(image.eval(edge(q + 0.5 * d, u0))) + float4(image.eval(edge(q + d, u0))));
  float a = max(c.a, late.a * min(1.0, u3.x));
  float3 k = float3(rtYiq(c.rgb).x, mix(rtYiq(c.rgb).yz, rtYiq(late.rgb).yz * 1.25, min(1.0, 2.0 * u3.x)));
  float3 rgb = clamp(rtRgb(k), 0.0, 1.0);
  a = max(a, 0.0);
  return half4(half3(min(rgb, a)), half(a)) * half(cover(p, u0));
}`, 3, 1, EDGE, HASH, NOISE, YIQ),

  /** Really sorts: 14 samples of a stretch are ranked by brightness and laid out again from bright to dark. */
  pixelSort: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, direction.xy
uniform float4 u2; // 1 / strip width, length px, threshold, amount
uniform float4 u3; // seed, flow
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float strip = floor(dot(d, float2(-u1.w, u1.z)) * u2.x);
  float along = dot(d, u1.zw);
  // Where the stretches begin wanders from strip to strip, like the hem of a curtain.
  float group = floor(strip / 3.0 + hash(float2(strip, u3.x)));
  float size = u2.y * (0.75 + 0.5 * rtRow(strip * 0.021, u3.x + 5.0));
  float at = along / size + 0.9 * rtRow(strip * 0.047, u3.x + 13.0) + 0.55 * rtRow(strip * 0.31, u3.x + 17.0)
    + 0.22 * hash(float2(strip, u3.x + 19.0)) - u3.y;
  float cell = floor(at);
  float f = at - cell;
  float4 own = float4(image.eval(edge(p, u0)));
  float on = step(hash(float2(group + 71.0, cell + u3.x)), u2.w);
  float key = dot(own.rgb, float3(0.3, 0.59, 0.11));
  half4 done = half4(own) * half(cover(p, u0));
  if (!(on < 0.5 || key < u2.z)) {
    float2 side = float2(-u1.w, u1.z);
    float2 line = p + side * ((strip + 0.5) / u2.x - dot(d, side));
    float4 c[14];
    float l[14];
    float count = 0.0;
    float before = 0.0;
    for (int i = 0; i < 14; i++) {
      float t = (float(i) + 0.5) / 14.0;
      c[i] = float4(image.eval(edge(line + u1.zw * (t - f) * size, u0)));
      l[i] = dot(c[i].rgb, float3(0.3, 0.59, 0.11)) - 0.0001 * float(i);
      float in_ = step(u2.z, l[i]);
      count += in_;
      before += in_ * clamp(f * 14.0 - float(i), 0.0, 1.0);
      if (in_ < 0.5) { l[i] = -9.0; }
    }
    done = half4(own) * half(cover(p, u0));
    if (!(count < 1.5)) {
      float want = before / count * (count - 1.0);
      float4 s = float4(0.0);
      float sum = 0.0;
      for (int i = 0; i < 14; i++) {
        if (l[i] > -5.0) {
          float rank = 0.0;
          for (int j = 0; j < 14; j++) { rank += step(l[i] + 0.00001, l[j]); }
          float w = max(0.0, 1.0 - 0.6 * abs(rank - want));
          s += c[i] * w;
          sum += w;
        }
      }
      done = half4(s / max(sum, 0.001)) * half(cover(p, u0));
    }
  }
  return done;
}`, 15, 1, EDGE, HASH, ROW),

  oneBitDither: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, dot px, smoothness of tiny dots
uniform float4 u2; // dark rgb, brightness
uniform float4 u3; // light rgb, contrast
${CELL}
half4 main(float2 p) {
  float2 cell = floor((p - u1.xy) / u1.z);
  float4 c = rtCell(u1.xy + (cell + 0.5) * u1.z, u1.z);
  float a = max(c.a, 1e-4);
  float y = dot(c.rgb / a, float3(0.3, 0.59, 0.11));
  y = clamp((y - 0.5) * u3.w + 0.5 + u2.w, 0.0, 1.0);
  float m = mix(step(rtBayer(cell), y), y, u1.w);
  return half4(half3(mix(u2.rgb, u3.rgb, m)), 1.0) * half(mix(step(0.5, c.a), c.a, u1.w) * cover(p, u0));
}`, 4, 1, EDGE, BAYER),

  /** Four shades on a small reflective screen. */
  pocketConsole: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, pixel px, smoothness of tiny pixels
uniform float4 u2; // dark rgb, contrast
uniform float4 u3; // light rgb, dither
uniform float4 u4; // grid
${CELL}
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 cell = floor(g);
  float4 c = rtCell(u1.xy + (cell + 0.5) * u1.z, u1.z);
  float a = max(c.a, 1e-4);
  float y = dot(c.rgb / a, float3(0.3, 0.59, 0.11));
  y = clamp((y - 0.5) * u2.w + 0.5, 0.0, 1.0) * 3.0;
  float level = clamp(floor(y + mix(0.5, rtBayer2(cell) * 0.8 + 0.1 + 0.05 * rtBayer2(0.5 * cell), u3.w)), 0.0, 3.0);
  level = mix(level, y, u1.w) / 3.0;
  // The middle shades lean away from grey, as dyed crystals do.
  float3 x = mix(u2.rgb, u3.rgb, level);
  x += (u3.rgb - u2.rgb).brg * 0.10 * (1.0 - abs(2.0 * level - 1.0)) * float3(-1.0, 1.0, -0.4);
  float2 f = (0.5 - abs(g - cell - 0.5)) * u1.z;
  float gap = 1.0 - clamp(min(f.x, f.y) - 0.055 * u1.z + 0.5, 0.0, 1.0);
  x = mix(x, mix(x, u3.rgb, 0.55), gap * u4.x * (1.0 - u1.w) * (1.0 - 0.5 * level));
  return half4(half3(clamp(x, 0.0, 1.0)), 1.0) * half(mix(step(0.5, c.a), c.a, u1.w) * cover(p, u0));
}`, 4, 1, EDGE, BAYER),

  /** Big pixels in a small set of colours: a few steps of hue, purity and brightness. */
  eightBit: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, pixel px, smoothness of tiny pixels
uniform float4 u2; // steps, dither, colour boost
${CELL}
half4 main(float2 p) {
  float2 cell = floor((p - u1.xy) / u1.z);
  float4 c = rtCell(u1.xy + (cell + 0.5) * u1.z, u1.z);
  float a = max(c.a, 1e-4);
  float3 x = clamp(c.rgb / a, 0.0, 1.0);
  float y = dot(x, float3(0.3, 0.59, 0.11));
  x = clamp(mix(float3(y), x, u2.z), 0.0, 1.0);
  x = mix(x, x * x * (3.0 - 2.0 * x), 0.5);
  float n = (rtBayer(cell) - 0.5) * u2.y;
  float3 k = toHsv(x);
  float steps = u2.x;
  k.z = floor(k.z * steps + 0.5 + n) / steps;
  k.y = min(1.0, floor(k.y * 3.0 + 0.5 + 0.7 * n) / 3.0);
  k.x = floor(k.x * 12.0 + 0.5) / 12.0;
  float3 made = mix(toRgb(clamp(k, 0.0, 1.0)), x, u1.w);
  return half4(half3(made), 1.0) * half(mix(step(0.5, c.a), c.a, u1.w) * cover(p, u0));
}`, 4, 1, EDGE, BAYER, HSV),

  /** Round lamps on a black board, each made of the colour behind it. */
  ledWall: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, lamp px, smoothness of tiny lamps
uniform float4 u2; // lamp radius, brightness, glow, refresh position
uniform float4 u3; // three colours per lamp, refresh strength, 1 / height
${CELL}
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 cell = floor(g);
  float2 f = g - cell - 0.5;
  float4 c = rtCell(u1.xy + (cell + 0.5) * u1.z, u1.z);
  float a = max(c.a, 1e-4);
  float3 x = c.rgb / a;
  float top = max(x.r, max(x.g, x.b));
  // Deeper colours than the picture has: lamps are pure.
  x = clamp(mix(float3(top), x, 1.25), 0.0, 1.0);
  float3 light = x * x * u2.y;
  float3 around = rtCell(p, 1.8 * u1.z).rgb;
  around *= around * u2.y;
  float d = length(f);
  float px = 1.0 / u1.z;
  float lamp = clamp((u2.x - d) / px + 0.5, 0.0, 1.0);
  float3 three = float3(length(f - u2.x * float2(-0.48, 0.28)), length(f - u2.x * float2(0.0, -0.55)), length(f - u2.x * float2(0.48, 0.28)));
  three = clamp((0.46 * u2.x - three) / px + 0.5, 0.0, 1.0) * 4.6;
  float3 on = mix(lamp * (0.75 + 0.6 * smoothstep(u2.x, 0.0, d)) * float3(1.0), three, u3.x);
  float3 spill = u2.z * (0.16 * around + 0.5 * light * exp(-d * d * 13.0));
  float3 made = light * on + spill + 0.012;
  float near = fract((p.y - u1.y) * u3.z - u2.w);
  made *= 1.0 - u3.y * smoothstep(0.75, 1.0, near);
  made = mix(made, light * 0.8, u1.w);
  made = sqrt(clamp(made / (1.0 + 0.35 * max(made - 0.6, 0.0)), 0.0, 1.0));
  return half4(half3(made), 1.0) * half(mix(step(0.35, c.a), c.a, u1.w) * cover(p, u0));
}`, 8, 1, EDGE),

  /** Four inks, each a screen of dots at its own angle, printed on top of each other. */
  cmykPrint: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / dot px, ink
uniform float4 u2; // misprint px, colour, turn.xy
uniform float4 u3; // paper rgb, smoothness of tiny dots
float printDot(float2 g, float tone) {
  float2 w = 6.2831853 * g;
  float spot = 0.5 + 0.25 * (cos(w.x) + cos(w.y));
  float slope = max(1.5707963 * length(sin(w)) * u1.z, 0.35 * u1.z);
  // The spot function is steep in the middle: bend the tone so that a grey stays as dark as it was.
  float cut = 1.0 - clamp(tone, 0.0, 1.0);
  return mix(clamp((spot - cut) / slope + 0.5, 0.0, 1.0), clamp(tone, 0.0, 1.0), u3.w) * smoothstep(0.02, 0.07, tone);
}
float3 printTone(float2 g, float2 cs, float2 shift) {
  float2 at = turn(floor(g + 0.5) / u1.z, float2(cs.x, -cs.y)) + u1.xy + shift;
  float4 c = float4(image.eval(edge(at, u0)));
  return 1.0 - clamp(c.rgb + 1.0 - c.a, 0.0, 1.0);
}
// Black ink takes over where the three others would make mud.
float printBlack(float3 t) { return 0.92 * smoothstep(0.34, 1.0, min(t.r, min(t.g, t.b))); }
// And the grey that three inks have in common mostly stays paper: purer, brighter colours.
float printPure(float ink, float3 t) {
  float grey = min(t.r, min(t.g, t.b));
  return (ink - 0.72 * grey * (1.0 - 0.75 * grey * grey)) * (1.0 + 0.35 * ink);
}
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float2 c1 = turn(float2(0.9659, 0.2588), u2.zw);
  float2 c2 = turn(float2(0.2588, 0.9659), u2.zw);
  float2 c4 = turn(float2(0.7071, 0.7071), u2.zw);
  float2 s1 = u2.x * float2(0.8, 0.3);
  float2 s2 = u2.x * float2(-0.6, 0.55);
  float2 s3 = u2.x * float2(0.1, -0.9);
  float2 g1 = turn(d - s1, c1) * u1.z;
  float2 g2 = turn(d - s2, c2) * u1.z;
  float2 g3 = turn(d - s3, u2.zw) * u1.z;
  float2 g4 = turn(d, c4) * u1.z;
  float3 t1 = printTone(g1, c1, float2(0.0));
  float3 t2 = printTone(g2, c2, float2(0.0));
  float3 t3 = printTone(g3, u2.zw, float2(0.0));
  float3 t4 = printTone(g4, c4, float2(0.0));
  float cy = printDot(g1, printPure(t1.r, t1) * u1.w);
  float ma = printDot(g2, printPure(t2.g, t2) * u1.w);
  float ye = printDot(g3, printPure(t3.b, t3) * u1.w);
  float bk = printDot(g4, printBlack(t4) * u1.w);
  float mono = printDot(g4, dot(t4, float3(0.3, 0.59, 0.11)) * u1.w);
  float3 x = mix(float3(1.0), float3(0.02, 0.62, 0.88), cy);
  x *= mix(float3(1.0), float3(0.91, 0.12, 0.52), ma);
  x *= mix(float3(1.0), float3(1.0, 0.89, 0.10), ye);
  x *= mix(float3(1.0), float3(0.10, 0.09, 0.11), bk);
  x = mix(mix(float3(1.0), float3(0.10, 0.09, 0.11), mono), x, u2.y) * u3.rgb;
  float a = float(image.eval(edge(p, u0)).a);
  return half4(half3(x), 1.0) * half(a * cover(p, u0));
}`, 5, 1, EDGE, TURN),

  /** A picture made of characters on a one-colour screen. 5 x 7 marks, packed as 20 + 15 bits. */
  terminalScreen: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / width and 1 / height of a character
uniform float4 u2; // colour, contrast
uniform float4 u3; // seed, glow, lines, smoothness of tiny characters
uniform float4 u4; // rolling light, brightness
float2 termMark(float i) {
  if (i < 0.5) { return float2(0.0, 0.0); }
  if (i < 1.5) { return float2(0.0, 6336.0); }
  if (i < 2.5) { return float2(491520.0, 0.0); }
  if (i < 3.5) { return float2(6336.0, 198.0); }
  if (i < 4.5) { return float2(139792.0, 1058.0); }
  if (i < 5.5) { return float2(1020032.0, 132.0); }
  if (i < 6.5) { return float2(139807.0, 2114.0); }
  if (i < 7.5) { return float2(136388.0, 31876.0); }
  if (i < 8.5) { return float2(475663.0, 15888.0); }
  if (i < 9.5) { return float2(476718.0, 14897.0); }
  if (i < 10.5) { return float2(1033774.0, 17969.0); }
  if (i < 11.5) { return float2(714286.0, 14899.0); }
  if (i < 12.5) { return float2(509487.0, 15921.0); }
  if (i < 13.5) { return float2(359754.0, 10591.0); }
  return float2(1044479.0, 32763.0);
}
half4 main(float2 p) {
  float2 g = (p - u1.xy) * u1.zw;
  float2 cell = floor(g);
  float2 f = g - cell;
  float2 at = u1.xy + (cell + 0.5) / u1.zw;
  float2 h = 0.25 / u1.zw;
  float4 c = 0.25 * (float4(image.eval(edge(at - h, u0))) + float4(image.eval(edge(at + h, u0)))
    + float4(image.eval(edge(at + float2(h.x, -h.y), u0))) + float4(image.eval(edge(at + float2(-h.x, h.y), u0))));
  float a = max(c.a, 1e-4);
  float y = dot(c.rgb / a, float3(0.3, 0.59, 0.11));
  y = clamp((y - 0.45) * u2.w + 0.45, 0.0, 1.0);
  float2 key = cell + float2(u3.x, 0.0);
  float mark = clamp(floor(y * 13.6 + (hash(key) - 0.5) * 1.6 + 0.4), 0.0, 14.0);
  float2 bits = termMark(mark);
  // The mark fills 5 of 6 columns and 7 of 9 lines.
  float2 q = f * float2(6.0, 9.0) - float2(0.5, 1.0);
  float2 i = floor(q);
  float n = i.y < 3.5 ? bits.x : bits.y;
  float bit = i.x + 5.0 * (i.y < 3.5 ? i.y : i.y - 4.0);
  float inside = step(0.0, i.x) * step(i.x, 4.0) * step(0.0, i.y) * step(i.y, 6.0);
  // A quarter on top, so that a division that lands just below a whole number can't lose the bit.
  float on = inside * mod(floor((n + 0.25) / floor(exp2(clamp(bit, 0.0, 19.0)) + 0.5)), 2.0);
  // Each dot is a soft spot of light, wide enough to join its neighbours sideways.
  float2 o = q - i - 0.5;
  on *= 1.0 - 0.55 * smoothstep(0.25, 0.75, abs(o.y)) - 0.2 * smoothstep(0.3, 0.75, abs(o.x));
  float level = 0.35 + 0.75 * y;
  float light = mix(on * level, 0.02 * y + 0.44 * y * y, u3.w) * u4.y + u3.y * (0.05 + 0.30 * y * y);
  light *= 1.0 - u3.z * (0.5 - 0.5 * cos(6.2831853 * f.y * 4.5)) * (1.0 - u3.w);
  light *= 1.0 + 0.10 * sin((p.y - u1.y) * u1.w * 0.12 - u4.x);
  float3 x = u2.rgb * light + (1.0 - u2.rgb) * 0.45 * max(light - 0.75, 0.0);
  x += u2.rgb * 0.03;
  return half4(half3(clamp(x, 0.0, 1.0)), 1.0) * half(mix(step(0.4, c.a), c.a, u3.w) * cover(p, u0));
}`, 4, 1, EDGE, HASH),

  /** Viewfinder marks: corners, a centre cross, a lamp, a battery and a level meter. */
  camcorder: ownPixel(`
uniform float4 u0; // centre.xy, half size of the frame.xy
uniform float4 u1; // line width, corner length, unit px, opacity
uniform float4 u2; // colour, lamp on 0..1
uniform float4 u3; // lamp colour, sound level 0..1
half4 main(float2 p) {
  half4 c = image.eval(p);
  float2 d = p - u0.xy;
  float2 e = abs(d);
  float w = u1.x;
  float unit = u1.z;
  // Corners: the outline of the frame, kept near its corners.
  float2 near = u0.zw - e;
  float m = max(rtLine(abs(near.x), w) * step(-0.5 * w, near.y) * clamp(u1.y - near.y + 0.5, 0.0, 1.0),
                rtLine(abs(near.y), w) * step(-0.5 * w, near.x) * clamp(u1.y - near.x + 0.5, 0.0, 1.0));
  // Centre cross with an open middle.
  float reach = 26.0 * unit;
  m = max(m, rtLine(e.y, w * 0.8) * clamp(reach - e.x + 0.5, 0.0, 1.0) * clamp(e.x - 7.0 * unit + 0.5, 0.0, 1.0));
  m = max(m, rtLine(e.x, w * 0.8) * clamp(reach - e.y + 0.5, 0.0, 1.0) * clamp(e.y - 7.0 * unit + 0.5, 0.0, 1.0));
  // Battery, top right: a case, a pole and three bars.
  float2 b = d - float2(u0.z - 62.0 * unit, -u0.w + 44.0 * unit);
  float2 k = abs(b) - float2(30.0, 14.0) * unit;
  m = max(m, rtLine(abs(max(k.x, k.y)), w * 0.8));
  k = abs(b - float2(34.5 * unit, 0.0)) - float2(3.0, 6.0) * unit;
  m = max(m, clamp(0.5 - max(k.x, k.y), 0.0, 1.0));
  float bar = (b.x + 24.0 * unit) / (16.0 * unit);
  float n = clamp(floor(bar), 0.0, 2.0);
  k = abs(b - float2((n * 16.0 - 16.0) * unit, 0.0)) - float2(5.6, 8.0) * unit;
  m = max(m, clamp(0.5 - max(k.x, k.y), 0.0, 1.0));
  // Sound level, bottom left: twelve ticks.
  float2 t = d - float2(-u0.z + 30.0 * unit, u0.w - 36.0 * unit);
  float i = clamp(floor(t.x / (11.0 * unit)), 0.0, 11.0);
  k = abs(t - float2((i * 11.0 + 5.5) * unit, 0.0)) - float2(3.0, 9.0) * unit;
  m = max(m, clamp(0.5 - max(k.x, k.y), 0.0, 1.0) * (i < u3.w * 12.0 ? 1.0 : 0.28));

  float2 l = d - float2(-u0.z + 46.0 * unit, -u0.w + 44.0 * unit);
  float lamp = clamp(15.0 * unit - length(l) + 0.5, 0.0, 1.0) * u2.w * u1.w;
  float halo = exp(-dot(l, l) / (900.0 * unit * unit)) * 0.35 * u2.w * u1.w;
  m *= u1.w;
  float4 x = float4(c);
  x = x * (1.0 - m) + float4(u2.rgb, 1.0) * m;
  x.rgb = min(x.rgb + u3.rgb * halo * x.a, float3(max(x.a, 0.0)));
  x = x * (1.0 - lamp) + float4(u3.rgb, 1.0) * lamp;
  return half4(x);
}`, LINE),

  photocopy: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // reach px, detail, contrast, dirt
uniform float4 u3; // ink rgb, darkness
uniform float4 u4; // paper rgb, seed
uniform float4 u5; // offset.xy, unit px
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float2 uv = s / u1.zw;
  float2 q = p + u5.xy;
  float4 c = float4(image.eval(edge(q, u0)));
  float3 w = float3(0.3, 0.59, 0.11);
  float y = dot(c.rgb, w) + 1.0 - c.a;
  float mean = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = float(i) * 0.7853982 + 0.3;
    float4 k = float4(image.eval(edge(q + (i < 4 ? 1.0 : 0.5) * u2.x * float2(cos(t * 2.0), sin(t * 2.0)), u0)));
    mean += 0.125 * (dot(k.rgb, w) + 1.0 - k.a);
  }
  float2 g = s / u5.z;
  float fine = noise(g * 0.55 + u4.w);
  float patches = fbm(g * 0.012 + u4.w * 0.7);
  // Copiers react to edges; large dark areas come out patchy.
  float x = y + u2.y * 1.6 * (y - mean) + u3.w + (fine - 0.5) * 0.42 * u2.w + (patches - 0.5) * 0.22 * u2.w;
  float ink = 1.0 - smoothstep(0.5 - u2.z, 0.5 + u2.z, x);
  float inner = 1.0 - smoothstep(0.02, 0.16, abs(y - mean) + mean * 0.5);
  ink *= 1.0 - u2.w * inner * smoothstep(0.42, 0.75, 0.5 * patches + 0.5 * fine) * 0.75;
  // Toner specks, a dirty roller, the shadow of the lid.
  float2 cell = floor(g / 22.0);
  float2 f = g / 22.0 - cell - 0.25 - 0.5 * float2(hash(cell + u4.w), hash(cell + u4.w + 19.0));
  float r = 0.012 + 0.05 * hash(cell + u4.w + 37.0);
  ink = max(ink, u2.w * step(hash(cell + u4.w + 71.0), 0.22) * clamp((r - length(f)) * 22.0 * u5.z + 0.5, 0.0, 1.0));
  float roller = smoothstep(0.80, 0.97, rtRow(uv.x * 70.0, 5.0)) * (0.35 + 0.65 * rtRow(uv.y * 14.0, floor(uv.x * 70.0)));
  ink = max(ink, u2.w * roller * (0.10 + 0.35 * fine));
  float rim = min(min(uv.x, 1.0 - uv.x) * u1.z, min(uv.y, 1.0 - uv.y) * u1.w) / u5.z;
  float lid = 1.0 - smoothstep(0.0, 26.0, rim + 22.0 * (noise(g * 0.02 + 3.0) - 0.2));
  ink = max(ink, u2.w * lid * (0.55 + 0.45 * fine));
  float3 paper = u4.rgb * (1.0 - 0.05 * u2.w * noise(g * 0.4 + 9.0) - 0.06 * u2.w * patches);
  float3 made = mix(paper, u3.rgb, clamp(ink, 0.0, 1.0));
  return half4(half3(made), 1.0) * half(c.a * cover(p, u0));
}`, 9, 1, EDGE, HASH, NOISE, ROW),

  /** Light without a body: see-through between its lines, trembling, sometimes cut in slices. */
  hologram: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, size.xy
uniform float4 u2; // colour, how much of it
uniform float4 u3; // 1 / line px, visibility of the lines, scroll, see-through
uniform float4 u4; // slip px, seed, flicker (brightness), sweep position
uniform float4 u5; // split px, slice px, edge px
half4 main(float2 p) {
  float2 s = p - u1.xy;
  float slice = floor(s.y / u5.y);
  float hit = step(0.80, hash(float2(slice, u4.y)));
  float dx = u4.x * hit * (hash(float2(slice, u4.y + 9.0)) * 2.0 - 1.0);
  float2 q = p + float2(dx, 0.0);
  float split = u5.x * (1.0 + 2.0 * hit * step(0.01, abs(u4.x)));
  float4 m = float4(image.eval(edge(q, u0)));
  float4 l = float4(image.eval(edge(q - float2(split, 0.0), u0)));
  float4 r = float4(image.eval(edge(q + float2(split, 0.0), u0)));
  float4 up = float4(image.eval(edge(q - float2(0.0, u5.z), u0)));
  float a = max(m.a, max(l.a, r.a) * 0.75);
  float3 w = float3(0.3, 0.59, 0.11);
  float y = dot(m.rgb, w);
  // Outlines burn brighter, as if seen through a shell of light.
  float edges = abs(dot(l.rgb - r.rgb, w)) + abs(y - dot(up.rgb, w)) + abs(l.a - r.a) + abs(m.a - up.a);
  float3 tint = u2.rgb;
  float3 own = float3(l.r, m.g, r.b);
  float3 shell = tint * (0.10 * m.a + 0.25 * y + 0.85 * y * y) + (1.0 - tint) * 0.6 * y * y * y;
  float yl = dot(l.rgb, w);
  float yr = dot(r.rgb, w);
  shell.r = mix(shell.r, tint.r * (0.10 * l.a + 0.25 * yl + 0.85 * yl * yl), 0.6);
  shell.b = mix(shell.b, tint.b * (0.10 * r.a + 0.25 * yr + 0.85 * yr * yr), 0.6);
  float3 x = mix(own, shell, u2.w);
  x += tint * min(edges, 1.0) * 0.75 * u2.w;
  float line = 0.5 + 0.5 * cos(6.2831853 * (s.y * u3.x - u3.z));
  float sweep = fract(s.y / u1.w - u4.w);
  float beam = exp(-(1.0 - sweep) * 26.0) + 0.25 * smoothstep(0.55, 1.0, sweep);
  float on = u4.z * (1.0 - u3.y * line);
  x = x * (on + 0.45 * beam * u2.w) + tint * 0.16 * beam * a * u2.w;
  // Dark parts are where there is no light: those are see-through.
  float solid = clamp(0.25 + 1.1 * max(x.r, max(x.g, x.b)), 0.0, 1.0);
  float alpha = a * mix(1.0, solid * (1.0 - 0.75 * u3.y * line), u3.w);
  x = clamp(x, 0.0, 1.0);
  alpha = max(alpha, rtPeak(x) * a);
  return half4(half3(min(x, float3(alpha))), half(alpha)) * half(cover(p, u0));
}`, 4, 1, EDGE, HASH, YIQ),

  /** The picture as a landscape of glowing lines: the brighter, the higher. Nearer lines hide what is behind. */
  raisedLines: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, distance between lines, height
uniform float4 u2; // colour, own colours 0..1
uniform float4 u3; // line width, background, scroll, smoothing px
half4 main(float2 p) {
  float base = floor((p.y - u1.y) / u1.z - u3.z);
  float4 made = float4(0.0);
  for (int i = -1; i < 11; i++) {
    float y = (base + float(i) + u3.z) * u1.z + u1.y;
    float4 a = float4(image.eval(edge(float2(p.x - u3.w, y), u0)));
    float4 b = float4(image.eval(edge(float2(p.x + u3.w, y), u0)));
    float la = dot(a.rgb, float3(0.3, 0.59, 0.11));
    float lb = dot(b.rgb, float3(0.3, 0.59, 0.11));
    float4 c = 0.5 * (a + b);
    float slope = (lb - la) * u1.w / (2.0 * u3.w);
    float top = y - 0.5 * (la + lb) * u1.w;
    float d = p.y - top;
    // Below its line the sheet hides what lies behind, down to the foot of the next line.
    float under = clamp(d + 0.5, 0.0, 1.0) * clamp(y + u1.z - p.y + 0.5, 0.0, 1.0) * c.a;
    made = mix(made, float4(0.012, 0.012, 0.02, 1.0) * u3.y, under);
    float m = rtLine(abs(d) / sqrt(1.0 + slope * slope), u3.x) * smoothstep(0.02, 0.5, c.a);
    float l = 0.5 * (la + lb);
    float3 x = mix(u2.rgb * (0.35 + 0.8 * l) * c.a, c.rgb * 1.15 + 0.08 * c.a, u2.w);
    made = mix(made, float4(min(x, 1.0), 1.0), m);
  }
  float a = float(image.eval(edge(p, u0)).a);
  made += float4(0.012, 0.012, 0.02, 1.0) * u3.y * a * (1.0 - made.a);
  return half4(made) * half(cover(p, u0));
}`, 25, 1, EDGE, LINE),
} satisfies Record<string, ShaderSource>;
