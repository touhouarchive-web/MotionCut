/**
 * Drawing, painting and craft looks.
 *
 * Textures are procedural and tied to the picture: they are read in layer px (`q`) around the middle of the content.
 * Lines don't come from thresholds but from distances, so they have a width in px and clean edges at any size:
 * `artGrad` maps the edges of a softened picture, `artTrace` finds how far a pixel is from the ridge of that map.
 */
import { COLOR, EDGE, HASH, NOISE, program, type ShaderSource } from '../program';

const ART = `
// How much of a pixel a line of width w covers, d px from its middle.
float artBand(float d, float w) { return clamp(min(d + 0.5, 0.5 * w) - max(d - 0.5, -0.5 * w), 0.0, 1.0); }
// Ink over ink. Where strokes are thinner than a pixel, two of them cover more than the larger one alone.
float artOnto(float a, float b) { return 1.0 - (1.0 - a) * (1.0 - b); }
float3 artPure(float4 c) { return clamp(c.rgb / max(c.a, 1e-3), 0.0, 1.0); }
float2 artHash2(float2 p) { return float2(hash(p), hash(p.yx + 71.0)); }
float2 artWobble(float2 q, float2 seed) {
  return float2(noise(q * 0.045 + seed), noise(q * 0.045 + seed.yx + 31.7)) - 0.5;
}
// Paper, about -0.6..0.6. fine is 0 when its smallest grains would be smaller than a pixel.
float artGrain(float2 q, float fine) {
  float2 a = float2(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y);
  float2 b = float2(0.47 * q.x + 0.883 * q.y, 0.47 * q.y - 0.883 * q.x);
  return (noise(a * 0.45) - 0.5) * fine + (noise(b * 0.14 + 40.0) - 0.5) * 0.55 + (noise(a * 0.031 + 80.0) + noise(b * 0.013) - 1.0) * 0.25;
}
// Rounds to the nearest of n steps, with a soft change from one to the next.
float artSteps(float l, float n, float soft) {
  float x = l * n;
  float i = floor(x);
  return (i + smoothstep(0.5 - soft, 0.5 + soft, x - i)) / n;
}
// A small box of colours: n tones, and tints that stay true.
float3 artFew(float3 c, float n) {
  float y = luma(c);
  float3 d = c - y;
  y = floor(y * (n - 1.0) + 0.5) / (n - 1.0);
  return clamp(y + floor(d * n * 3.0 + 0.5) / (n * 3.0), 0.0, 1.0);
}
// Half the angle of a vector: from the averaged edge direction to the edge's normal.
float2 artHalf(float2 v) {
  v /= max(length(v), 1e-4);
  return float2(sqrt(max(0.5 + 0.5 * v.x, 0.0)), (v.y < 0.0 ? -1.0 : 1.0) * sqrt(max(0.5 - 0.5 * v.x, 0.0)));
}
`;

const ALL = [EDGE, COLOR, HASH, NOISE, ART];

/** `artTrace`: x = px to the middle of the nearest edge, y = its contrast. The map holds bell curves, whose logarithm is a parabola. */
const TRACE = (map: 'aux' | 'mask') => `
float2 artTrace(float2 p, float h, float4 r) {
  float4 g = float4(${map}.eval(edge(p, r)));
  float2 d = g.rg * 2.0 - 1.0;
  float b = 2.0 * log(g.b + 0.02);
  float a = 2.0 * log(float(${map}.eval(edge(p - d * h, r)).b) + 0.02);
  float c = 2.0 * log(float(${map}.eval(edge(p + d * h, r)).b) + 0.02);
  float q = a + c - 2.0 * b;
  float t = 0.5 * (a - c) / min(q, -0.05);
  float sure = smoothstep(0.05, 0.4, -q) * (1.0 - smoothstep(1.3, 1.9, abs(t)));
  return float2(abs(t) * h, exp(b - 0.25 * (a - c) * clamp(t, -2.0, 2.0)) * sure);
}`;

/** Direction and strength of the edges of colour and outline. Its input should be softened. */
const DERIVATIVES = `
  float4 w = float4(0.55, 0.75, 0.5, 0.8);
  // Along both axes and both diagonals: a soft edge has few 8-bit steps, and more samples hide them.
  float2 k = 0.70710678 * u1.xx;
  float2 m0 = float2(k.x, -k.y);
  float4 i = float4(image.eval(edge(p + k, u0))) - float4(image.eval(edge(p - k, u0)));
  float4 j = float4(image.eval(edge(p + m0, u0))) - float4(image.eval(edge(p - m0, u0)));
  float4 x = float4(image.eval(edge(p + float2(u1.x, 0.0), u0))) - float4(image.eval(edge(p - float2(u1.x, 0.0), u0)));
  float4 y = float4(image.eval(edge(p + float2(0.0, u1.x), u0))) - float4(image.eval(edge(p - float2(0.0, u1.x), u0)));
  x = (0.5 * x + 0.35355339 * (i + j)) * w;
  y = (0.5 * y + 0.35355339 * (i - j)) * w;
  float e = dot(x, x);
  float f = 2.0 * dot(x, y);
  float g = dot(y, y);
  float s = sqrt((e - g) * (e - g) + f * f);`;

export const ART_SHADERS = {
  // ---- building blocks

  /** rg = direction across the edge, b = square root of its contrast. */
  artGrad: program(`
uniform float4 u0; // rect
uniform float4 u1; // step, gain
half4 main(float2 p) {${DERIVATIVES}
  float m = sqrt(0.5 * (e + g + s)) * u1.y;
  float2 v = e > g ? float2(e - g + s, f) : float2(f, g - e + s);
  v /= max(length(v), 1e-6);
  return half4(half2(v * 0.5 + 0.5), half(sqrt(clamp(m, 0.0, 1.0))), 1.0);
}`, 8, 1, EDGE),

  /** The same, as a vector of twice the angle, which can be averaged by a blur. */
  artFlow: program(`
uniform float4 u0; // rect
uniform float4 u1; // step, gain
half4 main(float2 p) {${DERIVATIVES}
  // Steps of one or two in 255 have no direction worth following, and would make strokes flicker.
  float m = clamp(sqrt(s) * u1.y - 0.05, 0.0, 1.0);
  float2 v = float2(e - g, f) / max(s, 1e-6) * m;
  return half4(half2(v * 0.5 + 0.5), half(m), 1.0);
}`, 8, 1, EDGE),

  /** Averages neighbours of a similar colour: flat areas, sharp edges. */
  artFlat: program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, how much a difference in colour counts
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float4 sum = c;
  float total = 1.0;
  float2 d = float2(u1.x, 0.0);
  for (int i = 0; i < 16; i++) {
    d = float2(-0.73737 * d.x - 0.67549 * d.y, 0.67549 * d.x - 0.73737 * d.y);
    float4 t = float4(image.eval(edge(p + d * sqrt((float(i) + 0.7) / 16.0), u0)));
    float4 e = t - c;
    float w = exp(-dot(e, e) * u1.y);
    sum += t * w;
    total += w;
  }
  return half4(sum / total) * half(cover(p, u0));
}`, 17, 1, EDGE),

  /** Kuwahara filter with four wedges laid along the edge: takes the calmest one. */
  artPaint: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / scale, radius
uniform float4 u2; // stretch along the edge
half4 main(float2 p) {
  float4 o = float4(aux.eval(edge(p, u0)));
  float2 q = (p - u1.xy) * u1.z;
  float2 v = (o.rg * 2.0 - o.a) / max(o.a, 0.01) + 0.14 * (float2(noise(q * 0.006), noise(q * 0.006 + 50.0)) - 0.5);
  float2 n = artHalf(v);
  float2 t = float2(-n.y, n.x) * u1.w * (1.0 + u2.x);
  n *= u1.w * (1.0 - 0.35 * u2.x);
  float4 c = float4(image.eval(edge(p, u0)));
  float4 sum = float4(0.0);
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    float2 ax = i == 0 ? t : i == 1 ? -t : i == 2 ? n : -n;
    float2 ay = i < 2 ? n : t;
    float4 a = c;
    float4 b = c * c;
    for (int j = 0; j < 4; j++) {
      float2 k = j == 0 ? float2(0.35, 0.0) : j == 1 ? float2(0.72, 0.42) : j == 2 ? float2(0.72, -0.42) : float2(1.05, 0.0);
      float4 s = float4(image.eval(edge(p + ax * k.x + ay * k.y, u0)));
      a += s;
      b += s * s;
    }
    a /= 5.0;
    b = max(b / 5.0 - a * a, 0.0);
    float w = 1.0 / (0.0006 + b.r + b.g + b.b + b.a);
    w *= w * w;
    sum += a * w;
    total += w;
  }
  return half4(sum / total) * half(cover(p, u0));
}`, 18, 2, ...ALL),

  // ---- drawings

  lineArt: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, boil px
uniform float4 u3; // seed.xy, keep colour, fine grain
uniform float4 u4; // ink
uniform float4 u5; // paper
${TRACE('aux')}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 q = (p - u2.xy) * u2.z;
  float2 e = artTrace(p + artWobble(q, u3.xy) * u2.w, u1.x, u0);
  // A pen is pressed harder on strong edges, and never evenly.
  float w = u1.y * (0.5 + 0.5 * smoothstep(u1.w, u1.w * 3.0 + 0.2, e.y)) * (0.75 + 0.5 * noise(q * 0.022 + u3.yx));
  float ink = artBand(e.x, w) * smoothstep(u1.z, u1.w, e.y);
  float3 sheet = min(u5.rgb * (1.0 + 0.07 * artGrain(q, u3.w)), 1.0) * c.a;
  sheet = mix(sheet, c.rgb, u3.z);
  return half4(half3(mix(sheet, u4.rgb, ink)), half(c.a + ink * (1.0 - c.a))) * half(cover(p, u0));
}`, 4, 2, ...ALL),

  pencilSketch: program(`
uniform float4 u0; // rect
uniform float4 u1; // lines, shading, 1 / stroke width, colour
uniform float4 u2; // centre.xy, 1 / scale, boil px
uniform float4 u3; // seed.xy, fine strokes, fine grain
uniform float4 u4; // paper
float artLead(float2 r, float tone) {
  float n = noise(float2(r.x * 0.06, r.y + 0.6 * noise(r * 0.05))) * 0.55 + noise(float2(r.x * 0.17 + 9.0, r.y * 2.1)) * 0.45;
  n = smoothstep(0.22, 0.78, n);
  return clamp(tone * 1.45 - 0.2 + (0.5 - n) * 1.05 * u3.z, 0.0, 1.0) * smoothstep(0.0, 0.3, tone);
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 q = (p - u2.xy) * u2.z;
  float2 s = p + artWobble(q, u3.xy) * u2.w;
  float4 near = float4(image.eval(edge(s, u0)));
  float4 far = float4(aux.eval(edge(s, u0)));
  float l = luma(near.rgb) + 1.0 - near.a;
  float m = luma(far.rgb) + 1.0 - far.a;
  // Darker than its surroundings: what a contour is.
  float line = smoothstep(0.03, 0.42, (1.0 - (l + 0.04) / (m + 0.04)) * u1.x);
  // A pale cut-out would vanish on the paper: its outline gets a line too.
  line = max(line, smoothstep(0.08, 0.4, (1.0 - far.a) * u1.x));
  float tone = (1.0 - mix(l, m, 0.35)) * u1.y;
  float2 g = (q + u3.xy * 7.0) * u1.z;
  float2 a = float2(g.x * 0.766 - g.y * 0.643, g.x * 0.643 + g.y * 0.766);
  float2 b = float2(g.x * 0.94 + g.y * 0.342, g.y * 0.94 - g.x * 0.342);
  float tooth = artGrain(q, u3.w);
  float shade = artLead(a, tone) * 0.55;
  shade = 1.0 - (1.0 - shade) * (1.0 - 0.6 * artLead(b, tone - 0.38));
  float dark = 1.0 - (1.0 - 0.9 * line) * (1.0 - shade);
  dark = clamp(dark * (1.0 + 0.9 * tooth), 0.0, 1.0);
  float3 x = artPure(near);
  float y = luma(x);
  float3 lead = mix(float3(0.13, 0.13, 0.155), clamp(mix(float3(y), x, 1.7) * 0.82, 0.0, 1.0), u1.w);
  float3 sheet = u4.rgb * (1.0 + 0.06 * tooth);
  // Coloured pencils also lie flat on light areas.
  dark = max(dark, u1.w * 0.6 * artLead(a, 0.35 + 0.8 * (max(x.r, max(x.g, x.b)) - min(x.r, min(x.g, x.b)))) * step(0.001, u1.y));
  return half4(half3(clamp(mix(sheet, lead, dark), 0.0, 1.0)) * half(c.a), half(c.a)) * half(cover(p, u0));
}`, 3, 2, ...ALL),

  mangaInk: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, boil px
uniform float4 u3; // seed.xy, black below, hatching below
uniform float4 u4; // hatching normal.xy, spacing px
uniform float4 u5; // ink
${TRACE('mask')}
float artTone(float2 p) {
  float4 c = float4(aux.eval(edge(p, u0)));
  return luma(c.rgb) + 1.0 - c.a;
}
half4 main(float2 p) {
  float a = float(image.eval(edge(p, u0)).a);
  float2 q = (p - u2.xy) * u2.z;
  float2 s = p + artWobble(q, u3.xy) * u2.w;
  float2 e = artTrace(s, u1.x, u0);
  float w = u1.y * (0.45 + 0.75 * smoothstep(u1.w, 0.7, e.y)) * (0.7 + 0.6 * noise(q * 0.03 + u3.yx));
  float line = artBand(e.x, w) * smoothstep(u1.z, u1.w, e.y);
  float l = artTone(s);
  // Black goes on under the line around it: take the tone from just beyond the edge.
  float2 d = (float2(mask.eval(edge(s, u0)).rg) * 2.0 - 1.0) * u1.x * 1.1;
  float2 dark = s - d;
  float m = artTone(dark);
  float o = artTone(s + d);
  if (o < m) { dark = s + d; m = o; }
  float slope = length(float2(artTone(dark + float2(1.0, 0.0)), artTone(dark + float2(0.0, 1.0))) - m);
  float black = u3.z > 0.0 ? clamp((u3.z - m) / max(slope, 0.012) + 0.5, 0.0, 1.0) : 0.0;
  // Strokes swell towards the dark and thin out to a point.
  float along = dot(p - u2.xy, float2(-u4.y, u4.x));
  float across = dot(p - u2.xy, u4.xy) / u4.z;
  float row = floor(across);
  float f = abs(across - row - 0.5) * u4.z;
  float torn = (noise(float2(along * u2.z * 0.02 + 40.0 * hash(float2(row, 4.0)), row)) - 0.5) * 0.16;
  float t = clamp((u3.w - l + torn) / max(u3.w - u3.z, 0.08), 0.0, 1.0);
  float hatch = artBand(f, u4.z * 0.62 * t * sqrt(t)) * step(0.001, u3.w - u3.z);
  float ink = max(black, artOnto(line, hatch));
  return half4(half3(mix(float3(0.985, 0.98, 0.965) * a, u5.rgb, ink)), half(a + ink * (1.0 - a))) * half(cover(p, u0));
}`, 9, 3, ...ALL),

  crosshatch: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, fine grain
uniform float4 u3; // cosine, sine, spacing px, darkness
uniform float4 u4; // ink, keep colour
uniform float4 u5; // paper
${TRACE('mask')}
// Lines across v; they swell with the tone and are drawn by hand.
float artHatch(float2 v, float tone, float id) {
  float2 g = v * u2.z;
  float x = v.y + (noise(float2(g.x * 0.012, g.y * 0.05) + id * 19.0) - 0.5) * u3.z * 0.7;
  float row = floor(x / u3.z);
  float d = abs(x - (row + 0.5) * u3.z);
  float press = 0.75 + 0.5 * noise(float2(g.x * 0.03 + 37.0 * hash(float2(row, id)), row));
  return artBand(d, u3.z * min(tone * press, 0.8));
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float4 s = float4(aux.eval(edge(p, u0)));
  float2 v = p - u2.xy;
  float2 q = v * u2.z;
  float dark = clamp((1.0 - luma(mix(c.rgb, s.rgb, 0.5)) - 1.0 + mix(c.a, s.a, 0.5)) * u3.w, 0.0, 1.2);
  float2 cs = u3.xy;
  float2 a = float2(v.x * cs.x + v.y * cs.y, v.y * cs.x - v.x * cs.y);
  float2 b = float2(a.x * 0.17 + a.y * 0.985, a.y * 0.17 - a.x * 0.985);
  float2 d = float2(a.x * 0.77 + a.y * 0.64, a.y * 0.77 - a.x * 0.64);
  float ink = artHatch(a, clamp((dark - 0.16) * 0.75, 0.0, 0.5), 1.0);
  ink = artOnto(ink, artHatch(b, clamp((dark - 0.40) * 0.85, 0.0, 0.5), 2.0));
  ink = artOnto(ink, artHatch(d, clamp((dark - 0.62) * 1.0, 0.0, 0.6), 3.0));
  float2 e = artTrace(p + artWobble(q, float2(3.0, 8.0)) * u1.y, u1.x, u0);
  ink = artOnto(ink, artBand(e.x, u1.y * (0.6 + 0.6 * noise(q * 0.03))) * smoothstep(u1.z, u1.w, e.y));
  float grain = artGrain(q, u2.w);
  float3 sheet = min(u5.rgb * (1.0 + 0.08 * grain), 1.0);
  float3 pen = mix(u4.rgb, artPure(c) * 0.6, u4.w);
  sheet = mix(sheet, mix(sheet, artPure(s), 0.35), u4.w);
  ink *= 1.0 - 0.25 * clamp(grain + 0.2, 0.0, 1.0);
  return half4(half3(mix(sheet * c.a, pen, ink)), half(c.a + ink * (1.0 - c.a))) * half(cover(p, u0));
}`, 5, 3, ...ALL),

  engraving: program(`
uniform float4 u0; // rect
uniform float4 u1; // lines per px, relief, contrast, brightness
uniform float4 u2; // centre.xy, 1 / scale, fine grain
uniform float4 u3; // cosine, sine
uniform float4 u4; // ink
uniform float4 u5; // paper
float artLight(float4 c) { return luma(c.rgb) + 1.0 - c.a; }
float2 artPhase(float2 p) {
  float2 v = p - u2.xy;
  float l = artLight(float4(aux.eval(edge(p, u0))));
  float2 g = v * u2.z;
  float y = v.y * u3.x - v.x * u3.y;
  float x = v.x * u3.x + v.y * u3.y;
  // The lines bend over light and dark as over a relief.
  float bend = l * u1.y + 0.8 * sin(x * u2.z * 0.006 + 1.0);
  return float2(y * u1.x + bend, (x * 0.819 + y * 0.574) * u1.x * 0.9 + bend * 0.5);
}
float artCut(float phase, float2 slope, float tone) {
  float g = max(length(slope), 1e-4);
  return artBand(abs(fract(phase) - 0.5) / g, tone / g);
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 a = artPhase(p);
  float2 dx = artPhase(p + float2(1.0, 0.0)) - a;
  float2 dy = artPhase(p + float2(0.0, 1.0)) - a;
  float l = mix(artLight(c), artLight(float4(aux.eval(edge(p, u0)))), 0.4);
  float dark = clamp((1.0 - l - 0.5) * u1.z + 0.5 - u1.w, 0.0, 1.0);
  float ink = artCut(a.x, float2(dx.x, dy.x), clamp(0.05 + dark * 0.8, 0.0, 0.86));
  ink = artOnto(ink, artCut(a.y, float2(dx.y, dy.y), clamp((dark - 0.5) * 0.9, 0.0, 0.5)));
  float3 sheet = min(u5.rgb * (1.0 + 0.09 * artGrain((p - u2.xy) * u2.z, u2.w)), 1.0);
  return half4(half3(mix(sheet, u4.rgb, ink) * c.a), half(c.a)) * half(cover(p, u0));
}`, 5, 2, ...ALL),

  chalkboard: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, boil px
uniform float4 u3; // seed.xy, shading, fine grain
uniform float4 u4; // board, colour
uniform float4 u5; // chalk
${TRACE('aux')}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 q = (p - u2.xy) * u2.z;
  float2 s = p + artWobble(q, u3.xy) * u2.w;
  float2 e = artTrace(s, u1.x, u0);
  float2 g = q + u3.xy * 11.0;
  // The board's own grain decides where chalk sticks.
  float tooth = mix(0.5, noise(g * 0.55), u3.w) * 0.6 + noise(g * 0.21 + 9.0) * 0.4;
  float w = u1.y * (0.7 + 0.5 * noise(q * 0.03 + u3.yx));
  float line = artBand(e.x, w) * smoothstep(u1.z, u1.w, e.y);
  float dust = exp(-e.x * e.x / (w * w * 1.6 + 1.0)) * smoothstep(u1.z, u1.w * 1.6, e.y) * 0.16;
  float chalk = line * mix(0.55, 1.0, smoothstep(0.28, 0.5, tooth));
  // Light areas are rubbed in with the side of the stick.
  float3 x = artPure(float4(image.eval(edge(s, u0))));
  float2 r = float2(g.x * 0.82 + g.y * 0.57, g.y * 0.82 - g.x * 0.57);
  float rub = noise(float2(r.x * 0.02, r.y * 0.07)) * 0.6 + noise(float2(r.x * 0.05 + 5.0, r.y * 0.3)) * 0.4;
  float fill = smoothstep(0.35, 1.0, luma(x)) * u3.z;
  chalk = max(chalk, fill * clamp(0.42 + 0.55 * (rub - 0.5) + 1.5 * (tooth - 0.5), 0.0, 1.0));
  chalk = clamp(chalk + dust, 0.0, 1.0);
  float smear = fbm(q * float2(0.004, 0.007) + 3.0) * 0.6 + noise(float2(r.x * 0.006 + 20.0, r.y * 0.03)) * 0.4;
  float3 board = u4.rgb * (0.8 + 0.45 * smear) + 0.05 * smear + 0.02 * (tooth - 0.5);
  float y = luma(x);
  float3 tint = clamp(mix(float3(y), x, 1.5), 0.0, 1.0);
  tint = mix(tint / max(max(tint.r, max(tint.g, tint.b)), 0.05), float3(1.0), 0.28);
  float3 stick = mix(u5.rgb, tint, u4.w);
  float a = c.a + line * (1.0 - c.a);
  return half4(half3(clamp(mix(board * a, stick * a, chalk), 0.0, 1.0)), half(a)) * half(cover(p, u0));
}`, 5, 2, ...ALL),

  blueprint: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, grid strength
uniform float4 u3; // grid px, one px of the layer, shading, fine grain
uniform float4 u4; // paper
uniform float4 u5; // lines
${TRACE('aux')}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 v = p - u2.xy;
  float2 q = v * u2.z;
  float2 e = artTrace(p, u1.x, u0);
  float on = smoothstep(u1.z, u1.w, e.y);
  float w = u1.y * (0.55 + 0.45 * smoothstep(u1.w, 0.6, e.y));
  float line = artBand(e.x, w) * on;
  // The same edge once more, thin and not quite in place, as drawn before the final one.
  float2 o = artTrace(p + (artWobble(q * 0.35, float2(5.0, 9.0)) * 7.0 + float2(1.6, -1.2)) * u3.y, u1.x, u0);
  line = max(line, artBand(o.x, 0.5 * u3.y) * smoothstep(u1.w, u1.w * 2.0, o.y) * 0.7);
  float2 minor = abs(fract(v / u3.x + 0.5) - 0.5) * u3.x;
  float2 major = abs(fract(v / u3.x * 0.2 + 0.5) - 0.5) * u3.x * 5.0;
  float grid = max(artBand(minor.x, u3.y), artBand(minor.y, u3.y)) * 0.2;
  grid = max(grid, max(artBand(major.x, 1.6 * u3.y), artBand(major.y, 1.6 * u3.y)) * 0.42);
  // Dark areas get thin parallel lines.
  float hatch = abs(fract((v.x + v.y) / (u3.x * 0.36)) - 0.5) * u3.x * 0.36 * 0.7071;
  float dark = 1.0 - luma(artPure(c));
  hatch = artBand(hatch, u3.y * 1.1) * smoothstep(0.62, 0.78, dark) * u3.z;
  float mottle = artGrain(q, u3.w) * 0.10 + (fbm(q * 0.0045 + 7.0) - 0.5) * 0.3;
  float3 sheet = u4.rgb * (1.0 + mottle) + 0.02 * mottle;
  float ink = max(line, max(grid * u2.w, hatch * 0.45));
  float a = c.a + line * (1.0 - c.a);
  return half4(half3(clamp(mix(sheet, u5.rgb, ink * (0.93 + 0.25 * artGrain(q * 1.7, u3.w))), 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 7, 2, ...ALL),

  /** Light tubes along the edges, premultiplied, on nothing. */
  artTubes: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, boil px
uniform float4 u3; // seed.xy, phase
uniform float4 u4; // colour 1
uniform float4 u5; // colour 2
${TRACE('aux')}
half4 main(float2 p) {
  float a = float(image.eval(edge(p, u0)).a);
  float2 q = (p - u2.xy) * u2.z;
  float2 e = artTrace(p + artWobble(q, u3.xy) * u2.w, u1.x, u0);
  float on = smoothstep(u1.z, u1.w, e.y);
  float line = artBand(e.x, u1.y) * on;
  float core = artBand(e.x, u1.y * 0.45) * on;
  float s = 0.5 + 0.5 * sin(6.2832 * (dot(q, float2(0.0011, 0.0008)) + u3.z) + 2.0 * noise(q * 0.004));
  float3 x = mix(u4.rgb, u5.rgb, smoothstep(0.2, 0.8, s));
  x = mix(x, float3(1.0), 0.75 * core);
  return half4(half3(x * line), half(line)) * half(cover(p, u0));
}`, 4, 2, ...ALL),

  neonSketch: program(`
uniform float4 u0; // rect
uniform float4 u1; // glow, picture behind
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float4 t = float4(aux.eval(p));
  float3 g = float3(mask.eval(p).rgb);
  float3 dark = (float3(0.022, 0.016, 0.045) + artPure(c) * artPure(c) * u1.y) * c.a;
  g = max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.002, max(g.r, max(g.g, g.b))), 0.0);
  g = 1.0 - exp(-g * u1.x);
  float3 x = dark + g * (1.0 - dark);
  x = x * (1.0 - t.a) + t.rgb;
  float a = c.a + (1.0 - c.a) * max(t.a, max(g.r, max(g.g, g.b)));
  return half4(half3(min(x, a)), half(a)) * half(cover(p, u0));
}`, 1, 3, ...ALL),

  // ---- flat colours

  cartoon: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // steps, saturation
uniform float4 u3; // ink
${TRACE('aux')}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 e = artTrace(p, u1.x, u0);
  float w = u1.y * (0.4 + 0.8 * smoothstep(u1.w, 0.55, e.y));
  float ink = artBand(e.x, w) * smoothstep(u1.z, u1.w, e.y);
  float3 x = artPure(c);
  float l = max(x.r, max(x.g, x.b));
  float3 y = artPure(float4(mask.eval(edge(p, u0))));
  float m = artSteps(pow(mix(l, max(y.r, max(y.g, y.b)), 0.6), 0.85), u2.x, 0.06);
  x *= (0.1 + 0.92 * m) / max(l, 0.02);
  x = mix(float3(luma(x)), x, u2.y);
  x = clamp(x, 0.0, 1.0);
  return half4(half3(mix(x * c.a, u3.rgb, ink)), half(c.a + ink * (1.0 - c.a))) * half(cover(p, u0));
}`, 5, 3, ...ALL),

  celShade: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // shadow below, highlight above, softness, highlight strength
uniform float4 u3; // shadow colour, strength
${TRACE('mask')}
float artTone(float2 p) {
  float3 x = artPure(float4(aux.eval(edge(p, u0))));
  return 0.5 * luma(x) + 0.5 * max(x.r, max(x.g, x.b));
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float3 x = artPure(c);
  float l = artTone(p);
  float slope = length(float2(artTone(p + float2(1.0, 0.0)), artTone(p + float2(0.0, 1.0))) - l);
  float soft = max(slope, 0.006) + u2.z;
  float lit = clamp((l - u2.x) / soft + 0.5, 0.0, 1.0);
  float deep = clamp((l - u2.x * 0.45) / soft + 0.5, 0.0, 1.0);
  float high = clamp((l - u2.y) / soft + 0.5, 0.0, 1.0);
  // Even out the light inside a tone, and leave the colour.
  float y = max(x.r, max(x.g, x.b));
  float flat_ = mix(mix(0.42, 0.62, deep), 0.86, lit);
  float3 base = x / max(y, 0.04) * mix(y, max(flat_, y * lit), 0.55);
  float g = luma(base);
  base = clamp(mix(float3(g), base, 1.35), 0.0, 1.0);
  float3 shade = base * mix(float3(1.0), u3.rgb * 1.25, u3.w) + u3.rgb * 0.05 * u3.w;
  float3 dark = shade * mix(float3(1.0), u3.rgb * 1.3, 0.7 * u3.w);
  float3 r = mix(mix(dark, shade, deep), base, lit);
  r = mix(r, 1.0 - (1.0 - r) * (1.0 - float3(1.0, 0.97, 0.88) * 0.62), high * u2.w);
  float2 e = artTrace(p, u1.x, u0);
  float ink = artBand(e.x, u1.y * (0.5 + 0.6 * smoothstep(u1.w, 0.6, e.y))) * smoothstep(u1.z, u1.w, e.y);
  // Lines are a dark shade of what they surround.
  float3 pen = clamp(base * 0.22 + u3.rgb * 0.08, 0.0, 1.0);
  return half4(half3(mix(clamp(r, 0.0, 1.0) * c.a, pen, ink)), half(c.a + ink * (1.0 - c.a))) * half(cover(p, u0));
}`, 8, 3, ...ALL),

  popArt: program(`
uniform float4 u0; // rect
uniform float4 u1; // map width, line width, contrast from, to
uniform float4 u2; // centre.xy, 1 / scale, fine grain
uniform float4 u3; // misprint.xy, brightness
uniform float4 u4; // dark
uniform float4 u5; // middle
uniform float4 u6; // light
${TRACE('aux')}
float artTone(float2 p) {
  float3 x = artPure(float4(image.eval(edge(p, u0))));
  return 0.6 * luma(x) + 0.4 * max(x.r, max(x.g, x.b)) + u3.z;
}
// Above t, x is 1. The edge is one pixel wide.
float artOver(float l, float t, float slope) { return clamp((l - t) / max(slope, 0.02) + 0.5, 0.0, 1.0); }
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 q = (p - u2.xy) * u2.z;
  float l = artTone(p + u3.xy);
  float slope = length(float2(artTone(p + u3.xy + float2(1.0, 0.0)), artTone(p + u3.xy + float2(0.0, 1.0))) - l);
  float m = artTone(p - u3.xy);
  float3 ink = float3(0.075, 0.06, 0.10);
  float3 sheet = float3(0.985, 0.965, 0.92);
  // Each colour is printed on its own, and the plates don't quite meet.
  float3 x = mix(sheet, u6.rgb, 1.0 - artOver(l, 0.84, slope));
  x = mix(x, u5.rgb, 1.0 - artOver(m, 0.60, slope));
  x = mix(x, u4.rgb, 1.0 - artOver(l, 0.36, slope));
  float dry = artGrain(q, u2.w);
  x = mix(x, sheet, 0.5 * smoothstep(0.42, 0.62, dry));
  x = mix(x, ink, 1.0 - artOver(artTone(p), 0.15, slope));
  float2 e = artTrace(p, u1.x, u0);
  float line = artBand(e.x, u1.y * (0.5 + 0.7 * smoothstep(u1.w, 0.6, e.y))) * smoothstep(u1.z, u1.w, e.y);
  x = mix(x * (1.0 + 0.04 * dry), ink, line);
  float a = c.a + line * (1.0 - c.a);
  return half4(half3(clamp(x, 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 9, 2, ...ALL),

  paperCut: program(`
uniform float4 u0; // rect
uniform float4 u1; // layers, shadow.xy for one layer, shadow strength
uniform float4 u2; // centre.xy, 1 / scale, fine grain
uniform float4 u3; // front, keep colour
uniform float4 u4; // back, width of the lit rim px
float artTone(float2 p) {
  float4 c = float4(aux.eval(edge(p, u0)));
  float3 x = artPure(c);
  return clamp(0.6 * luma(x) + 0.4 * max(x.r, max(x.g, x.b)), 0.0, 0.999);
}
half4 main(float2 p) {
  float a = float(image.eval(edge(p, u0)).a);
  float2 q = (p - u2.xy) * u2.z;
  float l = artTone(p) * u1.x;
  float2 way = float2(artTone(p + float2(1.0, 0.0)), artTone(p + float2(0.0, 1.0))) * u1.x - l;
  float slope = max(length(way), 0.008 * u1.x);
  float i = floor(l);
  // Next to a cut, a pixel belongs to both sheets.
  float f = l - i;
  float up = clamp((f - 1.0) / slope + 0.5, 0.0, 0.5);
  float down = i > 0.5 ? clamp(0.5 - f / slope, 0.0, 0.5) : 0.0;
  float level = i + up - down;
  // Darker sheets lie on top and throw their shadow on what is below.
  float shade = 0.0;
  for (int k = 1; k <= 9; k++) {
    float o = float(k) / 9.0;
    // How many sheets higher; the way from one to the next is soft, so that the steps of this loop don't show.
    float n = artSteps(max(l - 0.5 - artTone(p - u1.yz * o * 2.6) * u1.x, 0.0), 1.0, 0.35);
    shade = max(shade, clamp(n, 0.0, 1.0) * smoothstep(0.0, 1.0, n * 1.3 - o * 2.6 + 0.8) * (1.0 - 0.6 * o));
  }
  float n = max(u1.x - 1.0, 1.0);
  float at = clamp(level / n, 0.0, 1.0);
  float3 ramp = mix(u3.rgb, u4.rgb, at);
  ramp = clamp(mix(float3(luma(ramp)), ramp, 1.0 + 2.4 * at * (1.0 - at)), 0.0, 1.0);
  float4 s = float4(aux.eval(edge(p, u0)));
  float3 x = artPure(s);
  float y = max(0.6 * luma(x) + 0.4 * max(x.r, max(x.g, x.b)), 0.03);
  float3 own = clamp(mix(float3(y), x, 1.25) / y * (0.16 + 0.8 * clamp(level / n, 0.0, 1.0)), 0.0, 1.0);
  x = mix(ramp, own, u3.w);
  float fibre = artGrain(q, u2.w) + 0.4 * (noise(float2(q.x * 0.03, q.y * 0.5) + i * 13.0) - 0.5) * u2.w;
  x *= 1.0 + 0.09 * fibre;
  x *= 1.0 - shade * u1.w * float3(0.92, 0.95, 0.86);
  // The cut edge catches the light on the side it comes from.
  float rim = clamp(u4.w + 0.5 - (1.0 - f) / slope, 0.0, 1.0) * clamp(-dot(way / slope, normalize(u1.yz + 1e-4)), 0.0, 1.0);
  x += 0.2 * rim * u1.w * step(i, u1.x - 1.5);
  return half4(half3(clamp(x, 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 15, 2, ...ALL),

  // ---- paint

  oilPaint: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / scale, relief
uniform float4 u2; // brush size in layer px, saturation, one px of the layer (at least one of the raster), fine bristles
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float4 o = float4(aux.eval(edge(p, u0)));
  float2 q = (p - u1.xy) * u1.z;
  float2 v = (o.rg * 2.0 - o.a) / max(o.a, 0.01) + 0.14 * (float2(noise(q * 0.006), noise(q * 0.006 + 50.0)) - 0.5);
  float2 n = artHalf(v);
  float2 t = float2(-n.y, n.x);
  // Bristles: noise averaged along the stroke.
  float b = 0.0;
  for (int i = 0; i < 7; i++) {
    b += noise((q * 5.2 / (u2.x + 5.0)) + t * (float(i) - 3.0) * 0.85);
  }
  b = (b / 7.0 - 0.5) * u2.w;
  float2 d = float2(-0.6, -0.8) * u2.z * 1.3;
  float ridge = luma(float3(image.eval(edge(p - d, u0)).rgb)) - luma(float3(image.eval(edge(p + d, u0)).rgb));
  float3 x = artPure(c);
  x = clamp(mix(float3(luma(x)), x, u2.y), 0.0, 1.0);
  b = b / (0.22 + abs(b)) * 0.5;
  float shine = b * 0.9 + clamp(ridge, -0.25, 0.25) * 0.8;
  x += u1.w * shine * (0.12 + 0.42 * x);
  return half4(half3(clamp(x, 0.0, 1.0) * c.a), half(c.a)) * half(cover(p, u0));
}`, 4, 2, ...ALL),

  /** One layer of brush strokes over what is there. aux = colours, mask = direction of the edges. */
  artStrokes: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell, seed
uniform float4 u2; // half length, half width in cells, relief, only where edges are stronger than this
uniform float4 u3; // turn, cosine and sine; colour variety
half4 main(float2 p) {
  float4 col = float4(image.eval(p));
  float2 i = floor((p - u1.xy) / u1.z);
  float best = -1.0;
  for (int k = 0; k < 9; k++) {
    float row = floor(float(k) / 3.0);
    float2 cell = i + float2(float(k) - row * 3.0, row) - 1.0;
    float2 r = artHash2(cell + u1.w);
    float order = hash(cell + u1.w + float2(37.0, 113.0));
    float2 at = (cell + 0.5 + (r - 0.5) * 0.86) * u1.z + u1.xy;
    float2 d = p - at;
    // Most strokes are too far away or lie under another one: leave them out before the costly part.
    float far = (u2.x * 1.2 + 0.1) * u1.z + 1.0;
    if (!(order < best || dot(d, d) > far * far)) {
      float2 from = edge(at, u0);
      float4 o = float4(mask.eval(from));
      float2 v = (o.rg * 2.0 - o.a) / max(o.a, 0.01);
      float strong = length(v);
      v += 0.22 * (float2(noise(cell * 0.21), noise(cell * 0.21 + 50.0)) - 0.5) + 0.12 * (r - 0.5);
      float2 n = artHalf(v);
      n = float2(n.x * u3.x - n.y * u3.y, n.x * u3.y + n.y * u3.x);
      float2 l = float2(d.y * n.x - d.x * n.y, dot(d, n)) / u1.z;
      l.y += l.x * l.x * (r.x - 0.5) * 0.5;
      float2 h = u2.xy * (0.8 + 0.4 * r.y);
      float hair = noise(float2(l.y / h.y * 3.6 + 40.0 * r.x, l.x * 0.7 + 30.0 * r.y));
      float2 a = abs(l) - h + h.y;
      float edge_ = h.y - length(max(a, 0.0)) - min(max(a.x, a.y), 0.0);
      edge_ += (hair - 0.6) * h.y * 0.9 * smoothstep(0.35, 1.0, abs(l.x) / h.x);
      float cov = clamp(edge_ * u1.z + 0.5, 0.0, 1.0);
      if (cov > 0.0) {
        float4 c = float4(aux.eval(from));
        cov *= smoothstep(0.3, 0.6, c.a) * (u2.w > 0.0 ? smoothstep(u2.w, u2.w * 1.7, strong) : 1.0);
        float3 x = artPure(c);
        x = clamp(x + ((float3(r, order) - 0.5) * 0.6 + (r.x - 0.5) * 0.5) * u3.z * (0.12 + 0.3 * x), 0.0, 1.0);
        // Paint piles up along the rim on the far side of the light.
        float rim = (1.0 - smoothstep(0.0, 0.3, edge_ / h.y)) * clamp(dot(d, float2(0.6, 0.8)) / (h.y * u1.z), -1.0, 1.0);
        x += u2.z * ((hair - 0.5) * 0.34 - rim * 0.16) * (0.3 + 0.7 * x);
        col = mix(col, float4(clamp(x, 0.0, 1.0), 1.0), cov);
        if (cov > 0.5) { best = order; }
      }
    }
  }
  return half4(col) * half(cover(p, u0));
}`, 19, 3, ...ALL),

  watercolor: program(`
uniform float4 u0; // rect
uniform float4 u1; // bleeding px, dark rims, paper, pigment
uniform float4 u2; // centre.xy, 1 / scale, fine grain
uniform float4 u3; // seed.xy, fine bleeding px
half4 main(float2 p) {
  float2 q = (p - u2.xy) * u2.z;
  // Wide waves may go far; the finer ones stay short, or the picture would fall to pieces.
  float2 b = (float2(noise(q * 0.018 + u3.xy), noise(q * 0.018 + u3.yx + 60.0)) - 0.5) * u1.x;
  b += (float2(noise(q * 0.06 + 11.0 + u3.xy), noise(q * 0.06 + 90.0 + u3.yx)) - 0.5) * u3.z;
  b += 0.35 * (float2(noise(q * 0.2 + 31.0), noise(q * 0.2 + 70.0)) - 0.5) * u2.w * u3.z;
  float2 s = edge(p + b, u0);
  float4 c = float4(image.eval(s));
  float4 w = float4(aux.eval(s));
  float3 x = artPure(c);
  float3 y = artPure(w);
  float cloud = fbm(q * 0.007 + u3.xy) - 0.5;
  // Washes: a few tones, and pigment that dries along the rim of each.
  float l = max(luma(x), 0.01);
  float t = l * 5.0 + cloud * 1.1;
  float f = t - floor(t);
  float wash = (floor(t) + smoothstep(0.0, 0.16, f)) / 5.0;
  float rim = (1.0 - smoothstep(0.0, 0.3, 1.0 - f)) * smoothstep(0.0, 0.05, 1.0 - f);
  x *= mix(1.0, clamp(wash, 0.05, 1.0) / l, 0.45);
  x = clamp(mix(float3(luma(x)), x, 1.3), 0.0, 1.0);
  float3 gap = x - y;
  float edge_ = smoothstep(0.04, 0.32, length(gap) + abs(c.a - w.a)) * step(luma(gap), 0.02);
  float grain = artGrain(q, u2.w);
  float d = 1.0 + u1.y * (1.5 * edge_ + 0.28 * rim) + 1.3 * cloud + u1.z * grain * 1.1;
  x = mix(float3(1.0), x, clamp(u1.w, 0.0, 1.0));
  x = x - (x - x * x) * (d * (0.35 + 0.65 * u1.w) - 1.0);
  x *= float3(1.0, 0.985, 0.95) * (1.0 + 0.09 * u1.z * grain);
  float a = float(image.eval(edge(p, u0)).a);
  a = max(a * step(0.999, a), smoothstep(0.35, 0.6, c.a));
  return half4(half3(clamp(x, 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 3, 2, ...ALL),

  dotPainting: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell, dab radius in cells
uniform float4 u2; // colour variety, relief
uniform float4 u3; // canvas
half4 main(float2 p) {
  float4 c0 = float4(image.eval(edge(p, u0)));
  float4 col = float4(mix(u3.rgb, artPure(c0), 0.55), 1.0) * c0.a;
  for (int layer = 0; layer < 2; layer++) {
    float z = layer == 0 ? 1.0 : 0.74;
    float2 g = (p - u1.xy) / (u1.z * z);
    float id = float(layer) * 57.0;
    g = layer == 0 ? g : float2(g.x * 0.8 - g.y * 0.6, g.x * 0.6 + g.y * 0.8) + 0.5;
    float2 i = floor(g);
    float best = -1.0;
    for (int k = 0; k < 9; k++) {
      float row = floor(float(k) / 3.0);
      float2 cell = i + float2(float(k) - row * 3.0, row) - 1.0;
      float2 r = artHash2(cell + id);
      float order = hash(cell + id + float2(37.0, 113.0));
      float2 at = cell + 0.5 + (r - 0.5) * 0.7;
      float2 d = g - at;
      float size = u1.w * (0.72 + 0.5 * order);
      float2 lean = float2(cos(6.2832 * r.y), sin(6.2832 * r.y));
      float off = size - length(float2(dot(d, lean) * 0.86, (d.y * lean.x - d.x * lean.y) * 1.14));
      if (off * u1.z * z > -0.5 && order > best) {
        float2 m = layer == 0 ? at : float2((at.x - 0.5) * 0.8 + (at.y - 0.5) * 0.6, (at.y - 0.5) * 0.8 - (at.x - 0.5) * 0.6);
        float4 c = float4(image.eval(edge(m * u1.z * z + u1.xy, u0)));
        float cov = clamp(off * u1.z * z + 0.5, 0.0, 1.0) * smoothstep(0.3, 0.6, c.a);
        float3 x = artPure(c);
        // Divided colours: neighbours differ, and mix again in the eye.
        x += (float3(r.x, order, r.y) - 0.5) * u2.x * float3(0.42, 0.26, 0.5) * (0.35 + 0.65 * luma(x));
        x = clamp(mix(float3(luma(x)), x, 1.0 + 0.5 * u2.x), 0.0, 1.0);
        x += u2.y * (0.1 - 0.2 * smoothstep(-0.6, 0.35, dot(d, float2(0.6, 0.8)) / size) - 0.12 * (1.0 - smoothstep(0.0, 0.25, off / size)));
        col = mix(col, float4(clamp(x, 0.0, 1.0), 1.0), cov);
        if (cov > 0.5) { best = order; }
      }
    }
  }
  return half4(col) * half(cover(p, u0));
}`, 19, 1, ...ALL),

  // ---- reliefs

  emboss: program(`
uniform float4 u0; // rect
uniform float4 u1; // to the light.xy (depth px), strength, keep colour
uniform float4 u2; // material
float artHeight(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  return luma(c.rgb) + 0.35 * c.a;
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float d = artHeight(p - u1.xy) - artHeight(p + u1.xy);
  d += 0.6 * (artHeight(p - 0.45 * u1.xy) - artHeight(p + 0.45 * u1.xy));
  d = d * u1.z;
  d = d / (1.0 + 0.75 * abs(d));
  float3 x = mix(u2.rgb, artPure(c), u1.w);
  x = d > 0.0 ? x + (1.0 - x) * d * 0.95 : x * (1.0 + d * 1.05);
  return half4(half3(clamp(x, 0.0, 1.0) * c.a), half(c.a)) * half(cover(p, u0));
}`, 5, 1, ...ALL),

  clay: program(`
uniform float4 u0; // rect
uniform float4 u1; // light.xyz, shine
uniform float4 u2; // centre.xy, 1 / scale, step px
uniform float4 u3; // seed.xy, height, finger marks
uniform float4 u4; // fine lines
float artHeight(float2 p) {
  float4 c = float4(aux.eval(edge(p, u0)));
  return luma(c.rgb) + 0.5 * c.a;
}
half4 main(float2 p) {
  float4 c = float4(image.eval(edge(p, u0)));
  float2 q = (p - u2.xy) * u2.z;
  float2 g = float2(artHeight(p + float2(u2.w, 0.0)) - artHeight(p - float2(u2.w, 0.0)),
                    artHeight(p + float2(0.0, u2.w)) - artHeight(p - float2(0.0, u2.w))) * u3.z;
  g /= 1.0 + 0.35 * length(g);
  // Dents of the hand, and here and there the lines of a finger.
  float2 r = q + u3.xy * 13.0;
  float2 z = float2(0.8 * r.x - 0.6 * r.y, 0.6 * r.x + 0.8 * r.y);
  float2 dent = float2(noise(z * 0.016), noise(z * 0.016 + 50.0)) + 0.6 * float2(noise(r * 0.031 + 9.0), noise(r * 0.031 + 77.0)) - 0.8;
  float2 cell = floor(r / 130.0);
  float2 h = artHash2(cell);
  float2 m = r - (cell + 0.3 + 0.4 * h) * 130.0;
  float2 c1 = float2(cos(6.2832 * h.x), sin(6.2832 * h.x));
  float2 k = float2(m.x * c1.x - m.y * c1.y, (m.x * c1.y + m.y * c1.x) * 0.75 + 30.0 * h.y);
  float ring = length(k) + 5.0 * noise(m * 0.05);
  float print = sin(ring * 1.05) * (1.0 - smoothstep(10.0, 38.0, length(float2(k.x, (k.y - 30.0 * h.y) * 1.1)))) * step(0.5, hash(cell + 5.0));
  float2 ridge = float2(k.x * c1.x + k.y * c1.y, k.y * c1.x - k.x * c1.y) / max(ring, 1.0) * print * 0.10;
  g += (dent * 0.42 + ridge * u4.x) * u3.w;
  float3 n = normalize(float3(-g, 1.0));
  float light = dot(n, u1.xyz);
  float3 x = artPure(c);
  x = mix(x, x * 0.86 + 0.09, 0.8);
  float flat_ = u1.z;
  float shade = light - flat_;
  float3 y = x * (1.0 + shade * (shade > 0.0 ? 0.75 : 1.25));
  float3 half_ = normalize(u1.xyz + float3(0.0, 0.0, 1.0));
  y += pow(max(dot(n, half_), 0.0), 34.0) * u1.w * 0.6 - pow(max(half_.z, 0.0), 34.0) * u1.w * 0.6;
  return half4(half3(clamp(y, 0.0, 1.0) * c.a), half(c.a)) * half(cover(p, u0));
}`, 5, 2, ...ALL),

  // ---- mosaics

  stainedGlass: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell px, lead px
uniform float4 u2; // glow, uneven colours, 1 / scale
uniform float4 u3; // lead colour
float2 artSeed(float2 cell) { return cell + 0.5 + (artHash2(cell) - 0.5) * 0.78; }
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 i = floor(g);
  float2 near = float2(0.0);
  float far = 9.0;
  for (int k = 0; k < 9; k++) {
    float row = floor(float(k) / 3.0);
    float2 s = artSeed(i + float2(float(k) - row * 3.0, row) - 1.0);
    float d = dot(s - g, s - g);
    if (d < far) { far = d; near = s; }
  }
  // Distance to the closest border between two panes.
  float2 own = floor(near);
  float side = 9.0;
  for (int k = 0; k < 25; k++) {
    float row = floor(float(k) / 5.0);
    float2 s = artSeed(own + float2(float(k) - row * 5.0, row) - 2.0);
    float2 v = s - near;
    float len = length(v);
    if (len > 0.01) { side = min(side, dot(0.5 * (s + near) - g, v / len)); }
  }
  float d = side * u1.z;
  float4 c = float4(image.eval(edge(near * u1.z + u1.xy, u0)));
  float4 here = float4(image.eval(edge(p, u0)));
  float a = smoothstep(0.35, 0.65, c.a);
  float3 x = mix(artPure(c), artPure(here), 0.12 * here.a);
  float2 r = artHash2(own + 17.0);
  float y = luma(x);
  x = mix(float3(y), x, 1.55);
  x = clamp(x * (1.12 + (r.x - 0.5) * u2.y) + (float3(r.y, r.x, 1.0 - r.y) - 0.5) * 0.12 * u2.y, 0.0, 1.0);
  // Lit from behind: brighter in the middle of a pane, streaks in the glass.
  float2 q = (p - u1.xy) * u2.z;
  float2 lean = float2(r.x - 0.5, 1.0);
  float streak = noise(float2(dot(q, float2(lean.y, -lean.x)) * 0.05 + 40.0 * r.y, dot(q, lean) * 0.012)) - 0.5;
  float inner = 1.0 - exp(-side * 5.0);
  x *= mix(1.0, 0.62 + 0.62 * inner, u2.x) + 0.34 * streak * u2.y;
  x += (0.16 * inner + 0.10 * smoothstep(0.1, 0.45, dot(near - g, float2(0.6, 0.8)))) * u2.x * (0.35 + x);
  // Rounded lead with a line of light on it.
  float lead = clamp(0.5 * u1.w - d + 0.5, 0.0, 1.0) * min(u1.w, 1.0);
  float bump = clamp(d / max(0.5 * u1.w, 0.5), 0.0, 1.0);
  float3 metal = u3.rgb * (0.75 + 0.5 * (1.0 - bump)) + 0.16 * (1.0 - smoothstep(0.0, 0.45, bump)) * u3.rgb + 0.05 * (1.0 - bump);
  x *= 1.0 - 0.45 * exp(-max(d - 0.5 * u1.w, 0.0) / max(0.45 * u1.w, 0.5));
  x = mix(clamp(x, 0.0, 1.0), metal, lead);
  return half4(half3(clamp(x, 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 2, 1, ...ALL),

  lowPoly: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell px, irregularity
uniform float4 u2; // facets, edge lines, edge width px
float2 artCorner(float2 c) { return c + (artHash2(c) - 0.5) * u1.w; }
// How far g is inside the side from a to b.
float artSide(float2 a, float2 b, float2 g) {
  float2 v = b - a;
  return (v.x * (g.y - a.y) - v.y * (g.x - a.x)) / max(length(v), 1e-4);
}
float4 artRead(float2 g) { return float4(image.eval(edge(g * u1.z + u1.xy, u0))); }
// Colour of the triangle around g; border = the way out over its nearest side, and how far that is.
float4 artFacet(float2 g, out float3 border) {
  float2 i = floor(g);
  float2 a = i;
  float2 b = i;
  float2 c = i;
  float2 d = i;
  for (int k = 0; k < 4; k++) {
    a = artCorner(i);
    b = artCorner(i + float2(1.0, 0.0));
    c = artCorner(i + float2(1.0, 1.0));
    d = artCorner(i + float2(0.0, 1.0));
    float2 move = float2(0.0);
    if (artSide(a, b, g) < 0.0) { move.y = -1.0; }
    else if (artSide(c, d, g) < 0.0) { move.y = 1.0; }
    if (artSide(b, c, g) < 0.0) { move.x = 1.0; }
    else if (artSide(d, a, g) < 0.0) { move.x = -1.0; }
    if (abs(move.x) + abs(move.y) < 0.5) { break; }
    i += move;
  }
  // Cut the cell along its shorter diagonal.
  if (dot(a - c, a - c) > dot(b - d, b - d)) {
    float2 t = a;
    a = b;
    b = c;
    c = d;
    d = t;
  }
  float part = 0.0;
  if (artSide(a, c, g) > 0.0) {
    b = c;
    c = d;
    part = 1.0;
  }
  float3 far = float3(artSide(a, b, g), artSide(b, c, g), artSide(c, a, g));
  float2 v = far.x < far.y ? (far.x < far.z ? b - a : a - c) : (far.y < far.z ? c - b : a - c);
  border = float3(float2(v.y, -v.x) / max(length(v), 1e-4), min(far.x, min(far.y, far.z)));
  float2 m = (a + b + c) / 3.0;
  float4 x = artRead(m) * 0.4 + (artRead(mix(m, a, 0.55)) + artRead(mix(m, b, 0.55)) + artRead(mix(m, c, 0.55))) * 0.2;
  float3 y = artPure(x);
  // From whole numbers only: a hash of fractions comes out differently on another GPU.
  float light = (hash(i * 2.0 + float2(part, 57.0)) - 0.5) * u2.x;
  y = light > 0.0 ? y + (1.0 - y) * light * 0.5 : y * (1.0 + light * 0.8);
  return float4(y, 1.0) * smoothstep(0.45, 0.6, x.a);
}
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float3 border;
  float4 x = artFacet(g, border);
  float d = border.z * u1.z;
  if (d < 0.5) {
    float3 other;
    float4 y = artFacet(g + border.xy * (border.z + 0.75 / u1.z), other);
    x = mix(y, x, clamp(0.5 + d, 0.0, 1.0));
  }
  float line = artBand(d, u2.z) * u2.y;
  x.rgb = u2.y > 0.0 ? x.rgb + (x.a - x.rgb) * line * 0.65 : x.rgb;
  return half4(x) * half(cover(p, u0));
}`, 8, 1, ...ALL),

  hexMosaic: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, width of a tile px, gap px
uniform float4 u2; // relief, uneven colours, fine grain, 1 / scale
uniform float4 u3; // grout
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 r = float2(1.0, 1.7320508);
  float2 a = mod(g, r) - 0.5 * r;
  float2 b = mod(g - 0.5 * r, r) - 0.5 * r;
  float2 v = dot(a, a) < dot(b, b) ? a : b;
  float2 id = g - v;
  float4 c = float4(image.eval(edge(id * u1.z + u1.xy, u0)));
  for (int k = 0; k < 6; k++) {
    float t = (float(k) + 0.5) * 1.0471976;
    c += float4(image.eval(edge((id + 0.3 * float2(cos(t), sin(t))) * u1.z + u1.xy, u0)));
  }
  c /= 7.0;
  float2 w = abs(v);
  float slant = dot(w, float2(0.5, 0.8660254));
  float d = (0.5 - max(w.x, slant)) * u1.z - 0.5 * u1.w;
  float2 n = (w.x > slant ? float2(1.0, 0.0) : float2(0.5, 0.8660254)) * sign(v + 1e-6);
  float3 x = artPure(c);
  float2 h = artHash2(floor(id * 4.0 + 0.5));
  x = clamp(mix(float3(luma(x)), x, 1.15) * (1.0 + (h.x - 0.5) * 0.3 * u2.y), 0.0, 1.0);
  // Glazed tile: a slanted rim, and light falling off towards one side.
  float rim = 1.0 - smoothstep(0.0, 0.11 * u1.z, d);
  float light = -dot(n, float2(0.5, 0.866));
  x += u2.x * rim * (light > 0.0 ? 0.5 * light * (1.1 - x) : 0.55 * light * x);
  x += u2.x * 0.13 * (0.5 - dot(v, float2(0.5, 0.866))) * (0.3 + x) - 0.06 * u2.x;
  float3 grout = u3.rgb * (1.0 + 0.25 * artGrain((p - u1.xy) * u2.w, u2.z));
  x = mix(grout, x, clamp(d + 0.5, 0.0, 1.0));
  float alpha = smoothstep(0.4, 0.6, c.a);
  return half4(half3(clamp(x, 0.0, 1.0) * alpha), half(alpha)) * half(cover(p, u0));
}`, 7, 1, ...ALL),

  crossStitch: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell px, half thread width in cells
uniform float4 u2; // tones per channel, fine twist, relief
uniform float4 u3; // cloth
// Coverage and light of a thread; l = along and across it, in cells.
float2 artThread(float2 l) {
  float len = 0.66 - u1.w;
  float d = length(float2(max(abs(l.x) - len, 0.0), l.y));
  float round_ = sqrt(max(1.0 - d * d / (u1.w * u1.w), 0.0));
  float twist = 0.5 + 0.5 * sin(l.x * 34.0 + l.y / u1.w * 2.6);
  float light = 0.62 + 0.42 * round_ - 0.16 * l.y / u1.w + 0.16 * (twist - 0.5) * u2.y;
  return float2(clamp((u1.w - d) * u1.z + 0.5, 0.0, 1.0), mix(1.0, light, u2.z));
}
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 cell = floor(g);
  float2 f = g - cell - 0.5;
  float2 at = (cell + 0.5) * u1.z + u1.xy;
  float o = 0.27 * u1.z;
  float4 c = float4(image.eval(edge(at, u0))) + float4(image.eval(edge(at + float2(o, o), u0)))
    + float4(image.eval(edge(at - float2(o, o), u0))) + float4(image.eval(edge(at + float2(o, -o), u0)))
    + float4(image.eval(edge(at + float2(-o, o), u0)));
  c /= 5.0;
  float3 x = artPure(c);
  x = clamp(mix(float3(luma(x)), x, 1.2), 0.0, 1.0);
  x = artFew(x, u2.x) * 0.93 + 0.035;
  float2 under = artThread(float2(f.x - f.y, f.x + f.y) * 0.7071068);
  float2 over = artThread(float2(f.x + f.y, f.y - f.x) * 0.7071068);
  // Woven cloth with a hole at every corner.
  float2 k = 0.5 - abs(f);
  float2 weave = 0.5 + 0.5 * cos(f * 25.1327);
  float3 cloth = u3.rgb * (0.80 + 0.20 * mix(0.5, max(weave.x, weave.y), u2.y));
  cloth *= 0.45 + 0.55 * smoothstep(0.05, 0.17, length(k));
  float shade = smoothstep(0.0, 0.16, length(float2(max(abs(f.x + f.y) * 0.7071 - 0.5, 0.0), (f.y - f.x) * 0.7071 - 0.04)) - u1.w * 0.75);
  cloth *= mix(1.0, 0.45 + 0.25 * shade, u2.z);
  float3 y = mix(cloth, clamp(x * under.y * mix(1.0, 0.70 + 0.30 * shade, u2.z), 0.0, 1.0), under.x);
  y = mix(y, clamp(x * over.y + 0.03 * u2.z * (over.y - 0.9), 0.0, 1.0), over.x);
  float a = smoothstep(0.4, 0.6, c.a);
  return half4(half3(y * a), half(a)) * half(cover(p, u0));
}`, 5, 1, ...ALL),

  knit: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, stitch width px, relief
uniform float4 u2; // fine fibres, 1 / scale, fuzz in stitches
half4 main(float2 p) {
  float2 q = (p - u1.xy) * u2.y;
  float2 fuzz = (float2(noise(q * 0.35), noise(q * 0.35 + 40.0)) - 0.5) * u2.z * u2.x;
  float2 g = (p - u1.xy) / u1.z + fuzz;
  float column = floor(g.x);
  float x0 = g.x - column - 0.5;
  float ax = abs(x0);
  // Stitches are V shapes: rows run up from the middle of each column.
  float y = g.y * 1.32 + ax * 1.25;
  float row = floor(y);
  float2 at = (float2(column + 0.5, (row + 0.5 - 0.31) / 1.32)) * u1.z + u1.xy;
  float2 o = float2(0.26, 0.2) * u1.z;
  float4 c = float4(image.eval(edge(at, u0))) + float4(image.eval(edge(at + o, u0))) + float4(image.eval(edge(at - o, u0)))
    + float4(image.eval(edge(at + float2(o.x, -o.y), u0))) + float4(image.eval(edge(at + float2(-o.x, o.y), u0)));
  c /= 5.0;
  float2 l = float2((ax - 0.25) * 4.0, (y - row - 0.5) * 2.0);
  // Each half is a drop, wide at the top and tucked under the next stitch.
  float across = l.x * (0.94 + 0.16 * l.y);
  float d = across * across + 0.62 * l.y * l.y * abs(l.y);
  float bulge = sqrt(max(1.0 - d, 0.0));
  float ply = 0.5 + 0.5 * sin(across * 5.5 + l.y * 4.4 + 1.2);
  float fibre = noise(float2(across * 5.0 + 17.0 * column, l.y * 1.6 + row * 5.0 + 60.0)) - 0.5;
  float light = 0.36 + 0.72 * bulge + 0.12 * (sign(x0) * -across) * bulge - 0.05 * l.y;
  light += (0.18 * (ply - 0.5) * bulge + 0.18 * fibre) * u2.x;
  float3 x = artPure(c);
  x = clamp(mix(float3(luma(x)), x, 1.12) * 0.95 + 0.03, 0.0, 1.0);
  x = clamp(x * mix(1.0, light, u1.w) + 0.05 * u1.w * bulge * bulge, 0.0, 1.0);
  float a = smoothstep(0.4, 0.6, c.a);
  return half4(half3(x * a), half(a)) * half(cover(p, u0));
}`, 5, 1, ...ALL),

  toyBricks: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, stud spacing px, gap px
uniform float4 u2; // tones per channel, relief, shine
float4 artBrick(float2 cell) {
  float2 at = (cell + 0.5) * u1.z + u1.xy;
  float o = 0.25 * u1.z;
  float4 c = float4(image.eval(edge(at + float2(o, o), u0))) + float4(image.eval(edge(at - float2(o, o), u0)))
    + float4(image.eval(edge(at + float2(o, -o), u0))) + float4(image.eval(edge(at + float2(-o, o), u0)));
  c *= 0.25;
  float3 x = artPure(c);
  x = clamp(mix(float3(luma(x)), x, 1.35), 0.0, 1.0);
  return float4(artFew(x, u2.x) * 0.9 + 0.055, c.a);
}
half4 main(float2 p) {
  float2 g = (p - u1.xy) / u1.z;
  float2 cell = floor(g);
  float2 f = g - cell - 0.5;
  float4 c = artBrick(cell);
  // Two neighbours of one colour make a longer brick.
  float side = mod(cell.x + cell.y, 2.0) < 0.5 ? 1.0 : -1.0;
  float4 other = artBrick(cell + float2(side, 0.0));
  float joined = step(length(other - c), 0.02);
  float px = u1.z;
  float2 e = 0.5 - abs(f);
  if (joined > 0.5 && f.x * side > 0.0) { e.x = 0.5; }
  float d = min(e.x, e.y) * px - 0.5 * u1.w;
  float3 x = c.rgb;
  float rim = 1.0 - smoothstep(0.0, 0.075 * px, d);
  float2 n = e.x < e.y ? float2(sign(f.x), 0.0) : float2(0.0, sign(f.y));
  float light = -dot(n, float2(0.55, 0.83));
  // Stud: a short cylinder, lit from the upper left, with its shadow to the lower right.
  float r = length(f);
  float stud = 0.305;
  float cap = clamp((stud - r) * px + 0.5, 0.0, 1.0);
  float2 s = f - float2(0.075, 0.105);
  float shadow = (1.0 - smoothstep(stud - 0.05, stud + 0.09, length(s))) * (1.0 - cap);
  float face = -dot(f / max(r, 1e-3), float2(0.55, 0.83));
  float wall = smoothstep(stud - 0.085, stud - 0.03, r) * cap;
  float amount = 0.0;
  amount += rim * (1.0 - cap) * light * 0.55;
  amount += wall * face * 0.62;
  amount += cap * (1.0 - wall) * 0.10;
  amount -= shadow * 0.42;
  x = amount > 0.0 ? x + (1.05 - x) * amount * u2.y * 0.75 : x * (1.0 + amount * u2.y);
  float2 h = f - float2(-0.10, -0.13);
  x += u2.z * cap * 0.55 * exp(-dot(h, h) * 150.0);
  x += u2.z * 0.07 * (0.5 - dot(f, float2(0.55, 0.83)));
  x *= mix(0.34, 1.0, clamp(d + 0.5, 0.0, 1.0));
  float a = smoothstep(0.4, 0.6, c.a);
  return half4(half3(clamp(x, 0.0, 1.0) * a), half(a)) * half(cover(p, u0));
}`, 8, 1, ...ALL),
} satisfies Record<string, ShaderSource>;
