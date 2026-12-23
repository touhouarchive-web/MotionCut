/**
 * Shaders that put the two clips of a transition into one picture: `image` is
 * the outgoing clip, `aux` the incoming one, both as large as the composition.
 * Built by effects/transitionShaders.ts.
 *
 * Every body has `float4 look(float2 p)`; `mixed()` wraps it. Shared uniforms:
 * - u0  the window: the part of the frame the two clips fill, whole px
 * - u1  the same, but endless on the sides where the window touches the frame.
 *       Outside it (a shadow, a border) the two clips simply cross-fade.
 * - u2  that cross-fade, short side of the window in px, 1 if both clips are
 *       solid (then gaps may be painted), strength of light and distortion:
 *       0 at both ends of the transition
 * What a transition calls "e" runs 0..1 and is eased in JS.
 */
import { HASH, NOISE, TURN, program } from './program';
import type { ShaderSource } from './program';

const PAIR = `
float2 txHold(float2 p, float4 b) { return clamp(p, b.xy + 0.5, b.zw - 0.5); }
float2 txMirror(float2 p, float4 b) {
  float2 s = b.zw - b.xy;
  float2 q = mod(p - b.xy, 2.0 * s);
  return b.xy + clamp(s - abs(q - s), float2(0.5), s - 0.5);
}
float4 txOut(float2 p) { return float4(image.eval(p)); }
float4 txIn(float2 p) { return float4(aux.eval(p)); }
float4 txLight(float4 c, float3 light) {
  float3 l = clamp(light, 0.0, 1.0);
  return float4(c.rgb + l * (c.a - c.rgb), c.a);
}
`;

const SPREAD = `
float2 txHash2(float2 p) {
  float3 q = fract(float3(p.x, p.y, p.x) * float3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
`;

const HEAD = `
uniform float4 u0; // window
uniform float4 u1; // where the look applies
uniform float4 u2; // cross-fade elsewhere, short side, solid, strength`;

const mixed = (taps: number, body: string, ...helpers: string[]): ShaderSource =>
  program(`${HEAD}${body}
half4 main(float2 p) {
  if (p.x < u1.x || p.y < u1.y || p.x > u1.z || p.y > u1.w) {
    return mix(image.eval(p), aux.eval(p), half(u2.x));
  }
  float4 c = look(p);
  // Rows of pixels that the clips cover only in part.
  if (p.x < u0.x || p.y < u0.y || p.x > u0.z || p.y > u0.w) { c *= mix(float(image.eval(p).a), float(aux.eval(p).a), u2.x); }
  return half4(c);
}`, taps, 2, PAIR, ...helpers);

export const TRANSITION_SHADERS = {
  /** Second pass of every motion blur: fills the gaps between the eight samples of the first. */
  txFine: program(`
uniform float4 u0; // window
uniform float4 u1; // where to blur
uniform float4 u2; // one step: turn and scale as a complex number, shift px
uniform float4 u3; // from the middle to the first sample, the same way
half4 main(float2 p) {
  if (p.x < u1.x || p.y < u1.y || p.x > u1.z || p.y > u1.w) { return image.eval(p); }
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 d = turn(p - c, u3.xy) + u3.zw;
  float4 s = float4(0.0);
  for (int i = 0; i < 8; i++) {
    s += float4(image.eval(clamp(c + d, u0.xy + 0.5, u0.zw - 0.5)));
    d = turn(d, u2.xy) + u2.zw;
  }
  return half4(s / 8.0);
}`, 8, 1, TURN),

  /** A camera move over both clips: each turned, scaled and shifted about the middle, edges mirrored, with motion blur. */
  txTurn: mixed(16, `
uniform float4 u3; // back to the outgoing picture: turn and scale, shift px
uniform float4 u4; // back to the incoming one
uniform float4 u5; // one blur step
uniform float4 u6; // first blur sample
uniform float4 u7; // how much of the incoming one
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 d = turn(p - c, u6.xy) + u6.zw;
  float4 a = float4(0.0);
  float4 b = float4(0.0);
  for (int i = 0; i < 8; i++) {
    if (u7.x < 1.0) { a += txOut(txMirror(c + turn(d, u3.xy) + u3.zw, u0)); }
    if (u7.x > 0.0) { b += txIn(txMirror(c + turn(d, u4.xy) + u4.zw, u0)); }
    d = turn(d, u5.xy) + u5.zw;
  }
  return mix(a, b, u7.x) / 8.0;
}`, TURN),

  /** Both clips side by side on a strip that rushes past. */
  txPan: mixed(8, `
uniform float4 u3; // direction, how far (1 = one frame), blur step px
float4 strip(float2 p, float len) {
  float t = dot(p - 0.5 * (u0.xy + u0.zw), u3.xy) + (0.5 - u3.z) * len;
  float2 q = p - u3.xy * u3.z * len;
  if (t >= 0.5) { return txOut(txMirror(q, u0)); }
  if (t <= -0.5) { return txIn(txMirror(q + u3.xy * len, u0)); }
  return mix(txIn(txHold(q + u3.xy * len, u0)), txOut(txHold(q, u0)), t + 0.5);
}
float4 look(float2 p) {
  float len = abs(dot(u0.zw - u0.xy, u3.xy));
  float4 s = float4(0.0);
  for (int i = 0; i < 8; i++) { s += strip(p + u3.xy * u3.w * (float(i) - 3.5), len); }
  return s / 8.0;
}`),

  txWipe: mixed(1, `
uniform float4 u3; // direction, how far (1 = across)
float4 look(float2 p) {
  float len = abs(dot(u0.zw - u0.xy, u3.xy));
  float d = dot(p - 0.5 * (u0.xy + u0.zw), u3.xy) + (0.5 - u3.z) * len;
  return mix(txIn(p), txOut(p), clamp(d + 0.5, 0.0, 1.0));
}`),

  /** One picture moves on top of the other, both within the window. */
  txOver: mixed(1, `
uniform float4 u3; // back to the outgoing picture: two rows of the matrix, its opacity in the first
uniform float4 u4;
uniform float4 u5; // the same for the incoming one
uniform float4 u6;
float cover(float2 q, float scale) {
  float2 d = min(q, u0.zw - u0.xy - q) * scale + 0.5;
  return clamp(min(d.x, d.y), 0.0, 1.0);
}
float4 look(float2 p) {
  float3 q = float3(p - u0.xy, 1.0);
  float2 at = float2(dot(u3.xyz, q), dot(u4.xyz, q));
  float2 bt = float2(dot(u5.xyz, q), dot(u6.xyz, q));
  float4 a = txOut(txHold(u0.xy + at, u0)) * u3.w * cover(at, 1.0 / length(u3.xy));
  float4 b = txIn(txHold(u0.xy + bt, u0)) * u5.w * cover(bt, 1.0 / length(u5.xy));
  return a + b * (1.0 - a.a);
}`),

  /** A film that slipped: frames of both clips roll by with their dark bars. */
  txRoll: mixed(8, `
uniform float4 u3; // how far in frames, frames to roll, bar height (1 = frame), blur step px
float4 frameAt(float2 p) {
  float h = u0.w - u0.y;
  float y = (p.y - u0.y) / h + u3.x * (1.0 + u3.z);
  float n = floor(y / (1.0 + u3.z));
  float local = (y - n * (1.0 + u3.z)) * h;
  float2 q = txHold(float2(p.x, u0.y + local), u0);
  bool second = n >= u3.y - 0.5 || mod(n, 2.0) > 0.5;
  float4 c = second ? txIn(q) : txOut(q);
  float edge = clamp(min(local, h - local) + 1.0, 0.0, 1.0);
  return mix(float4(0.015, 0.012, 0.01, 1.0) * u2.z, c, edge);
}
float4 look(float2 p) {
  float4 s = float4(0.0);
  for (int i = 0; i < 8; i++) { s += frameAt(p + float2(0.0, u3.w * (float(i) - 3.5))); }
  return s / 8.0;
}`),

  /** The new clip slides over the old one, which gives way more slowly and falls into shadow. */
  txStack: mixed(1, `
uniform float4 u3; // where the new clip starts px, shift of the old one px, darkness, shadow width px
float4 look(float2 p) {
  float d = p.y - u0.y - u3.x;
  float4 a = txOut(txHold(p + float2(0.0, u3.y), u0));
  a.rgb *= (1.0 - u3.z) * (1.0 - 0.55 * u2.w * exp(min(d, 0.0) / u3.w));
  if (d <= -0.5) { return a; }
  float4 b = txIn(txHold(p - float2(0.0, u3.x), u0));
  return mix(a, b, clamp(d + 0.5, 0.0, 1.0));
}`),

  /** The old clip splits down the middle. */
  txDoors: mixed(1, `
uniform float4 u3; // half the opening px, scale of the new clip inverted, its darkness, shadow width px
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float side = p.x < c.x ? -1.0 : 1.0;
  float d = abs(p.x - c.x) - u3.x;
  float4 b = txIn(txHold(c + (p - c) * u3.y, u0));
  b.rgb *= (1.0 - u3.z) * (1.0 - 0.6 * u2.w * exp(min(d, 0.0) / u3.w));
  if (d <= -0.5) { return b; }
  float4 a = txOut(txHold(p - float2(side * u3.x, 0.0), u0));
  // A thin highlight makes the edge of the door solid.
  a.rgb += (a.a - a.rgb) * 0.35 * u2.w * exp(-max(d, 0.0) / (0.006 * u2.y));
  return mix(b, a, clamp(d + 0.5, 0.0, 1.0));
}`),

  /** Upright strips slide past each other, one after the other. */
  txSlices: mixed(8, `
uniform float4 u3; // progress, strips, share of the time one strip waits for the last, shutter
float ease(float t) {
  float u = clamp(t, 0.0, 1.0);
  return u < 0.5 ? 4.0 * u * u * u : 1.0 - 4.0 * (1.0 - u) * (1.0 - u) * (1.0 - u);
}
float4 look(float2 p) {
  float2 s = u0.zw - u0.xy;
  float n = clamp(floor((p.x - u0.x) / s.x * u3.y), 0.0, u3.y - 1.0);
  float t = u3.x * (1.0 + u3.z) - u3.z * n / (u3.y - 1.0);
  float dir = mod(n, 2.0) < 0.5 ? 1.0 : -1.0;
  // Uneven samples: what is left of the steps between them looks like grain.
  float uneven = hash(p) - 4.0;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float e = ease(t + (float(i) + uneven) / 8.0 * u3.w) * dir * s.y;
    float2 q = p - float2(0.0, e);
    bool old = q.y >= u0.y && q.y < u0.w;
    sum += old ? txOut(txHold(q, u0)) : txIn(txHold(q + float2(0.0, dir * s.y), u0));
  }
  return sum / 8.0;
}`, HASH),

  /** A slide in which the middle runs ahead and the edges hang back. */
  txJelly: mixed(8, `
uniform float4 u3; // progress, how far the edges lag, shutter
float ease(float t) {
  float u = clamp(t, 0.0, 1.0);
  return u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
}
float4 look(float2 p) {
  float2 s = u0.zw - u0.xy;
  float y = (p.y - u0.y) / s.y * 2.0 - 1.0;
  float t = u3.x * (1.0 + u3.y) - u3.y * y * y;
  float uneven = hash(p) - 4.0;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float2 q = p + float2(ease(t + (float(i) + uneven) / 8.0 * u3.z) * s.x, 0.0);
    float d = q.x - u0.z;
    sum += d <= -0.5 ? txOut(txHold(q, u0)) : d >= 0.5 ? txIn(txHold(q - float2(s.x, 0.0), u0))
      : mix(txOut(txHold(q, u0)), txIn(txHold(q - float2(s.x, 0.0), u0)), d + 0.5);
  }
  return sum / 8.0;
}`, HASH),

  /** Two flat faces in space. Each is a mapping from the screen back to its picture. */
  txFaces: mixed(14, `
uniform float4 u3; // outgoing face: rows of the matrix, brightness in the last
uniform float4 u4;
uniform float4 u5;
uniform float4 u6; // incoming face
uniform float4 u7;
uniform float4 u8;
uniform float4 u9; // brightness of the two faces, how far their edges are grown px, how strong a light runs over them
float4 face(float2 p, float3 r0, float3 r1, float3 r2, float light, bool second) {
  float3 q = float3(p, 1.0);
  float w = dot(r2, q);
  if (w <= 0.0001) { return float4(0.0); }
  float2 m = float2(dot(r0, q), dot(r1, q)) / w;
  // Picture px per screen px, along both sides of the picture.
  float2 g = float2(length(r0.xy - m.x * r2.xy), length(r1.xy - m.y * r2.xy)) / w;
  float2 s = u0.zw - u0.xy;
  float2 e = clamp(min(m, s - m) / g + 0.5 + u9.z, 0.0, 1.0);
  float c = e.x * e.y;
  if (c <= 0.0) { return float4(0.0); }
  float2 along = float2(max(g.x - 1.0, 0.0), 0.0);
  float4 sum = float4(0.0);
  for (int i = 0; i < 4; i++) {
    float2 t = txHold(u0.xy + m + along * (float(i) - 1.5) * 0.25, u0);
    sum += second ? txIn(t) : txOut(t);
  }
  sum *= 0.25 * c;
  float at = (m.x / s.x - 0.5 - (second ? 0.5 : -0.5) * (1.0 - light) * 1.4) * 3.0;
  float shine = u9.w * exp(-at * at);
  sum.rgb = min(sum.rgb * light + sum.a * shine * 0.25, sum.a);
  return sum;
}
float4 look(float2 p) {
  float4 a = u9.x > 0.0 ? face(p, u3.xyz, u4.xyz, u5.xyz, u9.x, false) : float4(0.0);
  float4 b = u9.y > 0.0 ? face(p, u6.xyz, u7.xyz, u8.xyz, u9.y, true) : float4(0.0);
  float4 c = u9.x > u9.y ? a + b * (1.0 - a.a) : b + a * (1.0 - b.a);
  if (c.a >= 0.999 || u2.z < 0.5) { return c; }
  // Around the faces both clips glow dimly, large and out of focus, instead of a black room.
  float2 m = 0.5 * (u0.xy + u0.zw);
  // Every pixel begins at another angle: fine grain instead of ten copies.
  float2 v = float2(cos(hash(p) * 6.2832), sin(hash(p) * 6.2832));
  float4 room = float4(0.0);
  for (int i = 0; i < 10; i++) {
    v = float2(-0.737369 * v.x - 0.675490 * v.y, 0.675490 * v.x - 0.737369 * v.y);
    float2 q = txHold(m + (p - m) * 0.8 + v * sqrt((float(i) + 0.5) / 10.0) * 0.08 * u2.y, u0);
    room += mix(txOut(q), txIn(q), u2.x);
  }
  room.rgb *= 0.55;
  return c + room / 10.0 * (1.0 - c.a);
}`, HASH),

  /** The old clip folds up like a map and uncovers the new one. */
  txFold: mixed(1, `
uniform float4 u3; // width left (1 = all), panels, depth of the folds, darkness of the new clip
float4 look(float2 p) {
  float2 s = u0.zw - u0.xy;
  float2 c = 0.5 * (u0.xy + u0.zw);
  float left = s.x * u3.x;
  float d = p.x - u0.x - left;
  float4 b = txIn(txHold(p, u0));
  b.rgb *= (1.0 - u3.w) * (1.0 - 0.6 * u2.w * exp(-max(d, 0.0) / (0.09 * u2.y)));
  if (d >= 0.5) { return b; }
  float t = clamp((p.x - u0.x) / max(left, 1.0), 0.0, 1.0) * u3.y;
  float n = min(floor(t), u3.y - 1.0);
  float f = t - n;
  bool away = mod(n, 2.0) > 0.5;
  // Every other fold comes nearer: those creases are taller.
  float z = away ? 1.0 - f : f;
  float tall = 1.0 + u3.z * (z - 1.0);
  float2 q = float2(u0.x + t / u3.y * s.x, c.y + (p.y - c.y) / tall);
  float cover = clamp((0.5 * s.y - abs(q.y - c.y)) * tall + 0.5, 0.0, 1.0) * clamp(0.5 - d, 0.0, 1.0);
  float4 a = txOut(txHold(q, u0));
  float shade = away ? 1.0 - 0.55 * u3.z * 3.0 * (0.35 + 0.65 * f) : 1.0 - 0.18 * u3.z * 3.0 * (1.0 - f);
  a.rgb = min(a.rgb * max(shade, 0.0), a.a);
  return mix(b, a, cover);
}`),

  /** Into the picture: the new clip comes from far away in the middle of the old one. */
  txThrough: mixed(16, `
uniform float4 u3; // scale of the outgoing picture inverted, of the incoming one, first blur factor, one blur factor
uniform float4 u4; // softness of its edge (1 = half the window), how visible it is, corner radius
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 h = 0.5 * (u0.zw - u0.xy);
  float2 d = (p - c) * u3.z;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float2 q = d * u3.y;
    float2 o = abs(q) - h + u4.z * u2.y;
    float r = length(max(o, 0.0)) + min(max(o.x, o.y), 0.0) - u4.z * u2.y;
    float k = u4.y * clamp(0.5 - r / max(u4.x * u2.y, 1.0 * u3.y), 0.0, 1.0);
    float4 a = k < 1.0 ? txOut(txMirror(c + d * u3.x, u0)) : float4(0.0);
    float4 b = k > 0.0 ? txIn(txHold(c + q, u0)) : float4(0.0);
    sum += mix(a, b, k);
    d *= u3.w;
  }
  return sum / 8.0;
}`),

  /** Pulled wide, handed over, and snapped back. */
  txStretch: mixed(8, `
uniform float4 u3; // width of the outgoing picture inverted, of the incoming one, how much of it, half the shutter (as a factor)
float4 look(float2 p) {
  float2 s = u0.zw - u0.xy;
  float2 at = (p - u0.xy) / s;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float k = 1.0 + u3.w * (float(i) - 3.5) / 3.5;
    float y = 0.5 + (at.y - 0.5) * (1.0 + 0.10 * (1.0 - max(u3.x, u3.y)));
    float2 qa = u0.xy + float2(at.x * u3.x * k, y) * s;
    float2 qb = u0.xy + float2(1.0 - (1.0 - at.x) * u3.y * k, y) * s;
    if (u3.z < 1.0) { sum += (1.0 - u3.z) * txOut(txMirror(qa, u0)); }
    if (u3.z > 0.0) { sum += u3.z * txIn(txMirror(qb, u0)); }
  }
  return sum / 8.0;
}`),

  /** Bright parts change first. */
  txLuma: mixed(1, `
uniform float4 u3; // e, softness
float4 look(float2 p) {
  float4 a = txOut(p);
  float4 b = txIn(p);
  float l = a.a > 0.01 ? dot(a.rgb, float3(0.2126, 0.7152, 0.0722)) / a.a : 0.5;
  float m = clamp((u3.x * (1.0 + u3.y) - (1.0 - l)) / u3.y, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  float4 c = mix(a, b, m);
  // What is about to change lights up a little.
  return txLight(c, float3(1.0, 0.95, 0.85) * u2.w * 0.35 * 4.0 * m * (1.0 - m));
}`),

  txInk: mixed(1, `
uniform float4 u3; // e, softness, seed.xy
float4 look(float2 p) {
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / u2.y;
  float2 warp = float2(noise(q * 2.6 + u3.zw), noise(q * 2.6 + u3.wz + 31.0)) - 0.5;
  float2 r = q + warp * 0.42;
  float spots = min(min(length(r - float2(-0.18, -0.34)), length(r - float2(0.30, 0.10)) + 0.05), length(r - float2(-0.22, 0.52)) + 0.09);
  float f = clamp(spots * 0.95 + (fbm(q * 4.2 + u3.zw) - 0.5) * 0.26, 0.0, 0.8);
  float d = f - mix(-u3.y, 0.8 + u3.y, u3.x);
  float m = 1.0 - smoothstep(-u3.y, u3.y, d);
  float4 a = txOut(p);
  // The wet edge soaks into the old picture before the new one is there.
  a.rgb *= 1.0 - 0.6 * u2.w * exp(-max(d - u3.y, 0.0) / 0.022);
  return mix(a, txIn(p), m);
}`, HASH, NOISE),

  txBurn: mixed(1, `
uniform float4 u3; // where the fire is, flicker, seed.xy
float4 look(float2 p) {
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / u2.y;
  float2 h = 0.5 * (u0.zw - u0.xy) / u2.y;
  float along = (q.y + h.y - 0.35 * q.x) / (2.0 * h.y + 0.35);
  float f = 0.30 + 0.42 * (1.0 - along) + 0.95 * (fbm(q * 3.2 + u3.zw) - 0.5) + 0.12 * (noise(q * 26.0 + u3.wz) - 0.5);
  float d = clamp(f, 0.0, 1.0) - u3.x;
  float4 a = txOut(p);
  // Scorched, then black, just before it goes.
  float heat = exp(-max(d, 0.0) / 0.058) * u2.w;
  a.rgb *= mix(float3(1.0), float3(0.42, 0.22, 0.10), clamp(heat * 1.5, 0.0, 1.0)) * (1.0 - 0.95 * smoothstep(0.55, 0.95, heat));
  float4 b = txIn(p);
  float gone = 1.0 - smoothstep(-0.006, 0.006, d);
  float4 c = mix(a, b, gone);
  float grains = 0.65 + 0.7 * noise(q * 60.0 + u3.y * 9.0);
  float core = exp(-abs(d + 0.002) / 0.0085) * grains;
  float glow = exp(-abs(d) / (d < 0.0 ? 0.05 : 0.028));
  float3 fire = float3(1.0, 0.86, 0.52) * core * 1.3 + float3(1.0, 0.36, 0.06) * glow * 0.62;
  return txLight(c, fire * u2.w);
}`, HASH, NOISE),

  /** The shutter opens far too long. */
  txFlash: mixed(1, `
uniform float4 u3; // brightness, how much of the incoming clip
float4 look(float2 p) {
  float4 c = u3.y < 1.0 ? txOut(p) : float4(0.0);
  if (u3.y > 0.0) { c = mix(c, txIn(p), u3.y); }
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / (0.5 * (u0.zw - u0.xy));
  float f = u3.x * (1.0 - 0.18 * dot(q, q) * (1.0 - u3.x));
  float3 x = c.a > 0.0 ? c.rgb / c.a : float3(0.0);
  // As on film: more light brings every tone closer to white, and none clips.
  x = 1.0 - pow(clamp(1.0 - x, 0.0, 1.0), float3(1.0 + 4.5 * f));
  x = mix(x, float3(1.0, 0.995, 0.98), f * f);
  return float4(x * c.a, c.a);
}`),

  /** Coloured light wanders over the lens. */
  txLeak: mixed(1, `
uniform float4 u3; // e, how much of the incoming clip, seed
float blob(float2 q, float2 at, float2 size) {
  float2 d = (q - at) / size;
  return exp(-dot(d, d));
}
float4 look(float2 p) {
  float4 c = mix(txOut(p), txIn(p), u3.y);
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / (0.5 * (u0.zw - u0.xy));
  float t = u3.x * 2.0 - 1.0;
  float haze = noise(q * float2(1.6, 1.1) + float2(-t * 1.6, u3.z));
  float3 l = float3(1.0, 0.24, 0.05) * blob(q, float2(1.15 - 1.5 * (t + 1.0) * 0.5, -0.35 + 0.4 * t), float2(0.95, 1.35)) * 1.1;
  l += float3(1.0, 0.42, 0.10) * blob(q, float2(0.75 - 1.15 * (t + 1.0) * 0.55, 0.15 - 0.3 * t), float2(0.55, 1.0)) * 1.15;
  l += float3(0.95, 0.10, 0.38) * blob(q, float2(-0.9 + 0.35 * t, 0.75 - 0.5 * t), float2(0.75, 0.7)) * 0.75;
  l += float3(1.0, 0.76, 0.56) * blob(q, float2(0.55 - 1.1 * (t + 1.0) * 0.5, -0.1), float2(0.24, 0.85)) * 0.95;
  return txLight(c, l * (0.55 + 0.75 * haze) * u2.w);
}`, HASH, NOISE),

  /** Overexposed film: holes of heat that run together until all is white. */
  txFilm: mixed(1, `
uniform float4 u3; // heat 0..1, 1 = show the incoming clip, seed.xy
float4 look(float2 p) {
  float4 c = u3.y > 0.5 ? txIn(p) : txOut(p);
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / u2.y;
  float n = fbm(q * 1.9 + u3.zw) * 0.75 + 0.25 * noise(q * 1.1 + u3.wz);
  float h = u3.x * 1.85 + (n - 0.5) * 2.0 * smoothstep(0.0, 0.35, u3.x) - 0.30 * smoothstep(0.0, 0.2, u3.x);
  float3 l = float3(0.95, 0.16, 0.02) * smoothstep(0.05, 0.45, h);
  l = mix(l, float3(1.0, 0.52, 0.08), smoothstep(0.30, 0.72, h));
  l = mix(l, float3(1.0, 0.86, 0.45), smoothstep(0.62, 1.0, h));
  l = mix(l, float3(1.0, 0.99, 0.93), smoothstep(0.90, 1.22, h));
  c = txLight(c, l * smoothstep(0.0, 0.5, h));
  // At its hottest nothing of the picture is left.
  float over = smoothstep(0.75, 1.15, h);
  c.rgb = mix(c.rgb, l * c.a, over);
  return c;
}`, HASH, NOISE),

  /** A beam of light uncovers the new clip. */
  txSweep: mixed(1, `
uniform float4 u3; // direction, where the beam is (1 = half the way across), its width
float4 look(float2 p) {
  float2 h = 0.5 * (u0.zw - u0.xy);
  float2 q = p - 0.5 * (u0.xy + u0.zw);
  float d = dot(q, u3.xy) / dot(h, abs(u3.xy)) - u3.z;
  float m = 1.0 - smoothstep(-0.05, 0.05, d);
  float4 c = mix(txOut(p), txIn(p), m);
  float x = d / u3.w;
  float core = exp(-x * x * 9.0);
  float glow = exp(-abs(x) * 1.6);
  // Fine rays along the beam.
  float across = dot(q, float2(-u3.y, u3.x)) / u2.y;
  float rays = 0.7 + 0.6 * noise(float2(across * 9.0, u3.z * 2.0 + x * 0.3));
  return txLight(c, (float3(1.0, 0.98, 0.92) * core * 1.2 + float3(1.0, 0.80, 0.48) * glow * 0.75 * rays) * u2.w);
}`, HASH, NOISE),

  /** Rows of both clips tear, jump and lose their colours. */
  txGlitch: mixed(6, `
uniform float4 u3; // seed, amount, share of rows that show the new clip, row height px
float4 look(float2 p) {
  float row = floor((p.y - u0.y) / u3.w);
  float band = hash(float2(row, u3.x + 3.0)) < 0.55 ? floor(row / 3.0) * 3.0 : row;
  float hit = hash(float2(band, u3.x));
  float on = step(1.0 - 0.7 * u3.y, hit);
  float shift = (hash(float2(band + 7.0, u3.x + 11.0)) * 2.0 - 1.0) * on * u3.y * 0.34 * u2.y;
  float col = floor((p.x - u0.x + shift) / (u3.w * 3.0));
  bool second = hash(float2(band * 1.7 + 5.0, u3.x + 41.0)) < u3.z;
  // A few blocks show the other clip.
  float block = hash(float2(col + 13.0, floor(row / 2.0) + u3.x * 3.0));
  if (block > 1.0 - 0.07 * u3.y) { second = !second; shift *= -1.4; }
  float split = u3.y * u2.y * (0.010 + 0.030 * on);
  float2 q = p + float2(shift, 0.0);
  float2 o = float2(split, 0.0);
  float4 r;
  float4 g;
  float4 b;
  if (second) {
    r = txIn(txMirror(q + o, u0)); g = txIn(txMirror(q, u0)); b = txIn(txMirror(q - o, u0));
  } else {
    r = txOut(txMirror(q + o, u0)); g = txOut(txMirror(q, u0)); b = txOut(txMirror(q - o, u0));
  }
  float4 c = float4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
  float odd = hash(float2(col * 3.1 + band, u3.x + 23.0));
  if (odd > 1.0 - 0.035 * u3.y) { c.rgb = c.a - c.brg; }
  else if (odd < 0.022 * u3.y) { c.rgb = mix(c.rgb, float3(0.05, 0.95, 0.85) * c.a, 0.75); }
  float lines = 0.5 + 0.5 * cos((p.y - u0.y) / u2.y * 6.2832 * 90.0);
  c.rgb *= 1.0 - 0.22 * u3.y * lines;
  return c;
}`, HASH),

  /** The three colours part, change clips one after the other, and meet again. */
  txSplit: mixed(6, `
uniform float4 u3; // distance of red, green, blue px
uniform float4 u4; // how much of the incoming clip in red, green, blue
uniform float4 u5; // direction, scale inverted
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 q = c + (p - c) * u5.z;
  float2 pr = txMirror(q + u5.xy * u3.x, u0);
  float2 pg = txMirror(q + u5.xy * u3.y, u0);
  float2 pb = txMirror(q + u5.xy * u3.z, u0);
  float2 r = u4.x < 1.0 ? txOut(pr).ra * (1.0 - u4.x) : float2(0.0);
  float2 g = u4.y < 1.0 ? txOut(pg).ga * (1.0 - u4.y) : float2(0.0);
  float2 b = u4.z < 1.0 ? txOut(pb).ba * (1.0 - u4.z) : float2(0.0);
  if (u4.x > 0.0) { r += txIn(pr).ra * u4.x; }
  if (u4.y > 0.0) { g += txIn(pg).ga * u4.y; }
  if (u4.z > 0.0) { b += txIn(pb).ba * u4.z; }
  return float4(r.x, g.x, b.x, max(r.y, max(g.y, b.y)));
}`),

  /** Squares that grow, change clips one by one, and shrink. */
  txPixels: mixed(9, `
uniform float4 u3; // size px, share of squares that show the new clip
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 cell = floor((p - c) / u3.x);
  float2 q = c + (cell + 0.5) * u3.x;
  bool second = hash(cell + 71.0) < u3.y;
  float4 s = float4(0.0);
  for (int i = 0; i < 9; i++) {
    float y = floor(float(i) / 3.0);
    float2 o = float2(float(i) - y * 3.0, y) - 1.0;
    float2 t = txHold(q + o * u3.x / 3.0, u0);
    s += second ? txIn(t) : txOut(t);
  }
  return s / 9.0;
}`, HASH),

  /** No signal. */
  txStatic: mixed(1, `
uniform float4 u3; // noise 0..1, 1 = show the incoming clip, seed.xy
uniform float4 u4; // where the dark bar is, tearing px
float4 look(float2 p) {
  float y = (p.y - u0.y) / (u0.w - u0.y);
  float line = floor((p.y - u0.y) / (u2.y / 150.0));
  float tear = (noise(float2(y * 7.0, u3.z)) - 0.5) * 2.0;
  tear = tear * tear * tear * 3.0 + (hash(float2(line, u3.w)) - 0.5) * 0.35;
  float2 q = txMirror(p + float2(tear * u4.y, 0.0), u0);
  float4 c = u3.y > 0.5 ? txIn(q) : txOut(q);
  // Grains are wider than high, as on a tube.
  float2 g = floor(float2((p.x - u0.x) / (u2.y / 100.0), line));
  float n = hash(g + u3.zw);
  float patches = noise(float2(y * 5.0 + u3.w, u3.z));
  float k = clamp(u3.x * 1.7 - 0.7 * patches, 0.0, 1.0);
  float off = (y - u4.x) * 7.0;
  float bar = 1.0 - 0.55 * u2.w * exp(-off * off);
  float grey = dot(c.rgb, float3(0.3, 0.59, 0.11));
  c.rgb = mix(c.rgb, float3(grey), 0.8 * k);
  c.rgb = mix(c.rgb, float3(n * n * 1.05) * c.a, k * 0.92) * bar;
  c.rgb *= 1.0 - 0.25 * u2.w * step(0.5, fract(line * 0.5));
  return min(c, c.a);
}`, HASH, NOISE),

  /** A shape opens in the middle. */
  txShape: mixed(1, `
uniform float4 u3; // size px, kind (0 circle, 1 diamond, 2 heart, 3 star), turn, shadow width px
float shape(float2 q) {
  if (u3.y < 0.5) { return length(q) - u3.x; }
  if (u3.y < 1.5) { return (abs(q.x) + abs(q.y) - u3.x) * 0.70711; }
  if (u3.y < 2.5) {
    float2 h = float2(abs(q.x), -q.y) / max(u3.x, 0.001);
    h.y += 0.55;
    float d = h.x + h.y > 1.0
      ? length(h - float2(0.25, 0.75)) - 0.35355
      : length(h.y > h.x + 1.0 ? h - float2(0.0, 1.0) : h - 0.5 * max(h.x + h.y, 0.0)) * (h.x > h.y ? 1.0 : -1.0);
    return d * u3.x;
  }
  float2 k1 = float2(0.809017, -0.587785);
  float2 k2 = float2(-0.809017, -0.587785);
  float2 s = float2(abs(q.x), -q.y);
  s -= 2.0 * max(dot(k1, s), 0.0) * k1;
  s -= 2.0 * max(dot(k2, s), 0.0) * k2;
  s = float2(abs(s.x), s.y - u3.x);
  float2 ba = 0.45 * float2(0.587785, 0.809017) - float2(0.0, 1.0);
  float h = clamp(dot(s, ba) / dot(ba, ba), 0.0, u3.x);
  return length(s - ba * h) * sign(s.y * ba.x - s.x * ba.y);
}
float4 look(float2 p) {
  float2 q = p - 0.5 * (u0.xy + u0.zw);
  if (u3.x <= 0.0) { return txOut(p); }
  float d = shape(turn(q, float2(cos(u3.z), sin(u3.z))));
  float m = clamp(0.5 - d, 0.0, 1.0);
  if (m >= 1.0) { return txIn(p); }
  float4 a = txOut(p);
  a.rgb *= 1.0 - 0.5 * u2.w * exp(-max(d, 0.0) / u3.w);
  return m > 0.0 ? mix(a, txIn(p), m) : a;
}`, TURN),

  txClock: mixed(1, `
uniform float4 u3; // angle of the hand, shadow width px
float4 look(float2 p) {
  float2 q = p - 0.5 * (u0.xy + u0.zw);
  float a = atan(q.x, -q.y);
  if (a < 0.0) { a += 6.283185; }
  float r = max(length(q), 0.5);
  float d = (a - u3.x) * r;
  float m = clamp(0.5 - d, 0.0, 1.0);
  float4 c = mix(txOut(p), txIn(p), m);
  // The hand: a thin bright line with a shadow ahead of it.
  c.rgb *= 1.0 - 0.5 * u2.w * step(0.0, d) * exp(-d / u3.y);
  return txLight(c, float3(1.0) * 0.8 * u2.w * exp(-abs(d) / (0.0035 * u2.y)));
}`),

  /** Slats turn until they are edge-on. */
  txBlinds: mixed(2, `
uniform float4 u3; // progress, slats, delay between top and bottom
float4 look(float2 p) {
  float h = (u0.w - u0.y) / u3.y;
  float n = clamp(floor((p.y - u0.y) / h), 0.0, u3.y - 1.0);
  float f = (p.y - u0.y) - (n + 0.5) * h;
  float t = clamp(u3.x * (1.0 + u3.z) - u3.z * n / max(u3.y - 1.0, 1.0), 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  float turned = cos(t * 1.570796);
  float half_ = 0.5 * h * turned;
  float d = abs(f) - half_;
  float4 b = txIn(p);
  b.rgb *= 1.0 - (1.0 - t) * 0.65;
  if (d >= 0.5 || turned <= 0.001) { return b; }
  float2 q = float2(p.x, u0.y + (n + 0.5) * h + f / turned);
  q.x = 0.5 * (u0.x + u0.z) + (p.x - 0.5 * (u0.x + u0.z)) * (1.0 - 0.05 * sin(t * 1.570796) * f / half_);
  float4 a = txOut(txHold(q, u0));
  a.rgb *= 1.0 - 0.75 * t + 0.25 * t * f / max(half_, 0.5);
  // While it lies flat, a slat has no edge.
  float m = t <= 0.0 ? 1.0 : clamp(0.5 - d, 0.0, 1.0);
  return mix(b, min(a, a.a), m);
}`),

  /** Slanted bars grow from one side to the other. */
  txStripes: mixed(1, `
uniform float4 u3; // progress, bar width px, direction
uniform float4 u4; // delay from one end to the other
// Distance to the front of bar n, and how much of the pixel at x it covers.
float2 bar(float x, float n, float reach) {
  float t = clamp(u3.x * (1.0 + u4.x) - u4.x * n * u3.y / (2.0 * reach), 0.0, 1.0);
  if (t <= 0.0) { return float2(1e5, 0.0); }
  t = 1.0 - (1.0 - t) * (1.0 - t);
  // Two pixels too many at the end, so that no hairline stays between two bars.
  float d = x - n * u3.y - t * (u3.y + 2.0);
  return float2(d, clamp(0.5 - d, 0.0, 1.0) * clamp(x - n * u3.y + 0.5, 0.0, 1.0));
}
float4 look(float2 p) {
  float reach = 0.5 * dot(u0.zw - u0.xy, abs(u3.zw));
  float x = dot(p - 0.5 * (u0.xy + u0.zw), u3.zw) + reach;
  float n = floor(x / u3.y + 0.5 / u3.y);
  float2 b = bar(x, n, reach);
  float m = max(b.y, bar(x, n - 1.0, reach).y);
  if (u3.x * (1.0 + u4.x) - u4.x >= 1.0) { m = 1.0; }
  float4 a = txOut(p);
  a.rgb *= 1.0 - 0.5 * u2.w * exp(-max(b.x, 0.0) / (0.02 * u2.y));
  return mix(a, txIn(p), m);
}`),

  /** Tiles flip over in two waves. */
  txChecker: mixed(1, `
uniform float4 u3; // progress, tile px, delay across the window, how much later the odd ones go
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 q = (p - c) / u3.y;
  float2 cell = floor(q);
  float2 f = (q - cell - 0.5) * u3.y;
  float2 h = 0.5 * (u0.zw - u0.xy) / u3.y;
  float wave = clamp(dot((cell + 0.5) / h, float2(0.25, 0.25)) + 0.5, 0.0, 1.0);
  float odd = mod(cell.x + cell.y, 2.0);
  float wait = u3.z * wave + u3.w * odd;
  float t = clamp(u3.x * (1.0 + u3.z + u3.w) - wait, 0.0, 1.0);
  if (t <= 0.0) { return txOut(p); }
  if (t >= 1.0) { return txIn(p); }
  t = t * t * (3.0 - 2.0 * t);
  float turned = cos(t * 3.141593);
  float w = max(abs(turned), 0.001);
  float lift = 1.0 + 0.10 * sin(t * 3.141593) * f.x / (0.5 * u3.y * w) * 0.5;
  float2 s = float2(f.x / w, f.y / lift);
  float2 d = abs(s) - 0.5 * u3.y;
  float m = clamp(0.5 - d.x * w, 0.0, 1.0) * clamp(0.5 - d.y, 0.0, 1.0);
  float2 at = txHold(c + (cell + 0.5) * u3.y + clamp(s, -0.5 * u3.y, 0.5 * u3.y), u0);
  float4 k = turned > 0.0 ? txOut(at) : txIn(at);
  k.rgb *= 0.45 + 0.55 * w;
  float4 under = txIn(p);
  under.rgb *= 0.62;
  return mix(under, k, m);
}`),

  /** Six-sided cells open from the middle outwards. */
  txHoney: mixed(1, `
uniform float4 u3; // progress, cell px, delay from the middle to the corner
float4 look(float2 p) {
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / u3.y;
  float2 r = float2(1.0, 1.7320508);
  float2 a = mod(q, r) - 0.5 * r;
  float2 b = mod(q - 0.5 * r, r) - 0.5 * r;
  float2 g = dot(a, a) < dot(b, b) ? a : b;
  float2 id = q - g;
  float2 h = abs(g);
  // 0 in the middle of a cell, 0.5 on its rim.
  float rim = max(dot(h, float2(0.5, 0.8660254)), h.x);
  float far = length(id * u3.y) / length(0.5 * (u0.zw - u0.xy));
  float wait = u3.z * clamp(0.85 * far + 0.15 * hash(floor(id * 2.0 + 0.5)), 0.0, 1.0);
  float t = clamp(u3.x * (1.0 + u3.z) - wait, 0.0, 1.0);
  if (t <= 0.0) { return txOut(p); }
  if (t >= 1.0) { return txIn(p); }
  t = 1.0 - (1.0 - t) * (1.0 - t);
  float d = (rim - 0.5 * t) * u3.y;
  float4 c = mix(txOut(p), txIn(p), clamp(0.5 - d, 0.0, 1.0));
  c.rgb *= 1.0 - 0.45 * step(0.0, d) * exp(-max(d, 0.0) / (0.12 * u3.y));
  return txLight(c, float3(0.9) * (1.0 - t) * exp(-abs(d) / (0.0035 * u2.y)));
}`, HASH),

  /** A drop falls into the picture; the new clip lies behind the first wave. */
  txRipple: mixed(2, `
uniform float4 u3; // radius of the wave px, its width px, height px, waves in it
float4 look(float2 p) {
  float2 q = p - 0.5 * (u0.xy + u0.zw);
  float r = max(length(q), 0.001);
  float x = (r - u3.x) / u3.y;
  float fade = exp(-x * x * 2.2) * u2.w;
  float phase = x * u3.w;
  float2 t = txMirror(p + q / r * sin(phase) * fade * u3.z, u0);
  float m = 1.0 - smoothstep(-0.35, 0.35, x);
  float4 c = m <= 0.0 ? txOut(t) : m >= 1.0 ? txIn(t) : mix(txOut(t), txIn(t), m);
  // Slopes that face the light, up on the left, shine.
  float slope = cos(phase) * fade * dot(q / r, float2(-0.55, -0.83));
  c.rgb *= 1.0 - 0.35 * max(-slope, 0.0);
  return txLight(c, float3(0.95, 0.98, 1.0) * 0.5 * pow(max(slope, 0.0), 2.0));
}`),

  /** Both clips wind up around the middle. */
  txTwirl: mixed(2, `
uniform float4 u3; // turn of the outgoing clip, of the incoming one, how much of it, 1 / radius
float2 wound(float2 q, float angle) {
  float k = clamp(1.0 - length(q) * u3.w, 0.0, 1.0);
  float a = angle * k * k;
  return turn(q, float2(cos(a), sin(a)));
}
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float2 q = p - c;
  float4 a = u3.z < 1.0 ? txOut(txMirror(c + wound(q, u3.x), u0)) : float4(0.0);
  float4 b = u3.z > 0.0 ? txIn(txMirror(c + wound(q, u3.y), u0)) : float4(0.0);
  float4 s = mix(a, b, u3.z);
  float k = clamp(1.0 - length(q) * u3.w, 0.0, 1.0);
  s.rgb *= 1.0 - 0.35 * u2.w * k * k;
  return s;
}`, TURN),

  /** The picture turns to liquid and flows over into the other. */
  txLiquid: mixed(2, `
uniform float4 u3; // e, flow, how far it is pushed px, softness
float4 look(float2 p) {
  float2 q = (p - 0.5 * (u0.xy + u0.zw)) / u2.y;
  float2 f = q * 2.1 + float2(0.0, u3.y);
  float2 w = float2(noise(f), noise(f + 41.0));
  float2 g = f + (w - 0.5) * 2.4;
  float n = noise(g * 1.15 + 7.0);
  float2 push = float2(noise(g + 13.0), noise(g + 57.0)) - 0.5;
  float m = 1.0 - smoothstep(-u3.w, u3.w, n * 0.55 + 0.45 * (0.5 + 0.55 * q.y) - mix(-u3.w, 1.0 + u3.w, u3.x));
  float2 o = push * u3.z;
  float4 a = m < 1.0 ? txOut(txMirror(p + o, u0)) : float4(0.0);
  float4 b = m > 0.0 ? txIn(txMirror(p - o * 0.8, u0)) : float4(0.0);
  float4 c = mix(a, b, m);
  float gloss = pow(clamp(1.0 - abs(n - 0.52) * 7.0, 0.0, 1.0), 3.0);
  return txLight(c, float3(0.16) * gloss * u2.w);
}`, HASH, NOISE),

  /** The new clip runs down over the old one like thick paint. */
  txDrip: mixed(1, `
uniform float4 u3; // edge of the paint px below the top, how far the drops are ahead px, width of a drop px
float2 dropAt(float n) { return float2(hash(float2(n, 3.7)), hash(float2(n, 19.3))); }
float paint(float2 q) {
  float w = u3.z;
  float d = q.y - u3.x;
  float n = floor(q.x / w);
  for (int i = 0; i < 3; i++) {
    float k = n + float(i) - 1.0;
    float2 h = dropAt(k);
    float r = w * (0.24 + 0.20 * h.y);
    float x = q.x - (k + 0.5 + 0.3 * (h.y - 0.5)) * w;
    float tip = u3.x + u3.y * (0.15 + 0.85 * h.x * h.x);
    float one = length(float2(x, max(q.y - tip, 0.0))) - r;
    // Drops grow out of the edge without a corner.
    float m = clamp(0.5 + 0.5 * (d - one) / (0.42 * w), 0.0, 1.0);
    d = mix(d, one, m) - 0.42 * w * m * (1.0 - m);
  }
  return d;
}
float4 look(float2 p) {
  float2 q = p - u0.xy;
  float d = paint(q);
  float e = 1.0;
  float2 g = float2(paint(q + float2(e, 0.0)) - d, paint(q + float2(0.0, e)) - d);
  g /= max(length(g), 0.0001);
  float4 a = txOut(p);
  // Its shadow falls down and to the right.
  float under = paint(q - float2(0.10, 0.22) * u3.z);
  a.rgb *= 1.0 - 0.5 * u2.w * clamp(0.5 - under / (0.22 * u3.z), 0.0, 1.0);
  if (d >= 0.5) { return a; }
  float rim = clamp(1.0 + d / (0.26 * u3.z), 0.0, 1.0);
  rim *= rim;
  float4 b = txIn(txMirror(p - g * rim * 0.22 * u3.z * u2.w, u0));
  float lit = dot(g, float2(-0.6, -0.8));
  b.rgb *= 1.0 - 0.45 * rim * max(-lit, 0.0) * u2.w;
  float shine = max(1.0 - abs(rim - 0.45) * 3.2, 0.0) * smoothstep(0.35, 1.0, dot(g, float2(-0.97, 0.24)));
  b = txLight(b, float3(0.85) * shine * u2.w);
  return mix(a, b, clamp(0.5 - d, 0.0, 1.0));
}`, HASH),

  /** The sheet curls up from a corner and lets the new clip out from under it. */
  txPage: mixed(3, `
uniform float4 u3; // direction the page is pulled in, where it leaves the table px, radius of the curl px
float inside(float2 q) {
  float2 d = min(q - u0.xy, u0.zw - q) + 0.5;
  return clamp(min(d.x, d.y), 0.0, 1.0);
}
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float r = u3.w;
  // Behind the line (negative) the page still lies flat.
  float s = u3.z - dot(p - c, u3.xy);
  float2 dir = -u3.xy;
  float4 page = float4(0.0);
  float cover = 0.0;
  if (s < r) {
    float a = s > 0.0 ? asin(clamp(s / r, 0.0, 1.0)) : 0.0;
    float2 front = s > 0.0 ? p + dir * (a * r - s) : p;
    cover = inside(front);
    if (cover > 0.0) {
      page = txOut(txHold(front, u0));
      page.rgb *= 1.0 - 0.35 * max(s, 0.0) / r;
    }
  }
  float4 b = txIn(p);
  // The curl keeps the light from what lies under it.
  float open = max(s, 0.0);
  b.rgb *= 1.0 - 0.6 * u2.w * exp(-max(open - r * 0.8, 0.0) / (0.09 * u2.y)) * step(0.0, s);
  float4 sum = mix(b, page, cover);
  if (s < r) {
    float a = s > 0.0 ? 3.141593 - asin(clamp(s / r, 0.0, 1.0)) : 3.141593;
    float2 back = p + dir * (a * r - s - min(s, 0.0));
    float2 near = min(back - u0.xy, u0.zw - back);
    float gap = -min(near.x, near.y);
    float over = inside(back);
    // Shadow of the turned part on the page.
    sum.rgb *= 1.0 - 0.38 * u2.w * exp(-max(gap, 0.0) / (0.035 * u2.y)) * step(s, 0.0);
    if (over > 0.0) {
      float4 k = txOut(txHold(back, u0));
      float bend = s > 0.0 ? sqrt(max(1.0 - s * s / (r * r), 0.0)) : 1.0;
      float light = 0.70 + 0.30 * bend - 0.16 * exp(-abs(min(s, 0.0)) / (0.7 * r)) * step(s, 0.0);
      k.rgb = mix(k.rgb, float3(0.95, 0.94, 0.91) * k.a, 0.78) * light;
      sum = mix(sum, k, over);
    }
  }
  return sum;
}`),

  /** Fluted glass slides in front of both clips. */
  txGlass: mixed(2, `
uniform float4 u3; // bar width px, bend, e, delay across the window
float4 look(float2 p) {
  float2 c = 0.5 * (u0.xy + u0.zw);
  float x = (p.x - c.x) / u3.x;
  float n = floor(x);
  float f = x - n - 0.5;
  float across = clamp(((n + 0.5) * u3.x + c.x - u0.x) / (u0.z - u0.x), 0.0, 1.0);
  float m = clamp(u3.z * (1.0 + u3.w) / 0.35 - (u3.w * across) / 0.35, 0.0, 1.0);
  // Each bar is a lens: it shows a wide piece of the picture, squeezed.
  float bent = f + u3.y * (f * 3.4 + 6.0 * f * f * f);
  float2 q = txMirror(float2(c.x + (n + 0.5 + bent) * u3.x, p.y + u3.y * f * 0.35 * u3.x), u0);
  float4 s = m <= 0.0 ? txOut(q) : m >= 1.0 ? txIn(q) : mix(txOut(q), txIn(q), m);
  float edge = 0.5 - abs(f);
  s.rgb *= 1.0 - 0.38 * u3.y * exp(-edge * 13.0) * step(0.0, f);
  float gleam = (f + 0.33) * 11.0;
  return txLight(s, float3(0.42) * u3.y * exp(-gleam * gleam));
}`),

  /** The old clip cracks and its pieces shrink away from the point of impact. */
  txShatter: mixed(2, `
uniform float4 u3; // progress, size of a piece px, delay from the impact outwards, seed
float4 look(float2 p) {
  float2 hitAt = 0.5 * (u0.xy + u0.zw) + float2(0.06, -0.08) * u2.y;
  float2 q = (p - hitAt) / u3.y;
  float2 i = floor(q);
  float2 best = float2(0.0);
  float d1 = 9.0;
  for (int k = 0; k < 9; k++) {
    float y = floor(float(k) / 3.0);
    float2 cell = i + float2(float(k) - y * 3.0, y) - 1.0;
    float2 at = cell + 0.15 + 0.7 * txHash2(cell + u3.w);
    float2 d = at - q;
    float l = dot(d, d);
    if (l < d1) { d1 = l; best = at; }
  }
  // Distance to the nearest crack, in pieces.
  float crack = 9.0;
  for (int k = 0; k < 9; k++) {
    float y = floor(float(k) / 3.0);
    float2 cell = i + float2(float(k) - y * 3.0, y) - 1.0;
    float2 at = cell + 0.15 + 0.7 * txHash2(cell + u3.w);
    float2 d = at - best;
    if (dot(d, d) > 0.0001) { crack = min(crack, dot(0.5 * (best + at) - q, normalize(d))); }
  }
  float2 rnd = txHash2(best * 7.0 + u3.w);
  float reach = length(0.5 * (u0.zw - u0.xy)) / u3.y;
  float far = clamp(length(best) / reach, 0.0, 1.0);
  float cracked = smoothstep(0.0, 0.10, u3.x - 0.10 * far);
  float t = clamp((u3.x * (1.0 + u3.z) - u3.z * (0.75 * far + 0.25 * rnd.x) - 0.12 * (1.0 - u3.x)) , 0.0, 1.0);
  float gone = t * t;
  float2 out_ = (rnd - 0.5) * 0.35 * cracked * u3.y * (0.25 + 1.6 * t) + normalize(best + 0.001) * -0.25 * gone * u3.y;
  float4 b = txIn(p);
  float edge = (crack - 0.62 * gone) * u3.y;
  float m = gone <= 0.0 ? 1.0 : clamp(edge + 0.5, 0.0, 1.0);
  b.rgb *= 1.0 - 0.5 * (1.0 - t) * step(0.0001, gone) * exp(min(edge, 0.0) / (0.03 * u2.y));
  float4 a = txOut(txMirror(p + out_ * min(u2.w * 2.0, 1.0), u0));
  float side = dot(rnd - 0.5, float2(0.7, 0.7));
  a.rgb *= 1.0 + cracked * side * 0.55 * u2.w;
  a = min(a, a.a);
  float line = exp(-max(edge, 0.0) / (0.0028 * u2.y));
  a = txLight(a, float3(0.9, 0.96, 1.0) * line * cracked * 0.85 * min(u2.w * 2.0, 1.0));
  return mix(b, a, m);
}`, SPREAD),

  /** Out of focus: sixteen samples on a disc, bright ones count more. A second, smaller disc smooths it. */
  txLens: mixed(32, `
uniform float4 u3; // radius px, how much of the incoming clip, how much bright spots grow
float4 look(float2 p) {
  float4 sum = float4(0.0);
  float total = 0.0;
  float2 v = float2(0.0, 1.0);
  for (int i = 0; i < 16; i++) {
    float r = sqrt((float(i) + 0.5) / 16.0) * u3.x;
    v = float2(-0.737369 * v.x - 0.675490 * v.y, 0.675490 * v.x - 0.737369 * v.y);
    float2 q = txHold(p + v * r, u0);
    float4 c = u3.y < 1.0 ? txOut(q) * (1.0 - u3.y) : float4(0.0);
    if (u3.y > 0.0) { c += txIn(q) * u3.y; }
    float l = max(c.r, max(c.g, c.b));
    float w = 1.0 + u3.z * l * l * l * l;
    sum += c * w;
    total += w;
  }
  return sum / total;
}`),

  /** That second disc. */
  txSoft: program(`
uniform float4 u0; // window
uniform float4 u1; // where to blur
uniform float4 u2; // radius px
half4 main(float2 p) {
  if (p.x < u1.x || p.y < u1.y || p.x > u1.z || p.y > u1.w) { return image.eval(p); }
  float4 s = float4(image.eval(p));
  float2 v = float2(0.0, 1.0);
  for (int i = 0; i < 8; i++) {
    float r = sqrt((float(i) + 1.0) / 8.0) * u2.x;
    v = float2(-0.737369 * v.x - 0.675490 * v.y, 0.675490 * v.x - 0.737369 * v.y);
    s += float4(image.eval(clamp(p + v * r, u0.xy + 0.5, u0.zw - 0.5)));
  }
  return half4(s / 9.0);
}`, 9, 1),
} satisfies Record<string, ShaderSource>;
