import { COLOR, EDGE, HASH, HSV, NOISE, ownPixel, program, TURN, type ShaderSource } from '../program';

/** Ways to add light. Needs HASH and COLOR before it. */
const LIGHT = `
float lightPeak(float3 c) { return max(c.r, max(c.g, c.b)); }
float lightLevel(float3 c) { return 0.5 * luma(c) + 0.5 * lightPeak(c); }
// Wide soft gradients show steps in 8 bits; this hides them.
float lightDither(float2 p, float3 g) { return (hash(floor(p) + 271.0) - 0.5) / 255.0 * step(0.002, lightPeak(g)); }
// Light on the picture only: transparent places stay as they are.
half4 lightOn(float4 c, float3 g, float2 p) {
  g = clamp(g + lightDither(p, g), 0.0, 1.0);
  return half4(half3(c.rgb + g * (c.a - c.rgb)), half(c.a));
}
// Light that also shows where there is no picture.
half4 lightSpill(float4 c, float3 g, float2 p) {
  g = 1.0 - exp(-1.5 * max(g + lightDither(p, g), 0.0));
  float a = c.a + lightPeak(g) * (1.0 - c.a);
  return half4(half3(min(c.rgb + g * (1.0 - 0.85 * c.rgb), a)), half(a));
}
// What of a pixel is brighter than the threshold.
float3 lightBright(float4 c, float threshold) {
  if (c.a <= 0.0) { return float3(0.0); }
  float w = clamp((lightLevel(c.rgb / c.a) - threshold) / max(1.0 - threshold, 0.05), 0.0, 1.0);
  return c.rgb * w;
}
// 1 at the picture, 0 at 'grow' px outside it, so that light never ends in a line.
float lightNear(float2 p, float4 box, float invGrow) {
  float d = length(max(max(box.xy - p, p - box.zw), 0.0));
  return 1.0 - smoothstep(0.35, 1.0, d * invGrow);
}
float lightBump(float x) { x = clamp(1.0 - x * x, 0.0, 1.0); return x * x; }
// Red at 0 to violet at 1, soft at both ends.
float3 lightSpectrum(float t) {
  return float3(lightBump((t - 0.18) * 2.7) + 0.45 * lightBump((t - 0.98) * 4.5),
                lightBump((t - 0.44) * 3.1),
                lightBump((t - 0.76) * 2.9));
}
`;

const FLARE = `
float flareRing(float r, float at, float inv) { float d = (r - at) * inv; return exp(-d * d); }
// A reflection between lens elements: a disc with a brighter rim, slightly six-sided.
float flareGhost(float2 d, float inv) {
  float2 q = abs(d) * inv;
  float r = mix(length(q), max(q.x * 0.866 + q.y * 0.5, q.y), 0.65);
  return (1.0 - smoothstep(0.86, 1.0, r)) * (0.35 + 0.65 * r * r * r);
}
`;

const DISCO = `
// One set of mirrors: x moves, rows are bent like on a ball.
float4 discoSpots(float2 q, float shift, float seed, float fill) {
  float2 g = float2(q.x * (1.0 + 0.018 * q.y * q.y) + shift, q.y + 0.022 * q.x * q.x);
  g.x += 0.5 * mod(floor(g.y), 2.0);
  float2 cell = floor(g);
  float2 id = float2(mod(cell.x, 64.0), cell.y + 40.0) + seed;
  float h = hash(id);
  float2 f = g - cell - 0.5 - 0.22 * (float2(hash(id + 31.7), hash(id + 77.1)) - 0.5);
  float2 a = abs(f) * float2(1.0, 1.25);
  float d = mix(length(a), max(a.x, a.y), 0.3);
  float r = fill * (0.62 + 0.38 * h);
  return float4(1.0 - smoothstep(r * 0.55, r, d), h, hash(id + 13.3), 0.0);
}
`;

const BOKEH = `
// Discs in a grid that repeats after 64 cells: rgb. No disc reaches farther than one cell
// from the middle of its own, so the four nearest cells are all that can be seen.
float3 bokehLayer(float2 q, float seed, float density, float2 beat, float3 a, float3 b) {
  float2 cell = floor(q - 0.5);
  float2 f = q - cell - 0.5;
  float3 sum = float3(0.0);
  for (int i = 0; i < 4; i++) {
    float2 o = float2(i == 1 || i == 3 ? 1.0 : 0.0, i > 1 ? 1.0 : 0.0);
    float2 id = mod(cell + o, 64.0) + seed;
    float h = hash(id);
    float on = clamp((density - h) * 6.0, 0.0, 1.0);
    if (on > 0.0) {
      float h2 = hash(id + 19.7);
      float h3 = hash(id + 53.1);
      float r = 0.30 + 0.24 * h2;
      float d = length(f - o - 0.7 * (float2(h3, hash(id + 87.3)) - 0.5)) / r;
      float disc = (1.0 - smoothstep(0.88, 1.0, d)) * (0.42 + 0.58 * smoothstep(0.35, 0.95, d));
      float twinkle = 0.62 + 0.38 * sin(6.2832 * h3 + (h2 > 0.5 ? beat.x : beat.y));
      sum += mix(a, b, smoothstep(0.25, 0.75, h3)) * (disc * on * twinkle * (0.45 + 0.55 * h2));
    }
  }
  return sum;
}
`;

const WATER = `
// Distance to the nearest of a set of points that each go round in a circle: 0 at a point, 1 far
// from all. Points of cells that are not looked at are at least 0.68 away, where it ends.
float waterCells(float2 q, float turn) {
  float2 cell = floor(q - 0.5);
  float2 f = q - cell - 0.5;
  float d = 1.0;
  for (int i = 0; i < 4; i++) {
    float2 o = float2(i == 1 || i == 3 ? 1.0 : 0.0, i > 1 ? 1.0 : 0.0);
    float h = 6.2832 * hash(cell + o);
    float2 v = o + 0.32 * float2(cos(h + turn), sin(h * 1.7 + turn)) - f;
    d = min(d, dot(v, v));
  }
  return min(d * 2.16, 1.0);
}
`;

export const LIGHT_SHADERS = {
  /** Three soft lights at the edge and one far off, positions worked out in the build function. */
  lightLeak: ownPixel(`
uniform float4 u0; // centre.xy, direction into the picture.xy
uniform float4 u1; // 1 / half extent along, 1 / half extent across, amount, 1 / size
uniform float4 u2; // three positions along the edge, edge breathing
uniform float4 u3; // three widths (inverse), far light's position
uniform float4 u4; // colour, noise offset.x
uniform float4 u5; // edge colour, noise offset.y
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 v = p - u0.xy;
  float s = 1.0 + dot(v, u0.zw) * u1.x;
  float t = dot(v, float2(-u0.w, u0.z)) * u1.y;
  float n = noise(float2(t * 1.4 + u4.w, s * 0.8 + u5.w));
  float m = noise(float2(t * 3.1 - u5.w, s * 1.7 + u4.w + 9.0));
  float3 d = (float3(t) - u2.xyz) * u3.xyz;
  float3 lights = exp(-d * d);
  float reach = (0.30 + 0.55 * n + 0.18 * m + u2.w);
  float depth = max(s, 0.0) * u1.w / max(reach, 0.05);
  float i = (0.35 + 1.15 * lights.x + 0.95 * lights.y + 0.8 * lights.z) * exp(-1.5 * depth * depth) * (0.75 + 0.5 * m);
  // A fainter one on the opposite side.
  float far = max(2.0 - s, 0.0) * u1.w / max(0.22 + 0.4 * m, 0.05);
  float e = (t - u3.w) * 1.6;
  i += 0.5 * exp(-far * far * 1.8 - e * e);
  float3 g = u5.rgb * (1.0 - exp(-1.5 * i)) * 0.62
           + u4.rgb * (1.0 - exp(-1.5 * i * i)) * 0.80
           + float3(1.0, 0.80, 0.42) * smoothstep(0.75, 2.1, i) * 0.75;
  // Burnt film loses the other colours: without this a leak over a bright sky is just pale.
  float3 burnt = mix(u5.rgb, u4.rgb, smoothstep(0.1, 1.1, i));
  c.rgb *= mix(float3(1.0), 0.25 + 0.75 * burnt, (1.0 - exp(-1.8 * i)) * 0.8 * u1.z);
  return lightOn(c, g * u1.z, p);
}`, COLOR, HASH, NOISE, LIGHT),

  /** Twelve samples towards the centre. The second pass takes steps twelve times as long. */
  sunRaysNear: program(`
uniform float4 u0; // centre.xy, log-scale step, fading per step
uniform float4 u1; // threshold, 1 / sum of the weights
half4 main(float2 p) {
  float2 d = p - u0.xy;
  float3 s = float3(0.0);
  for (int i = 0; i < 12; i++) {
    float n = float(i);
    s += lightBright(float4(image.eval(u0.xy + d * exp(-u0.z * n))), u1.x) * exp(-u0.w * n);
  }
  s *= u1.y;
  return half4(half3(s), half(lightPeak(s)));
}`, 12, 1, COLOR, HASH, LIGHT),

  sunRays: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, log-scale step, fading per step
uniform float4 u2; // gain, 1 / sum of the weights, shimmer.xy
uniform float4 u3; // tint
uniform float4 u4; // content box
uniform float4 u5; // 1 / how far outside it may show, 1 / radius without rays
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float3 s = float3(0.0);
  for (int i = 0; i < 12; i++) {
    float n = float(i);
    s += float3(aux.eval(u1.xy + d * exp(-u1.z * n)).rgb) * exp(-u1.w * n);
  }
  // Rays: bright and dark directions that drift slowly.
  float2 dir = d / max(length(d), 1e-3);
  float rays = 0.65 * noise(dir * 9.0 + u2.zw + 20.0) + 0.35 * noise(dir * 23.0 - u2.zw + 50.0);
  // Close to the centre directions change from pixel to pixel.
  rays = mix(0.5, rays, smoothstep(0.0, 1.0, length(d) * u5.y));
  s *= u2.y * u2.x * mix(0.12, 1.8, smoothstep(0.22, 0.8, rays)) * lightNear(p, u4, u5.x);
  float3 g = mix(s, float3(lightPeak(s)), 0.5) * u3.rgb;

  return lightSpill(float4(image.eval(p)), g, p) * half(cover(p, u0));
}`, 13, 2, EDGE, COLOR, HASH, NOISE, LIGHT),

  lensFlare: ownPixel(`
uniform float4 u0; // light.xy, 1 / size, amount
uniform float4 u1; // light to centre.xy, reflections
uniform float4 u2; // colour
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 d = (p - u0.xy) * u0.z;
  float r = length(d);
  float2 dir = d / max(r, 1e-4);
  float3 warm = u2.rgb;
  float3 hot = mix(warm, float3(1.0), 0.5);
  // The light itself.
  float3 g = float3(1.9 * exp(-r * r * 70.0)) + hot * 0.6 * exp(-r * 8.0) + warm * 0.40 * exp(-r * 2.8);
  // Rays: six long blades, and many short ones of uneven length.
  float blade = abs(4.0 * dir.x * dir.x * dir.x - 3.0 * dir.x);
  g += hot * pow(blade, 14.0 + 300.0 * r) * exp(-r * 3.6) * 0.8;
  float rays = noise(dir * 11.0 + 31.0) * noise(dir * 23.0 + 67.0);
  g += hot * rays * rays * 2.6 * exp(-r * 5.5) * smoothstep(0.02, 0.12, r);
  g += mix(warm, float3(0.55, 0.75, 1.0), 0.55) * exp(-abs(d.y) * 75.0) * exp(-abs(d.x) * 1.7) * 0.5;
  // A halo with its colours apart, brighter on some sides.
  float arc = 0.35 + 0.65 * noise(dir * 1.7 + 8.0);
  float3 halo = float3(flareRing(r, 0.74, 26.0), flareRing(r, 0.71, 26.0), flareRing(r, 0.68, 26.0));
  g += halo * 0.30 * arc * u1.z;
  // Reflections on the line through the centre.
  float2 a = u1.xy * u0.z;
  float3 k = float3(0.0);
  k += float3(1.0, 0.62, 0.30) * flareGhost(d - a * 0.42, 24.0) * 0.55;
  k += float3(0.40, 0.95, 0.60) * flareGhost(d - a * 0.66, 12.0) * 0.26;
  k += float3(0.55, 0.70, 1.00) * flareGhost(d - a * 1.22, 32.0) * 0.60;
  k += float3(1.0, 0.45, 0.35) * flareGhost(d - a * 1.48, 7.5) * 0.17;
  k += float3(0.35, 0.80, 1.00) * flareGhost(d - a * 1.72, 15.0) * 0.32;
  k += float3(0.80, 0.55, 1.00) * flareGhost(d - a * 2.15, 4.6) * 0.15;
  float far = length(d - a * 1.95);
  k += float3(flareRing(far, 0.30, 40.0), flareRing(far, 0.285, 40.0), flareRing(far, 0.27, 40.0)) * 0.16;
  g += mix(k, k * warm * 1.3, 0.3) * 1.5 * u1.z;
  return lightOn(c, 1.0 - exp(-1.25 * g * u0.w), p);
}`, COLOR, HASH, NOISE, LIGHT, FLARE),

  /**
   * Fourteen samples that fill the gaps between those of the next pass. Here and in the other
   * streaks nothing is repeated past the picture's edge: a light at the edge would become a row of lights.
   */
  streakNear: program(`
uniform float4 u0; // step.xy
half4 main(float2 p) {
  float3 s = float3(0.0);
  for (int i = 0; i < 14; i++) { s += float3(image.eval(p + u0.xy * (float(i) - 6.5)).rgb); }
  s /= 14.0;
  return half4(half3(s), half(max(s.r, max(s.g, s.b))));
}`, 14),

  anamorphicStreak: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy, gain
uniform float4 u2; // tint
uniform float4 u3; // content box
uniform float4 u4; // 1 / how far outside it may show
half4 main(float2 p) {
  float3 s = float3(0.0);
  for (int i = 0; i < 16; i++) {
    float n = float(i) - 7.5;
    float x = abs(n) / 8.0;
    s += float3(aux.eval(p + u1.xy * n).rgb) * exp(-3.2 * x) * (1.0 - x * x);
  }
  float4 c = float4(image.eval(p));
  // Not over the highlight itself, which would lose its colour.
  float l = lightPeak(s);
  l = l / (1.0 + 0.5 * l) * u1.z * lightNear(p, u3, u4.x) * (1.0 - 0.85 * smoothstep(0.35, 0.85, lightLevel(c.rgb)));
  // Tinted at the ends, white where it is strongest.
  float3 g = l * mix(u2.rgb, float3(1.0), 0.5 * smoothstep(0.5, 2.2, l));
  return lightSpill(c, g, p) * half(cover(p, u0));
}`, 17, 2, EDGE, COLOR, HASH, LIGHT),

  /** Small lights and the corners of bright shapes. Large bright areas would only turn into fog. */
  starPoints: program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, threshold
half4 main(float2 p) {
  float around = 0.0;
  float through = 0.0;
  for (int i = 0; i < 4; i++) {
    float t = float(i) * 0.7854;
    float2 o = u1.x * float2(cos(t), sin(t));
    float m = lightPeak(lightBright(float4(image.eval(edge(p + o, u0))), u1.y));
    float n = lightPeak(lightBright(float4(image.eval(edge(p - o, u0))), u1.y));
    around += m + n;
    through += min(m, n);
  }
  float3 b = lightBright(float4(image.eval(p)), u1.y);
  // A small light has dark all around it, a corner on most sides. An edge has not, and a line is bright on two opposite ones.
  float k = 1.0 / max(lightPeak(b), 0.02);
  b *= (1.0 - smoothstep(0.15, 0.56, around * k / 8.0)) * (1.0 - smoothstep(0.1, 0.7, through * k));
  return half4(half3(b), half(lightPeak(b)));
}`, 9, 1, EDGE, COLOR, HASH, LIGHT),

  /** Two directions at once: one in red, one in green. */
  starNear: program(`
uniform float4 u0; // step of one arm.xy, step of the other.xy
half4 main(float2 p) {
  float2 s = float2(0.0);
  for (int i = 0; i < 8; i++) {
    float n = float(i) - 3.5;
    s.x += float(image.eval(p + u0.xy * n).a);
    s.y += float(image.eval(p + u0.zw * n).a);
  }
  s /= 8.0;
  return half4(half2(s), 0.0, half(max(s.x, s.y)));
}`, 16),

  starGlints: program(`
uniform float4 u0; // rect
uniform float4 u1; // step of one arm.xy, step of the other.xy
uniform float4 u2; // tint, gain
uniform float4 u3; // content box
uniform float4 u4; // 1 / how far outside it may show
half4 main(float2 p) {
  float2 s = float2(0.0);
  for (int i = 0; i < 12; i++) {
    float n = float(i) - 5.5;
    float x = abs(n) / 6.0;
    float w = exp(-5.0 * x) * (1.0 - x * x);
    s.x += float(aux.eval(p + u1.xy * n).r) * w;
    s.y += float(aux.eval(p + u1.zw * n).g) * w;
  }
  // Straight sums: a power would make the stars of small lights weaker in a small preview than in the export.
  float l = 0.68 * (s.x + s.y) * u2.w * lightNear(p, u3, u4.x);
  float3 g = l * mix(u2.rgb, float3(1.0), 0.6 * smoothstep(0.4, 1.6, l));
  return lightSpill(float4(image.eval(p)), g, p) * half(cover(p, u0));
}`, 25, 2, EDGE, COLOR, HASH, LIGHT),

  softBloomSource: ownPixel(`
uniform float4 u0; // threshold
half4 main(float2 p) {
  float3 b = lightBright(float4(image.eval(p)), u0.x);
  return half4(half3(b), half(lightPeak(b)));
}`, COLOR, HASH, LIGHT),

  /** A diffusion filter: highlights melt into their surroundings, blacks lift, colours stay rich. */
  softBloom: program(`
uniform float4 u0; // amount
uniform float4 u1; // tint
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float3 wide = float3(aux.eval(p).rgb);
  float3 mid = float3(mask.eval(p).rgb);
  float3 g = wide * 1.25 + mid * 0.65;
  float l = luma(g);
  g = max(mix(float3(l), g, 1.3), 0.0) * u1.rgb;
  // Room for the light, or bright scenes turn into fog.
  c.rgb *= 1.0 - 0.18 * u0.x * smoothstep(0.0, 0.5, l);
  return lightSpill(c, g * u0.x, p);
}`, 1, 3, COLOR, HASH, LIGHT),

  /** Light that went through the film and came back from behind it: around highlights, not in them. */
  halation: program(`
uniform float4 u0; // amount, threshold
uniform float4 u1; // colour
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float own = lightPeak(lightBright(c, u0.y));
  float wide = lightPeak(float3(aux.eval(p).rgb));
  float tight = lightPeak(float3(mask.eval(p).rgb));
  float l = max(1.0 * wide + 1.3 * tight - 2.1 * own, 0.0) * u0.x;
  float3 g = l * mix(u1.rgb, u1.rgb + float3(0.25, 0.30, 0.10), smoothstep(0.35, 1.3, l));
  c.rgb *= 1.0 - (1.0 - u1.rgb) * (0.30 * min(u0.x, 1.5) * clamp(wide * 1.5 - own * 2.0, 0.0, 1.0));
  return lightSpill(c, g, p);
}`, 1, 3, COLOR, HASH, LIGHT),

  /** Outlines of brightness, colour and shape, in the two colours. */
  neonLines: program(`
uniform float4 u0; // rect
uniform float4 u1; // half the thickness
uniform float4 u2; // colour
uniform float4 u3; // second colour
uniform float4 u4; // gradient: direction.xy / extent, offset
half4 main(float2 p) {
  float2 o = float2(u1.x, 0.0);
  float q = u1.x * 0.7071;
  float4 l = float4(image.eval(edge(p - o.xy, u0)));
  float4 r = float4(image.eval(edge(p + o.xy, u0)));
  float4 t = float4(image.eval(edge(p - o.yx, u0)));
  float4 b = float4(image.eval(edge(p + o.yx, u0)));
  float4 lt = float4(image.eval(edge(p + float2(-q, -q), u0)));
  float4 rb = float4(image.eval(edge(p + float2(q, q), u0)));
  float4 rt = float4(image.eval(edge(p + float2(q, -q), u0)));
  float4 lb = float4(image.eval(edge(p + float2(-q, q), u0)));
  float4 a = abs(r - l);
  float4 e = abs(b - t);
  float4 f = abs(rb - lt);
  float4 g = abs(rt - lb);
  float4 m = sqrt((a * a + e * e + f * f + g * g) * 0.5);
  float d = max(max(m.r, m.g), max(m.b, m.a));
  float line = smoothstep(0.05, 0.50, d);
  float3 x = mix(u2.rgb, u3.rgb, smoothstep(0.0, 1.0, dot(p, u4.xy) + u4.z));
  return half4(half3(x * line), half(line)) * half(cover(p, u0));
}`, 8, 1, EDGE),

  neonEdges: program(`
uniform float4 u0; // amount, darken, see-through rest (cut-outs), glow
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 line = float4(mask.eval(p));
  float4 halo = float4(aux.eval(p));
  float4 rest = float4(c.rgb * (1.0 - u0.y), mix(c.a, c.a * (1.0 - u0.y), u0.z));
  // The tube is nearly white inside, the air around it takes the colour.
  float core = line.a * line.a;
  float3 g = halo.rgb * u0.w + line.rgb * 1.7 + core * core * 0.36;
  float4 n = float4(lightSpill(rest, g, p));
  return half4(mix(c, n, u0.x));
}`, 1, 3, COLOR, HASH, LIGHT),

  shineSweep: ownPixel(`
uniform float4 u0; // direction.xy, position, 1 / width
uniform float4 u1; // colour, amount
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = c.rgb / c.a;
  float d = (dot(p, u0.xy) - u0.z) * u0.w;
  float core = exp(-pow(abs(d) * 2.1, 3.0));
  float line = exp(-pow(abs(d + 1.35) * 7.0, 2.0)) * 0.6;
  float glint = min(core + line, 1.0);
  // On white there is nothing to brighten: shade beside the glint makes it show there too, as on metal.
  float shade = exp(-d * d * 0.42) * (1.0 - glint);
  float l = smoothstep(0.35, 1.0, luma(x));
  x *= 1.0 - (0.62 * shade * l * u1.w) * (1.0 - 0.35 * u1.rgb);
  x += (u1.rgb * 1.02 - x * lightPeak(u1.rgb)) * glint * u1.w * 0.96;
  x += (1.0 - x) * u1.rgb * exp(-d * d * 0.55) * 0.22 * u1.w * (1.0 - l);
  x = clamp(x, 0.0, 1.0);
  return half4(half3(x * c.a), half(c.a));
}`, COLOR, HASH, LIGHT),

  spotlight: ownPixel(`
uniform float4 u0; // pool.xy, 1 / radius, darkening
uniform float4 u1; // lamp.xy, beam direction.xy (length: 1 / distance to the pool)
uniform float4 u2; // colour
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 d = (p - u0.xy) * u0.z;
  float pool = 1.0 - smoothstep(0.72, 1.12, length(d * float2(1.0, 1.12)));
  // The beam: from the lamp to the pool, wider and weaker on the way.
  float2 v = p - u1.xy;
  float t = dot(v, u1.zw);
  float across = abs(v.x * u1.w - v.y * u1.z) / max(length(u1.zw), 1e-6) * u0.z;
  float w = max(t, 0.02) * 0.97;
  float beam = (1.0 - smoothstep(0.30, 1.05, across / w)) * smoothstep(0.0, 0.1, t);
  beam *= (1.0 - smoothstep(0.75, 1.15, t)) * mix(0.70, 0.36, clamp(t, 0.0, 1.0));
  float3 lit = c.rgb * mix(float3(1.0 - u0.w), 1.0 + (u2.rgb * 1.25 - 1.0) * u0.w, pool);
  lit += c.rgb * u2.rgb * beam * 0.5 * u0.w * (1.0 - pool);
  c.rgb = min(lit, c.a);
  float3 haze = u2.rgb * (beam * 0.55 + 0.07 * pool) * u0.w;
  return lightOn(c, haze, p);
}`, COLOR, HASH, LIGHT),

  windowLight: ownPixel(`
uniform float4 u0; // centre.xy, turn: cosine, sine
uniform float4 u1; // 1 / pane size, softness, darkening, light
uniform float4 u2; // colour, leaf shadows
uniform float4 u3; // leaf drift.xy
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 q = turn((p - u0.xy) * u1.x, u0.zw);
  q.x += q.y * 0.42;
  // Two panes wide, three high; the bars between them stay dark. Far edges are softer, as real shadows are.
  float soft = u1.y * (1.0 + 0.5 * clamp(q.y * 0.5 + 0.5, 0.0, 1.5));
  float2 a = abs(q);
  float2 outer = 1.0 - smoothstep(float2(1.0, 1.5) - soft, float2(1.0, 1.5) + soft, a);
  float bars = smoothstep(0.045 - soft * 0.5, 0.045 + soft, a.x);
  float row = abs(fract(q.y - 0.5 + 100.0) - 0.5);
  bars *= smoothstep(0.045 - soft * 0.5, 0.045 + soft, 0.5 - abs(row - 0.0));
  float light = outer.x * outer.y * bars;
  float leaves = noise(q * 2.3 + u3.xy) * 0.6 + noise(q * 5.1 - u3.yx + 7.0) * 0.4;
  light *= 1.0 - u2.w * (1.0 - smoothstep(0.34, 0.56 + soft, leaves));
  float3 lit = c.rgb * mix(float3(1.0) - u1.z * float3(1.0, 0.92, 0.80), 1.0 + u1.w * u2.rgb, light);
  c.rgb = min(lit, c.a);
  return lightOn(c, u2.rgb * light * u1.w * 0.24, p);
}`, COLOR, HASH, NOISE, TURN, LIGHT),

  rainbowLight: ownPixel(`
uniform float4 u0; // centre.xy, direction.xy
uniform float4 u1; // 1 / unit, 1 / width, position, amount
uniform float4 u2; // drift.xy
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 v = (p - u0.xy) * u1.x;
  float t = dot(v, float2(-u0.w, u0.z));
  float s = dot(v, u0.zw) - u1.z + 0.10 * t * t + 0.035 * (noise(float2(t * 1.6, 3.0) + u2.xy) - 0.5);
  float x = s * u1.y + 0.5;
  // Fine streaks along the light, as cut glass throws them.
  float n = noise(float2(s * u1.y * 7.0, t * 0.7) + u2.xy + 11.0);
  float m = noise(float2(s * u1.y * 2.0 + 40.0, t * 1.1) - u2.yx);
  float power = (0.45 + 0.75 * n) * (0.35 + 0.95 * smoothstep(0.2, 0.75, m));
  float3 g = lightSpectrum(x) * power;
  g += lightSpectrum((x - 1.45) * 1.9) * 0.45 * (0.4 + 0.8 * n);
  float white = lightBump((x + 0.12) * 5.0) * 0.35 * power;
  g = (g + white) * u1.w;
  // Coloured light multiplies as much as it adds, so it lies on things rather than over them, and shows on white.
  c.rgb = min(c.rgb * (1.0 + 0.9 * g), c.a) * (1.0 - 0.45 * min(float3(lightPeak(g)) - g, 1.0));
  return lightOn(c, g * 0.62, p);
}`, COLOR, HASH, NOISE, LIGHT),

  colorWash: ownPixel(`
uniform float4 u0; // direction.xy / extent, offset, amount
uniform float4 u1; // colour, softness
uniform float4 u2; // second colour
uniform float4 u3; // 1 / unit, drift.xy
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = c.rgb / c.a;
  float bend = noise(p * u3.x + u3.yz + 30.0) - 0.5;
  float t = dot(p, u0.xy) + u0.z + 0.35 * bend;
  float a = 1.0 - smoothstep(-0.5 * u1.w, 0.5 * u1.w + 0.02, t - 0.13 * min(u1.w, 0.6));
  float b = smoothstep(-0.5 * u1.w - 0.02, 0.5 * u1.w, t + 0.13 * min(u1.w, 0.6));
  float3 light = u1.rgb * a + u2.rgb * b;
  float l = luma(x);
  // Lamps with gels: the surface keeps its shading, highlights stay near white.
  float3 lit = mix(x, float3(l), 0.55) * (light * 1.55 + 0.10) + light * (0.10 + 0.16 * l);
  lit = mix(lit, float3(l), 0.30 * smoothstep(0.7, 1.0, l));
  x = clamp(mix(x, lit, u0.w) + lightDither(p, light), 0.0, 1.0);
  return half4(half3(x * c.a), half(c.a));
}`, COLOR, HASH, NOISE, LIGHT),

  bokehLights: ownPixel(`
uniform float4 u0; // centre.xy, 1 / cell of the large discs, amount
uniform float4 u1; // offset of the large layer.xy, of the small layer.xy
uniform float4 u2; // colour, density
uniform float4 u3; // second colour
uniform float4 u4; // twinkle phases.xy
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = (p - u0.xy) * u0.z;
  float3 g = bokehLayer(q + u1.xy, 3.0, u2.w, u4.xy, u2.rgb, u3.rgb) * 0.75;
  g += bokehLayer(float2(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y) * 1.9 + u1.zw, 101.0, u2.w * 0.8, u4.yx, u3.rgb, u2.rgb) * 0.6;
  g = 1.0 - exp(-2.4 * g);
  // Each disc also filters what is behind it, so its colour shows on a bright picture.
  c.rgb *= (1.0 - 0.20 * u0.w) * (1.0 - 0.55 * u0.w * (float3(lightPeak(g)) - g));
  return lightOn(c, g * u0.w, p);
}`, COLOR, HASH, LIGHT, BOKEH),

  waterLight: ownPixel(`
uniform float4 u0; // centre.xy, 1 / cell, amount
uniform float4 u1; // colour, water tint
uniform float4 u2; // turn of the points, drift.xy
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = (p - u0.xy) * u0.z;
  q += 0.22 * float2(sin(q.y * 2.3 + u2.x), cos(q.x * 2.1 + u2.x));
  float a = waterCells(q + u2.yz + 40.0, u2.x);
  float b = waterCells(float2(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y) * 1.35 - u2.zy + 80.0, -u2.x);
  // Bright where the points are far away: a net with knots. Two of them cross.
  float net = pow(a, 4.2) + pow(b, 4.2);
  net = 1.15 * (1.0 - exp(-0.75 * net - 1.1 * a * b * min(a, b)));
  float3 deep = c.rgb * mix(float3(1.0), float3(0.42, 0.80, 0.92), u1.w * u0.w);
  c.rgb = min(deep * (1.0 - 0.18 * u0.w + 0.9 * net * u0.w), c.a);
  return lightOn(c, u1.rgb * net * 0.62 * u0.w, p);
}`, COLOR, HASH, LIGHT, WATER),

  aurora: ownPixel(`
uniform float4 u0; // left, base line, 1 / width, 1 / height
uniform float4 u1; // colour, amount
uniform float4 u2; // second colour, darkening
uniform float4 u3; // three phases, ray drift
uniform float4 u4; // shape: 1 / ratio
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float x = (p.x - u0.x) * u0.z * u4.x;
  float y = (u0.y - p.y) * u0.w;
  float3 g = float3(0.0);
  for (int i = 0; i < 3; i++) {
    float n = float(i);
    float ph = i == 0 ? u3.x : (i == 1 ? u3.y : u3.z);
    float fold = x * (2.3 + 0.9 * n) + ph + n * 2.1;
    float base = -0.10 + 0.17 * n + 0.13 * sin(fold) + 0.06 * sin(fold * 2.3 + ph);
    float h = y - base;
    // Rays stand on the folds and crowd where the curtain turns.
    float along = x * (15.0 + 5.0 * n) + 2.2 * cos(fold);
    float rays = 0.35 + 0.65 * noise(float2(along, n * 7.0 + u3.w)) + 0.35 * noise(float2(along * 2.7 + 9.0, n * 5.0 - u3.w));
    float tall = 0.24 + 0.20 * noise(float2(along * 0.35, n * 3.0 + u3.w * 0.7));
    float i0 = smoothstep(-0.045, 0.035, h) * exp(-max(h, 0.0) / tall) * rays;
    i0 *= 0.45 + 0.55 * sin(fold * 0.7 + n + 1.0);
    float up = clamp(max(h, 0.0) / 0.55, 0.0, 1.0);
    g += mix(u1.rgb, u2.rgb, smoothstep(0.05, 0.85, up)) * max(i0, 0.0) * (1.0 - 0.22 * n);
  }
  g = 1.0 - exp(-1.9 * g);
  c.rgb *= 1.0 - u2.w * float3(1.0, 0.94, 0.78);
  c.rgb *= 1.0 - 0.7 * u1.w * (float3(lightPeak(g)) - g);
  return lightOn(c, g * u1.w, p);
}`, COLOR, HASH, NOISE, LIGHT),

  /** Three clear copies around the picture, as through a cut glass, their red, green and blue bent by different amounts. */
  prism: program(`
uniform float4 u0; // rect
uniform float4 u1; // green of the first copy.xy, amount, how much dark parts show in the copies
uniform float4 u2; // where red and blue are, relative to green
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float3 sum = float3(0.0);
  float3 top = float3(0.0);
  float ga = 0.0;
  float2 o = u1.xy;
  for (int i = 0; i < 3; i++) {
    float4 r = float4(image.eval(edge(p - o * u2.x, u0)));
    float4 m = float4(image.eval(edge(p - o, u0)));
    float4 b = float4(image.eval(edge(p - o * u2.y, u0)));
    float3 x = float3(r.r, m.g, b.b);
    sum += x;
    top = max(top, x);
    ga = max(ga, max(r.a, max(m.a, b.a)));
    // A third of a turn on.
    o = float2(-0.5 * o.x - 0.8660254 * o.y, 0.8660254 * o.x - 0.5 * o.y);
  }
  // Bright copies stand out like light, all of them show a little; plain areas stay as they are.
  float3 x = mix(c.rgb, sum / 3.0, u1.w * u1.z);
  x = max(x, top * 0.82 * u1.z);
  x += (1.0 - x) * top * 0.10 * u1.z;
  float a = min(max(max(c.a, ga * 0.82 * u1.z), lightPeak(x)), 1.0);
  return half4(half3(min(x, a)), half(a)) * half(cover(p, u0));
}`, 10, 1, EDGE, COLOR, HASH, LIGHT),

  beatFlash: ownPixel(`
uniform float4 u0; // colour, flash
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  // Overexposed first, then washed out by the light itself.
  float3 x = min(c.rgb * (1.0 + 1.8 * u0.w * (0.35 + 0.65 * u0.rgb)), c.a);
  x += (u0.rgb * c.a - x) * u0.w * u0.w * 0.9;
  return half4(half3(x), half(c.a));
}`),

  clubStrobe: ownPixel(`
uniform float4 u0; // left, 1 / width, flash, darkness between
uniform float4 u1; // light from the left
uniform float4 u2; // light from the right
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = c.rgb / c.a;
  float t = clamp((p.x - u0.x) * u0.y, 0.0, 1.0);
  float a = 1.0 - t;
  float3 light = u1.rgb * a * a + u2.rgb * t * t + 0.35 * (u1.rgb + u2.rgb) * a * t;
  float l = luma(x);
  float3 lit = mix(x, float3(l), 0.45) * light * 2.5 + light * (0.12 + 0.25 * l);
  float3 rest = x * (1.0 - u0.w);
  x = clamp(mix(rest, lit, u0.z) + lightDither(p, light), 0.0, 1.0);
  return half4(half3(x * c.a), half(c.a));
}`, COLOR, HASH, LIGHT),

  discoBall: ownPixel(`
uniform float4 u0; // centre.xy, 1 / cell, amount
uniform float4 u1; // shift of both layers.xy, colours, darkening
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = (p - u0.xy) * u0.z;
  float4 a = discoSpots(q, u1.x, 0.0, 0.42);
  float4 b = discoSpots(float2(0.97 * q.x + 0.24 * q.y, 0.97 * q.y - 0.24 * q.x) * 1.7 + 0.3, u1.y, 211.0, 0.36);
  float3 ca = mix(float3(1.0, 0.97, 0.90), toRgb(float3(a.z, 0.82, 1.0)), u1.z);
  float3 cb = mix(float3(1.0, 0.97, 0.90), toRgb(float3(b.z, 0.82, 1.0)), u1.z);
  float3 g = ca * a.x * (0.45 + 0.55 * a.y) + cb * b.x * (0.25 + 0.45 * b.y);
  c.rgb = min(c.rgb * (1.0 - u1.w + 1.5 * g * u0.w), c.a);
  return lightOn(c, g * 0.45 * u0.w, p);
}`, COLOR, HASH, HSV, LIGHT, DISCO),

  lightFlicker: ownPixel(`
uniform float4 u0; // hot spot.xy, 1 / half size.xy
uniform float4 u1; // brightness, unevenness
uniform float4 u2; // tint of the light
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 q = (p - u0.xy) * u0.zw;
  float e = u1.x * (1.0 + u1.y * (0.45 - 0.75 * smoothstep(0.0, 1.9, dot(q, q))));
  c.rgb *= mix(float3(1.0), u2.rgb, u2.w);
  c.rgb = min(c.rgb * min(e, 1.0), c.a);
  // Brighter than the picture: towards white, without clipping.
  return lightOn(c, max(e - 1.0, 0.0) * c.rgb * 1.2, p);
}`, COLOR, HASH, LIGHT),

  rgbPulse: program(`
uniform float4 u0; // rect
uniform float4 u1; // shift.xy, extra zoom of red and blue
uniform float4 u2; // centre.xy, 1 / zoom, light
half4 main(float2 p) {
  float2 d = (p - u2.xy) * u2.z;
  half4 r = image.eval(edge(u2.xy + d * (1.0 - u1.z) + u1.xy, u0));
  half4 g = image.eval(edge(u2.xy + d, u0));
  half4 b = image.eval(edge(u2.xy + d * (1.0 + u1.z) - u1.xy, u0));
  half4 c = half4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
  c.rgb = min(c.rgb * half(1.0 + u2.w), c.aaa);
  return c * half(cover(p, u0));
}`, 3, 1, EDGE),
} satisfies Record<string, ShaderSource>;
