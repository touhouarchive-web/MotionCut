/**
 * Reveals, edges and mattes. Most read only their own pixel. The *Box programs
 * do on a plain rectangle, by formula, what the others need a blur for.
 */
import { CHROMA, COLOR, HASH, NOISE, ownPixel, program, TURN, type ShaderSource } from '../program';

const RAMP = `
float revealRamp(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * (3.0 - 2.0 * x);
}
`;

const BOX = `
// Distance to the edge of a rounded rectangle, positive inside.
float revealSd(float2 p, float4 r, float radius) {
  float2 q = abs(p - 0.5 * (r.xy + r.zw)) - 0.5 * (r.zw - r.xy) + radius;
  return radius - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
}
`;

/** A blurred rectangle. */
const GAUSS = `
float revealPhi(float x) { return 0.5 + 0.5 * sign(x) * sqrt(1.0 - exp(-0.6366 * x * x)); }
float revealGauss(float2 p, float4 r, float s) {
  return (revealPhi((p.x - r.x) / s) - revealPhi((p.x - r.z) / s)) * (revealPhi((p.y - r.y) / s) - revealPhi((p.y - r.w) / s));
}
`;

/**
 * How far part `i` of a wipe in parts has got at `x`, both 0..1 along the way.
 * k: progress, delay per part, softness, steps (0 = none).
 */
const PART = `
float revealPart(float x, float i, float4 k) {
  float e = clamp(k.x - k.y * i, 0.0, 1.0);
  if (k.w > 0.5) { e = floor(e * k.w + 0.001) / k.w; }
  return revealRamp((e * (1.0 + k.z) - x) / k.z);
}
`;

const BLOCK = `
float revealBlock(float2 cell, float4 way, float4 k) {
  float along = clamp(dot(cell + 0.5, way.xy) + way.z, 0.0, 1.0);
  return clamp((k.x - mix(hash(cell + 31.0), along, way.w)) / k.y, 0.0, 1.0);
}
`;

const CHECK = `
float revealCheck(float2 g, float2 cell, float4 k) {
  float e = clamp(k.w - mod(cell.x + cell.y, 2.0), 0.0, 1.0);
  return revealRamp((e * (1.0 + k.z) - dot(g - cell - 0.5, k.xy) - 0.5) / k.z);
}
`;

const SHAPES = `
// Shapes about 1 in size, negative inside, y up.
float revealShape(float2 q, float kind) {
  if (kind < 0.5) { return length(q) - 1.0; }
  q.x = abs(q.x);
  if (kind < 1.5) { return (q.x + abs(q.y) - 1.0) * 0.70711; }
  if (kind < 2.5) {
    q.y = abs(q.y);
    q -= 2.0 * min(dot(float2(-0.866025, 0.5), q), 0.0) * float2(-0.866025, 0.5);
    q -= float2(clamp(q.x, -0.5, 0.5), 0.866025);
    return length(q) * sign(q.y);
  }
  if (kind < 3.5) {
    float2 a = float2(0.809017, -0.587785);
    float2 b = float2(-0.809017, -0.587785);
    q -= 2.0 * max(dot(a, q), 0.0) * a;
    q -= 2.0 * max(dot(b, q), 0.0) * b;
    q.x = abs(q.x);
    q.y -= 1.0;
    float2 s = 0.45 * float2(0.587785, 0.809017) - float2(0.0, 1.0);
    float h = clamp(dot(q, s) / dot(s, s), 0.0, 1.0);
    return length(q - s * h) * sign(q.y * s.x - q.x * s.y);
  }
  q = q * 0.62 + float2(0.0, 0.55);
  if (q.x + q.y > 1.0) { return (length(q - float2(0.25, 0.75)) - 0.353553) / 0.62; }
  float2 u = q - float2(0.0, 1.0);
  float2 v = q - 0.5 * max(q.x + q.y, 0.0);
  return sqrt(min(dot(u, u), dot(v, v))) * sign(q.x - q.y) / 0.62;
}
`;

/** Stripes of light on a glossy surface, 0..1 across the box. */
const SHEEN = `
float revealSheen(float2 p, float4 r) {
  float2 q = (p - r.xy) / max(r.zw - r.xy, 1.0);
  float t = q.x * 0.8 + q.y * 0.6;
  float a = smoothstep(0.30, 0.34, t) * (1.0 - smoothstep(0.50, 0.54, t));
  float b = smoothstep(0.59, 0.62, t) * (1.0 - smoothstep(0.65, 0.68, t));
  return max(a, 0.7 * b) * (1.0 - 0.45 * q.y) + 0.30 * (1.0 - smoothstep(0.0, 0.9, t));
}
`;

const LIT = `
// Light and shade on a surface, s from -1 to 1. Works on black and on white.
float3 revealLit(float3 x, float s) {
  return s > 0.0 ? x + (1.0 - x) * s * 0.75 : x * (1.0 + 0.72 * s);
}
`;

const TORN = `
float revealTorn(float2 q) {
  return 0.56 * noise(q) + 0.29 * noise(q * 2.7 + 11.0) + 0.15 * noise(q * 7.3 + 29.0);
}
`;

const STROKE = `
float revealStroke(float t, float v, float i, float4 k) {
  float back = mod(i, 2.0);
  float x = mix(t, 1.0 - t, back);
  float hair = 0.65 * noise(float2(v * 34.0, x * 2.6 + 7.0 * i)) + 0.35 * noise(float2(v * 90.0, x * 5.0 + 3.0 * i));
  float e = clamp(k.x - k.y * i, 0.0, 1.0);
  return smoothstep(0.0, k.w, e * (1.0 + k.z + k.w) - x - k.z * hair * hair);
}
`;

const HILLS = `
// Smooth noise 0..1 and its slope.
float3 revealHills(float2 p) {
  float2 i = floor(p);
  float2 f = p - i;
  float2 v = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float2 r = float2(hash(i + float2(1.0, 0.0)), hash(i + float2(0.0, 1.0))) - a;
  float k = hash(i + 1.0) - a - r.x - r.y;
  return float3(a + dot(r, v) + k * v.x * v.y, 6.0 * f * (1.0 - f) * (r + k * v.yx));
}
`;

const SPLIT = `
// Parts split along a border seen by this pixel: x the first, y the second, z how much of the second.
float3 revealSplit(float g, float px) {
  float b = floor(g + 0.5 * px);
  return float3(floor(g - 0.5 * px), b, clamp((g + 0.5 * px - b) / px, 0.0, 1.0));
}
`;

export const REVEAL_SHADERS = {
  linearWipe: ownPixel(`
uniform float4 u0; // direction.xy per softness, offset
half4 main(float2 p) { return image.eval(p) * half(revealRamp(u0.z - dot(p, u0.xy))); }`, RAMP),

  clockWipe: ownPixel(`
uniform float4 u0; // centre.xy, start angle, hands
uniform float4 u1; // progress, softness, 1 px at radius 1
half4 main(float2 p) {
  float2 d = p - u0.xy + 1e-3;
  float a = fract(fract((atan(d.y, d.x) - u0.z) * 0.15915494) * u0.w);
  float px = min(u1.z / max(length(d), 0.5), 0.5);
  float f = max(u1.y, 1.3 * px);
  float e = u1.x * (1.0 + f);
  float last = revealRamp((e - 1.0) / f);
  float m = mix(last, revealRamp((e - a) / f), clamp(a / px + 0.5, 0.0, 1.0));
  m = mix(m, revealRamp(e / f), clamp(0.5 - (1.0 - a) / px, 0.0, 1.0));
  return image.eval(p) * half(m);
}`, RAMP),

  irisReveal: ownPixel(`
uniform float4 u0; // centre.xy, 1 / size, 1 / softness, in sizes
uniform float4 u1; // turn.xy, shape
half4 main(float2 p) {
  float2 q = turn(p - u0.xy, u1.xy) * float2(u0.z, -u0.z);
  float k = floor(u1.z);
  float d = revealShape(q, k);
  if (u1.z - k > 0.002) { d = mix(d, revealShape(q, k + 1.0), u1.z - k); }
  return image.eval(p) * half(revealRamp(-d * u0.w));
}`, RAMP, TURN, SHAPES),

  blindsReveal: ownPixel(`
uniform float4 u0; // direction.xy per slat, offset, 1 px in slats
uniform float4 u1; // see revealPart
half4 main(float2 p) {
  float s = dot(p, u0.xy) + u0.z;
  float i = floor(s);
  float x = s - i;
  float m = mix(revealPart(1.0, i - 1.0, u1), revealPart(x, i, u1), clamp(x / u0.w + 0.5, 0.0, 1.0));
  m = mix(m, revealPart(0.0, i + 1.0, u1), clamp(0.5 - (1.0 - x) / u0.w, 0.0, 1.0));
  return image.eval(p) * half(m);
}`, RAMP, PART),

  burnDissolve: ownPixel(`
uniform float4 u0; // origin.xy, 1 / size, progress
uniform float4 u1; // fire colour, width of the burning edge in sizes
uniform float4 u2; // direction.xy, offset, one direction
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = (p - u0.xy) * u0.z;
  float3 a = revealHills(q);
  float3 b = revealHills(q * 2.6 + 13.0) * float3(1.0, 2.6, 2.6);
  float3 e = revealHills(q * 7.1 + 37.0) * float3(1.0, 7.1, 7.1);
  float3 n = (a * 0.74 + b * 0.19 + e * 0.07) * 1.7 - float3(0.35, 0.0, 0.0);
  n = mix(n, float3(0.78 * clamp(dot(p, u2.xy) + u2.z, 0.0, 1.0), 0.78 * u2.xy / u0.z) + 0.22 * n, u2.w);
  // The noise as a distance to the edge, so the edge is as wide everywhere.
  float d = (u0.w - n.x) / max(length(n.yz), 0.35);
  float m = clamp(d / u0.z + 0.5, 0.0, 1.0);
  float3 x = float3(c.rgb) / float(c.a);
  if (u1.w > 0.0) {
    float t = d / (u1.w * (0.45 + 1.1 * b.x));
    // From the hole inwards: white hot, glowing, charred, scorched.
    float3 fire = mix(float3(1.0, 0.93, 0.70), u1.rgb, smoothstep(0.02, 0.20, t));
    fire = mix(fire, u1.rgb * float3(0.45, 0.16, 0.10), smoothstep(0.20, 0.42, t));
    x *= mix(float3(0.10, 0.07, 0.06), float3(1.0), smoothstep(0.35, 1.0, t));
    x = mix(fire, x, smoothstep(0.30, 0.46, t));
  }
  return half4(half3(clamp(x, 0.0, 1.0)), 1.0) * c.a * half(m);
}`, HASH, HILLS),

  blockDissolve: ownPixel(`
uniform float4 u0; // centre.xy, 1 / block size
uniform float4 u1; // direction.xy per block, offset, one direction
uniform float4 u2; // progress, fade
half4 main(float2 p) {
  float2 g = (p - u0.xy) * u0.z;
  float3 sx = revealSplit(g.x, u0.z);
  float3 sy = revealSplit(g.y, u0.z);
  float a = mix(revealBlock(float2(sx.x, sy.x), u1, u2), revealBlock(float2(sx.y, sy.x), u1, u2), sx.z);
  float b = mix(revealBlock(float2(sx.x, sy.y), u1, u2), revealBlock(float2(sx.y, sy.y), u1, u2), sx.z);
  return image.eval(p) * half(mix(a, b, sy.z));
}`, HASH, SPLIT, BLOCK),

  checkerWipe: ownPixel(`
uniform float4 u0; // centre.xy, 1 / cell size
uniform float4 u1; // direction.xy per cell, softness, progress 0..2
half4 main(float2 p) {
  float2 g = (p - u0.xy) * u0.z;
  float3 sx = revealSplit(g.x, u0.z);
  float3 sy = revealSplit(g.y, u0.z);
  float a = mix(revealCheck(g, float2(sx.x, sy.x), u1), revealCheck(g, float2(sx.y, sy.x), u1), sx.z);
  float b = mix(revealCheck(g, float2(sx.x, sy.y), u1), revealCheck(g, float2(sx.y, sy.y), u1), sx.z);
  return image.eval(p) * half(mix(a, b, sy.z));
}`, RAMP, SPLIT, CHECK),

  rowReveal: ownPixel(`
uniform float4 u0; // left, 1 / width (negative from the right), top, 1 / line height
uniform float4 u1; // see revealPart
uniform float4 u2; // last line
half4 main(float2 p) {
  float x = clamp((p.x - u0.x) * u0.y, 0.0, 1.0);
  float3 s = revealSplit((p.y - u0.z) * u0.w, u0.w);
  float a = revealPart(x, clamp(s.x, 0.0, u2.x), u1);
  float b = revealPart(x, clamp(s.y, 0.0, u2.x), u1);
  return image.eval(p) * half(mix(a, b, s.z));
}`, RAMP, PART, SPLIT),

  dotReveal: ownPixel(`
uniform float4 u0; // centre.xy, 1 / dot spacing, softness in dots
uniform float4 u1; // direction.xy per dot, offset
uniform float4 u2; // progress, part of it that depends on the place
half4 main(float2 p) {
  // A grid on its corner, like print.
  float2 g = (p - u0.xy) * u0.z * 0.70711;
  g = float2(g.x - g.y, g.x + g.y);
  float2 b = floor(g - 0.5);
  float m = 0.0;
  for (int k = 0; k < 4; k++) {
    float row = floor(float(k) * 0.5);
    float2 at = b + float2(float(k) - 2.0 * row, row) + 0.5;
    float q = clamp(u2.x - u2.y * clamp(dot(at, u1.xy) + u1.z, 0.0, 1.0), 0.0, 1.0);
    m = max(m, (pow(q, 0.7) * (0.70711 + u0.w) - length(g - at)) / u0.w);
  }
  return image.eval(p) * half(revealRamp(m));
}`, RAMP),

  brushReveal: ownPixel(`
uniform float4 u0; // along.xy, offset
uniform float4 u1; // across.xy, offset, 1 px in strokes
uniform float4 u2; // progress, delay per stroke, dry brush, softness
uniform float4 u3; // last stroke
half4 main(float2 p) {
  float t = clamp(dot(p, u0.xy) + u0.z, 0.0, 1.0);
  float v = dot(p, u1.xy) + u1.z;
  // Neither straight nor smooth where two strokes meet.
  float at = v + (noise(float2(t * 5.0, floor(v + 0.5) * 9.0)) - 0.5) * 0.30 + (noise(float2(t * 70.0, v * 14.0)) - 0.5) * 0.09;
  float3 s = revealSplit(at, u1.w);
  float a = revealStroke(t, v, clamp(s.x, 0.0, u3.x), u2);
  float b = revealStroke(t, v, clamp(s.y, 0.0, u3.x), u2);
  return image.eval(p) * half(mix(a, b, s.z));
}`, HASH, NOISE, SPLIT, STROKE),

  scanReveal: ownPixel(`
uniform float4 u0; // direction.xy, offset, 1 / glow size
uniform float4 u1; // light colour, 1 / half line width (0 = no line)
uniform float4 u2; // 2 pi / distance of the raster lines
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = float3(c.rgb) / float(c.a);
  float d = u0.z - dot(p, u0.xy);
  float seen = smoothstep(-0.8, 0.8, d);
  float halo = exp(-abs(d) * u0.w);
  // In front of the line the picture appears as light only.
  float ahead = (1.0 - seen) * halo * (0.72 + 0.28 * sin(d * u2.x));
  float light = 0.25 + 0.95 * dot(x, float3(0.2126, 0.7152, 0.0722));
  float3 rgb = x * seen + u1.rgb * (seen * halo * 0.75 + ahead * light);
  float a = max(seen, ahead * min(light, 1.0));
  if (u1.w > 0.0) {
    float core = exp(-d * d * u1.w * u1.w);
    rgb = mix(rgb, mix(u1.rgb, float3(1.0), 0.8), core);
    a = max(a, core);
  }
  return half4(half3(min(rgb, a)), half(a)) * c.a;
}`),

  blink: ownPixel(`
uniform float4 u0; // opacity
half4 main(float2 p) { return image.eval(p) * half(u0.x); }`),

  gradientFade: ownPixel(`
uniform float4 u0; // direction.xy, offset, both ends
uniform float4 u1; // amount, start, 1 / length
half4 main(float2 p) {
  float t = dot(p, u0.xy) + u0.z;
  t = mix(t, abs(2.0 * t - 1.0), u0.w);
  return image.eval(p) * half(1.0 - u1.x * revealRamp((t - u1.y) * u1.z));
}`, RAMP),

  /** aux: a wide blur of the picture, mask: a tight one. */
  outerGlow: program(`
uniform float4 u0; // colour, strength
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float g = 1.35 * float(aux.eval(p).a) + 0.45 * float(mask.eval(p).a);
  g = 1.0 - exp(-g * u0.w * 1.5);
  g = max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.002, g), 0.0);
  // At its strongest right up to the outline, or a dark line shows between them.
  g = mix(g, 1.0, c.a) * (1.0 - c.a);
  return half4(c + float4(u0.rgb, 1.0) * g);
}`, 1, 3, HASH),

  outerGlowBox: program(`
uniform float4 u0; // content rect
uniform float4 u1; // colour, strength
uniform float4 u2; // wide blur, tight blur
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float g = 1.35 * revealGauss(p, u0, u2.x) + 0.45 * revealGauss(p, u0, u2.y);
  g = 1.0 - exp(-g * u1.w * 1.5);
  g = max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.002, g), 0.0);
  // At its strongest right up to the outline, or a dark line shows between them.
  g = mix(g, 1.0, c.a) * (1.0 - c.a);
  return half4(c + float4(u1.rgb, 1.0) * g);
}`, 1, 1, HASH, GAUSS),

  /** Inner glow and inner shadow. aux: a blur of the picture. */
  edgeInside: program(`
uniform float4 u0; // colour, strength
uniform float4 u1; // shift.xy, gain, power
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float s = clamp((1.0 - float(aux.eval(p - u1.xy).a)) * u1.z + (hash(floor(p) + 512.0) - 0.5) / 255.0, 0.0, 1.0);
  s = min(pow(s, u1.w) * u0.w, 1.0);
  return half4(mix(c.rgb, half3(u0.rgb) * c.a, half(s)), c.a);
}`, 1, 2, HASH),

  edgeInsideBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // colour, strength
uniform float4 u2; // shift.xy, gain, power
uniform float4 u3; // blur
half4 main(float2 p) {
  half4 c = image.eval(p);
  float s = clamp((1.0 - revealGauss(p - u2.xy, u0, u3.x)) * u2.z + (hash(floor(p) + 512.0) - 0.5) / 255.0, 0.0, 1.0);
  s = min(pow(s, u2.w) * u1.w, 1.0);
  return half4(mix(c.rgb, half3(u1.rgb) * c.a, half(s)), c.a);
}`, HASH, GAUSS),

  /** Pulls the shape along a line, fainter with the distance. Runs in passes, each twelve times coarser. */
  longShadowSweep: program(`
uniform float4 u0; // step.xy, fade per step
half4 main(float2 p) {
  float v = 0.0;
  for (int i = 0; i < 12; i++) {
    v = max(v, float(image.eval(p - u0.xy * float(i)).a) - u0.z * float(i));
  }
  return half4(half(v));
}`, 12),

  longShadow: program(`
uniform float4 u0; // colour, opacity
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float s = float(aux.eval(p).a);
  s = clamp(s + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.004, s), 0.0, 1.0) * u0.w * (1.0 - c.a);
  return half4(c + float4(u0.rgb, 1.0) * s);
}`, 1, 2, HASH),

  /** The same for a solid block: alpha is its outline, red how near the front it is. */
  extrudeSweep: program(`
uniform float4 u0; // step.xy, depth per step, first pass
half4 main(float2 p) {
  float near = 0.0;
  float a = 0.0;
  for (int i = 0; i < 12; i++) {
    float4 c = float4(image.eval(p - u0.xy * float(i)));
    float d = u0.w > 0.5 ? step(0.2, c.a) : c.r / max(c.a, 0.004);
    near = max(near, (d - u0.z * float(i)) * step(0.02, d));
    a = max(a, c.a);
  }
  return half4(half(near * a), 0.0, 0.0, half(a));
}`, 12),

  /** aux: the swept outline, mask: a slight blur of the picture, for smooth normals. */
  extrude: program(`
uniform float4 u0; // side colour, shading
uniform float4 u1; // depth.xy, 1 / depth range, px between samples
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 s = float4(aux.eval(p));
  if (c.a >= 1.0 || s.a <= 0.0) { return half4(c); }
  float far = clamp((1.0 - s.r / max(s.a, 0.004)) * u1.z, 0.0, 1.0);
  // The edge of the front that this side belongs to, and which way it faces.
  float2 q = p - u1.xy * far;
  float2 n = -float2(
    float(mask.eval(q + float2(u1.w, 0.0)).a) - float(mask.eval(q - float2(u1.w, 0.0)).a),
    float(mask.eval(q + float2(0.0, u1.w)).a) - float(mask.eval(q - float2(0.0, u1.w)).a));
  float l = length(n);
  float lit = l > 0.05 ? dot(n / l, float2(0.55, -0.83)) : 0.0;
  float3 side = revealLit(u0.rgb, clamp((0.62 * lit - 0.12 - 0.35 * far) * u0.w, -1.0, 1.0));
  return half4(c + float4(side, 1.0) * s.a * (1.0 - c.a));
}`, 4, 3, LIT),

  /** aux: a blur of the picture, read as the distance to its outline. */
  bevel: program(`
uniform float4 u0; // to the light.xy, strength, softness
uniform float4 u1; // blur, 1 / size, px between samples
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float2 g = float2(
    float(aux.eval(p + float2(u1.z, 0.0)).a) - float(aux.eval(p - float2(u1.z, 0.0)).a),
    float(aux.eval(p + float2(0.0, u1.z)).a) - float(aux.eval(p - float2(0.0, u1.z)).a));
  float b = clamp(float(aux.eval(p).a), 0.02, 0.985);
  float t = log(b / (1.0 - b)) * 0.5875 * u1.x * u1.y;
  float l = length(g);
  // Ridges and flat parts have no slope.
  float slope = (1.0 - smoothstep(0.75 - 0.75 * u0.w, 1.02, t)) * smoothstep(0.0, 0.12, l);
  float s = -dot(g / max(l, 1e-4), u0.xy) * slope * u0.z;
  float3 x = revealLit(float3(c.rgb) / float(c.a), s);
  return half4(half3(x) * c.a, c.a);
}`, 6, 2, LIT),

  bevelBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // to the light.xy, strength, softness
uniform float4 u2; // 1 / size
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float2 q = p - 0.5 * (u0.xy + u0.zw);
  float2 d = 0.5 * (u0.zw - u0.xy) - abs(q);
  float2 side = sign(q) * u1.xy;
  // The two slopes meet in a mitre.
  float facing = mix(side.x, side.y, clamp(d.x - d.y + 0.5, 0.0, 1.0));
  float t = min(d.x, d.y) * u2.x;
  float slope = 1.0 - smoothstep(1.0 - u1.w - 1.2 * u2.x, 1.0, t);
  float3 x = revealLit(float3(c.rgb) / float(c.a), facing * slope * u1.z);
  return half4(half3(x) * c.a, c.a);
}`, LIT),

  /** aux: the grown picture. The print sinks a little into its border, so white on white can be read. */
  stickerBorder: program(`
uniform float4 u0; // border colour
uniform float4 u1; // px to the samples, and diagonally
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float n = float(image.eval(p + float2(u1.x, 0.0)).a) + float(image.eval(p - float2(u1.x, 0.0)).a)
          + float(image.eval(p + float2(0.0, u1.x)).a) + float(image.eval(p - float2(0.0, u1.x)).a)
          + float(image.eval(p + u1.yy).a) + float(image.eval(p - u1.yy).a)
          + float(image.eval(p + float2(u1.y, -u1.y)).a) + float(image.eval(p - float2(u1.y, -u1.y)).a);
  float a = max(float(aux.eval(p).a), c.a) * (1.0 - c.a);
  return half4(c + float4(u0.rgb * (1.0 - 0.06 * min(n, 4.0)), 1.0) * a);
}`, 9, 2),

  sticker: ownPixel(`
uniform float4 u0; // area of the sheen
uniform float4 u1; // sheen
half4 main(float2 p) {
  half4 c = image.eval(p);
  return half4(mix(c.rgb, half3(c.a), half(revealSheen(p, u0) * u1.x)), c.a);
}`, SHEEN),

  /** A plain picture becomes a print: the border lies on it, not around it. */
  stickerBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // border colour, sheen
uniform float4 u2; // border, outer radius, inner radius
half4 main(float2 p) {
  half4 c = image.eval(p);
  float edge = clamp(revealSd(p, u0, u2.y) + 0.5, 0.0, 1.0);
  float4 inside = float4(u0.xy + u2.x, u0.zw - u2.x);
  float pic = u2.x < 0.05 ? 1.0 : clamp(revealSd(p, inside, u2.z) + 0.5, 0.0, 1.0);
  float3 x = mix(u1.rgb, float3(c.rgb), pic);
  x = mix(x, float3(1.0), revealSheen(p, u0) * u1.w);
  return half4(half3(x), 1.0) * c.a * half(edge);
}`, BOX, SHEEN),

  /** aux: the picture grown by the inner width, mask: by both. */
  doubleOutline: program(`
uniform float4 u0; // inner colour
uniform float4 u1; // outer colour
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float a = max(float(aux.eval(p).a), c.a);
  float b = max(float(mask.eval(p).a), a);
  c += float4(u0.rgb, 1.0) * u0.a * a * (1.0 - c.a);
  return half4(c + float4(u1.rgb, 1.0) * u1.a * b * (1.0 - a));
}`, 1, 3),

  doubleOutlineBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // inner colour
uniform float4 u2; // outer colour
uniform float4 u3; // both widths, outer width
half4 main(float2 p) {
  half4 c = image.eval(p);
  float d = revealSd(p, u0, 0.0);
  half3 x = mix(half3(u1.rgb), half3(u2.rgb), half(clamp(u3.y - d + 0.5, 0.0, 1.0)));
  return half4(mix(c.rgb, x * c.a, half(clamp(u3.x - d + 0.5, 0.0, 1.0))), c.a);
}`, BOX),

  /** aux: the grown picture. */
  hollowOutline: program(`
uniform float4 u0; // colour
uniform float4 u1; // picture inside
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  return half4(c * u1.x + float4(u0.rgb, 1.0) * u0.a * float(aux.eval(p).a) * (1.0 - c.a));
}`, 1, 2),

  hollowOutlineBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // colour
uniform float4 u2; // width, picture inside
half4 main(float2 p) {
  half4 c = image.eval(p);
  float a = clamp(u2.x - revealSd(p, u0, 0.0) + 0.5, 0.0, 1.0);
  return mix(c * half(u2.y), half4(half3(u1.rgb), 1.0) * c.a, half(a));
}`, BOX),

  /** What the grown picture (aux) adds to the outline. */
  neonRing: program(`
uniform float4 u0; // unused
half4 main(float2 p) { return aux.eval(p).aaaa * (1.0 - image.eval(p).a); }`, 1, 2),

  /** aux: the ring, a little soft; mask: its light. */
  neonTube: program(`
uniform float4 u0; // colour, light
uniform float4 u1; // glow gain, picture inside, light on the picture
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float t = float(aux.eval(p).a);
  float g = float(mask.eval(p).a);
  g = 1.0 - exp(-max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.002, g), 0.0) * u1.x * u0.w);
  float tube = smoothstep(0.10, 0.42, t);
  // Unlit glass is dull; lit, its middle burns white.
  float3 glass = mix(u0.rgb * 0.30 + 0.06, mix(u0.rgb, float3(1.0), 0.92 * smoothstep(0.42, 0.72, t)), min(u0.w, 1.0));
  c *= u1.y;
  c = float4(min(c.rgb + u0.rgb * g * (1.0 - c.rgb), 1.0), c.a + g * (1.0 - c.a));
  return half4(mix(c, float4(glass, 1.0), tube));
}`, 1, 3, HASH),

  /** On a plain picture the tube is a frame in front of it. */
  neonTubeBox: ownPixel(`
uniform float4 u0; // rect of the tube
uniform float4 u1; // colour, light
uniform float4 u2; // radius, half width, 1 / glow size, glow strength
uniform float4 u3; // picture inside
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float cut = c.a;
  float d = abs(revealSd(p, u0, u2.x));
  float t = d / u2.y;
  float g = u2.w * (0.55 * exp(-d * u2.z * 4.0) + 0.42 * exp(-d * u2.z * 1.3));
  g = clamp((1.0 - exp(-g * u1.w * 1.5)) + (hash(floor(p) + 512.0) - 0.5) / 255.0, 0.0, 1.0);
  float3 glass = mix(u1.rgb * 0.30 + 0.06, mix(float3(1.0), u1.rgb, smoothstep(0.25, 0.85, t)), min(u1.w, 1.0));
  c *= u3.x;
  c = float4(min(c.rgb + u1.rgb * g * (1.0 - c.rgb), 1.0), c.a + g * (1.0 - c.a));
  return half4(mix(c, float4(glass, 1.0), clamp(u2.y - d + 0.5, 0.0, 1.0)) * cut);
}`, HASH, BOX),

  gradientFill: ownPixel(`
uniform float4 u0; // direction.xy, offset, amount
uniform float4 u1; // first colour, keep detail
uniform float4 u2; // second colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = float3(c.rgb) / float(c.a);
  float t = revealRamp(dot(p, u0.xy) + u0.z);
  // Mixed as light, so the middle of two strong colours isn't muddy.
  float3 g = toGamma(mix(toLinear(u1.rgb), toLinear(u2.rgb), t));
  float l = luma(x);
  // White becomes exactly the gradient, so white text shows the colours that were picked.
  g = clamp(g * mix(1.0, pow(max(l, 0.0), 0.65), u1.w) + (hash(floor(p) + 512.0) - 0.5) / 255.0, 0.0, 1.0);
  return half4(half3(mix(x, g, u0.w)) * c.a, c.a);
}`, RAMP, COLOR, HASH),

  /** Both outlines, of the paper and of the print on it, are the picture's own, pushed about by noise. */
  roughEdges: program(`
uniform float4 u0; // origin.xy, 1 / detail size, roughness
uniform float4 u1; // paper colour, paper edge
uniform float4 u2; // seed, 1 / fibre size
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float2 q = (p - u0.xy) * u0.z + u2.x;
  float2 d = p + (float2(revealTorn(q), revealTorn(q + 57.0)) - 0.5) * 1.7 * u0.w;
  float paper = float(image.eval(d).a);
  float pic = min(c.a, paper);
  if (u1.w > 0.0) {
    float w = u1.w * (0.25 + 1.5 * revealTorn(q * 1.7 + 91.0));
    pic = min(pic, min(min(float(image.eval(d + float2(w, 0.0)).a), float(image.eval(d - float2(w, 0.0)).a)),
                       min(float(image.eval(d + float2(0.0, w)).a), float(image.eval(d - float2(0.0, w)).a))));
  }
  paper = mix(min(paper, c.a), paper, clamp(u1.w, 0.0, 1.0));
  float fibre = 0.90 + 0.10 * noise((p - u0.xy) * u2.y);
  return half4(c / max(c.a, 0.004) * pic + float4(u1.rgb * fibre, 1.0) * max(paper - pic, 0.0));
}`, 6, 1, HASH, NOISE, TORN),

  roughEdgesBox: ownPixel(`
uniform float4 u0; // origin.xy, 1 / detail size, roughness
uniform float4 u1; // paper colour, paper edge
uniform float4 u2; // seed, 1 / fibre size
uniform float4 u3; // content rect
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float d = revealSd(p, u3, 0.0);
  if (d > 2.0 * (u0.w + u1.w) + 1.0) { return half4(c); }
  float2 q = (p - u0.xy) * u0.z + u2.x;
  d -= u0.w * 1.5 * max(revealTorn(q) - 0.12, 0.0);
  float w = u1.w * (0.25 + 1.5 * revealTorn(q * 1.7 + 91.0));
  float fibre = 0.90 + 0.10 * noise((p - u0.xy) * u2.y);
  float3 x = mix(u1.rgb * fibre * c.a, c.rgb, u1.w > 0.0 ? clamp(d - w + 0.5, 0.0, 1.0) : 1.0);
  return half4(float4(x, c.a) * clamp(d + 0.5, 0.0, 1.0));
}`, HASH, NOISE, BOX, TORN),

  /** aux: a blur of the picture. */
  softEdges: program(`
uniform float4 u0; // amount
half4 main(float2 p) {
  float m = revealRamp(2.0 * float(aux.eval(p).a) - 1.0);
  return image.eval(p) * half(mix(1.0, m, u0.x));
}`, 1, 2, RAMP),

  softEdgesBox: ownPixel(`
uniform float4 u0; // content rect
uniform float4 u1; // blur, amount
half4 main(float2 p) {
  float m = revealRamp(2.0 * revealGauss(p, u0, u1.x) - 1.0);
  return image.eval(p) * half(mix(1.0, m, u1.y));
}`, RAMP, GAUSS),

  roundCorners: ownPixel(`
uniform float4 u0; // rect
uniform float4 u1; // radius, power of the curve, 1 / softness
half4 main(float2 p) {
  float2 q = abs(p - 0.5 * (u0.xy + u0.zw)) - 0.5 * (u0.zw - u0.xy) + u1.x;
  float2 k = max(q, 0.0) / max(u1.x, 1e-3);
  float d = u1.x * (1.0 - pow(pow(k.x, u1.y) + pow(k.y, u1.y) + 1e-9, 1.0 / u1.y)) - min(max(q.x, q.y), 0.0);
  return image.eval(p) * half(revealRamp((d + 0.7) * u1.z));
}`, RAMP),

  lumaKey: ownPixel(`
uniform float4 u0; // start, 1 / softness, remove the light
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float l = clamp(luma(float3(c.rgb) / float(c.a)), 0.0, 1.0);
  return c * half(revealRamp((mix(l, 1.0 - l, u0.z) - u0.x) * u0.y));
}`, RAMP, COLOR),

  colorRangeKey: ownPixel(`
uniform float4 u0; // key colour as lightness, green-red, blue-yellow
uniform float4 u1; // range, 1 / softness, keep only this
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = toLinear(clamp(float3(c.rgb) / float(c.a), 0.0, 1.0));
  float3 s = pow(float3(dot(x, float3(0.4122, 0.5363, 0.0515)), dot(x, float3(0.2119, 0.6807, 0.1074)), dot(x, float3(0.0883, 0.2817, 0.6300))) + 1e-5, float3(0.33333));
  float3 lab = float3(dot(s, float3(0.2105, 0.7936, -0.0041)), dot(s, float3(1.9780, -2.4286, 0.4506)), dot(s, float3(0.0259, 0.7828, -0.8087)));
  // Light changes over a surface more than its hue does.
  float m = revealRamp((length((lab - u0.xyz) * float3(0.55, 1.7, 1.7)) - u1.x) * u1.y);
  return c * half(mix(m, 1.0 - m, u1.z));
}`, RAMP, COLOR),

  spillRemover: ownPixel(`
uniform float4 u0; // direction of the colour in Cb and Cr, amount, range
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return half4(0.0); }
  float3 x = float3(c.rgb) / float(c.a);
  float2 uv = chroma(x);
  float along = dot(uv, u0.xy);
  float across = abs(dot(uv, float2(-u0.y, u0.x)));
  float s = max(along - across * u0.w, 0.0) * u0.z;
  uv -= u0.xy * s;
  float y = dot(x, float3(0.2126, 0.7152, 0.0722));
  x = clamp(float3(y + 1.5748 * uv.y, y - 0.1873 * uv.x - 0.4681 * uv.y, y + 1.8556 * uv.x), 0.0, 1.0);
  return half4(half3(x) * c.a, c.a);
}`, CHROMA),

  /** aux: a blur of the picture, read as the distance to its outline. */
  matteCleaner: program(`
uniform float4 u0; // blur, choke, 1 / softness
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 b = float4(aux.eval(p));
  float a = clamp(b.a, 0.004, 0.996);
  float d = log(a / (1.0 - a)) * 0.5875 * u0.x;
  float m = revealRamp((d - u0.y) * u0.z + 0.5);
  // Where the outline moves out there is no picture: its nearest colours go on.
  float3 x = mix(b.rgb / max(b.a, 0.004), c.rgb / max(c.a, 0.004), smoothstep(0.4, 1.0, c.a));
  return half4(half3(clamp(x, 0.0, 1.0) * m), half(m));
}`, 1, 2, RAMP),

  invertAlpha: ownPixel(`
uniform float4 u0; // area
uniform float4 u1; // colour
uniform float4 u2; // radius
half4 main(float2 p) {
  float m = clamp(revealSd(p, u0, u2.x) + 0.5, 0.0, 1.0) * u1.a;
  return half4(half3(u1.rgb), 1.0) * (1.0 - image.eval(p).a) * half(m);
}`, BOX),

  cropEdges: ownPixel(`
uniform float4 u0; // rect
uniform float4 u1; // 1 / feather
half4 main(float2 p) {
  float2 d = min(p - u0.xy, u0.zw - p);
  return image.eval(p) * half(revealRamp((d.x + 0.6) * u1.x) * revealRamp((d.y + 0.6) * u1.x));
}`, RAMP),
} satisfies Record<string, ShaderSource>;
