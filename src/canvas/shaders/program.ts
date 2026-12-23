/** What the SkSL programs are made of. The rules they follow are at the top of sksl.ts. */

export const EDGE = `
float2 edge(float2 p, float4 r) {
  return r.z > r.x ? clamp(p, r.xy + 1.0, r.zw - 1.0) : p;
}
float cover(float2 p, float4 r) {
  if (r.z <= r.x) { return 1.0; }
  float2 d = clamp(min(p - r.xy, r.zw - p) + 0.5, 0.0, 1.0);
  return d.x * d.y;
}
`;

export const COLOR = `
const float3 LUMA = float3(0.2126, 0.7152, 0.0722);
float luma(float3 c) { return dot(c, LUMA); }
float3 toLinear(float3 c) {
  return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, float3(2.4)), step(float3(0.04045), c));
}
float3 toGamma(float3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), float3(1.0 / 2.4)) - 0.055, step(float3(0.0031308), c));
}
`;

export const HASH = `
float hash(float2 p) {
  float3 q = fract(float3(p.x, p.y, p.x) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

export const CHROMA = `
float2 chroma(float3 c) {
  return float2(dot(c, float3(-0.1146, -0.3854, 0.5)), dot(c, float3(0.5, -0.4542, -0.0458)));
}
`;

export type ShaderSource = {
  /** Functions it shares with others, declared once per program. */
  helpers: string[];
  body: string;
  /** How many float4 uniforms it takes. */
  uniforms: number;
  children: 1 | 2 | 3;
  /** Samples per child, used to decide which effects may be merged into one draw. */
  taps: number;
  /** Reads its own pixel only, as `image.eval(p)`: may be compiled into the step before it. */
  own?: true;
};

export const program = (source: string, taps = 1, children: 1 | 2 | 3 = 1, ...helpers: string[]): ShaderSource => ({
  helpers,
  body: source.replace(/^uniform float4 u\d;.*$/gm, '').trim(),
  uniforms: (source.match(/^uniform float4 u\d;/gm) ?? []).length,
  children,
  taps,
});

/** A step that reads only its own pixel, as `image.eval(p)`, and so costs no pass of its own. */
export const ownPixel = (source: string, ...helpers: string[]): ShaderSource => ({ ...program(source, 1, 1, ...helpers), own: true });

/** Smooth value noise 0..1, and four octaves of it. Needs HASH before it. */
export const NOISE = `
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), f.x),
             mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), f.x), f.y);
}
float fbm(float2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = float2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + 17.0;
    a *= 0.5;
  }
  return s / 0.9375;
}
`;

/** `turn(v, cosine and sine)` rotates a vector. */
export const TURN = `
float2 turn(float2 v, float2 cs) { return float2(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x); }
`;

export const HSV = `
float3 toHsv(float3 c) {
  float4 k = float4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  float4 p = mix(float4(c.bg, k.wz), float4(c.gb, k.xy), step(c.b, c.g));
  float4 q = mix(float4(p.xyw, c.r), float4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return float3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-5)), d / (q.x + 1e-5), q.x);
}
float3 toRgb(float3 c) {
  float3 p = abs(fract(c.xxx + float3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(float3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;
