/**
 * Warps. Each works out where a pixel comes from (`q`) and how much of the picture it covers there (`jx`, `jy`: how `q`
 * changes to the next pixel right and down). Where the picture shrinks, the samples spread over that area, so fine
 * detail doesn't flicker; where it doesn't, they fall together and the picture stays as sharp as it was.
 */
import { EDGE, HASH, program, TURN, type ShaderSource } from '../program';

/** Needs EDGE. */
const WARP = `
// Outside an opaque picture its mirror image goes on: warps then never show a gap or smeared edge pixels.
float2 dsMirror(float2 p, float4 r) {
  if (r.z <= r.x) { return p; }
  float2 s = r.zw - r.xy;
  float2 q = mod(p - r.xy, 2.0 * s);
  return clamp(r.xy + s - abs(q - s), r.xy + 1.0, r.zw - 1.0);
}
// What sampling between pixels doesn't cover yet of a step of this length.
float2 dsWiden(float2 j) {
  float l = max(dot(j, j), 1.0);
  return j * min(sqrt(1.0 - 1.0 / l), 10.0 / sqrt(l));
}
half4 dsTap(float2 q, float2 jx, float2 jy, float4 r) {
  float2 x = dsWiden(jx);
  float2 y = dsWiden(jy);
  float2 a = 0.375 * x + 0.125 * y;
  float2 b = 0.125 * x - 0.375 * y;
  return 0.25 * (image.eval(dsMirror(q + a, r)) + image.eval(dsMirror(q - a, r)) + image.eval(dsMirror(q + b, r)) + image.eval(dsMirror(q - b, r)));
}
// The same with twice the samples, for warps that shrink the picture a lot.
half4 dsTap8(float2 q, float2 jx, float2 jy, float4 r) {
  float2 x = dsWiden(jx);
  float2 y = dsWiden(jy);
  half4 s = half4(0.0);
  for (int i = 0; i < 8; i++) {
    float t = float(i);
    s += image.eval(dsMirror(q + x * ((t + 0.5) / 8.0 - 0.5) + y * (fract(t * 0.375 + 0.0625) - 0.5), r)) * 0.125;
  }
  return s;
}
// 1 inside the picture, 0 outside, soft over one pixel of the output.
float dsInside(float2 q, float2 jx, float2 jy, float4 r) {
  if (r.z <= r.x) { return 1.0; }
  float2 w = max(sqrt(float2(jx.x * jx.x + jy.x * jy.x, jx.y * jx.y + jy.y * jy.y)), 0.05);
  float2 d = clamp(min(q - r.xy, r.zw - q) / w + 0.5, 0.0, 1.0);
  return d.x * d.y;
}
// Lightens (up to 1) or darkens (down to -1).
half4 dsLight(half4 c, float s) {
  return s > 0.0 ? half4(c.rgb + (c.a - c.rgb) * half(min(s, 1.0)), c.a) : half4(c.rgb * half(1.0 + max(s, -1.0)), c.a);
}
`;

/** Smooth random directions that keep turning; seamless when `turn` goes from 0 to 1. Repeats after 64 cells. */
const FLOW = `
float2 dsFlow(float2 p, float turn, inout float2 jx, inout float2 jy) {
  float2 i = floor(p);
  float2 f = p - i;
  float2 s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float2 ds = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float2 v = float2(0.0);
  for (int k = 0; k < 4; k++) {
    float2 o = float2(mod(float(k), 2.0), floor(float(k) * 0.5));
    float h = hash(mod(i + o, 64.0) + 0.5);
    float speed = (floor(fract(h * 7.31) * 4.0) + 2.0) * (fract(h * 23.7) < 0.5 ? -1.0 : 1.0);
    float a = 6.2831853 * (h + turn * speed);
    float2 g = float2(cos(a), sin(a));
    float2 d = f - o;
    float2 e = float2(dot(g, d), g.x * d.y - g.y * d.x);
    float2 w = mix(1.0 - s, s, o);
    float2 dw = ds * (2.0 * o - 1.0);
    v += w.x * w.y * e;
    jx += dw.x * w.y * e + w.x * w.y * float2(g.x, -g.y);
    jy += w.x * dw.y * e + w.x * w.y * g.yx;
  }
  return v;
}
`;

/** Smooth random numbers along a line. */
const LINE = `
float dsLine(float x, float seed) {
  float i = floor(x);
  float f = x - i;
  return mix(hash(float2(i + 0.5, seed)), hash(float2(i + 1.5, seed)), f * f * (3.0 - 2.0 * f));
}
`;

/** `name`(p) says where a pixel comes from; the rest is the same for every plain warp. */
const plain = (uniforms: string, name: string, map: string, ...helpers: string[]): ShaderSource => program(`
uniform float4 u0; // rect
${uniforms}
float2 ${name}(float2 p) {${map}}
half4 main(float2 p) {
  float2 q = ${name}(p);
  return dsTap(q, ${name}(p + float2(1.0, 0.0)) - q, ${name}(p + float2(0.0, 1.0)) - q, u0) * half(cover(p, u0));
}`, 4, 1, EDGE, ...helpers, WARP);

export const DISTORT_SHADERS = {
  bulge: plain(`
uniform float4 u1; // centre.xy, radius, amount: up to 0.75 swells, below 0 pinches`, 'bulgeMap', `
  float2 d = p - u1.xy;
  float r = min(dot(d, d) / (u1.z * u1.z), 1.0);
  return u1.xy + d * (1.0 - u1.w * (1.0 - r) * (1.0 - r));
`),

  twirl: plain(`
uniform float4 u1; // centre.xy, radius, angle`, 'twirlMap', `
  float2 d = p - u1.xy;
  float r = max(1.0 - length(d) / u1.z, 0.0);
  float a = -u1.w * r * r * (3.0 - 2.0 * r);
  return u1.xy + turn(d, float2(cos(a), sin(a)));
`, TURN),

  nudge: plain(`
uniform float4 u1; // where it ends up.xy, radius
uniform float4 u2; // push.xy`, 'nudgeMap', `
  float2 d = (p - u1.xy) / u1.z;
  float w = max(1.0 - dot(d, d), 0.0);
  return p - u2.xy * w * w;
`),

  stretch: plain(`
uniform float4 u1; // along.xy, amount
uniform float4 u2; // fixed point.xy, length before it, length after it`, 'stretchMap', `
  float a = dot(p - u2.xy, u1.xy);
  float s = max(a < 0.0 ? u2.z : u2.w, 1.0);
  float x = min(abs(a) / s, 1.0);
  // The edges stay where they are.
  return p + u1.xy * sign(a) * s * u1.z * (x * x * x - x);
`),

  zigzag: plain(`
uniform float4 u1; // travel direction.xy, amplitude, 1 / wavelength
uniform float4 u2; // centre.xy, phase in turns`, 'zigzagMap', `
  float x = dot(p - u2.xy, u1.xy) * u1.w - u2.z;
  float t = abs(fract(x) - 0.5) * 4.0 - 1.0;
  return p + float2(-u1.y, u1.x) * t * u1.z;
`),

  sway: plain(`
uniform float4 u1; // y of the fixed end, 1 / height (negative when it grows upwards), amplitude, softness
uniform float4 u2; // phase in radians`, 'swayMap', `
  float t = clamp((p.y - u1.x) * u1.y, 0.0, 1.5);
  // The far end follows a little later, as something soft does.
  float lag = t * u1.w * 1.9;
  float s = sin(u2.x - lag) + 0.28 * sin(2.0 * u2.x - 1.7 * lag + 1.0);
  return float2(p.x - u1.z * pow(t, 1.0 + u1.w) * s, p.y);
`),

  /** A lens: the corner of the picture stays in the corner, the middle comes closer. */
  fisheye: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / radius of the image circle, half the field of view
uniform float4 u2; // px of the picture per tangent, dark rim, roundness
float2 fisheyeMap(float2 p) {
  float2 d = p - u1.xy;
  float l = max(length(d), 1e-3);
  float a = min(l * u1.z, 1.15) * u1.w;
  return u1.xy + d / l * tan(a) * u2.x;
}
half4 main(float2 p) {
  float2 q = fisheyeMap(p);
  half4 c = dsTap8(q, fisheyeMap(p + float2(1.0, 0.0)) - q, fisheyeMap(p + float2(0.0, 1.0)) - q, u0);
  float r = length(p - u1.xy) * u1.z;
  float glass = 1.0 - u2.y * smoothstep(0.62, 1.0, r) * 0.95;
  // Outside the round picture there is only the black of the lens barrel.
  float edgeOf = clamp((1.0 - r) / u1.z + 0.5, 0.0, 1.0);
  float shade = mix(1.0, edgeOf, step(1e-4, u2.z)) * glass;
  return half4(c.rgb * half(shade), c.a) * half(cover(p, u0));
}`, 8, 1, EDGE, WARP),

  /** Red bends least and blue most, in seven steps, so the fringe is a smooth rainbow. */
  lensDistortion: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / half diagonal, strength
uniform float4 u2; // scale, fringe
half4 main(float2 p) {
  float2 d = (p - u1.xy) * u2.x;
  float r = dot(d, d) * u1.z * u1.z;
  float2 q = u1.xy + d * (1.0 + u1.w * r);
  float2 v = d * r * u2.y;
  float3 s = float3(0.0);
  float a = 0.0;
  for (int i = 0; i < 7; i++) {
    float t = float(i) / 3.0 - 1.0;
    float4 c = float4(image.eval(dsMirror(q + v * t, u0)));
    s += c.rgb * float3(max(-t, 0.0), 1.0 - abs(t), max(t, 0.0));
    a += c.a;
  }
  // Weights of 0, 1/3, 2/3, 1 add up to 2 at the ends and 3 in the middle.
  s = s / float3(2.0, 3.0, 2.0);
  a = max(a / 7.0, max(s.r, max(s.g, s.b)));
  return half4(half3(s), half(a)) * half(cover(p, u0));
}`, 7, 1, EDGE, WARP),

  ripple: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, amplitude, 2 pi / ring size
uniform float4 u2; // phase, fading per px, light
float3 rippleMap(float2 p) {
  float2 d = p - u1.xy;
  float l = length(d);
  float2 n = d / max(l, 1e-3);
  float a = smoothstep(0.0, 2.8, l * u1.w) * exp(-l * u2.y);
  float x = l * u1.w - u2.x;
  return float3(p - n * a * u1.z * cos(x), a * sin(x) * dot(n, float2(0.5, 0.87)));
}
half4 main(float2 p) {
  float3 q = rippleMap(p);
  half4 c = dsTap(q.xy, rippleMap(p + float2(1.0, 0.0)).xy - q.xy, rippleMap(p + float2(0.0, 1.0)).xy - q.xy, u0);
  float s = q.z * u2.z;
  return dsLight(c, s > 0.0 ? s * 0.95 : s * 0.5) * half(cover(p, u0));
}`, 4, 1, EDGE, WARP),

  shockwave: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, radius of the ring, 1 / its half width
uniform float4 u2; // push, fringe, light
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float l = length(d);
  float2 n = d / max(l, 1e-3);
  float x = clamp((l - u1.z) * u1.w, -1.0, 1.0);
  float ring = (1.0 - x * x) * (1.0 - x * x);
  // Not at the very middle, where there is no direction to push to.
  float2 v = n * ring * u2.x * smoothstep(0.0, 0.6, l * u1.w);
  float2 split = v * u2.y;
  half4 r = image.eval(dsMirror(p - v + split, u0));
  half4 g = image.eval(dsMirror(p - v, u0));
  half4 b = image.eval(dsMirror(p - v - split, u0));
  // On the outline of a cut-out only a part of the light is there, and so only a part of the cover.
  half4 c = half4(r.r, g.g, b.b, max((r.a + g.a + b.a) / 3.0, max(r.r, max(g.g, b.b))));
  float s = -x * ring * 2.2 * u2.z;
  return dsLight(c, s > 0.0 ? s * 0.3 : s * 0.45) * half(cover(p, u0));
}`, 3, 1, EDGE, WARP),

  turbulence: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / size, amplitude
uniform float4 u2; // turn, detail, offset.xy
half4 main(float2 p) {
  float2 x = (p - u1.xy) * u1.z + u2.zw;
  float2 jx = float2(0.0);
  float2 jy = float2(0.0);
  float2 v = dsFlow(x, u2.x, jx, jy);
  float2 kx = float2(0.0);
  float2 ky = float2(0.0);
  float2 w = dsFlow(x * 2.1 + 17.3, u2.x, kx, ky);
  float2 mx = float2(0.0);
  float2 my = float2(0.0);
  float2 z = dsFlow(x * 4.4 + 31.7, u2.x, mx, my);
  float a = 0.55 * u2.y;
  float b = 0.5 * a * u2.y;
  float s = u1.w * u1.z;
  jx = float2(1.0, 0.0) + s * (jx + 2.1 * a * kx + 4.4 * b * mx);
  jy = float2(0.0, 1.0) + s * (jy + 2.1 * a * ky + 4.4 * b * my);
  return dsTap(p + u1.w * (v + a * w + b * z), jx, jy, u0) * half(cover(p, u0));
}`, 4, 1, EDGE, HASH, WARP, FLOW),

  /** The same noise once, for lines that are drawn anew several times a second. */
  lineBoil: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / size, amplitude
uniform float4 u2; // offset.xy
half4 main(float2 p) {
  float2 jx = float2(0.0);
  float2 jy = float2(0.0);
  float2 v = dsFlow((p - u1.xy) * u1.z + u2.xy, 0.0, jx, jy);
  float s = u1.w * u1.z;
  return dsTap(p + u1.w * v, float2(1.0, 0.0) + s * jx, float2(0.0, 1.0) + s * jy, u0) * half(cover(p, u0));
}`, 4, 1, EDGE, HASH, WARP, FLOW),

  heatHaze: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.x, bottom, 1 / size, amplitude
uniform float4 u2; // rise of the large and the small cells, turn, 1 / height of the haze
half4 main(float2 p) {
  float up = (u1.y - p.y) * u2.w;
  // Strongest just above the ground.
  float m = 1.0 - smoothstep(0.35, 1.0, up * step(1e-6, u2.w));
  float2 x = float2(p.x - u1.x, p.y - u1.y) * u1.z * float2(0.8, 1.25);
  float2 jx = float2(0.0);
  float2 jy = float2(0.0);
  float2 kx = float2(0.0);
  float2 ky = float2(0.0);
  float2 v = dsFlow(x + float2(0.0, u2.x), u2.z, jx, jy);
  float2 w = dsFlow(x * 2.3 + float2(9.7, u2.y), u2.z, kx, ky);
  float a = u1.w * m;
  float2 q = p + a * float2(v.x + 0.5 * w.x, 0.55 * (v.y + 0.5 * w.y));
  float s = a * u1.z;
  jx = float2(1.0, 0.0) + s * 0.8 * (jx + 1.15 * kx) * float2(1.0, 0.55);
  jy = float2(0.0, 1.0) + s * 1.25 * (jy + 1.15 * ky) * float2(1.0, 0.55);
  // Hot air also softens what is behind it.
  float soft = 1.0 + 0.09 * a;
  return dsTap(q, jx * soft, jy * soft, u0) * half(cover(p, u0));
}`, 4, 1, EDGE, HASH, WARP, FLOW),

  /** Waves that bend each other, four times over: the lines of marbled paint. */
  liquid: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 2 pi / size, strength
uniform float4 u2; // phase, gloss
float3 liquidMap(float2 p) {
  float2 x = (p - u1.xy) * u1.z;
  float2 y = x;
  float k = 1.0;
  for (int i = 0; i < 4; i++) {
    float t = float(i);
    float turnOf = mod(t, 2.0) < 0.5 ? u2.x : -u2.x;
    y += u1.w / k * float2(sin(k * y.y * 0.9 + turnOf + t * 1.7), cos(k * y.x * 1.1 - turnOf + t * 2.3));
    k += 0.9;
  }
  float2 v = y - x;
  return float3(p + v / u1.z, dot(v, float2(0.6, 0.8)));
}
half4 main(float2 p) {
  float3 q = liquidMap(p);
  float3 a = liquidMap(p + float2(1.0, 0.0)) - q;
  float3 b = liquidMap(p + float2(0.0, 1.0)) - q;
  half4 c = dsTap(q.xy, a.xy, b.xy, u0);
  float slope = (a.z * 0.5 + b.z * 0.87) / (u1.z * max(u1.w, 0.02));
  float s = clamp(slope * 0.5, -1.0, 1.0) * u2.y;
  return dsLight(c, s > 0.0 ? s * s * 1.5 : s * 0.22) * half(cover(p, u0));
}`, 4, 1, EDGE, WARP),

  flag: program(`
uniform float4 u0; // rect
uniform float4 u1; // left, 1 / width, 2 pi / wavelength, amplitude
uniform float4 u2; // phase, light, hold, 1 = the edges move too
uniform float4 u3; // centre.xy
float3 flagMap(float2 p) {
  float t = clamp((p.x - u1.x) * u1.y, 0.0, 1.0);
  float m = mix(1.0, t * (2.0 - t), u2.z);
  float2 d = p - u3.xy;
  float x = (d.x + 0.30 * d.y) * u1.z - u2.x;
  float y = (d.x * 1.9 + 0.85 * d.y) * u1.z - 2.0 * u2.x + 1.3;
  float z = m * (sin(x) + 0.25 * sin(y));
  float slope = mix(0.3, 1.0, m) * (cos(x) + 0.48 * cos(y)) * 0.8;
  return float3(p.x - 0.35 * u1.w * slope, p.y - u1.w * z, slope);
}
half4 main(float2 p) {
  float3 q = flagMap(p);
  float2 jx = flagMap(p + float2(1.0, 0.0)).xy - q.xy;
  float2 jy = flagMap(p + float2(0.0, 1.0)).xy - q.xy;
  half4 c = dsTap(q.xy, jx, jy, u0);
  float shape = mix(cover(p, u0), dsInside(q.xy, jx, jy, u0), u2.w);
  float s = q.z * u2.y;
  // A dull sheen on the side that faces the light, deeper shade in the hollows.
  return dsLight(c, s > 0.0 ? s * s * 0.28 : s * 0.42) * half(shape);
}`, 4, 1, EDGE, WARP),

  bend: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, radius (negative bends down), shift that keeps the result centred
uniform float4 u2; // cosine and sine of the direction, half the length
float2 bendMap(float2 p) {
  float2 d = turn(p - u1.xy, float2(u2.x, -u2.y));
  float r = abs(u1.z);
  float side = sign(u1.z);
  float x = d.x;
  float y = d.y * side + u1.w;
  float l = length(float2(x, y - r));
  // y - r would lose its digits when the bend is slight and the radius huge.
  float up = (2.0 * y * r - x * x - y * y) / (r + l);
  float a = atan(x, r - y);
  return u1.xy + turn(float2(a * r, up * side), u2.xy);
}
half4 main(float2 p) {
  float2 q = bendMap(p);
  float2 jx = bendMap(p + float2(1.0, 0.0)) - q;
  float2 jy = bendMap(p + float2(0.0, 1.0)) - q;
  // Where the two ends of a full circle meet, the next pixel is a whole turn away.
  float far = step(dot(jx, jx), 400.0) * step(dot(jy, jy), 400.0);
  float2 along = float2(u2.x, u2.y);
  float past = clamp(u2.z - abs(dot(q - u1.xy, along)) + 0.5, 0.0, 1.0);
  return dsTap(q, jx * far, jy * far, u0) * half(dsInside(q, jx * far, jy * far, u0) * past);
}`, 4, 1, EDGE, TURN, WARP),

  cornerPin: program(`
uniform float4 u0; // rect
uniform float4 u1; // first row of the matrix from here to the picture
uniform float4 u2; // second row
uniform float4 u3; // third row
half4 main(float2 p) {
  float3 v = float3(p, 1.0);
  float w = dot(u3.xyz, v);
  // Behind the viewer.
  if (w <= 1e-5) { return half4(0.0); }
  float2 q = float2(dot(u1.xyz, v), dot(u2.xyz, v)) / w;
  float2 jx = (float2(u1.x, u2.x) - q * u3.x) / w;
  float2 jy = (float2(u1.y, u2.y) - q * u3.y) / w;
  return dsTap(q, jx, jy, u0) * half(dsInside(q, jx, jy, u0));
}`, 4, 1, EDGE, WARP),

  glassTiles: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, tile size, refraction
uniform float4 u2; // cosine and sine, edge width, light
half4 main(float2 p) {
  float2 x = turn(p - u1.xy, float2(u2.x, -u2.y)) / u1.z;
  float2 cell = floor(x) + 0.5;
  float2 f = x - cell;
  float2 b = abs(f) * 2.0;
  float2 e = clamp((b - 1.0 + u2.z) / u2.z, 0.0, 1.0);
  float2 n = sign(f) * e * e;
  // The pane enlarges a little, its polished edge bends the light far over.
  float2 g = f * (1.0 - 0.35 * u1.w) - n * 0.40 * u1.w;
  float2 slope = 1.0 - 0.35 * u1.w - 4.0 * e / u2.z * 0.40 * u1.w;
  float2 q = u1.xy + turn((cell + g) * u1.z, u2.xy);
  half4 c = dsTap8(q, u2.xy * slope.x * float2(1.0, 1.0), float2(-u2.y, u2.x) * slope.y, u0);
  // Lit from the upper left, however the tiles are turned.
  float2 l = turn(float2(-0.6, -0.8), float2(u2.x, -u2.y));
  float s = dot(n, l);
  float px = 1.0 / u1.z;
  float rim = 1.0 - clamp((min(0.5 - abs(f.x), 0.5 - abs(f.y)) - 0.006) / max(1.5 * px, 0.006), 0.0, 1.0);
  c = dsLight(c, (s > 0.0 ? s * 0.8 : s * 0.5) * u2.w);
  return dsLight(c, -rim * 0.55 * u2.w) * half(cover(p, u0));
}`, 8, 1, EDGE, TURN, WARP),

  /**
   * `aux` is the picture blurred along the ribs. The nine samples lie side by side within one pixel and each finds its
   * own rib, so the edges of the ribs are smooth at any angle.
   */
  ribbedGlass: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre of the glass.xy, rib width, how many ribs wide the picture in one rib is
uniform float4 u2; // across the ribs.xy, light, how strongly a rib is curved
uniform float4 u3; // half the width of the glass, light on its two ends, raster px per layer px, extra blur across
half4 main(float2 p) {
  float a = dot(p - u1.xy, u2.xy);
  half4 c = half4(0.0);
  float shine = 0.0;
  float dark = 0.0;
  for (int i = 0; i < 9; i++) {
    float t = (float(i) - 4.0) / 9.0;
    float x = (a + t) / u1.z;
    float f = fract(x) - 0.5;
    // A cylinder bends more towards its sides.
    float g = f * (1.0 - 0.45 * u2.w + 1.8 * u2.w * f * f);
    c += aux.eval(dsMirror(p + u2.xy * (t + (g * u1.w - f) * u1.z + t * u3.w), u0));
    // A thin glint on one flank, a soft one on the body, and shade where two ribs meet.
    float line = (f + 0.40) * 17.0;
    float body = (f + 0.10) * 5.0;
    shine += 0.62 * exp(-line * line) + 0.15 * exp(-body * body);
    dark += 0.62 * smoothstep(0.16, 0.5, f) * smoothstep(0.16, 0.5, f) + 0.45 * smoothstep(0.44, 0.5, -f);
  }
  c = dsLight(dsLight(c / 9.0, -dark / 9.0 * u2.z), shine / 9.0 * u2.z);
  // Where the glass ends: a polished edge, and its shadow beside it.
  float e = u3.x - abs(a);
  float rim = e / (1.6 * u3.z);
  c = dsLight(c, 0.7 * exp(-rim * rim) * u3.y);
  half4 bare = dsLight(image.eval(p), -0.34 * exp(min(e, 0.0) / (14.0 * u3.z)) * u3.y);
  return mix(bare, c, half(clamp(e + 0.5, 0.0, 1.0))) * half(cover(p, u0));
}`, 9, 2, EDGE, WARP),

  glassBall: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, radius, refraction
uniform float4 u2; // shine
half4 main(float2 p) {
  float2 d = (p - u1.xy) / u1.z;
  float r = dot(d, d);
  float l = sqrt(r);
  float ball = clamp((1.0 - l) * u1.z + 0.5, 0.0, 1.0);
  float z = sqrt(max(1.0 - r, 0.0));
  // Enlarges the middle; near the rim it takes in what lies around the ball.
  float k = 1.0 - u1.w * 0.78 * z * (1.0 - 0.35 * r) + u1.w * 0.5 * r * r * r;
  float inside = step(1e-4, ball);
  float2 q = mix(p, u1.xy + d * k * u1.z, inside);
  float grow = mix(1.0, max(k + r * u1.w * (1.1 / max(z, 0.25) + 3.0 * r * r), 1.0), inside);
  half4 c = dsTap(q, float2(grow, 0.0), float2(0.0, grow), u0);
  float2 h = d - float2(-0.38, -0.46);
  float window = 1.0 - smoothstep(0.022, 0.062, dot(h, h) + 0.9 * h.x * h.y);
  float glow = smoothstep(0.62, 0.95, dot(d, float2(0.55, 0.83))) * smoothstep(1.0, 0.86, l);
  float edgeLight = smoothstep(0.80, 0.97, l) * max(dot(d, float2(-0.6, -0.8)), 0.0);
  c = dsLight(c, -(smoothstep(0.78, 1.0, l) * 0.42 + smoothstep(0.1, 1.0, dot(d, float2(0.3, 0.95))) * 0.16) * u2.x * ball);
  c = dsLight(c, (window * 0.85 + glow * 0.55 + edgeLight * 0.5) * u2.x * ball);
  // Its shadow on what is behind.
  float2 s = d - float2(0.07, 0.12);
  float shadow = (1.0 - ball) * smoothstep(1.22, 0.88, length(s)) * 0.42 * u2.x;
  return dsLight(c, -shadow) * half(cover(p, u0));
}`, 4, 1, EDGE, WARP),

  /** Front and, through the gaps of a cut-out, the back of a ball the picture is wrapped around. */
  globe: program(`
uniform float4 u0; // box of the picture
uniform float4 u1; // centre.xy, 1 / radius, light
uniform float4 u2; // cosine and sine of the tilt, turn in half circles, 1 = a solid picture, mirrored round the back
uniform float4 u3; // px per radian along and up
float2 globeMap(float2 d, float side) {
  float r = dot(d, d);
  float3 n = float3(d, side * sqrt(max(1.0 - r, 0.0)));
  float2 t = turn(n.yz, float2(u2.x, -u2.y));
  return float2(atan(n.x, t.y) * u3.x, asin(clamp(t.x, -1.0, 1.0)) * u3.y);
}
half4 globeTap(float2 d, float side) {
  float2 q = globeMap(d, side);
  float2 jx = globeMap(d + float2(u1.z, 0.0), side) - q;
  float2 jy = globeMap(d + float2(0.0, u1.z), side) - q;
  // Behind the ball the angle jumps by a whole turn.
  float whole = 6.2831853 * u3.x;
  jx.x -= whole * floor(jx.x / whole + 0.5);
  jy.x -= whole * floor(jy.x / whole + 0.5);
  float2 at = 0.5 * (u0.xy + u0.zw) + q + float2(u2.z * 0.5 * whole, 0.0);
  if (u2.w > 0.5) { return dsTap(at, jx, jy, u0); }
  // A cut-out goes around once.
  at.x = u0.x + mod(at.x - u0.x + 0.25 * whole, whole) - 0.25 * whole;
  return dsTap(at, jx, jy, float4(0.0));
}
half4 main(float2 p) {
  float2 d = (p - u1.xy) * u1.z;
  float l = length(d);
  float ball = clamp((1.0 - l) / u1.z + 0.5, 0.0, 1.0);
  if (ball <= 0.0) { return half4(0.0); }
  d *= min(1.0, 0.9995 / max(l, 1e-4));
  float z = sqrt(max(1.0 - dot(d, d), 0.0));
  half4 c = globeTap(d, 1.0);
  float3 n = float3(d, z);
  float lit = dot(n, float3(-0.42, -0.52, 0.744));
  float3 e = n - float3(-0.27, -0.33, 0.904);
  float spot = exp(-dot(e, e) * 26.0);
  float s = mix(-0.88, 0.0, smoothstep(-0.55, 0.75, lit)) * u1.w;
  c = dsLight(dsLight(c, s), (spot * 0.42 + max(lit - 0.86, 0.0) * 0.7) * u1.w);
  if (u2.w < 0.5) {
    half4 back = dsLight(globeTap(d, -1.0), -0.55 * u1.w - 0.1);
    c = c + back * (1.0 - c.a);
  }
  return c * half(ball);
}`, 8, 1, EDGE, TURN, WARP),

  /** The bottom of the picture becomes the ground of a small ball, its top the sky around it. */
  tinyPlanet: program(`
uniform float4 u0; // box of the picture
uniform float4 u1; // centre.xy, 1 / size of the planet, how far it has got
uniform float4 u2; // turn in radians, px per radian, 1 = mirrored, px per radian upwards
uniform float4 u3; // 1 = inside out, 1 = nothing outside the picture, radius of the empty middle in px of the picture
float2 tinyPlanetMap(float2 p) {
  float2 d = p - u1.xy;
  float a = atan(d.x, -d.y) + u2.x;
  a -= 6.2831853 * floor(a / 6.2831853 + 0.5);
  float x = mix(a, abs(a) - 1.5707963, u2.z) * u2.y;
  float up = atan(length(d) * u1.z) * u2.w - u3.z;
  float y = mix(u0.w - up, u0.y + up, u3.x);
  return mix(p, float2(u1.x + x, y), u1.w);
}
half4 main(float2 p) {
  float2 q = tinyPlanetMap(p);
  float2 jx = tinyPlanetMap(p + float2(1.0, 0.0)) - q;
  float2 jy = tinyPlanetMap(p + float2(0.0, 1.0)) - q;
  float whole = 6.2831853 * u2.y * u1.w;
  if (u2.z < 0.5 && whole > 1.0) {
    jx.x -= whole * floor(jx.x / whole + 0.5);
    jy.x -= whole * floor(jy.x / whole + 0.5);
  }
  float4 r = u3.y > 0.5 ? float4(0.0) : u0;
  return dsTap8(q, jx, jy, r) * half(cover(p, r));
}`, 8, 1, EDGE, WARP),

  tunnel: program(`
uniform float4 u0; // box of the picture
uniform float4 u1; // centre.xy, 1 / reference radius, px per radian
uniform float4 u2; // way forward px, twist, dark middle, radius of the dark
uniform float4 u3; // radius for a cut-out, 0 for a solid picture
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float r = max(length(d), 0.5);
  float a = atan(d.x, -d.y);
  float deep = log(r * u1.z);
  float2 q = float2(a + u2.y * deep, -deep) * u1.w + float2(0.0, u2.x) + u0.xy;
  // Both derivatives of a spiral that keeps angles: a turned and scaled square.
  float2 n = d / (r * r) * u1.w;
  float2 jx = float2(-n.y + u2.y * n.x, -n.x);
  float2 jy = float2(n.x + u2.y * n.y, -n.y);
  half4 c = dsTap8(q, jx, jy, u0);
  float fog = 1.0 - exp(-r * u2.w);
  c = dsLight(c, -(1.0 - fog) * u2.z);
  return c * half(u3.x > 0.0 ? 1.0 - smoothstep(0.9, 1.0, r / u3.x) : cover(p, u0));
}`, 8, 1, EDGE, WARP),

  blackHole: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, radius, pull
uniform float4 u2; // spin, light, turn in radians
uniform float4 u3; // colour
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float l = max(length(d), 1e-3);
  float x = l / u1.z;
  float k = 1.0 / (x * x);
  float bent = 1.0 - u1.w * min(k, 1.6);
  float a = -u2.x * min(k, 1.5);
  float2 q = u1.xy + turn(d, float2(cos(a), sin(a))) * bent;
  // Light comes from ever farther apart near the ring.
  float wide = clamp(1.0 + u1.w * k + abs(u2.x) * 2.0 * k, 1.0, 5.0);
  float2 n = d / l * wide;
  half4 c = dsTap(q, n, float2(-n.y, n.x) / wide * max(abs(bent), 1.0), u0);
  float hole = clamp((x - 1.0) * u1.z + 0.5, 0.0, 1.0);
  c.rgb *= half(hole * smoothstep(0.9, 1.7, x));
  // Hot gas: the ring that light from behind is bent into, and the disc itself, crossing in front of the hole.
  float2 o = turn(d / u1.z, float2(0.97, 0.24)) * float2(1.0, 5.2);
  float w = length(o);
  float angleOf = atan(o.y, o.x);
  float ring = exp(-pow((x - 1.09) * 13.0, 2.0)) + 0.55 * exp(-max(x - 1.09, 0.0) * 3.0) * step(1.09, x);
  float disc = smoothstep(1.15, 1.75, w) * exp(-max(w - 1.6, 0.0) * 0.95) * (0.9 + 0.1 * sin(w * 3.0 + 2.0 * angleOf - u2.z));
  disc *= o.y > 0.0 ? 1.0 + 0.8 * (1.0 - hole) : hole;
  // Brighter where it comes towards us.
  float side = 0.95 + 0.3 * sin(angleOf + 2.6 - 0.25 * sin(u2.z));
  float heat = ring * hole * 0.9 + disc * side;
  float3 glow = heat * u2.y * mix(u3.rgb, float3(1.0), 0.7 * smoothstep(0.55, 1.3, heat));
  c.rgb = min(c.rgb + half3(glow * float(c.a) * 1.2) * (1.0 - 0.55 * c.rgb), c.a);
  return c * half(cover(p, u0));
}`, 4, 1, EDGE, TURN, WARP),

  slices: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / slice height, largest shift
uniform float4 u2; // along.xy, phase in turns, stagger in turns
uniform float4 u3; // random, slices
float slicesShift(float i) {
  float even = u2.z + i * u2.w;
  float odd = hash(float2(i + 0.5, 3.5));
  // Random slices each keep their own time, a whole number of rounds, so the loop closes.
  float own = odd + u2.z * (1.0 + floor(hash(float2(i + 0.5, 9.5)) * 2.0));
  return u1.w * mix(sin(6.2831853 * even), sin(6.2831853 * own), u3.x);
}
half4 main(float2 p) {
  float x = dot(p - u1.xy, float2(-u2.y, u2.x)) * u1.z + 0.5 * u3.y;
  float i = floor(x);
  float f = x - i;
  float other = f < 0.5 ? i - 1.0 : i + 1.0;
  // Both sides of a cut that isn't level with the pixels share the pixels on it.
  float w = clamp(0.5 - min(f, 1.0 - f) / u1.z, 0.0, 0.5);
  half4 a = image.eval(dsMirror(p - u2.xy * slicesShift(i), u0));
  half4 b = image.eval(dsMirror(p - u2.xy * slicesShift(other), u0));
  return mix(a, b, half(w)) * half(cover(p, u0));
}`, 2, 1, EDGE, HASH, WARP),

  pixelStretch: program(`
uniform float4 u0; // rect
uniform float4 u1; // a point on the line.xy, direction.xy
uniform float4 u2; // length, drift
half4 main(float2 p) {
  float a = dot(p - u1.xy, u1.zw);
  float t = clamp(a / u2.x, 0.0, 1.0);
  float2 q = p - u1.zw * clamp(a, 0.0, u2.x) - float2(-u1.w, u1.z) * u2.y * t * t * (3.0 - 2.0 * t);
  return image.eval(dsMirror(q, u0)) * half(cover(p, u0));
}`, 1, 1, EDGE, WARP),

  paperFold: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / width of a fold, depth
uniform float4 u2; // across the folds.xy, light, folds / 2
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float x = dot(d, u2.xy) * u1.z + u2.w;
  float i = floor(x);
  float f = x - i;
  // Every other strip leans the other way: 0 is a valley, 1 a crest close to the eye.
  float up = mod(i, 2.0) < 0.5 ? f : 1.0 - f;
  float side = mod(i, 2.0) < 0.5 ? 1.0 : -1.0;
  float k = 1.0 - u1.w * up;
  float2 across = u2.xy * dot(d, u2.xy);
  float2 along = d - across;
  // Seen at a slant, the near half of a strip looks wider than the far half.
  float bent = (up - u1.w * up * (up - 1.0) * -0.8 - up) * side / u1.z;
  float2 q = u1.xy + across + along * k + u2.xy * bent;
  half4 c = dsTap(q, float2(1.0, 0.0), float2(0.0, 1.0), u0);
  float s = side > 0.0 ? 0.16 * f : -0.42 + 0.14 * f;
  float crease = exp(-pow(min(f, 1.0 - f) / u1.z * 0.55, 2.0));
  float crest = step(0.5, up);
  s += crease * mix(-0.25, 0.22, crest);
  return dsLight(c, s * u2.z) * half(cover(p, u0));
}`, 4, 1, EDGE, WARP),

  pageCurl: program(`
uniform float4 u0; // box of the picture
uniform float4 u1; // a point on the line where it lifts off.xy, direction.xy
uniform float4 u2; // radius, shadow, 1 = a solid picture, shadow on what is behind
uniform float4 u3; // back
half4 pageCurlTap(float2 q, float wide) {
  float4 r = u2.z > 0.5 ? u0 : float4(0.0);
  float2 j = u1.zw * wide;
  return dsTap(q, j, float2(-u1.w, u1.z), r) * half(dsInside(q, float2(1.0, 0.0), float2(0.0, 1.0), u0));
}
half4 main(float2 p) {
  float a = dot(p - u1.xy, u1.zw);
  float R = u2.x;
  float x = clamp(a / R, 0.0, 1.0);
  float t = asin(x);
  // The sheet that still lies flat, or its part that rises into the roll.
  float below = a <= 0.0 ? 0.0 : R * t - a;
  half4 c = a < R ? pageCurlTap(p + u1.zw * below, 1.0) : half4(0.0);
  float edgeOf = clamp(R - a + 0.5, 0.0, 1.0);
  // The part that has come over the top, seen from behind.
  float over = a <= 0.0 ? 3.14159265 * R - 2.0 * a : R * (3.14159265 - t) - a;
  float2 q = p + u1.zw * over;
  half4 back = a < R + 1.0 ? pageCurlTap(q, min(1.0 / max(sqrt(1.0 - x * x), 0.12), 6.0)) : half4(0.0);
  // Its shadow on the sheet and on what lies below the sheet.
  float2 away = float2(-u1.w, u1.z);
  float2 low = max(u0.xy - q, q - u0.zw);
  float gap = max(max(low.x, low.y), 0.0);
  float shade = u2.y * 0.55 * exp(-gap / (0.45 * R));
  if (a <= 0.0) {
    c = dsLight(c, -shade * smoothstep(-0.0, 1.0, 1.0 - gap / (1.6 * R)));
  } else {
    c = dsLight(c, -u2.y * (0.18 + 0.5 * x));
  }
  // Paper lets some of the picture through; the roll is darkest where it turns away.
  half4 paper = half4(mix(back.rgb, half3(u3.rgb) * back.a, 0.86), back.a);
  float roll = a <= 0.0 ? 0.0 : x;
  float light = 0.22 * exp(-pow((roll - 0.42) * 4.0, 2.0)) * step(1e-3, roll) - 0.62 * pow(roll, 2.5) - 0.10 * smoothstep(0.0, -2.5 * R, a);
  paper = dsLight(paper, light * mix(0.35, 1.0, u2.y));
  c = paper + c * (1.0 - paper.a);
  c *= half(edgeOf);
  // Soft shadow on whatever is behind the layer, next to the roll and only where the sheet was.
  float bare = dsInside(p, float2(1.0, 0.0), float2(0.0, 1.0), u0) * u2.z;
  float fallen = a > 0.0 ? u2.w * 0.5 * exp(-max(a - R, 0.0) / (0.55 * R)) * bare : 0.0;
  return c + half4(0.0, 0.0, 0.0, half(fallen)) * (1.0 - c.a);
}`, 8, 1, EDGE, WARP),

  /** Triangles of a jittered grid. The burst is undone first, so that nine cells are enough to find the piece. */
  shatter: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, 1 / piece size, how far the burst has spread them (1 = not)
uniform float4 u2; // fall.xy, scatter, tumble in radians
uniform float4 u3; // size of a piece, opening of the cracks, light
float2 shatterHash(float2 p) {
  float3 q = fract(float3(p.x, p.y, p.x) * float3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float2 shatterCorner(float2 c) { return c + (shatterHash(c + 0.5) - 0.5) * 0.56; }
float shatterSide(float2 a, float2 b, float2 s) {
  float2 e = b - a;
  float2 d = s - a;
  return (e.x * d.y - e.y * d.x) / length(e);
}
half4 main(float2 p) {
  float2 at = (p - u1.xy - u2.xy) * u1.z / u1.w;
  float2 base = floor(at);
  float px = u3.x / u1.z;
  // x, y in the picture, coverage, light of the two topmost pieces.
  float4 top = float4(0.0);
  float4 next = float4(0.0);
  float topZ = -1.0;
  float nextZ = -1.0;
  // Corners stay within 0.28 of the grid: no piece reaches farther than this from the middle of its cell.
  float far = 1.11 * max(u3.x / u1.w, 0.02) + 0.71 * u2.z + max(1.0 - u3.x / u1.w, 0.0) * 0.75 + 0.02;
  for (int i = 0; i < 9; i++) {
    float2 cell = base + float2(mod(float(i), 3.0), floor(float(i) / 3.0)) - 1.0;
    float2 off = at - cell - 0.5;
    if (!(dot(off, off) > far * far)) {
      float2 v0 = shatterCorner(cell);
      float2 v1 = shatterCorner(cell + float2(1.0, 0.0));
      float2 v2 = shatterCorner(cell + float2(1.0, 1.0));
      float2 v3 = shatterCorner(cell + float2(0.0, 1.0));
      float cut = step(0.5, hash(cell + 71.5));
      for (int k = 0; k < 2; k++) {
        float2 a = k == 0 ? v0 : mix(v0, v1, cut);
        float2 b = k == 0 ? v1 : v2;
        float2 c = k == 0 ? mix(v2, v3, cut) : v3;
        float2 h = shatterHash(cell * 2.0 + float2(float(k) + 0.25, 13.5));
        float2 g = (a + b + c) / 3.0;
        float2 s = (at - g - (h - 0.5) * u2.z) * u1.w / u3.x;
        float t = (h.x - 0.5) * u2.w;
        s = turn(s, float2(cos(t), sin(t)));
        // Tumbling: narrower along an axis of its own.
        float axis = h.y * 6.2831853;
        float lean = cos(u2.w * (0.4 + 0.9 * h.y));
        float2 m = float2(cos(axis), sin(axis));
        s += m * dot(s, m) * (1.0 / (sign(lean + 1e-4) * max(abs(lean), 0.06)) - 1.0);
        s += g;
        float d = min(shatterSide(a, b, s), min(shatterSide(b, c, s), shatterSide(c, a, s))) * px * max(abs(lean), 0.06);
        float z = h.x + h.y * 0.37;
        if (d > -0.5 && z > nextZ) {
          float glint = lean < 0.0 ? -0.35 : 0.55 * (1.0 - lean) * (h.x - 0.45) * 2.0;
          float4 found = float4(s, clamp(d - u3.y + 0.5, 0.0, 1.0), glint + 0.55 * exp(-max(d - u3.y, 0.0) * u1.z * 45.0));
          if (z > topZ) {
            next = top;
            nextZ = topZ;
            top = found;
            topZ = z;
          } else {
            next = found;
            nextZ = z;
          }
        }
      }
    }
  }
  float2 qa = u1.xy + top.xy / u1.z;
  float2 qb = u1.xy + next.xy / u1.z;
  float2 one = float2(1.0, 0.0);
  half4 a = dsLight(image.eval(dsMirror(qa, u0)), top.w * u3.z) * half(top.z * dsInside(qa, one, one.yx, u0));
  half4 b = dsLight(image.eval(dsMirror(qb, u0)), next.w * u3.z) * half(next.z * dsInside(qb, one, one.yx, u0));
  return a + b * (1.0 - a.a);
}`, 2, 1, EDGE, HASH, TURN, WARP),

  melt: program(`
uniform float4 u0; // rect
uniform float4 u1; // top, height, 1 / drip width, left
uniform float4 u2; // how far it stretches (1 = its own height), slide px, unevenness, seed
float2 meltMap(float2 p) {
  float x = (p.x - u1.w) * u1.z;
  float a = dsLine(x, u2.w);
  float b = dsLine(x * 0.37 + 5.0, u2.w + 7.0);
  float drip = 0.62 * a * a + 0.5 * b * b;
  float n = mix(0.42, drip, u2.z);
  float y = p.y - u1.x - u2.y * mix(1.0, 0.46 + 1.0 * drip, u2.z);
  return float2(p.x, u1.x + y / (1.0 + u2.x * n));
}
half4 main(float2 p) {
  float2 q = meltMap(p);
  float2 jx = meltMap(p + float2(1.0, 0.0)) - q;
  float2 jy = meltMap(p + float2(0.0, 1.0)) - q;
  half4 c = dsTap(q, jx, jy, u0);
  // Runny things shine on one flank.
  float s = clamp(jx.y * 0.45, -1.0, 1.0) * smoothstep(0.0, 0.25, u2.x);
  return dsLight(c, s > 0.0 ? s * 0.35 : s * 0.2) * half(dsInside(q, jx, jy, u0));
}`, 4, 1, EDGE, HASH, WARP, LINE),

  waterMirror: program(`
uniform float4 u0; // rect
uniform float4 u1; // water line, 1 / depth of the water, amplitude, 1 / ripple size
uniform float4 u2; // way of the ripples, turn, deep water, centre.x
uniform float4 u3; // water colour
half4 main(float2 p) {
  float down = p.y - u1.x;
  float t = clamp(down * u1.y, 0.0, 1.0);
  // Ripples are small and close together far away and large in front.
  float near = 0.16 + 0.84 * t;
  float2 x = float2((p.x - u2.w) * 0.42 / near, 1.6 * log(near) / u1.y / 0.84) * u1.w;
  float2 jx = float2(0.0);
  float2 jy = float2(0.0);
  float2 v = dsFlow(x * float2(1.0, 2.2) + float2(0.0, -u2.x), u2.y, jx, jy);
  float2 w = dsFlow(x * float2(2.3, 5.2) + float2(3.7, -2.0 * u2.x), u2.y, jx, jy);
  float2 n = v + 0.55 * w;
  float on = clamp(down + 0.5, 0.0, 1.0);
  float a = u1.z * near * smoothstep(0.0, 0.06, t);
  float2 q = float2(p.x + a * n.x * 0.8, u1.x - abs(down) + a * n.y * 1.5);
  q.y = min(q.y, u1.x + a * 0.2);
  float soft = 1.0 + 0.10 * a;
  half4 sky = dsTap(q, float2(1.0 + 0.4 * soft, 0.0), float2(0.0, 2.0 * soft), u0);
  half4 c = image.eval(dsMirror(p, u0));
  // Looking down into it near the viewer, across it far away.
  float3 tint = mix(float3(sky.rgb), u3.rgb * float(sky.a), clamp(u2.z * (0.18 + 0.72 * t), 0.0, 1.0));
  half4 water = half4(half3(tint), sky.a);
  float s = n.y * min(u1.z * u1.w * 5.0, 1.0);
  water = dsLight(water, s > 0.0 ? pow(s, 2.2) * 1.3 : s * 0.35);
  water = dsLight(water, 0.35 * exp(-abs(down) * u1.y * 55.0));
  return mix(c, water, half(on)) * half(cover(p, u0));
}`, 5, 1, EDGE, HASH, WARP, FLOW),
} satisfies Record<string, ShaderSource>;
