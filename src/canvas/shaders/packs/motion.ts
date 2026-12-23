import { EDGE, ownPixel, program, type ShaderSource } from '../program';

/** Mirrors positions outside the rectangle back into it, without a break. */
const FOLD = `
float2 motionFold(float2 p, float4 r) {
  float2 s = r.zw - r.xy;
  float2 t = (p - r.xy) / s + 1.0;
  return r.xy + s * abs(t - 2.0 * floor(t * 0.5) - 1.0);
}
`;

/** Soft edge of a moved rectangle; f = picture px per output px. */
const SIDE = `
float motionSide(float2 q, float4 r, float2 f) {
  float2 d = clamp(min(q - r.xy, r.zw - q) / f + 0.5, 0.0, 1.0);
  return d.x * d.y;
}
`;

/** Product of complex numbers: turns and scales `v`. */
const CMUL = `
float2 motionMul(float2 v, float2 m) { return float2(v.x * m.x - v.y * m.y, v.x * m.y + v.y * m.x); }
`;

export const MOTION_SHADERS = {
  /** The picture under any flat movement. */
  motionMove: program(`
uniform float4 u0; // rect
uniform float4 u1; // output to picture: 2 x 2 matrix
uniform float4 u2; // shift.xy, picture px per output px.xy
uniform float4 u3; // 1 = it moves inside its frame
half4 main(float2 p) {
  float2 q = float2(dot(u1.xy, p), dot(u1.zw, p)) + u2.xy;
  if (u0.z <= u0.x) { return image.eval(q); }
  if (u3.x > 0.5) { return image.eval(edge(motionFold(q, u0), u0)) * half(cover(p, u0)); }
  return image.eval(edge(q, u0)) * half(motionSide(q, u0, u2.zw));
}`, 1, 1, EDGE, FOLD, SIDE),

  /** The same seen through an open shutter: the way from start to end is a parabola through three poses. */
  motionSmear: program(`
uniform float4 u0; // rect
uniform float4 u1; // output to picture in the middle: 2 x 2 matrix
uniform float4 u2; // its shift.xy, picture px per output px.xy
uniform float4 u3; // change over half the time: matrix
uniform float4 u4; // its shift.xy, 1 = it moves inside its frame
uniform float4 u5; // bend of the way: matrix
uniform float4 u6; // its shift.xy
half4 main(float2 p) {
  float2 q = float2(dot(u1.xy, p), dot(u1.zw, p)) + u2.xy;
  float2 v = float2(dot(u3.xy, p), dot(u3.zw, p)) + u4.xy;
  float2 w = float2(dot(u5.xy, p), dot(u5.zw, p)) + u6.xy;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float s = (float(i) - 3.5) * 0.25;
    float2 a = q + s * (v + s * w);
    if (u0.z <= u0.x) { sum += float4(image.eval(a)); }
    else if (u4.z > 0.5) { sum += float4(image.eval(edge(motionFold(a, u0), u0))); }
    else { sum += float4(image.eval(edge(a, u0))) * motionSide(a, u0, u2.zw); }
  }
  return half4(sum * 0.125) * half(u4.z > 0.5 ? cover(p, u0) : 1.0);
}`, 8, 1, EDGE, FOLD, SIDE),

  /** Moved inside its frame, with a softer and darker world of mirrored copies around it. `aux` is that world's picture. */
  mirrorShift: program(`
uniform float4 u0; // rect
uniform float4 u1; // output to picture: 2 x 2 matrix
uniform float4 u2; // shift.xy, picture px per output px, shadow's inverse length
uniform float4 u3; // atmosphere
half4 main(float2 p) {
  float2 q = float2(dot(u1.xy, p), dot(u1.zw, p)) + u2.xy;
  float2 a = edge(motionFold(q, u0), u0);
  float on = motionSide(q, u0, float2(u2.z));
  float4 inside = float4(image.eval(a));
  float4 world = float4(aux.eval(a));
  // The picture throws a soft shadow on it, and haze takes its contrast.
  float2 away = max(max(u0.xy - q, q - u0.zw), 0.0);
  float shadow = exp(-length(away) * u2.w);
  world.rgb = mix(world.rgb, float3(0.40, 0.44, 0.50), 0.28 * u3.x) * (1.0 - u3.x * (0.42 + 0.33 * shadow));
  return half4(mix(world, inside, on)) * half(cover(p, u0));
}`, 2, 2, EDGE, FOLD, SIDE),

  /** A flat card in space. Eight samples per pixel, spread out as far as it is seen from the side. */
  motionCard: program(`
uniform float4 u0; // rect
uniform float4 u1; // output to picture: 3 x 3 matrix by rows, about the centre
uniform float4 u2;
uniform float4 u3; // last of the matrix, light, 1 = it moves inside its frame
uniform float4 u4; // centre.xy
half4 main(float2 p) {
  float2 d = p - u4.xy;
  float3 h = float3(dot(u1.xy, d) + u1.z, u1.w * d.x + u2.x * d.y + u2.y, u2.z * d.x + u2.w * d.y + u3.x);
  float3 hx = float3(u1.x, u1.w, u2.z);
  float3 hy = float3(u1.y, u2.x, u2.w);
  float z = max(h.z, 1e-5);
  float2 q = h.xy / z;
  // Picture px per output px, along the picture's own two sides.
  float2 f = max(sqrt((hx.xy - q * hx.z) * (hx.xy - q * hx.z) + (hy.xy - q * hy.z) * (hy.xy - q * hy.z)) / z, 1e-3);
  // Towards the horizon a pixel holds more than the whole picture; it must not count as its edge.
  if (u0.z > u0.x) { f = min(f, 0.5 * (u0.zw - u0.xy)); }
  float open = clamp(max(f.x, f.y) - 1.0, 0.0, 1.0);
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float t = float(i);
    float2 o = float2((t + 0.5) / 8.0, fract(t * 0.375 + 0.0625)) - 0.5;
    float3 g = h + (hx * o.x + hy * o.y) * open;
    float2 a = u4.xy + g.xy / max(g.z, 1e-5);
    if (u0.z <= u0.x) { sum += float4(image.eval(a)); }
    else if (u3.z > 0.5) { sum += float4(image.eval(edge(motionFold(a, u0), u0))); }
    else { sum += float4(image.eval(edge(a, u0))) * motionSide(a, u0, f); }
  }
  float seen = step(1e-5, h.z) * (u3.z > 0.5 ? cover(p, u0) : 1.0);
  return half4(float4(sum.rgb * u3.y, sum.a) * 0.125 * seen);
}`, 8, 1, EDGE, FOLD, SIDE),

  /** Four corners that move on their own, and sides that bend with them. */
  rubberWobble: program(`
uniform float4 u0; // rect
uniform float4 u1; // content rect
uniform float4 u2; // way of the corners: top left.xy, top right.xy
uniform float4 u3; // bottom left.xy, bottom right.xy
uniform float4 u4; // bend of the top.y, bottom.y, left.x, right.x
uniform float4 u5; // 1 = it moves inside its frame, zoom
float2 rubberWay(float2 p) {
  float2 t = clamp((p - u1.xy) / (u1.zw - u1.xy), -0.3, 1.3);
  float2 b = max(4.0 * t * (1.0 - t), -0.6);
  float2 d = mix(mix(u2.xy, u2.zw, t.x), mix(u3.xy, u3.zw, t.x), t.y);
  return d + float2(b.y * mix(u4.z, u4.w, t.x), b.x * mix(u4.x, u4.y, t.y));
}
half4 main(float2 p) {
  float2 c = 0.5 * (u1.xy + u1.zw);
  float2 a = c + (p - c) * u5.y;
  float2 q = a - rubberWay(a - 0.7 * rubberWay(a));
  if (u0.z <= u0.x) { return image.eval(q); }
  if (u5.x > 0.5) { return image.eval(edge(motionFold(q, u0), u0)) * half(cover(p, u0)); }
  return image.eval(edge(q, u0)) * half(motionSide(q, u0, float2(1.0)));
}`, 1, 1, EDGE, FOLD, SIDE),

  /** The light of one frame. */
  motionFlicker: ownPixel(`
uniform float4 u0; // light
half4 main(float2 p) {
  half4 c = image.eval(p);
  float3 x = float3(c.rgb) * u0.x;
  // Bright parts bend towards white instead of being cut off there.
  float a = float(c.a);
  return half4(half3(u0.x > 1.0 ? x / (1.0 + (u0.x - 1.0) * float3(c.rgb) / max(a, 1e-3)) : x), c.a);
}`),

  mirror: program(`
uniform float4 u0; // rect
uniform float4 u1; // point on the line.xy, direction of the side that is replaced.xy
half4 main(float2 p) {
  float2 q = p - u1.zw * 2.0 * max(dot(p - u1.xy, u1.zw), 0.0);
  if (u0.z <= u0.x) { return image.eval(q); }
  return image.eval(edge(motionFold(q, u0), u0)) * half(cover(p, u0));
}`, 1, 1, EDGE, FOLD),

  quadMirror: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, centre in the picture.xy
uniform float4 u2; // turn and scale.xy, sample distance
half4 main(float2 p) {
  float2 q = u1.zw + motionMul(abs(p - u1.xy), u2.xy);
  float4 sum = float4(0.0);
  for (int i = 0; i < 4; i++) {
    float t = float(i);
    float2 a = q + (float2(t, mod(1.0 + t * 2.0 - floor(t * 0.5), 4.0)) - 1.5) * u2.z;
    if (u0.z > u0.x) { a = edge(motionFold(a, u0), u0); }
    sum += float4(image.eval(a));
  }
  return half4(sum * 0.25) * half(cover(p, u0));
}`, 4, 1, EDGE, FOLD, CMUL),

  kaleidoscope: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, centre in the picture.xy
uniform float4 u2; // angle of two segments, turn, scale, sample distance
uniform float4 u3; // turn of the whole
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float r = length(d);
  float t0 = r < 1e-3 ? 0.0 : atan(d.y, d.x) - u3.x;
  t0 = abs(t0 - u2.x * floor(t0 / u2.x) - 0.5 * u2.x) + u2.y;
  float2 q = u1.zw + r * u2.z * float2(cos(t0), sin(t0));
  float4 sum = float4(0.0);
  for (int i = 0; i < 4; i++) {
    float t = float(i);
    float2 a = q + (float2(t, mod(1.0 + t * 2.0 - floor(t * 0.5), 4.0)) - 1.5) * u2.w;
    if (u0.z > u0.x) { a = edge(motionFold(a, u0), u0); }
    sum += float4(image.eval(a));
  }
  return half4(sum * 0.25) * half(cover(p, u0));
}`, 4, 1, EDGE, FOLD),

  /**
   * Up to twelve copies, visited from the one on top down until nothing shows through. Each has the place, turn
   * and size of the one before times a step. `aux` and `mask` are blurred for the smaller ones, as mipmaps are.
   */
  motionCopies: program(`
uniform float4 u0; // rect
uniform float4 u1; // where a copy has anything
uniform float4 u2; // centre.xy, copies, 1 = the last one is mirrored outwards
uniform float4 u3; // offset of the first.xy, what the next adds.xy
uniform float4 u4; // turn and 1 / size of the first.xy, of the next.xy
uniform float4 u5; // turn of the offset.xy, blur levels per doubling
uniform float4 u6; // opacity of the first, of the next, light of the first, of the next
uniform float4 u7; // extra opacity of the first, of the last
half4 main(float2 p) {
  float4 sum = float4(0.0);
  float2 off = u3.xy;
  float2 m = u4.xy;
  float alpha = u6.x;
  float light = u6.z;
  for (int i = 0; i < 12; i++) {
    float n = float(i);
    if (n > u2.z - 0.5 || sum.a > 0.996) { break; }
    float2 q = u2.xy + motionMul(p - u2.xy - off, m);
    float f = length(m);
    bool last = n > u2.z - 1.5;
    float on = 1.0;
    if (last && u2.w > 0.5) { q = motionFold(q, u0); }
    else if (u0.z > u0.x) { on = motionSide(q, u0, float2(f)); }
    else { on = step(u1.x, q.x) * step(q.x, u1.z) * step(u1.y, q.y) * step(q.y, u1.w); }
    if (on > 0.0) {
      float2 a = edge(q, u0);
      float level = clamp(log2(max(f, 1.0)) * u5.z, 0.0, 2.0);
      float4 c;
      if (level < 0.02) { c = float4(image.eval(a)); }
      else if (level < 1.0) { c = mix(float4(image.eval(a)), float4(aux.eval(a)), level); }
      else if (level < 1.98) { c = mix(float4(aux.eval(a)), float4(mask.eval(a)), level - 1.0); }
      else { c = float4(mask.eval(a)); }
      c *= on * alpha * (n < 0.5 ? u7.x : 1.0) * (last ? u7.y : 1.0);
      sum += float4(c.rgb * min(light, 1.0), c.a) * (1.0 - sum.a);
    }
    off = motionMul(off, u5.xy) + u3.zw;
    m = motionMul(m, u4.zw);
    alpha *= u6.y;
    light *= u6.w;
  }
  return half4(sum);
}`, 24, 3, EDGE, FOLD, SIDE, CMUL),

  gridRepeat: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cell.xy
uniform float4 u2; // columns, rows, 1 / size, row offset
uniform float4 u3; // stagger, phase
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float row = floor(d.y / u1.w + 0.5 * u2.y);
  float shift = (row - 2.0 * floor(row * 0.5) - 0.5) * u2.w;
  float col = floor((d.x - shift) / u1.z + 0.5 * u2.x);
  if (row < 0.0 || col < 0.0 || row > u2.y - 0.5 || col > u2.x - 0.5) { return half4(0.0); }
  float2 c = (float2(col, row) + 0.5 - 0.5 * u2.xy) * u1.zw + float2(shift, 0.0);
  float s = u2.z / (1.0 - u3.x * (0.5 - 0.5 * cos(u3.y - (col + row) * 0.8)));
  float2 q = u1.xy + (d - c) * s;
  float4 sum = float4(0.0);
  for (int i = 0; i < 4; i++) {
    float t = float(i);
    float2 a = q + (float2(t, mod(1.0 + t * 2.0 - floor(t * 0.5), 4.0)) - 1.5) * 0.25 * max(s - 0.8, 0.0);
    sum += float4(image.eval(edge(a, u0)));
  }
  return half4(sum * 0.25) * half(u0.z > u0.x ? motionSide(q, u0, float2(s)) : 1.0);
}`, 4, 1, EDGE, SIDE),

  splitScreen: program(`
uniform float4 u0; // rect
uniform float4 u1; // content rect
uniform float4 u2; // panel.xy, panel with its gap.xy
uniform float4 u3; // columns, rows, 1 / size, gap
uniform float4 u4; // offset per panel.xy
half4 main(float2 p) {
  float2 cell = clamp(floor((p - u1.xy) / u2.zw), float2(0.0), u3.xy - 1.0);
  float2 f = p - u1.xy - cell * u2.zw;
  float2 inside = clamp(min(f, u2.xy - f) + 0.5, 0.0, 1.0);
  // Panels without a gap must meet without a line.
  float2 between = step(float2(0.5), cell) * step(f, 0.5 * u2.xy) + step(cell, u3.xy - 1.5) * step(0.5 * u2.xy, f);
  inside = mix(inside, float2(1.0), clamp(between, 0.0, 1.0) * (1.0 - min(u3.w, 1.0)));
  float2 q = 0.5 * (u1.xy + u1.zw) + (f - 0.5 * u2.xy) * u3.z + (cell - 0.5 * (u3.xy - 1.0)) * u4.xy;
  if (u0.z > u0.x) { q = edge(motionFold(q, u0), u0); }
  return image.eval(q) * half(inside.x * inside.y);
}`, 1, 1, EDGE, FOLD),

  echoTrail: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy, copies, opacity of each next
uniform float4 u2; // tint, strength
half4 main(float2 p) {
  float4 sum = float4(image.eval(edge(p, u0)));
  float alpha = u1.w;
  bool solid = u0.z > u0.x;
  for (int i = 1; i <= 12; i++) {
    float n = float(i);
    float left = clamp(u1.z - n + 1.0, 0.0, 1.0);
    if (left <= 0.0 || (!solid && sum.a > 0.996)) { break; }
    float2 q = p - u1.xy * n;
    if (solid) { q = edge(motionFold(q, u0), u0); }
    float4 c = float4(image.eval(q));
    float bright = dot(c.rgb, float3(0.2126, 0.7152, 0.0722));
    float t = u2.w * min(n * 0.34, 1.0);
    // On a solid picture the echoes are light, elsewhere they stand behind it.
    if (solid) { sum.rgb = max(sum.rgb, mix(c.rgb, u2.rgb * bright * 1.3, t) * alpha * left); }
    else { sum += float4(mix(c.rgb, u2.rgb * (0.35 * c.a + 0.65 * bright), t), c.a) * alpha * left * (1.0 - sum.a); }
    alpha *= u1.w;
  }
  sum.rgb = min(sum.rgb, float3(sum.a));
  return half4(sum) * half(cover(p, u0));
}`, 13, 1, EDGE, FOLD),

  endlessScroll: program(`
uniform float4 u0; // rect
uniform float4 u1; // content rect
uniform float4 u2; // way.xy, 1 / size, mirror
uniform float4 u3; // blur step.xy, sample distance
half4 main(float2 p) {
  float2 c = 0.5 * (u1.xy + u1.zw);
  float2 size = u1.zw - u1.xy;
  float2 q = c + (p - c) * u2.z - u2.xy;
  float4 sum = float4(0.0);
  for (int i = 0; i < 8; i++) {
    float t = float(i);
    float2 a = q + u3.xy * (t - 3.5) + (float2(mod(t, 4.0), mod(1.0 + t * 2.0 - floor(t * 0.5), 4.0)) - 1.5) * u3.z;
    float2 b = u2.w > 0.5 ? motionFold(a, u1) : u1.xy + a - u1.xy - size * floor((a - u1.xy) / size);
    sum += float4(image.eval(edge(b, u0)));
  }
  return half4(sum * 0.125) * half(cover(p, u1));
}`, 8, 1, EDGE, FOLD),
} satisfies Record<string, ShaderSource>;
