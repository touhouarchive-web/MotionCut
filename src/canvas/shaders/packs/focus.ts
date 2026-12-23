import { CHROMA, COLOR, EDGE, HASH, NOISE, program, TURN, type ShaderSource } from '../program';

const f = (v: number) => v.toFixed(5);

/** Beyond the edge of an opaque picture comes its mirror image: streaks of repeated edge pixels look broken. */
const FOLD = `
float2 focusFold(float2 p, float4 r) {
  if (r.z <= r.x) { return p; }
  float2 a = r.xy + 1.0;
  float2 b = r.zw - 1.0;
  p = a + abs(p - a);
  p = b - abs(b - p);
  return clamp(p, a, b);
}
`;

/**
 * Between a sharp picture, one blurred a little (0.3 of the full sigma) and one blurred fully.
 * Mixing by variance makes \`t\` act like the size of the blur, so no double image shows.
 */
const LEVELS = `
half4 focusMix(half4 sharp, half4 mid, half4 wide, float t) {
  float v = t * t;
  return v < 0.09 ? mix(sharp, mid, half(v / 0.09)) : mix(mid, wide, half((v - 0.09) / 0.91));
}
`;

/** How much a pixel counts as a light. A lens spreads lights as bright shapes; plain averages drown them. */
const LIGHT = `
float focusLight(float4 c) {
  float l = clamp((max(c.r, max(c.g, c.b)) - 0.58) / 0.42, 0.0, 1.0);
  return l * l;
}
`;

/** Points spread evenly over a disc in rings, as \`tap\` calls: place on the disc, and the factor that makes it a hexagon. */
const discTaps = (rings: [radius: number, count: number][]) =>
  rings
    .flatMap(([r, n], ring) =>
      Array.from({ length: n }, (_, i) => {
        const t = ((i + (ring % 2) * 0.5) / n) * Math.PI * 2;
        const third = Math.PI / 3;
        const hex = Math.cos(third / 2) / Math.cos((t % third) - third / 2);
        return `  s += focusTap(q + u1.x * turn(float2(${f(r * Math.cos(t))}, ${f(r * Math.sin(t))}) * mix(1.0, ${f(hex * 1.07)}, u1.z), u2.zw), n);`;
      }),
    )
    .join('\n');

const disc = (rings: [number, number][]) =>
  program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, weight of lights, hexagon 0..1, 1 / zoom
uniform float4 u2; // centre.xy, cosine and sine of the turn
float4 focusTap(float2 q, inout float n) {
  float4 c = float4(image.eval(edge(q, u0)));
  float w = 1.0 + u1.y * focusLight(c);
  n += w;
  return c * w;
}
half4 main(float2 p) {
  float2 q = u2.xy + (p - u2.xy) * u1.w;
  float n = 0.0;
  float4 s = float4(0.0);
${discTaps(rings)}
  return half4(s / n) * half(cover(p, u0));
}`, rings.reduce((sum, r) => sum + r[1], 0), 1, EDGE, TURN, LIGHT);

/** Sixteen neighbours that look like the pixel itself are averaged; those across an edge don't count. */
const SMOOTH = `
float4 focusSmooth(float2 p, float4 c, float r, float e, float4 rect) {
  float4 s = c;
  float n = 1.0;
${Array.from({ length: 16 }, (_, i) => {
  const r = Math.sqrt((i + 0.7) / 16);
  const t = i * 2.399963;
  return `  s += focusNear(p + r * float2(${f(r * Math.cos(t))}, ${f(r * Math.sin(t))}), c, e, rect, n);`;
}).join('\n')}
  return s / n;
}
`;
const NEAR = `
float4 focusNear(float2 q, float4 c, float e, float4 rect, inout float n) {
  float4 x = float4(image.eval(edge(q, rect)));
  float4 d = x - c;
  float w = max(0.0, 1.0 - dot(d, d) * e);
  w *= w;
  n += w;
  return x * w;
}
`;

export const FOCUS_SHADERS = {
  /** First and second step of a lens blur: a small disc fills the gaps between the points of the large one. */
  focusDiscFine: disc([[0.94, 10], [0.56, 5], [0, 1]]),
  focusDisc: disc([[0.9, 17], [0.6, 10], [0.25, 5]]),

  irisBlur: program(`
uniform float4 u0; // centre.xy, 1 / half width, 1 / half height
uniform float4 u1; // 1 / soft edge
half4 main(float2 p) {
  float t = smoothstep(0.0, 1.0, (length((p - u0.xy) * u0.zw) - 1.0) * u1.x);
  return focusMix(image.eval(p), aux.eval(p), mask.eval(p), t);
}`, 1, 3, LEVELS),

  tiltShift: program(`
uniform float4 u0; // across the band.xy, where it lies, half its width
uniform float4 u1; // 1 / soft edge, toy colours
half4 main(float2 p) {
  float t = smoothstep(0.0, 1.0, (abs(dot(p, u0.xy) - u0.z) - u0.w) * u1.x);
  half4 c = focusMix(image.eval(p), aux.eval(p), mask.eval(p), t);
  float a = max(float(c.a), 1e-4);
  float3 x = float3(c.rgb) / a;
  // Painted models: strong colours, light shadows, crisp mid-tones.
  float3 y = mix(float3(luma(x)), x, 1.55);
  y = clamp(y * 1.05 + 0.015, 0.0, 1.0);
  y = mix(y, y * y * (3.0 - 2.0 * y), 0.45);
  return half4(half3(mix(x, y, u1.y) * float(c.a)), c.a);
}`, 1, 3, LEVELS, COLOR),

  progressiveBlur: program(`
uniform float4 u0; // direction.xy, start, 1 / length
uniform float4 u1; // darken
half4 main(float2 p) {
  float t = clamp((dot(p, u0.xy) - u0.z) * u0.w, 0.0, 1.0);
  half4 c = focusMix(image.eval(p), aux.eval(p), mask.eval(p), t);
  return half4(c.rgb * half(1.0 - u1.x * t * t * (3.0 - 2.0 * t)), c.a);
}`, 1, 3, LEVELS),

  /** 16 places on an arc. Run twice, the second time 16x coarser. Turning keeps the radius, so both agree on \`k\`. */
  spinBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, angle step
uniform float4 u2; // sharp radius, 1 / soft edge
half4 main(float2 p) {
  float2 v = p - u1.xy;
  float a = u1.z * smoothstep(0.0, 1.0, (length(v) - u2.x) * u2.y);
  float2 cs = float2(cos(a), sin(a));
  float2 to = float2(cos(7.5 * a), -sin(7.5 * a));
  v = float2(v.x * to.x - v.y * to.y, v.x * to.y + v.y * to.x);
  float4 s = float4(0.0);
  for (int i = 0; i < 16; i++) {
    s += float4(image.eval(focusFold(u1.xy + v, u0)));
    v = float2(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x);
  }
  return half4(s / 16.0) * half(cover(p, u0));
}`, 16, 1, EDGE, FOLD),

  /** A zoom blur whose colours are spread along the ray, red inside and blue outside. */
  prismBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, log-scale step, colour
uniform float4 u2; // sharp radius, 1 / soft edge
half4 main(float2 p) {
  float2 d = p - u1.xy;
  float k = u1.z * smoothstep(0.0, 1.0, (length(d) - u2.x) * u2.y);
  float4 s = float4(0.0);
  for (int i = 0; i < 16; i++) {
    float t = (float(i) + 0.5) / 16.0;
    float3 w = float3(3.0 * t * t, 6.0 * t * (1.0 - t), 3.0 * (1.0 - t) * (1.0 - t));
    float4 c = float4(image.eval(focusFold(u1.xy + d * exp(k * (float(i) - 7.5)), u0)));
    s += float4(c.rgb * mix(float3(1.0), w, u1.w), c.a);
  }
  s /= 16.0;
  return half4(half3(min(s.rgb, s.a)), half(s.a)) * half(cover(p, u0));
}`, 16, 1, EDGE, FOLD),

  /** A short piece of a ray, fading to both ends: laid end over end by the next step they make a smooth line. */
  starLine: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy, weight of lights
half4 main(float2 p) {
  float4 s = float4(0.0);
  float n = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = float(i) - 3.5;
    float4 c = float4(image.eval(edge(p + u1.xy * t, u0)));
    float w = (1.0 - abs(t) / 4.0) * (1.0 + u1.z * focusLight(c));
    s += c * w;
    n += w;
  }
  return half4(s / n) * half(cover(p, u0));
}`, 8, 1, EDGE, LIGHT),

  /** Two crossing lines, one from each input. Where only one of them meets a light, that one is shown: a ray. */
  starBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy, weight of lights
half4 main(float2 p) {
  float4 a = float4(0.0);
  float4 b = float4(0.0);
  float2 n = float2(0.0);
  for (int i = 0; i < 8; i++) {
    float t = float(i) - 3.5;
    float w = 1.0 - abs(t) / 4.4;
    float4 c = float4(image.eval(edge(p + u1.xy * t, u0)));
    float x = w * (1.0 + u1.z * focusLight(c));
    a += c * x;
    n.x += x;
    c = float4(aux.eval(edge(p + float2(-u1.y, u1.x) * t, u0)));
    x = w * (1.0 + u1.z * focusLight(c));
    b += c * x;
    n.y += x;
  }
  // Without lights the weights add up to 4.3636.
  float2 l = 1.0 - 4.3636 / n;
  return half4(mix(a / n.x, b / n.y, 0.5 + 0.5 * (l.y - l.x))) * half(cover(p, u0));
}`, 16, 2, EDGE, LIGHT),

  /** One-sided trail, strongest at its head. */
  rushBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // step.xy
half4 main(float2 p) {
  float4 s = float4(0.0);
  for (int i = 0; i < 16; i++) {
    s += float4(image.eval(focusFold(p + u1.xy * float(i), u0))) * (1.0 - 0.045 * float(i));
  }
  return half4(s / 10.6) * half(cover(p, u0));
}`, 16, 1, EDGE, FOLD),

  /** The picture where a shaking camera has it, blurred along the curve it took to get there. */
  shakeBlur: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, cosine and sine of the tilt (times 1 / zoom)
uniform float4 u2; // place.xy, speed.xy
uniform float4 u3; // curve.xy, turning
half4 main(float2 p) {
  float2 v = p - u1.xy - u2.xy;
  v = float2(v.x * u1.z + v.y * u1.w, v.y * u1.z - v.x * u1.w);
  float4 s = float4(0.0);
  for (int i = 0; i < 16; i++) {
    float t = (float(i) - 7.5) / 7.5;
    float2 o = (u2.zw + u3.xy * t + float2(-v.y, v.x) * u3.z) * t;
    s += float4(image.eval(focusFold(u1.xy + v + o, u0)));
  }
  return half4(s / 16.0) * half(cover(p, u0));
}`, 16, 1, EDGE, FOLD),

  doubleVision: program(`
uniform float4 u0; // rect
uniform float4 u1; // offset.xy, strength of the second image
half4 main(float2 p) {
  half4 a = image.eval(focusFold(p + u1.xy, u0));
  half4 b = aux.eval(focusFold(p - u1.xy, u0));
  return mix(a, b, half(0.5 * u1.z)) * half(cover(p, u0));
}`, 1, 2, EDGE, FOLD),

  /** Every grain bends the light its own way. Two looks through the glass, or the grains turn into blocks. */
  frostedGlass: program(`
uniform float4 u0; // rect
uniform float4 u1; // origin.xy, 1 / grain size, amount
uniform float4 u2; // frost
half4 main(float2 p) {
  float2 q = (p - u1.xy) * u1.z;
  // The two grids lie at an angle, so that large grains don't show as squares.
  float2 r = float2(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y);
  float2 n = float2(noise(q), noise(r + 57.3)) - 0.5;
  float2 m = float2(noise(r * 0.37 + 11.7), noise(q * 0.37 + 91.1)) - 0.5;
  half4 c = 0.5 * (image.eval(edge(p + (n + 0.8 * m) * u1.w, u0)) + image.eval(edge(p + (0.8 * m - 0.6 * n.yx) * u1.w, u0)));
  // Each grain catches the light on one side.
  float x = (n.x + n.y + 0.7 * (m.x + m.y)) * 0.13 * u2.x;
  c.rgb = c.rgb * half(1.0 - 0.3 * u2.x) + c.a * half(0.26 * u2.x + x);
  return half4(clamp(c.rgb, half3(0.0), half3(c.a)), c.a) * half(cover(p, u0));
}`, 2, 1, EDGE, HASH, NOISE),

  /** A blurred copy laid over, and its bright parts screened on top. */
  softFocus: program(`
uniform float4 u0; // haze, glow
uniform float4 u1; // tint of the glow.rgb
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 b = float4(aux.eval(p));
  // Lights lose less than shadows gain: the haze veils the picture without dimming it.
  float4 m = c + (max(b - c, 0.0) + 0.6 * min(b - c, 0.0)) * u0.x;
  float3 g = b.rgb * b.rgb / max(b.a, 1e-3) * u1.rgb * u0.y;
  g = max(g + (hash(floor(p) + 512.0) - 0.5) / 255.0 * step(0.004, b.a), 0.0);
  m.rgb = m.rgb + g * (1.0 - m.rgb / max(m.a, 1e-3));
  return half4(half3(clamp(m.rgb, 0.0, m.a)), half(m.a));
}`, 1, 2, HASH),

  smoothSkinFirst: program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, how much a difference counts
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  return half4(focusSmooth(p, c, u1.x, u1.y, u0));
}`, 17, 1, EDGE, NEAR, SMOOTH),

  smoothSkin: program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, how much a difference counts, amount, skin only
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 s = focusSmooth(p, c, u1.x, u1.y, u0);
  float4 o = float4(aux.eval(p));
  // Skin of every shade has nearly the same direction in the CbCr plane.
  float3 x = s.rgb / max(s.a, 1e-3);
  float2 uv = chroma(x);
  float l = length(uv);
  float skin = smoothstep(0.80, 0.93, dot(uv, float2(-0.55, 0.835)) / max(l, 1e-3));
  skin *= smoothstep(0.025, 0.06, l) * (1.0 - smoothstep(0.26, 0.34, l)) * smoothstep(0.08, 0.2, max(x.r, x.g));
  // A trace of the fine texture stays, or skin turns to plastic.
  s = mix(s, o, 0.12);
  return half4(mix(o, s, u1.z * mix(1.0, skin, u1.w)));
}`, 17, 2, EDGE, NEAR, SMOOTH, CHROMA),

  sharpen: program(`
uniform float4 u0; // rect
uniform float4 u1; // radius, amount, noise level
half4 main(float2 p) {
  half4 o = image.eval(p);
  float4 c = float4(o);
  float r = u1.x;
  float d = 0.7071 * r;
  float4 a = float4(image.eval(edge(p + float2(r, 0.0), u0)));
  float4 b = float4(image.eval(edge(p - float2(r, 0.0), u0)));
  float4 e = float4(image.eval(edge(p + float2(0.0, r), u0)));
  float4 g = float4(image.eval(edge(p - float2(0.0, r), u0)));
  float4 s = a + b + e + g;
  s += float4(image.eval(edge(p + float2(d, d), u0))) + float4(image.eval(edge(p + float2(d, -d), u0)));
  s += float4(image.eval(edge(p + float2(-d, d), u0))) + float4(image.eval(edge(p + float2(-d, -d), u0)));
  // Brightness only: sharpened colours fringe. Limited, so strong edges get no thick halo.
  float x = luma(c.rgb - s.rgb / 8.0);
  x *= smoothstep(0.0, 1.0, abs(x) / u1.z);
  x = x * u1.y / (1.0 + 2.2 * abs(x) * u1.y);
  return half4(half3(clamp(c.rgb + x * c.a, 0.0, c.a)), o.a);
}`, 9, 1, EDGE, COLOR),

  /** Contrast between a place and its surroundings, mostly in the mid-tones. */
  clarity: program(`
uniform float4 u0; // rect
uniform float4 u1; // amount, texture, radius of the texture
half4 main(float2 p) {
  float4 c = float4(image.eval(p));
  float4 b = float4(aux.eval(p));
  float r = u1.z;
  float4 s = float4(image.eval(edge(p + float2(r, 0.4 * r), u0))) + float4(image.eval(edge(p - float2(r, 0.4 * r), u0)));
  s += float4(image.eval(edge(p + float2(-0.4 * r, r), u0))) + float4(image.eval(edge(p - float2(-0.4 * r, r), u0)));
  s *= 0.25;
  float a = max(c.a, 1e-3);
  float l = luma(c.rgb) / a;
  float d = l - luma(b.rgb) / max(b.a, 1e-3);
  float m = 1.0 - pow(abs(2.0 * l - 1.0), 3.0);
  // Limited, so that a dark shape against the sky gets no glowing outline.
  d = d / (1.0 + 5.0 * abs(d)) * m * u1.x;
  float t = luma(c.rgb - s.rgb) / a;
  t = t / (1.0 + 4.0 * abs(t)) * u1.y;
  float3 x = c.rgb / a;
  // Scaling keeps the hue; adding alone would wash colours out.
  float y = clamp(l + d + t, 0.0, 1.0);
  x = mix(x + (y - l), x * (y / max(l, 0.02)), 0.6);
  return half4(half3(clamp(x, 0.0, 1.0) * c.a), half(c.a));
}`, 5, 2, EDGE, COLOR),

  censorBlur: program(`
uniform float4 u0; // centre.xy, 1 / half width, 1 / half height
uniform float4 u1; // where the edge begins, 1 / its width
half4 main(float2 p) {
  float t = smoothstep(0.0, 1.0, (1.0 - length((p - u0.xy) * u0.zw)) * u1.x);
  return mix(image.eval(p), aux.eval(p), half(t));
}`, 1, 2),

  censorMosaic: program(`
uniform float4 u0; // rect
uniform float4 u1; // centre.xy, half size.xy
uniform float4 u2; // block size, 1 / soft edge
half4 main(float2 p) {
  half4 c = image.eval(p);
  float2 d = (u1.zw - abs(p - u1.xy)) * u2.y;
  float2 e = clamp(d + 0.5 * step(1.0, u2.y), 0.0, 1.0);
  float t = e.x * e.y;
  if (t <= 0.0) { return c; }
  float2 q = (floor((p - u1.xy) / u2.x) + 0.5) * u2.x + u1.xy;
  float s = u2.x / 3.0;
  float4 m = float4(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      m += float4(image.eval(edge(q + float2(float(x), float(y)) * s, u0)));
    }
  }
  return mix(c, half4(m / 9.0) * half(cover(p, u0)), half(t));
}`, 10, 1, EDGE),
} satisfies Record<string, ShaderSource>;
