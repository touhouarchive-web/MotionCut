/**
 * Particles, weather and drawn lines, painted over the picture.
 *
 * Shared conventions:
 * - `u0` is the frame: centre.xy, design px per raster px, raster px per design px. A design px is
 *   1/1440 of the square root of the picture's area: one px of a 1080 x 1920 video.
 * - Particles sit in a grid of cells, one each, at a random place up to half a cell off its middle.
 *   Looking at the four nearest cells is then enough for anything up to half a cell in radius.
 * - Scrolling is counted in cells and wraps at 512; cell numbers repeat every 128. Speeds of layers and
 *   columns are multiples of a quarter, so nothing jumps at the wrap. Turns and lives count whole cycles
 *   of a phase 0..1 for the same reason.
 * - No functions in the bodies: a step may be compiled twice into one program. Helpers are shared.
 */
import { EDGE, HASH, NOISE, ownPixel, program, TURN, type ShaderSource } from '../program';

/** Four random numbers for a cell. */
const PT_RAND = `
float4 ptRand(float2 p) {
  float4 q = fract(p.xyxy * float4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
`;

/** How much of a pixel a line of half width `w` covers, `d` px from its middle. */
const PT_LINE = `
float ptLine(float d, float w) { return max(min(d + 0.5, w) - max(d - 0.5, -w), 0.0); }
`;

/** Adds light that is worked out already, 0..1. */
const PT_ADD = `
half4 ptAdd(half4 c, float3 g) {
  return half4(half3(min(float3(c.rgb) + min(g, 1.0) * (float(c.a) - 0.75 * float3(c.rgb)), float(c.a))), c.a);
}
`;

/** Coverage of a disc, and light added to a picture that turns softly to full brightness. */
const PT_DRAW = `
float ptDisc(float d, float r, float aa) {
  float s = max(r, 0.65 * aa);
  return clamp((s - d) / aa + 0.5, 0.0, 1.0) * r * r / (s * s);
}
half4 ptShine(half4 c, float3 g) {
  float3 l = 1.0 - exp(-max(g, 0.0));
  return half4(half3(min(float3(c.rgb) + l * (float(c.a) - 0.75 * float3(c.rgb)), float(c.a))), c.a);
}
`;

/** Random numbers along a line, joined by straight pieces: -1..1. */
const PT_JAG = `
float ptJag(float x, float seed) {
  float i = floor(x);
  return mix(hash(float2(i, seed)), hash(float2(i + 1.0, seed)), x - i) * 2.0 - 1.0;
}
`;

/** Winds a plane up like smoke: sine waves across each other, each finer than the last. */
const PT_SWIRL = `
float2 ptSwirl(float2 p, float turns) {
  float f = 1.7;
  float2x2 m = float2x2(0.8, 0.6, -0.6, 0.8);
  float2x2 r = m;
  for (int i = 0; i < 6; i++) {
    float2 v = r * p;
    p += 0.62 / f * sin(f * v.y + 6.2831853 * turns * float(1 + i) + float(i) * 1.7) * float2(r[0].x, r[1].x);
    r = r * m;
    f *= 1.45;
  }
  return p;
}
`;

const PT_FBM = `
float ptFbm(float2 p) {
  float s = 0.53 * noise(p);
  p = float2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + 17.0;
  s += 0.27 * noise(p);
  p = float2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + 17.0;
  return s + 0.20 * noise(p);
}
`;

const PT_SEGMENT = `
float ptSegment(float2 p, float2 a, float2 b) {
  float2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / max(dot(d, d), 1e-4), 0.0, 1.0));
}
`;

/** Distance to a heart about two high, its tip at the bottom. */
const PT_HEART = `
float ptHeart(float2 p) {
  p = float2(abs(p.x), 0.62 - p.y) / 1.12;
  if (p.x + p.y > 1.0) { return (length(p - float2(0.25, 0.75)) - 0.35355) * 1.12; }
  float2 a = p - float2(0.0, 1.0);
  float2 b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * (p.x > p.y ? 1.12 : -1.12);
}
`;

/**
 * Straight strokes towards a point: how much of a pixel they cover. The angle only picks the stroke. How far
 * away it is comes from its direction, because phones work out an arctangent too roughly for a clean edge.
 */
const PT_STROKES = `
float ptStrokes(float2 v, float2 polar, float count, float seed, float amount, float4 shape) {
  // polar: angle in turns, radius px. shape: tip radius, full radius, width, uneven tips.
  float best = 0.0;
  float first = floor(polar.x * count - 0.5);
  for (int n = 0; n < 2; n++) {
    float i = first + float(n);
    float4 h = ptRand(float2(mod(i, count), seed));
    // Lines come in bunches with gaps between them.
    float bunch = ptRand(float2(floor(mod(i, count) * 13.0 / count), seed + 9.0)).x;
    float a = (i + 0.5 + 0.8 * (h.y - 0.5)) / count * 6.2831853;
    float away = abs(v.x * sin(a) - v.y * cos(a));
    float tip = shape.x * (1.0 + shape.w * (h.z * h.z * 1.7 - 0.35 + 0.5 * (bunch - 0.5)));
    float grow = clamp((polar.y - tip) / max(shape.y - tip, 1.0), 0.0, 1.5);
    float w = shape.z * (0.3 + 1.7 * h.w * h.w * h.w) * grow;
    best = max(best, h.x > amount * (0.55 + 0.9 * bunch) ? 0.0 : ptLine(away, w));
  }
  return best;
}
`;

export const PARTICLES_SHADERS = {
  /** Four depths of flakes: small and sharp far away, large and out of focus up close. */
  snowfall: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, softness, scroll, sway phase
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
    float clear = 1.0;
    for (int l = 0; l < 4; l++) {
      float n = float(l);
      float cell = 46.0 + 8.0 * n + 16.0 * n * n;
      float aa = u0.z / cell;
      float2 g = q / cell + float2(n * 7.31, n * 3.77 - u1.z * (l == 0 ? 1.0 : 1.75 - 0.25 * n));
      float sway = g.y * 0.7853982 + 6.2831853 * u1.w * 2.0 + n * 2.1;
      g.x += 0.28 * sin(sway);
      float lean = 0.22 * cos(sway);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 131.0 * n);
        float r = (0.035 + 0.075 * h.z * h.z) * (l == 3 ? 1.7 : 1.0) * clamp((u1.x * 1.1 - h.w) * 6.0, 0.0, 1.0);
        if (!(r <= 0.0)) {
          float2 v = g - i - 0.5 - 0.86 * (h.xy - 0.5);
          v.x += 0.1 * sin(6.2831853 * (u1.w * (3.0 + floor(h.z * 4.0)) + h.x)) - lean * v.y;
          float blur = max(aa, r * u1.y * (0.5 + 0.5 * n));
          float s = max(r, 0.65 * blur);
          float a = smoothstep(s + 0.5 * blur, s - 0.5 * blur, length(v)) * r * r / (s * s);
          clear *= 1.0 - a * (l == 3 ? 0.55 : 0.6 + 0.4 * h.y);
        }
      }
    }
    done = half4(mix(c.rgb, half3(u2.rgb) * c.a, half((1.0 - clear) * u2.a)), c.a);
  }
  return done;
}`, PT_RAND, TURN),

  /** Streaks in three depths, and rings where drops hit the ground. */
  rainfall: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, splashes, life phase
uniform float4 u4; // bottom, height of the ground
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 o = (p - u0.xy) * u0.z;
  float2 q = turn(o, float2(u3.x, -u3.y));
  float light = 0.0;
  for (int l = 0; l < 3; l++) {
    float n = float(l);
    float2 cell = float2(15.0 + 19.0 * n * n + 5.0 * n, 380.0 + 230.0 * n);
    float2 g = q / cell;
    float w = 0.9 + 0.8 * n;
    for (int k = 0; k < 2; k++) {
      float i = floor(g.x - 0.5) + float(k);
      float4 h = ptRand(float2(i, 17.0 * n));
      float y = g.y + h.x * 64.0 - u1.y * (1.0 + 0.25 * floor(h.y * 3.0));
      float j = floor(y);
      float4 e = ptRand(float2(i, mod(j, 128.0) + 200.0 * n));
      float len = 0.26 + 0.22 * e.y;
      float s = (y - j - e.x * (1.0 - len)) / len;
      float d = abs(g.x - i - 0.5 - 0.9 * (h.z - 0.5)) * cell.x * u0.w;
      float r = w * (0.6 + 0.8 * e.w) * u0.w;
      float shape = s * s * step(0.0, s) * smoothstep(1.0, 0.97, s);
      light += shape * ptLine(d, r) * clamp((u1.x * 1.1 - e.z) * 6.0, 0.0, 1.0) * (0.46 + 0.2 * n);
    }
  }
  float z = (o.y - u4.x + u4.y) / u4.y;
  if (u3.z > 0.0 && z > 0.0) {
    // The ground in perspective: rings on it look like flat ovals.
    float depth = 1.0 / (0.22 + z);
    float2 g = float2(o.x * depth / 105.0, depth * 5.2);
    float2 first = floor(g - 0.5);
    for (int k = 0; k < 4; k++) {
      float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
      float4 h = ptRand(i + 61.0);
      float cycles = 9.0 + floor(h.x * 7.0);
      float life = u3.w * cycles + h.y;
      float f = fract(life);
      float4 e = ptRand(i + 61.0 + 19.0 * mod(floor(life), cycles));
      float2 v = g - i - 0.5 - 0.7 * (e.xy - 0.5);
      float r = 0.36 * sqrt(f) * (0.6 + 0.4 * e.z);
      float ring = smoothstep(0.075, 0.0, abs(length(v) - r)) * (1.0 - f) * (1.0 - f);
      ring += smoothstep(0.09, 0.0, length(v)) * smoothstep(0.22, 0.0, f);
      light += ring * u3.z * step(e.w, 0.25 + u1.x) * smoothstep(0.0, 0.25, z) * 0.75;
    }
  }
  return half4(mix(c.rgb, half3(u2.rgb) * c.a, half(clamp(light * u2.a, 0.0, 0.9))), c.a);
}`, PT_RAND, PT_LINE, TURN),

  /** Drops on a window: small ones that sit, large ones that run and leave a clear trail. `aux` is the picture through mist. */
  rainOnGlass: program(`
uniform float4 u0; // frame
uniform float4 u1; // rect
uniform float4 u2; // amount, bend px, scroll, life phase
uniform float4 u3; // mist
half4 main(float2 p) {
  half4 here = image.eval(p);
  float2 q = (p - u0.xy) * u0.z;
  float2 bend = float2(0.0);
  float wet = 0.0;
  float wiped = 0.0;
  for (int l = 0; l < 2; l++) {
    float cell = l == 0 ? 40.0 : 104.0;
    float2 g = q / cell + 9.3 * float(l);
    float2 first = floor(g - 0.5);
    for (int k = 0; k < 4; k++) {
      float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
      float4 h = ptRand(i + 71.0 * float(l));
      float cycles = 1.0 + floor(h.x * 4.0);
      float life = u2.w * cycles + h.y;
      float f = fract(life);
      float4 e = ptRand(i + 71.0 * float(l) + 23.0 * mod(floor(life), cycles) + 7.0);
      float r = (0.10 + 0.24 * e.z * e.z) * smoothstep(0.0, 0.03, f) * sqrt(1.0 - f) * clamp((u2.x * 0.9 - h.w) * 5.0, 0.0, 1.0);
      if (!(r <= 0.01)) {
        float2 v = (g - i - 0.5 - 0.7 * (e.xy - 0.5)) / r;
        v.y *= v.y < 0.0 ? 0.85 : 1.05;
        float d = dot(v, v);
        float a = clamp((1.0 - sqrt(d)) * r * cell * u0.w * 0.7 + 0.3, 0.0, 1.0);
        if (d < 1.4 && a > 0.0) { bend = mix(bend, v * (0.45 + 0.55 * d), a); wet = max(wet, a); }
      }
    }
  }
  for (int l = 0; l < 2; l++) {
    float2 cell = l == 0 ? float2(120.0, 420.0) : float2(205.0, 640.0);
    float2 g = q / cell + float2(3.7, 0.0) * float(l);
    for (int k = 0; k < 2; k++) {
      float i = floor(g.x - 0.5) + float(k);
      float4 h = ptRand(float2(i, 301.0 + 40.0 * float(l)));
      float some = clamp((u2.x * 1.1 - h.w) * 6.0, 0.0, 1.0);
      if (!(some <= 0.0)) {
        // Drops stick, then slip.
        float t = u2.z * (0.5 + 0.25 * floor(h.x * 3.0)) + h.y * 32.0;
        float y = g.y - t + 0.155 * sin(6.2831853 * t);
        float j = floor(y);
        float4 e = ptRand(float2(i, mod(j, 128.0) + 400.0 + 40.0 * float(l)));
        some *= clamp((0.3 + u2.x - e.w) * 6.0, 0.0, 1.0);
        if (!(some <= 0.02)) {
          float path = i + 0.5 + 0.5 * (h.z - 0.5) + 0.07 * sin(g.y * 9.0 + 6.28 * h.x) + 0.03 * sin(g.y * 23.0);
          float x = (g.x - path) * cell.x;
          float r = (13.0 + 9.0 * e.x + 5.0 * float(l)) * some;
          float head = (y - j - 0.88) * cell.y;
          float2 v = float2(x, head) / r;
          v.y *= v.y < 0.0 ? 0.68 : 1.0;
          v.x *= 1.0 + 0.25 * clamp(-v.y, 0.0, 1.0);
          float d = dot(v, v);
          float a = clamp((1.0 - sqrt(d)) * r * u0.w * 0.7 + 0.3, 0.0, 1.0);
          float along = clamp(-head / (cell.y * 0.8), 0.0, 1.0);
          float behind = step(head, 0.0) * (1.0 - along) * smoothstep(0.0, 0.1, 1.0 - along);
          float width = r * (0.75 - 0.35 * along);
          wiped = max(wiped, some * behind * smoothstep(width + 3.0, width - 3.0, abs(x)));
          // Beads left in the trail.
          float row = floor(q.y / 26.0);
          float4 b = ptRand(float2(row, i + 500.0));
          float2 w = float2(x - 6.0 * (b.x - 0.5), q.y - (row + 0.5) * 26.0 - 8.0 * (b.y - 0.5));
          float br = some * (2.5 + 5.0 * b.z) * smoothstep(0.02, 0.2, along) * (1.0 - along) * step(head, 0.0);
          if (br > 0.4) {
            w /= br;
            float ba = clamp((1.0 - length(w)) * br * u0.w * 0.7 + 0.3, 0.0, 1.0);
            bend = mix(bend, w * (0.45 + 0.55 * dot(w, w)), ba);
            wet = max(wet, ba);
          }
          if (d < 1.4 && a > 0.0) { bend = mix(bend, v * (0.45 + 0.55 * d), a); wet = max(wet, a); }
        }
      }
    }
  }
  half4 seen = image.eval(edge(p - bend * wet * u2.y, u1));
  half4 dull = aux.eval(p);
  float fog = u3.x * (1.0 - max(wet, wiped));
  float4 s = mix(float4(seen.a > 0.01 ? seen : here), float4(dull), fog);
  float3 rgb = s.a > 0.001 ? s.rgb / s.a : float3(0.0);
  rgb = mix(rgb, float3(0.80, 0.84, 0.88), fog * 0.10);
  // Lit from above: dark at the top inside a drop, bright at the bottom, a glint near the top left.
  float slope = dot(bend, float2(0.25, 0.97));
  rgb *= 1.0 + wet * (0.34 * slope + 0.10);
  rgb += wet * (0.34 * smoothstep(0.35, 1.0, slope) + 0.9 * smoothstep(0.26, 0.06, length(bend - float2(-0.26, -0.34))));
  return half4(half3(clamp(rgb, 0.0, 1.0)) * here.a, here.a);
}`, 2, 2, PT_RAND, EDGE),

  /** Four-pointed glints that open, turn a little and go out. */
  twinkles: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, life phase, outside
uniform float4 u2; // colour
uniform float4 u3; // box
uniform float4 u4; // direction cos, sin, margin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0 && u1.z <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float3 light = float3(0.0);
    for (int l = 0; l < 3; l++) {
      float cell = 120.0 + 62.0 * float(l) + 38.0 * float(l * l);
      float aa = u0.z / cell;
      float2 g = turn(q, l == 1 ? float2(0.88, 0.47) : float2(0.99, -0.12)) / cell + 5.7 * float(l);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(i + 91.0 * float(l));
        float cycles = 5.0 + floor(h.x * 7.0);
        float life = u1.y * cycles + h.y;
        float4 e = ptRand(i + 91.0 * float(l) + 13.0 * mod(floor(life), cycles) + 3.0);
        float open = sin(3.14159265 * fract(life));
        open *= open * clamp((u1.x * 1.02 - e.w) * 5.0, 0.0, 1.0);
        if (!(open <= 0.01)) {
          float2 v = g - i - 0.5 - (e.xy - 0.5);
          v = turn(v, l == 1 ? float2(0.88, -0.47) : float2(0.99, 0.12));
          float room = float(c.a);
          if (u1.z > 0.0) {
            // Around the shape stars get smaller with their distance from it.
            float2 at = p - v * cell * u0.w;
            float near = 1.0 - length(max(max(u3.xy - at, at - u3.zw), 0.0)) / u4.z;
            open *= max(near, 0.0);
            room = max(room, u1.z * smoothstep(0.0, 0.3, near));
          }
          if (!(open <= 0.0)) {
            v = turn(v, float2(u4.x, -u4.y)) / ((0.17 + 0.33 * e.z * e.z) * (0.45 + 0.55 * open));
            float d = length(v);
            if (!(d > 1.0)) {
              float2 a = abs(v);
              float2 b = abs(turn(v, float2(0.7071, 0.7071))) * 2.1;
              float s = 1.0 - sqrt(a.x + 0.1 * aa) - sqrt(a.y + 0.1 * aa);
              float t = 1.0 - sqrt(b.x) - sqrt(b.y);
              float ray = 5.0 * max(s, 0.0) + 2.5 * max(t, 0.0);
              float halo = (1.0 - d) * (1.0 - d);
              light += room * open * (u2.rgb * (ray + 0.55 * halo * halo) + float3(1.6 * ray * smoothstep(0.55, 0.0, d)));
            }
          }
        }
      }
    }
    light = (1.0 - exp(-light)) * u2.a;
    float3 rgb = float3(c.rgb) + light * (1.0 - 0.6 * float3(c.rgb));
    float a = u1.z > 0.0 ? max(float(c.a), min(max(rgb.r, max(rgb.g, rgb.b)), 1.0)) : float(c.a);
    done = half4(half3(min(rgb, a)), half(a));
  }
  return done;
}`, PT_RAND, TURN),

  /** Specks that flash as they turn, on the bright parts of the picture if wanted. */
  glitter: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, phase, highlights only, rainbow
uniform float4 u2; // colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float lit = dot(float3(c.rgb), float3(0.2126, 0.7152, 0.0722)) / float(c.a);
    float amount = u1.x * mix(1.0, smoothstep(0.38, 0.85, lit) * 1.25, u1.z);
    float3 light = float3(0.0);
    for (int l = 0; l < 4; l++) {
      float n = float(l);
      float cell = 9.0 + 5.0 * n + 9.0 * max(n - 2.0, 0.0);
      float aa = u0.z / cell;
      float2 g = turn(q, float2(cos(0.5 + n * 1.1), sin(0.5 + n * 1.1))) / cell + n * 31.7;
      float2 i = floor(g);
      float4 h = ptRand(i + 57.0 * n);
      float4 e = ptRand(i + 57.0 * n + 301.0);
      float flash = 0.5 + 0.5 * cos(6.2831853 * (u1.y * (6.0 + floor(e.x * 9.0)) + e.y));
      flash = pow(flash, 18.0) + 0.03 * flash;
      float on = clamp((amount * (0.35 + 0.4 * amount) - h.w) * 8.0, 0.0, 1.0);
      float r = (0.13 + 0.17 * h.z) * (l == 3 ? 0.75 : 1.0);
      float2 v = abs(g - i - 0.5 - (1.0 - 2.0 * r) * (h.xy - 0.5));
      // Flakes are little diamonds; the large ones have rays.
      float s = clamp((r - (v.x + v.y) * 0.8) / aa + 0.5, 0.0, 1.0) * min(1.0, r / aa * 1.6);
      float3 tint = mix(u2.rgb, 0.55 + 0.55 * cos(6.2831853 * (e.z + float3(0.0, 0.33, 0.67))), u1.w);
      light += s * (1.0 - exp(-on * flash * (tint * 2.6 + 0.9 * flash) * (0.6 + 0.8 * e.w)));
    }
    // Now and then one of them catches the light.
    float2 g = q / 74.0;
    float2 first = floor(g - 0.5);
    for (int k = 0; k < 4; k++) {
      float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
      float4 h = ptRand(i + 777.0);
      float flash = pow(0.5 + 0.5 * cos(6.2831853 * (u1.y * (5.0 + floor(h.z * 6.0)) + h.w)), 18.0);
      if (!(flash < 0.02)) {
        float2 v = abs(g - i - 0.5 - (h.xy - 0.5)) / (0.38 * (0.4 + 0.6 * flash));
        float s = max(1.0 - sqrt(v.x) - sqrt(v.y), 0.0);
        light += 1.0 - exp(-flash * s * 5.0 * mix(u2.rgb, float3(1.0), 0.5) * clamp((amount * 0.8 - fract(h.z * 7.3)) * 6.0, 0.0, 1.0));
      }
    }
    done = ptAdd(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_ADD, TURN),

  /** Paper: turning rectangles, dots and strips in three colours. */
  confetti: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase
uniform float4 u2; // colour 1
uniform float4 u3; // colour 2
uniform float4 u4; // colour 3
uniform float4 u5; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u5.x, -u5.y));
    float4 out4 = float4(0.0);
    for (int l = 0; l < 3; l++) {
      // Nearest first: what is in front hides what is behind.
      float n = float(l);
      float cell = l == 0 ? 215.0 : (l == 1 ? 128.0 : 84.0);
      float2 g = q / cell + float2(n * 4.3, n * 9.1 - u1.y * (l == 0 ? 1.0 : 1.25));
      g.x += 0.2 * sin(g.y * 0.7853982 + 6.2831853 * u1.z * 2.0 + n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 141.0 * n);
        float size = clamp((u1.x - h.w) * 6.0, 0.0, 1.0);
        if (!(size <= 0.0)) {
          float4 e = ptRand(mod(i, 128.0) + 141.0 * n + 333.0);
          float2 v = g - i - 0.5 - 0.8 * (h.xy - 0.5);
          v.x += 0.12 * sin(6.2831853 * (u1.z * (3.0 + floor(e.x * 4.0)) + e.y));
          float a = 6.2831853 * (e.z + u1.z * (floor(e.w * 5.0) - 2.0));
          v = turn(v, float2(cos(a), sin(a)));
          float flip = cos(6.2831853 * (u1.z * (5.0 + floor(h.z * 7.0)) + e.x));
          float face = max(abs(flip), 0.07);
          float2 r = float2(0.155, 0.10) * (0.75 + 0.5 * e.y) * size;
          float aa = u0.z / cell;
          float s;
          if (h.z < 0.62) {
            float2 d = (r - abs(float2(v.x, v.y / face))) * float2(1.0, face);
            s = clamp(d.x / aa + 0.5, 0.0, 1.0) * clamp(d.y / aa + 0.5, 0.0, 1.0);
          } else if (h.z < 0.84) {
            float d = length(float2(v.x, v.y / face));
            s = clamp((r.x * 0.72 - d) * mix(face, 1.0, abs(v.x) / max(d, 1e-4)) / aa + 0.5, 0.0, 1.0);
          } else {
            // A curled strip.
            float x = v.x / (0.2 * size);
            v.y += 0.05 * sin(x * 5.0 + 6.2831853 * (u1.z * 4.0 + e.x));
            s = clamp((0.024 - abs(v.y)) / aa + 0.5, 0.0, 1.0) * clamp((1.0 - abs(x)) * 0.2 / aa + 0.5, 0.0, 1.0);
            flip = 0.4 + 0.6 * cos(x * 5.0);
          }
          float3 tint = e.w < 0.36 ? u2.rgb : (e.w < 0.70 ? u3.rgb : u4.rgb);
          tint *= flip > 0.0 ? 0.86 + 0.18 * flip : 0.76 + 0.1 * flip;
          tint += 0.35 * pow(max(flip, 0.0), 12.0) * step(h.z, 0.84);
          s *= 1.0 - out4.a;
          out4 += float4(min(tint, 1.0) * s, s);
        }
      }
    }
    done = half4(half3(float3(c.rgb) * (1.0 - out4.a) + out4.rgb * float(c.a)), c.a);
  }
  return done;
}`, PT_RAND, TURN),

  /** Lights that wander and blink. */
  fireflies: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, phase, glow
uniform float4 u2; // colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float3 light = float3(0.0);
    for (int l = 0; l < 2; l++) {
      float cell = 165.0 + 145.0 * float(l);
      float aa = u0.z / cell;
      float2 g = turn(q, l == 1 ? float2(0.92, 0.39) : float2(0.97, -0.24)) / cell + 3.3 * float(l);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(i + 67.0 * float(l));
        float on = clamp((u1.x * 1.15 - h.w) * 5.0, 0.0, 1.0);
        if (!(on <= 0.0)) {
          float4 e = ptRand(i + 67.0 * float(l) + 401.0);
          float4 turns = 6.2831853 * (u1.y * (1.0 + floor(e * 4.0) + float4(0.0, 1.0, 2.0, 3.0)) + e.wzyx * 7.0);
          float2 v = g - i - 0.5 - 0.5 * (h.xy - 0.5) - 0.13 * sin(turns.xy) - 0.07 * sin(turns.zw);
          float blink = smoothstep(0.15, 0.95, 0.5 + 0.5 * sin(6.2831853 * (u1.y * (5.0 + floor(h.z * 6.0)) + h.x * 3.0)));
          float d = length(v);
          float r = 0.016 + 0.014 * h.z;
          float halo = max(1.0 - d / 0.5, 0.0);
          halo *= halo * halo;
          float power = on * (0.08 + 0.92 * blink);
          light += power * (u2.rgb * (halo * halo * 1.5 * u1.z + 0.35 * halo * u1.z) + (u2.rgb + 1.0) * 1.7 * ptDisc(d, r, aa));
        }
      }
    }
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW, TURN),

  /** Sparks torn upwards by hot air, cooling as they climb. */
  embers: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, glow from below
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, half height
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 o = (p - u0.xy) * u0.z;
    float2 q = turn(o, float2(u3.x, -u3.y));
    float low = clamp(0.5 + 0.5 * o.y / u3.z, 0.0, 1.0);
    float3 burn = u2.rgb * sqrt(u2.rgb);
    float3 hot = mix(u2.rgb, float3(1.0, 0.90, 0.55), 0.6);
    float3 light = float3(0.0);
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = 52.0 + 28.0 * n + 22.0 * n * n;
      float aa = u0.z / cell;
      float2 g = q / cell + float2(n * 5.1, u1.y * (l == 1 ? 1.25 : 1.0) + n * 2.3);
      g.x += 0.45 * sin(g.y * 0.3926991 + 6.2831853 * u1.z * 2.0 + n * 1.9) + 0.16 * sin(g.y * 1.1780972 - 6.2831853 * u1.z * 5.0 + n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 151.0 * n);
        float on = clamp((u1.x * (0.25 + 1.1 * low) - h.w) * 5.0, 0.0, 1.0);
        if (!(on <= 0.0)) {
          float4 e = ptRand(mod(i, 128.0) + 151.0 * n + 217.0);
          float2 v = g - i - 0.5 - 0.8 * (h.xy - 0.5);
          v.x += 0.12 * sin(6.2831853 * (u1.z * (4.0 + floor(e.x * 6.0)) + e.y));
          float flicker = 0.65 + 0.35 * sin(6.2831853 * (u1.z * (17.0 + floor(e.z * 20.0)) + e.x));
          float2 w = float2(v.x, v.y * (0.45 + 0.3 * e.w));
          float r = (0.014 + 0.034 * h.z * h.z * h.z) * (0.75 + 0.25 * flicker);
          float d = length(w);
          float halo = max(1.0 - d / 0.4, 0.0);
          halo *= halo;
          float heat = on * flicker * (0.45 + 0.75 * low);
          light += heat * (mix(burn, hot, 0.75 * low * e.z) * 3.4 * ptDisc(d, r, aa) + burn * halo * halo * halo * (0.35 + 14.0 * r));
        }
      }
    }
    float wave = 0.85 + 0.15 * sin(6.2831853 * u1.z * 9.0) * sin(6.2831853 * u1.z * 7.0 + 1.0);
    float glow = low * low * low * (0.7 + 0.3 * sin(o.x * 0.004 + 6.2831853 * u1.z * 3.0));
    light += burn * glow * u1.w * wave * 1.1;
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW, TURN),

  /** Motes hanging in beams of light. */
  dustMotes: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, beams
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, distance of the light
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    // Beams fan out from a light outside the picture.
    float2 b = turn(q, float2(u3.x, -u3.y));
    float along = b.x + u3.z;
    float fan = b.y / max(along, 1.0) * 5.0;
    float ray = noise(float2(fan * 2.1 + 40.0, 4.0 * sin(6.2831853 * u1.z) + 8.0)) * 0.65 + noise(float2(fan * 6.3 + 90.0, 5.0 * cos(6.2831853 * u1.z) + 9.0)) * 0.35;
    ray = smoothstep(0.36, 0.85, ray) * smoothstep(2.9, 0.4, abs(fan)) * clamp(1.75 - along / (1.35 * u3.z), 0.0, 1.0);
    float beam = ray * u1.w;
    float3 light = u2.rgb * beam * 0.62;
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = 58.0 + 22.0 * n + 50.0 * n * n;
      float aa = u0.z / cell;
      float2 g = q / cell + float2(u1.y * (l == 1 ? 0.5 : 0.25) + n * 3.9, u1.y * (l == 2 ? 0.25 : -0.25) + n * 6.7);
      float2 sway = g.yx * 0.7853982 + 6.2831853 * u1.z * float2(3.0, 2.0) + n;
      g += 0.24 * sin(sway);
      float2 lean = 0.1885 * cos(sway);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 161.0 * n);
        float on = clamp((u1.x - h.w) * 5.0, 0.0, 1.0);
        if (!(on <= 0.0)) {
          float2 v = g - i - 0.5 - 0.8 * (h.xy - 0.5);
          float d = length(v - lean * v.yx);
          float glint = 0.5 + 0.5 * sin(6.2831853 * (u1.z * (3.0 + floor(fract(h.z * 9.0) * 8.0)) + h.x * 5.0));
          float r = (l == 2 ? 0.08 : 0.03) + 0.045 * h.z * h.z;
          float blur = max(aa, r * (l == 2 ? 0.5 : 0.8));
          float s = max(r, 0.65 * blur);
          float a = smoothstep(s + 0.5 * blur, s - 0.5 * blur, d) * r * r / (s * s);
          // Out of focus, the rim is a little brighter.
          if (l == 2) { a *= 0.16 + 0.12 * smoothstep(0.4, 1.0, d / r); }
          light += on * a * (0.25 + 0.75 * glint * glint) * mix(1.0, 0.45 + 2.6 * ray, min(u1.w, 1.0)) * mix(u2.rgb, float3(1.0), 0.25) * 1.5;
        }
      }
    }
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, HASH, NOISE, PT_RAND, PT_DRAW, TURN),

  /** Soap bubbles with a coloured film. */
  bubbles: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, rainbow
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
    float3 rgb = float3(c.rgb) / float(c.a);
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = l == 0 ? 95.0 : (l == 1 ? 165.0 : 330.0);
      float aa = u0.z / cell;
      float2 g = q / cell + float2(n * 6.1, u1.y * (l == 2 ? 0.75 : 1.0) + n * 2.9);
      g.x += 0.18 * sin(g.y * 0.7853982 + 6.2831853 * u1.z * 2.0 + n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 171.0 * n);
        float r = (0.09 + 0.25 * h.z * h.z) * clamp((u1.x * 0.9 - h.w) * 6.0, 0.0, 1.0);
        if (!(r <= 0.0)) {
          float2 v = g - i - 0.5 - 0.7 * (h.xy - 0.5);
          v.x += 0.1 * sin(6.2831853 * (u1.z * (3.0 + floor(h.z * 4.0)) + h.x));
          // Wobbles as it rises.
          float wobble = 0.035 * sin(6.2831853 * (u1.z * (9.0 + floor(h.x * 6.0)) + h.y));
          v = turn(v * float2(1.0 + wobble, 1.0 - wobble), float2(u3.x, u3.y)) / r;
          float x = length(v);
          float a = clamp((1.0 - x) * r / aa + 0.5, 0.0, 1.0);
          if (!(a <= 0.0)) {
            float x2 = min(x * x, 1.0);
            float rim = x2 * x2 * x2;
            float3 film = 0.5 + 0.5 * cos(6.2831853 * (x2 * 1.3 + 0.18 * v.y + 0.12 * v.x + h.x + u1.z * 2.0 + float3(0.0, 0.33, 0.67)));
            float3 tint = mix(u2.rgb, film * 1.15, u1.w * (0.45 + 0.45 * x2));
            float2 b = v - float2(-0.42, -0.50);
            b = turn(b, float2(0.77, 0.64));
            float shine = smoothstep(1.0, 0.35, length(b / float2(0.26, 0.13)));
            b = v - float2(0.46, 0.50);
            shine += 0.5 * smoothstep(1.0, 0.2, length(turn(b, float2(0.77, 0.64)) / float2(0.17, 0.07)));
            rgb = mix(rgb, rgb * (1.0 - 0.28 * rim) + tint * (0.07 + 0.22 * x2 + 0.72 * rim), a * u2.a);
            rgb = mix(rgb, float3(1.0), min(shine * 0.92, 1.0) * a * u2.a);
          }
        }
      }
    }
    done = half4(half3(clamp(rgb, 0.0, 1.0)) * c.a, c.a);
  }
  return done;
}`, PT_RAND, TURN),

  /** Banks of mist sliding over each other. */
  fogDrift: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, height 0..1
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, half height
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 o = (p - u0.xy) * u0.z;
  float2 way = u3.xy * u1.y;
  float2 q = o / float2(620.0, 330.0);
  float2 bend = float2(ptFbm(q * 0.9 - 0.6 * way + 11.0), ptFbm(q * 0.9 - 0.5 * way + 47.0)) - 0.5;
  float back = ptFbm(q * 0.8 + 0.9 * bend - way * 0.55 + 71.0);
  float front = ptFbm(q * 1.7 + 1.5 * bend - way * 1.6 + 0.4 * sin(6.2831853 * u1.z) + 133.0);
  float up = 0.5 - 0.5 * o.y / u3.z;
  float bank = 1.0 - smoothstep(u1.w * 1.5 - 0.55, u1.w * 1.5 + 0.1, up + 0.7 * (0.5 - back));
  float f = smoothstep(0.28, 0.78, back) * 0.75 + smoothstep(0.36, 0.86, front) * 0.6 + 0.12;
  f = 1.0 - exp(-1.9 * f * bank * u1.x);
  // Thicker fog catches more light; the noise hides the steps of 256 greys.
  float3 fog = u2.rgb * (0.88 + 0.16 * front);
  f += (hash(floor(p) + 512.0) - 0.5) / 180.0 * step(0.004, f);
  return half4(half3(mix(float3(c.rgb), min(fog, 1.0) * float(c.a), clamp(f * u2.a, 0.0, 1.0))), c.a);
}`, HASH, NOISE, PT_FBM),

  /** Curling smoke, lit from one side. */
  smokeRise: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, height 0..1
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, half height
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 o = (p - u0.xy) * u0.z;
  float2 q = turn(o, float2(u3.x, -u3.y)) / 300.0;
  float2 w = ptSwirl(float2(q.x * 1.15, q.y * 0.8 + u1.y), u1.z);
  float body = ptFbm(w * 0.95 + float2(7.0, 0.0));
  float side = noise(w * 0.95 + float2(7.22, -0.2)) * 0.53 + 0.235;
  float up = 0.5 - 0.5 * o.y / u3.z;
  float fade = 1.0 - smoothstep(u1.w * 1.45 - 0.75, u1.w * 1.45 + 0.05, up + 0.5 * (0.5 - body));
  float f = smoothstep(0.36, 0.74, body) * fade;
  f = 1.0 - exp(-2.6 * f * u1.x);
  float lit = clamp(0.62 + 1.9 * (body - side) + 0.25 * up, 0.25, 1.15);
  f += (hash(floor(p) + 512.0) - 0.5) / 180.0 * step(0.004, f);
  return half4(half3(mix(float3(c.rgb), min(u2.rgb * lit, 1.0) * float(c.a), clamp(f * u2.a, 0.0, 1.0))), c.a);
}`, HASH, NOISE, PT_FBM, PT_SWIRL, TURN),

  /** Heaped clouds passing by: round lumps in three sizes on a slowly changing mass, lit from above. */
  cloudBank: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, shade
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 q = (p - u0.xy) * u0.z / float2(520.0, 400.0) - u3.xy * u1.y;
  q += 0.10 * float2(sin(q.y * 3.1 + 6.2831853 * u1.z), cos(q.x * 2.7 - 6.2831853 * u1.z));
  float mass = 0.68 * noise(q * 0.95 + 3.0) + 0.32 * noise(q * 2.3 + 19.0);
  float above = 0.68 * noise(q * 0.95 + float2(3.0, 2.74)) + 0.32 * noise(q * 2.3 + float2(19.0, 18.6));
  float s = mass;
  float lit = 0.0;
  float freq = 2.7;
  float size = 0.20;
  float weight = 0.5;
  float2 r = q;
  for (int i = 0; i < 4; i++) {
    float2 g = r * freq + 7.0;
    float2 first = floor(g - 0.5);
    float best = 0.0;
    float3 lean = float3(0.0, 0.0, 1e-4);
    for (int k = 0; k < 4; k++) {
      float2 j = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
      float4 h = ptRand(j + 53.0 * float(i));
      float2 v = (g - j - 0.5 - 0.5 * (h.xy - 0.5)) / (0.56 + 0.19 * h.z);
      float lump = max(1.0 - dot(v, v), 0.0);
      lump *= lump;
      lean += float3(v, 1.0) * lump * lump;
    }
    best = sqrt(sqrt(lean.z));
    s += size * (sqrt(best) - 0.55);
    // Lumps melt into each other where they meet.
    lit += weight * (dot(lean.xy / lean.z, float2(-0.42, -0.90)) * 0.85 + 0.4 * best - 0.25);
    r = float2(0.8 * r.x - 0.6 * r.y, 0.6 * r.x + 0.8 * r.y);
    freq *= 2.05;
    size *= 0.56;
    weight *= 0.62;
  }
  float edge = 0.90 - 0.72 * u1.x;
  float f = smoothstep(edge, edge + 0.085, s);
  // Bright where the mass thins out upwards, grey underneath.
  lit = clamp(0.60 + 0.62 * lit + 1.7 * (mass - above), 0.0, 1.0);
  float3 shade = u2.rgb * mix(float3(1.0), float3(0.45, 0.54, 0.72), u1.w);
  float3 cloud = mix(shade, u2.rgb, smoothstep(0.05, 0.85, lit));
  return half4(half3(mix(float3(c.rgb), cloud * float(c.a), f * min(1.0, u1.x * 6.0) * u2.a)), c.a);
}`, HASH, NOISE, PT_RAND),

  /** Stars rushing past. Each sector around the centre holds one star per layer, so streaks need no neighbours. */
  starFlight: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, flight, streaks, reach
uniform float4 u2; // colour
uniform float4 u3; // size
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float r = max(length(q), 0.01);
    float turns = atan(q.y, q.x + 1e-4) / 6.2831853;
    float3 light = float3(0.0);
    for (int l = 0; l < 10; l++) {
      float n = float(l);
      float count = 37.0 + 11.0 * n;
      float i = floor(fract(turns + n * 0.137) * count);
      float4 h = ptRand(float2(i, 40.0 + n));
      float life = u1.y + h.x;
      float f = fract(life);
      float4 e = ptRand(float2(i + 97.0 * n, mod(floor(life), 64.0) + 3.0));
      float some = clamp((u1.x * 1.05 - e.w) * 8.0, 0.0, 1.0);
      if (!(some <= 0.0)) {
        float z = 1.0 - f;
        float start = u1.w * (0.02 + 0.75 * sqrt(e.x));
        float head = start / max(z, 0.004);
        float tail = start / min(z + 0.004 + 0.16 * u1.z, 1.0 + 0.3 * u1.z);
        if (!(r > head + 20.0 * u3.x || r < tail - 20.0 * u3.x)) {
          float a = 6.2831853 * ((i + 0.5 + 0.7 * (e.y - 0.5)) / count - n * 0.137);
          float side = q.y * cos(a) - q.x * sin(a);
          float w = u3.x * (0.7 + 1.5 * e.z * e.z) * (0.55 + 0.9 * min(head / u1.w, 1.6)) * u0.w;
          float2 v = float2(max(max(tail - r, r - head), 0.0), side) * u0.w;
          float shape = ptDisc(length(v), w, 1.0);
          float along = clamp((r - tail) / max(head - tail, 0.5), 0.0, 1.0);
          float glow = exp(-dot(v, v) / (w * w * 9.0 + 1.0)) * 0.25;
          float power = smoothstep(0.0, 0.35, f) * smoothstep(1.0, 0.97, f) * (0.5 + 0.7 * e.z) * some;
          float3 tint = mix(u2.rgb, u2.rgb * (e.y < 0.5 ? float3(0.72, 0.84, 1.0) : float3(1.0, 0.88, 0.74)), 0.8);
          light += tint * (shape * 2.4 + glow) * power * mix(1.0, 0.12 + 0.88 * along * along, min(1.0, u1.z * 3.0));
        }
      }
    }
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW),

  /** A few meteors at a time, each on its own path. */
  shootingStars: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, clock, length, width
uniform float4 u2; // colour
uniform float4 u3; // half size, direction in turns
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float3 light = float3(0.0);
    for (int l = 0; l < 7; l++) {
      float n = float(l);
      float life = u1.y * (l < 4 ? 1.0 : 0.75) + 0.17 + fract(n * 0.618);
      float f = fract(life) / 0.6;
      float4 h = ptRand(float2(n * 7.0 + 5.0, mod(floor(life), 48.0) + 11.0));
      if (!(f > 1.0 || h.w > 0.25 + u1.x)) {
        float a = 6.2831853 * (u3.z + 0.025 * (h.z - 0.5));
        float2 way = float2(cos(a), sin(a));
        float2 mid = u3.xy * (float2(1.7, 1.45) * (h.xy - 0.5) - float2(0.0, 0.18));
        float size = 0.55 + 0.75 * fract(h.w * 13.0);
        float run = length(u3.xy) * 0.75 * size;
        float2 v = q - mid - way * run * (f - 0.5) * 2.0;
        float x = -dot(v, way);
        float y = dot(v, float2(-way.y, way.x));
        float tail = u1.z * size * min(1.0, f * 3.0) + 1.0;
        float s = x / tail;
        float bright = smoothstep(0.0, 0.12, f) * smoothstep(1.0, 0.55, f) * min(1.0, (u1.x + 0.25 - h.w) * 6.0);
        float w = u1.w * size;
        float d = s < 0.0 ? length(v) : abs(y);
        float fade = s < 0.0 ? 1.0 : max(1.0 - s, 0.0);
        float body = ptDisc(d * u0.w, w * (0.35 + 0.65 * fade) * u0.w, 1.0) * fade * fade;
        float haze = exp(-d * d / (w * w * 14.0)) * fade * fade * fade * 0.4;
        float near = max(1.0 - length(v) / (w * 26.0), 0.0);
        light += bright * (u2.rgb * (haze + near * near * near * 0.8) + mix(u2.rgb, float3(1.0), 0.45 + 0.5 * fade) * body * 2.4);
        // Crumbs falling off the tail.
        float cell = floor(x / 26.0);
        float4 e = ptRand(float2(cell + n * 31.0, mod(floor(life), 48.0) + 71.0));
        float2 g = float2(x - (cell + 0.2 + 0.6 * e.x) * 26.0, y - (e.y - 0.5) * 34.0 * clamp(s, 0.0, 1.0));
        light += bright * step(0.02, s) * max(1.0 - s, 0.0) * step(e.z, 0.6) * ptDisc(length(g) * u0.w, w * 0.45 * u0.w, 1.0) * u2.rgb * 1.8;
      }
    }
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW),

  /** Blossom petals tumbling down. */
  petals: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
    float4 out4 = float4(0.0);
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = l == 0 ? 330.0 : (l == 1 ? 175.0 : 112.0);
      float2 g = q / cell + float2(n * 4.7, n * 8.3 - u1.y * (l == 0 ? 0.75 : 1.0));
      g.x += 0.3 * sin(g.y * 0.7853982 + 6.2831853 * u1.z * 2.0 + 2.0 * n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 181.0 * n);
        float size = clamp((u1.x * 0.95 - h.w) * 6.0, 0.0, 1.0);
        if (!(size <= 0.0)) {
          float4 e = ptRand(mod(i, 128.0) + 181.0 * n + 409.0);
          float swing = 6.2831853 * (u1.z * (3.0 + floor(e.x * 4.0)) + e.y);
          float2 v = g - i - 0.5 - 0.7 * (h.xy - 0.5) - float2(0.14 * sin(swing), 0.05 * cos(2.0 * swing));
          float a = 6.2831853 * e.z + 0.9 * cos(swing) + 6.2831853 * u1.z * (floor(e.w * 3.0) - 1.0);
          float r = (0.10 + 0.07 * h.z) * size;
          v = turn(v, float2(cos(a), sin(a))) / r;
          if (!(dot(v, v) > 1.7)) {
            float flip = 6.2831853 * (u1.z * (4.0 + floor(h.z * 5.0)) + e.x * 3.0);
            float face = cos(flip);
            float thin = 0.22 + 0.78 * abs(face);
            // Turning round its long axis, curved like a spoon.
            float x = v.x / thin + 0.25 * sin(flip) * (v.y * v.y - 0.3);
            float y = v.y;
            float t = clamp(0.5 - 0.5 * y, 0.0, 1.0);
            float width = 0.70 * sqrt(max(1.0 - y * y, 0.0)) * (0.62 + 0.55 * t);
            float soft = max(u0.z / (cell * r), l == 0 ? 0.16 : 0.0);
            float s = clamp((width - abs(x)) * thin / soft + 0.5, 0.0, 1.0) * clamp((y + 0.80 + 0.9 * abs(x)) / soft + 0.5, 0.0, 1.0);
            s *= clamp((1.0 - abs(y)) / soft + 0.5, 0.0, 1.0);
            if (!(s <= 0.0)) {
              float3 tint = mix(u2.rgb, float3(1.0), 0.50 * t + 0.12 * e.y);
              tint = mix(tint, u2.rgb * u2.rgb, 0.55 * smoothstep(0.35, 1.0, 1.0 - t) * (1.0 - 0.5 * abs(x)));
              // One half looks away from the light.
              tint *= 0.96 + 0.08 * face + 0.14 * clamp(x * sin(flip) * 1.6, -0.8, 0.6);
              tint += 0.05 * smoothstep(0.08, 0.0, abs(x)) * t;
              s *= (l == 0 ? 0.86 : 1.0) * (1.0 - out4.a);
              out4 += float4(clamp(tint, 0.0, 1.0) * s, s);
            }
          }
        }
      }
    }
    out4 *= u2.a;
    done = half4(half3(float3(c.rgb) * (1.0 - out4.a) + out4.rgb * float(c.a)), c.a);
  }
  return done;
}`, PT_RAND, TURN),

  /** Oval and lobed leaves with veins, in the colours around the chosen one. */
  autumnLeaves: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
    float4 out4 = float4(0.0);
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = l == 0 ? 390.0 : (l == 1 ? 225.0 : 145.0);
      float2 g = q / cell + float2(n * 5.9, n * 7.7 - u1.y * (l == 0 ? 0.75 : 1.0));
      g.x += 0.3 * sin(g.y * 0.7853982 + 6.2831853 * u1.z * 2.0 + 2.6 * n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 191.0 * n);
        float size = clamp((u1.x * 0.95 - h.w) * 6.0, 0.0, 1.0);
        if (!(size <= 0.0)) {
          float4 e = ptRand(mod(i, 128.0) + 191.0 * n + 503.0);
          float swing = 6.2831853 * (u1.z * (3.0 + floor(e.x * 3.0)) + e.y);
          float2 v = g - i - 0.5 - 0.62 * (h.xy - 0.5) - float2(0.15 * sin(swing), 0.05 * cos(2.0 * swing));
          float a = 6.2831853 * e.z + 0.8 * cos(swing) + 6.2831853 * u1.z * (floor(e.w * 5.0) - 2.0);
          float r = (0.14 + 0.07 * h.z) * size;
          v = turn(v, float2(cos(a), sin(a))) / r;
          if (!(dot(v, v) > 2.2)) {
            float flip = 6.2831853 * (u1.z * (3.0 + floor(h.z * 5.0)) + e.x * 3.0);
            float face = cos(flip);
            float thin = 0.25 + 0.75 * abs(face);
            float x = v.x / thin + 0.2 * sin(flip) * (v.y * v.y - 0.3);
            float y = v.y;
            float px = max(u0.z / (cell * r), l == 0 ? 0.07 : 0.0);
            float s;
            float vein;
            if (e.w < 0.5) {
              float t = clamp(0.5 - 0.5 * y, 0.0, 1.0);
              float width = 1.35 * t * sqrt(max(1.0 - t, 0.0)) * (1.0 + 0.05 * abs(fract(y * 8.0) * 2.0 - 1.0));
              s = clamp((width - abs(x)) * thin / px + 0.5, 0.0, 1.0) * step(abs(y), 1.0);
              vein = smoothstep(0.05, 0.0, abs(fract((y + abs(x) * 0.9) * 3.2) - 0.5) * 0.32) * smoothstep(0.55, 0.1, abs(x));
            } else {
              // Five lobes with teeth.
              float2 m = float2(abs(x), 0.22 - y);
              float w = atan(m.x, m.y);
              float d = length(m);
              float lobe = abs(fract(w / 1.02 + 0.5) - 0.5) * 2.0;
              float reach = mix(1.02 - 0.10 * w * w, 0.50, smoothstep(0.0, 1.0, lobe)) * (w > 2.55 ? 0.62 : 1.0);
              reach += 0.09 * abs(fract(w * 4.4) - 0.5);
              s = clamp((reach - d) * 0.6 * thin / px + 0.5, 0.0, 1.0);
              vein = smoothstep(0.10, 0.0, lobe * d) * step(w, 2.55);
            }
            vein = max(vein, smoothstep(0.045, 0.0, abs(x)));
            float stalk = clamp((0.035 - abs(x - 0.12 * (y - 0.85))) * thin / px + 0.5, 0.0, 1.0) * step(e.w < 0.5 ? 0.7 : 0.3, y) * step(y, 1.32);
            s = max(s, stalk);
            if (!(s <= 0.0)) {
              float3 gold = mix(u2.rgb, float3(0.98, 0.78, 0.22), 0.65);
              float3 rust = u2.rgb * float3(0.78, 0.42, 0.40);
              float3 tint = h.x < 0.4 ? mix(u2.rgb, gold, e.y) : (h.x < 0.75 ? mix(rust, u2.rgb, e.y) : gold);
              tint = mix(tint, rust, 0.40 * smoothstep(0.2, 1.0, abs(x) + 0.3 * abs(y)));
              tint = mix(tint, tint * 0.55, max(0.55 * vein, stalk * 0.8));
              tint *= 0.86 + 0.16 * face + 0.20 * clamp(x * sin(flip) * 1.4, -0.8, 0.6);
              s *= 1.0 - out4.a;
              out4 += float4(clamp(tint, 0.0, 1.0) * s, s);
            }
          }
        }
      }
    }
    out4 *= u2.a;
    done = half4(half3(float3(c.rgb) * (1.0 - out4.a) + out4.rgb * float(c.a)), c.a);
  }
  return done;
}`, PT_RAND, TURN),

  /** Hearts floating up, swaying and beating. */
  risingHearts: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, outside
uniform float4 u2; // colour
uniform float4 u3; // box
uniform float4 u4; // margin
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0 && u1.w <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float4 out4 = float4(0.0);
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float cell = l == 0 ? 260.0 : (l == 1 ? 160.0 : 100.0);
      float2 g = q / cell + float2(n * 3.1, u1.y * (l == 1 ? 1.25 : 1.0) + n * 5.3);
      g.x += 0.16 * sin(g.y * 0.7853982 + 6.2831853 * u1.z * 2.0 + 2.0 * n);
      float2 first = floor(g - 0.5);
      for (int k = 0; k < 4; k++) {
        float2 i = first + float2(mod(float(k), 2.0), floor(float(k) * 0.5));
        float4 h = ptRand(mod(i, 128.0) + 201.0 * n);
        float size = clamp((u1.x * 0.9 - h.w) * 6.0, 0.0, 1.0);
        if (!(size <= 0.0)) {
          float4 e = ptRand(mod(i, 128.0) + 201.0 * n + 607.0);
          float swing = 6.2831853 * (u1.z * (3.0 + floor(e.x * 4.0)) + e.y);
          float2 v = g - i - 0.5 - 0.75 * (h.xy - 0.5) - float2(0.10 * sin(swing), 0.0);
          float beat = 1.0 + 0.07 * sin(6.2831853 * (u1.z * (13.0 + floor(e.z * 5.0)) + e.x));
          float room = float(c.a);
          if (u1.w > 0.0) {
            float2 at = p - v * cell * u0.w;
            float near = 1.0 - length(max(max(u3.xy - at, at - u3.zw), 0.0)) / u4.x;
            size *= smoothstep(0.0, 0.6, near);
            room = max(room, u1.w);
          }
          if (!(size <= 0.0)) {
            float r = (0.13 + 0.13 * h.z * h.z) * size * beat;
            float a = 0.30 * cos(swing) + 0.35 * (e.z - 0.5);
            v = turn(v, float2(cos(a), sin(a))) / r;
            if (!(dot(v, v) > 2.4)) {
              float d = ptHeart(v);
              float aa = u0.z / (cell * r);
              float s = clamp(-d / max(aa, l == 0 ? 0.10 : 0.0) + 0.5, 0.0, 1.0);
              if (!(s <= 0.0)) {
                float3 tint = mix(u2.rgb, float3(1.0), 0.22 * e.w * e.w);
                tint *= 1.08 - 0.24 * smoothstep(-0.7, 0.9, v.y);
                float2 b = turn(v - float2(-0.45, -0.32), float2(0.80, 0.60));
                tint = mix(tint, float3(1.0), 0.75 * smoothstep(1.0, 0.45, length(b / float2(0.26, 0.13))));
                s *= (0.86 + 0.14 * e.y) * room * (1.0 - out4.a);
                out4 += float4(clamp(tint, 0.0, 1.0) * s, s);
              }
            }
          }
        }
      }
    }
    out4 *= u2.a;
    done = half4(half3(float3(c.rgb) * (1.0 - out4.a) + out4.rgb), half(float(c.a) * (1.0 - out4.a) + out4.a));
  }
  return done;
}`, PT_RAND, PT_HEART, TURN),

  /** One main bolt with branches; the whole picture lights up with it. */
  lightningStrike: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // brightness of the bolt, light on the picture, seed, width
uniform float4 u2; // colour
uniform float4 u3; // half size, branches
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float4 a = ptRand(float2(u1.z, 3.0));
    float span = 2.0 * u3.y;
    float from = (a.x - 0.5) * 1.3 * u3.x;
    float lean = ((a.y - 0.5) * 1.1 * u3.x - 0.35 * from) / span;
    float bolt = 0.0;
    float glow = 0.0;
    for (int l = 0; l < 7; l++) {
      float n = float(l);
      float4 h = ptRand(float2(u1.z + 41.0, n));
      float some = l == 0 ? 1.0 : clamp((u3.z * 1.1 - h.w) * 6.0, 0.0, 1.0);
      if (!(some <= 0.0)) {
        // Where a branch leaves the main bolt, and how far it goes.
        float y0 = l == 0 ? 0.0 : (0.06 + 0.13 * n * (0.6 + 0.4 * h.x)) * span;
        float len = l == 0 ? span * 1.05 : span * (0.16 + 0.34 * h.y);
        float y = q.y + u3.y - y0;
        if (!(l > 0 && (y < -160.0 || y > len + 160.0))) {
          float t = clamp(y / len, 0.0, 1.0);
          float seed = u1.z * 7.0 + 100.0;
          float base = from + lean * y0 + (l == 0 ? 0.0 : (85.0 * ptJag(y0 / 210.0, seed) + 30.0 * ptJag(y0 / 71.0, seed + 1.0) + 10.0 * ptJag(y0 / 23.0, seed + 2.0)));
          float slope = l == 0 ? lean : lean + (mod(n, 2.0) < 0.5 ? 1.0 : -1.0) * (0.45 + 0.75 * h.z);
          float s = l == 0 ? seed : seed + 17.0 * n;
          float yy = clamp(y, 0.0, len);
          float x = base + slope * yy;
          float jag = 85.0 * ptJag(yy / 210.0, s) + 30.0 * ptJag(yy / 71.0, s + 1.0) + 10.0 * ptJag(yy / 23.0, s + 2.0) + 3.5 * ptJag(yy / 8.0, s + 3.0);
          // A branch starts right on the main bolt.
          x += l == 0 ? jag : 0.55 * jag * min(yy / 45.0, 1.0);
          float d = length(float2((q.x - x) * 0.82, y - yy));
          float w = u1.w * (l == 0 ? 1.0 - 0.35 * t : 0.55 * (1.0 - 0.85 * t));
          float power = l == 0 ? 1.0 : 0.85 * some * (1.0 - 0.6 * t);
          bolt = max(bolt, power * ptDisc(d * u0.w, w * u0.w, max(1.0, w * u0.w * 0.5)));
          float g = w * 5.0 / (d + w * 3.0);
          glow = max(glow, power * g * g * (l == 0 ? 0.42 : 0.26));
        }
      }
    }
    float3 rgb = float3(c.rgb);
    // The sky answers: brightest near the bolt.
    float near = exp(-abs(q.x - from) / (1.5 * u3.x)) * (0.75 - 0.25 * q.y / u3.y);
    rgb = rgb + u1.y * near * (rgb * 1.1 + 0.20 * float(c.a)) * mix(float3(1.0), u2.rgb, 0.6);
    float3 light = (u2.rgb * glow * 2.4 + mix(u2.rgb, float3(1.0), 0.85) * bolt * 3.0) * u1.x;
    done = ptShine(half4(half3(min(rgb, float(c.a))), c.a), light * u2.a);
  }
  return done;
}`, HASH, PT_RAND, PT_JAG, PT_DRAW),

  /** Flames along the bottom. The colour burns out to white where it is hottest. */
  fireWall: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // height px, scroll, phase, strength
uniform float4 u2; // colour
uniform float4 u3; // half height, size
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 o = (p - u0.xy) * u0.z;
  float up = (u3.x - o.y) / u1.x;
  if (up > 1.9) { return c; }
  float2 q = float2(o.x, o.y) / (215.0 * u3.y);
  // Narrow tongues: stretched upwards more the higher they get.
  float2 s = float2(q.x * 1.25, q.y * 0.62 + u1.y);
  float2 w = mix(s, ptSwirl(s, u1.z), 0.6);
  float body = ptFbm(float2(w.x * 2.3, w.y * 1.15) + 5.0);
  float tall = 0.55 + 0.9 * noise(float2(q.x * 0.75 + 31.0, u1.y * 0.35 + 3.0));
  float h = up / tall;
  // Tongues: the noise bites deeper the higher up it is.
  float heat = 1.05 - 0.70 * h + 0.45 * exp(-5.0 * max(h, 0.0)) + (body - 0.50) * (1.3 + 2.2 * clamp(h, 0.0, 1.0));
  float fine = smoothstep(0.42, 1.30, heat) * smoothstep(1.9, 0.9, up);
  float3 burn = pow(max(u2.rgb, 0.02), float3(1.35));
  // Darker veins inside, white hot at the root.
  float veins = smoothstep(0.30, 0.72, ptFbm(float2(w.x * 3.4, w.y * 1.5 + 0.6 * u1.y) + 60.0));
  float3 flame = 1.0 - exp(-burn * fine * fine * (0.9 + 4.6 * veins + 5.0 * exp(-7.0 * max(h, 0.0))));
  float cover = smoothstep(0.02, 0.5, fine);
  // Light it throws on the picture above it.
  float halo = 0.22 * exp(-1.6 * max(up, 0.0));
  // Sparks.
  float2 g = float2(o.x / 62.0 + 0.5 * sin(o.y * 0.012 + 6.2831853 * u1.z * 3.0), o.y / 88.0 + 2.0 * u1.y * u3.y);
  float2 i = floor(g);
  float4 e = ptRand(float2(i.x, mod(i.y, 997.0)));
  float spark = ptDisc(length((g - i - 0.2 - 0.6 * e.xy) * float2(62.0, 50.0)) * u0.w, (1.0 + 1.8 * e.z) * u0.w, 1.0) * step(e.w, 0.34 * (1.7 - up)) * (1.0 - cover);
  float3 rgb = float3(c.rgb) * (1.0 - 0.75 * cover * u1.w * u2.a);
  half4 under = half4(half3(rgb), c.a);
  float3 light = -log(max(1.0 - flame * 0.985, 0.015)) + u2.rgb * halo + spark * (u2.rgb + 0.35) * 2.0;
  return ptShine(under, light * u1.w * u2.a);
}`, HASH, NOISE, PT_FBM, PT_SWIRL, PT_RAND, PT_DRAW),

  /** Shells bursting: every spark has a sector of its own around the centre of its burst. */
  fireworks: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, clock, size, many colours
uniform float4 u2; // colour
uniform float4 u3; // half size
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float3 light = float3(0.0);
    for (int l = 0; l < 6; l++) {
      float n = float(l);
      float life = u1.y * (0.75 + 0.25 * mod(n, 3.0)) + fract(0.36 + n * 0.618);
      float f = fract(life);
      float nth = mod(floor(life), 48.0);
      float4 h = ptRand(float2(n * 5.0 + 9.0, nth + 21.0));
      float some = clamp((u1.x * 1.1 - (l == 0 ? 0.0 : h.w)) * 6.0, 0.0, 1.0);
      if (!(some <= 0.0)) {
        float2 at = u3.xy * float2(1.5 * (h.x - 0.5), -0.62 + 0.75 * h.y);
        float4 e = ptRand(float2(n * 5.0 + 10.0, nth + 521.0));
        float3 tint = mix(u2.rgb, 0.52 + 0.55 * cos(6.2831853 * (e.x + float3(0.0, 0.33, 0.67))), u1.w);
        tint *= some;
        float size = u1.z * (0.65 + 0.5 * e.y);
        if (f < 0.16) {
          // Climbing.
          float t = f / 0.16;
          float y = mix(u3.y, at.y, 1.0 - (1.0 - t) * (1.0 - t));
          float d = length(float2(q.x - at.x - 5.0 * sin(q.y * 0.03), max(max(y - q.y, q.y - y - 95.0 * (1.0 - t) - 12.0), 0.0)));
          light += some * mix(tint, float3(1.0, 0.85, 0.6), 0.7) * (ptDisc(d * u0.w, 1.7 * u0.w, 1.0) * 1.3 + 0.25 * exp(-d * d / 90.0)) * (1.0 - 0.5 * t) * smoothstep(y + 110.0, y, q.y);
        } else {
          float t = (f - 0.16) / 0.84;
          float open = 1.0 - exp(-5.5 * t);
          float before = 1.0 - exp(-5.5 * max(t * 0.62 - 0.045, 0.0));
          float2 v = q - at - float2(0.0, 175.0 * u1.z / 300.0 * t * t);
          float r = length(v);
          float fade = (1.0 - smoothstep(0.45, 1.0, t));
          light += 1.0 - exp(-tint * exp(-r * r / (size * size * 0.10)) * exp(-t * 26.0) * 5.0);
          if (!(r > size * 1.12)) {
            float turns = atan(v.y, v.x + 1e-4) / 6.2831853 + e.z;
            for (int k = 0; k < 3; k++) {
              float m = float(k);
              float count = 46.0 - 13.0 * m;
              float i = floor(fract(turns + 0.31 * m) * count);
              float4 a = ptRand(float2(i + 60.0 * m, nth * 3.0 + n));
              float far = size * (1.0 - 0.27 * m) * (0.74 + 0.34 * a.x);
              float head = far * open;
              float tail = far * before;
              float b = 6.2831853 * ((i + 0.5 + 0.35 * (a.y - 0.5)) / count - 0.31 * m - e.z);
              float side = v.y * cos(b) - v.x * sin(b);
              float2 w = float2(max(max(tail - r, r - head), 0.0), side);
              float d = length(w);
              float along = clamp((r - tail) / max(head - tail, 1.0), 0.0, 1.0);
              float sparkle = mix(1.0, step(0.35, fract(a.z * 7.0 + t * (13.0 + 9.0 * a.w))), smoothstep(0.45, 0.75, t));
              float wide = (1.1 + 1.7 * a.w) * (1.0 - 0.5 * t) * (0.4 + 0.6 * along) * size / 300.0;
              float body = ptDisc(d * u0.w, wide * u0.w, 1.0);
              // Near the centre sparks are closer together than pixels: take their average.
              float room = r * 6.2831853 / count * u0.w;
              float inside = step(tail, r) * step(r, head) * min(1.0, 2.0 * wide * u0.w / max(room, 0.1));
              body = mix(inside, body, clamp(room - 1.0, 0.0, 1.0));
              float shade = 0.10 + 0.90 * along * along;
              float2 o = float2(r - head, side);
              float halo = exp(-dot(o, o) / (30.0 * size * size / 90000.0)) * 0.55;
              light += fade * (tint * halo * sparkle * 0.8 + body * (1.0 - exp(-shade * (tint * 3.2 + some * sparkle * along * 2.4 * (1.0 - t)))));
            }
          }
        }
      }
    }
    done = ptAdd(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW, PT_ADD),

  /** Ink strokes towards a point, drawn anew twelve times a second. */
  focusLines: ownPixel(`
uniform float4 u0; // centre.xy, 1 / half size.xy
uniform float4 u1; // amount, opening 0..1, width px, seed
uniform float4 u2; // colour
uniform float4 u3; // second colour, farthest corner px
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float2 v = p - u0.xy;
  float r = max(length(v), 0.01);
  float2 polar = float2(fract(atan(v.y, v.x + 1e-4) / 6.2831853 + 1.0), r);
  // The opening follows the picture: half circle, half its own proportions.
  float2 e = v * u0.zw / r;
  float reach = mix(1.0 / length(e), 0.5 * (1.0 / u0.z + 1.0 / u0.w), 0.35);
  float open = max(u1.y * reach, 1.0);
  float full = u3.w;
  float ink = ptStrokes(v, polar, 173.0, u1.w + 31.0, u1.x * 0.95, float4(open * 1.12, full, u1.z * 0.42, 0.75));
  ink = max(ink, ptStrokes(v, polar, 89.0, u1.w + 67.0, u1.x * 0.80, float4(open, full, u1.z, 0.85)));
  ink = max(ink, ptStrokes(v, polar, 37.0, u1.w + 91.0, u1.x * 0.72, float4(open * 1.18, full, u1.z * 2.9, 0.70)));
  // Strokes in the opposite tone below them keep the drawing readable on any picture.
  float under = ptStrokes(v, polar, 61.0, u1.w + 143.0, u1.x * 0.85, float4(open * 1.05, full, u1.z * 1.25, 0.8));
  float3 rgb = mix(float3(c.rgb), u3.rgb * float(c.a), under * u2.a);
  rgb = mix(rgb, u2.rgb * float(c.a), ink * u2.a);
  return half4(half3(rgb), c.a);
}`, PT_RAND, PT_LINE, PT_STROKES),

  /** Long strokes racing past in one direction. */
  rushLines: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, width
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, clear middle, half span across
uniform float4 u4; // second colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
    float side = abs(q.y) / u3.w;
    float ink = 0.0;
    float dark = 0.0;
    for (int l = 0; l < 4; l++) {
      float n = float(l);
      float row = (l == 0 ? 11.0 : (l == 1 ? 21.0 : (l == 2 ? 43.0 : 97.0))) * u1.z;
      float len = 620.0 + 330.0 * n;
      float y = q.y / row + n * 13.7;
      for (int k = 0; k < 2; k++) {
        float i = floor(y - 0.5) + float(k);
        float4 h = ptRand(float2(i, 71.0 * n + 3.0));
        float x = q.x / len + h.x * 64.0 - u1.y * (1.0 + 0.25 * floor(h.y * 4.0));
        float j = floor(x);
        float4 e = ptRand(float2(i, mod(j, 128.0) + 150.0 * n));
        float s = (x - j - 0.03) / 0.94;
        if (!(s <= 0.0 || s >= 1.0)) {
          float keep = clamp((u1.x * mix(1.0, smoothstep(0.35, 0.95, side + 0.3 * (h.z - 0.5)) * 1.5, u3.z) - e.x) * 8.0, 0.0, 1.0);
          // Sharp in front, thinning out behind.
          float t = s * sqrt(s);
          float shape = sqrt(max(4.0 * t * (1.0 - t), 0.0)) * min(1.0, s * 2.5);
          float w = row * (0.05 + (l == 3 ? 0.14 : 0.24) * e.y * e.y) * shape * u0.w * keep;
          float d = abs(y - i - 0.5 - 0.6 * (h.w - 0.5)) * row * u0.w;
          float a = ptLine(d, w);
          if (e.z < 0.24) { dark = max(dark, a); } else { ink = max(ink, a * (0.7 + 0.3 * e.w)); }
        }
      }
    }
    float3 rgb = mix(float3(c.rgb), u4.rgb * float(c.a), dark * 0.85 * u2.a);
    rgb = mix(rgb, u2.rgb * float(c.a), ink * u2.a);
    done = half4(half3(rgb), c.a);
  }
  return done;
}`, PT_RAND, PT_LINE, TURN),

  /** A drawn star that shoots open and tears away again. */
  impactBurst: ownPixel(`
uniform float4 u0; // centre.xy, px per design px, outline px
uniform float4 u1; // outer radius, inner radius, hole radius, seed
uniform float4 u2; // colour
uniform float4 u3; // spikes, opacity
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 v = p - u0.xy;
    float r = max(length(v), 0.01);
    float turns = atan(v.y, v.x + 1e-4) / 6.2831853 + 0.5;
    float3 rgb = float3(c.rgb);
    float ink = 0.0;
    float fill = 0.0;
    float core = 0.0;
    float hole = 0.0;
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float count = l == 1 ? floor(u3.x * 0.8) : u3.x;
      float s = fract(turns + 0.37 * n) * count;
      float i = floor(s);
      float f = s - i;
      float4 h = ptRand(float2(i, u1.w + 9.0 * n));
      float2 next = float2(ptRand(float2(mod(i + 1.0, count), u1.w + 9.0 * n)).y, h.y);
      // Each spike leans a little; valleys differ in depth.
      float tip = 0.5 + 0.36 * (h.z - 0.5);
      float t = f < tip ? f / tip : (1.0 - f) / (1.0 - tip);
      float size = l == 0 ? u1.x : (l == 1 ? u1.y : u1.z);
      if (!(size <= 0.0)) {
        float valley = size * (0.50 + 0.12 * (f < tip ? next.y : next.x));
        float peak = size * (0.72 + 0.62 * h.x * h.x + 0.10 * mod(i, 2.0));
        float edge = mix(valley, peak, t * (0.75 + 0.25 * t));
        float slope = (peak - valley) * count / (6.2831853 * max(r, 0.5 * valley) * (f < tip ? tip : 1.0 - tip));
        float d = (edge - r) / sqrt(1.0 + slope * slope);
        float a = clamp(d + 0.5, 0.0, 1.0);
        if (l == 0) { fill = a; ink = clamp(d + u0.w + 0.5, 0.0, 1.0); }
        else if (l == 1) { core = a; ink = max(ink, clamp(d + 0.5, 0.0, 1.0)); }
        else { hole = clamp(d - u0.w + 0.5, 0.0, 1.0); ink *= 1.0 - hole; fill *= 1.0 - clamp(d + 0.5, 0.0, 1.0); core *= 1.0 - clamp(d + 0.5, 0.0, 1.0); }
      }
    }
    // Dots of a cheap print, larger towards the outside.
    float2 g = float2(0.7071 * (v.x + v.y), 0.7071 * (v.y - v.x)) / (11.0 * u0.z);
    float dots = clamp((0.62 * smoothstep(u1.y * 0.75, u1.x * 1.15, r) - length(fract(g) - 0.5)) * 11.0 * u0.z + 0.5, 0.0, 1.0);
    float3 paint = mix(u2.rgb, u2.rgb * float3(0.86, 0.50, 0.42), dots);
    paint = mix(paint, float3(1.0), core);
    rgb = mix(rgb, float3(0.05, 0.04, 0.07) * float(c.a), ink * u3.y * u2.a);
    rgb = mix(rgb, paint * float(c.a), max(fill, core) * u3.y * u2.a);
    done = half4(half3(rgb), c.a);
  }
  return done;
}`, PT_RAND),

  /** Arcs crawling along the outline. `aux` is the picture blurred, whose alpha tells how far the outline is. */
  electricOutline: program(`
uniform float4 u0; // frame
uniform float4 u1; // box, or zeros when the alpha counts
uniform float4 u2; // reach px, width px, blur px
uniform float4 u3; // colour
uniform float4 u4; // seed, amount
half4 main(float2 p) {
  half4 c = image.eval(p);
  float d;
  float near = 1.0;
  float steep = 1.0;
  if (u1.z > u1.x) {
    float2 e = min(p - u1.xy, u1.zw - p);
    d = min(e.x, e.y) - u2.x * 0.9;
  } else {
    float a = float(aux.eval(p).a);
    // Far from the outline "near" is 0: nothing is drawn.
    d = (a - 0.40) * 2.6 * u2.z;
    near = smoothstep(0.02, 0.17, a) * smoothstep(0.99, 0.88, a);
    // Around corners the blur falls off slowly; lines would get thick there.
    float e = max(1.0, 0.4 * u2.z);
    float2 slope = float2(float(aux.eval(p + float2(e, 0.0)).a), float(aux.eval(p + float2(0.0, e)).a)) - a;
    steep = clamp(length(slope) / e * 2.6 * u2.z, 0.12, 1.0);
  }
  half4 done = c;
  if (!(abs(d) > u2.x * 3.4 || near <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float glow = 0.0;
    float line = 0.0;
    for (int l = 0; l < 3; l++) {
      float n = float(l);
      float2 g = q * u0.w / (u2.x * (l == 0 ? 3.6 : 2.6)) + n * 19.0;
      float now = u4.x + 37.0 * n;
      float a = noise(g + now) * 0.68 + noise(g * 2.9 + now * 1.7) * 0.23 + noise(g * 7.3 + now * 2.3) * 0.09;
      float on = smoothstep(0.62 - 0.55 * u4.y, 0.72 - 0.45 * u4.y, noise(q / 150.0 + now * 3.1 + 7.0));
      float x = abs(d + (a - 0.5) * u2.x * (2.6 + 0.7 * n)) / steep;
      float w = u2.y * (l == 0 ? 1.0 : 0.6);
      line += on * ptDisc(x, w, max(1.0, 0.6 * w)) * (l == 0 ? 1.0 : 0.75);
      float s = w * 3.2 / (x + w * 2.4);
      glow += on * s * s * 0.42;
    }
    float3 light = (u3.rgb * glow * 1.9 + mix(u3.rgb, float3(1.0), 0.82) * line * 3.0) * min(1.0, 6.0 * u4.y);
    light = (1.0 - exp(-light)) * u3.a;
    light *= near;
    float3 rgb = float3(c.rgb) + light * (1.0 - 0.7 * float3(c.rgb));
    float a = max(float(c.a), min(max(light.r, max(light.g, light.b)), 1.0));
    done = half4(half3(min(rgb, a)), half(a));
  }
  return done;
}`, 1, 2, HASH, NOISE, PT_RAND, PT_DRAW),

  /**
   * Flames of energy streaming up from the outline, behind the picture. `aux` is the picture blurred.
   * A picture that fills its frame has them along its borders instead.
   */
  powerAura: program(`
uniform float4 u0; // centre.xy, 1 / reach px, reach px
uniform float4 u1; // box, or zeros when the alpha counts
uniform float4 u2; // strength, scroll, phase
uniform float4 u3; // colour
uniform float4 u4; // core colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  float2 q = (p - u0.xy) * u0.z;
  float2 g = float2(q.x * 1.1, q.y * 0.34 + u2.y);
  g.x += 0.20 * sin(g.y * 2.4 + 6.2831853 * u2.z * 3.0) + 0.07 * sin(g.y * 5.3 - 6.2831853 * u2.z * 5.0);
  float n = noise(g + 40.0) * 0.62 + noise(g * float2(2.3, 1.7) + 71.0) * 0.38;
  float fine = noise(float2(g.x * 4.1, g.y * 1.9 + 0.5 * u2.y) + 90.0);
  // Looking further down for the picture pulls its glow up into tongues.
  float lift = 3.4 * smoothstep(0.25, 0.95, n) * (0.7 + 0.5 * fine);
  float2 from = p + float2((fine - 0.5) * 0.22, lift) * u0.w;
  float a;
  float hug;
  if (u1.z > u1.x) {
    float2 e = min(from - u1.xy, u1.zw - from);
    a = clamp(1.0 - min(e.x, e.y) * u0.z / 1.5, 0.0, 1.0);
    e = min(p - u1.xy, u1.zw - p);
    hug = clamp(1.0 - min(e.x, e.y) * u0.z / 1.2, 0.0, 1.0);
    a *= a;
    hug *= 0.5 * hug;
  } else {
    a = float(aux.eval(from).a);
    hug = float(aux.eval(p).a);
  }
  float heat = max(a * (0.72 + 0.45 * fine) * (1.0 - 0.16 * lift), 0.85 * hug);
  float3 deep = u3.rgb * u3.rgb;
  float3 tone = mix(deep, u3.rgb, smoothstep(0.10, 0.45, heat));
  tone = mix(tone, u4.rgb, smoothstep(0.55, 0.95, heat));
  float flame = min(smoothstep(0.07, 0.40, heat) * u2.x, 1.0) * u3.a;
  float halo = 0.55 * smoothstep(0.0, 0.8, max(hug, 0.7 * a)) * min(u2.x, 1.0) * u3.a * (1.0 - flame);
  float3 aura = tone * flame + deep * halo;
  float solid = flame + halo * max(deep.r, max(deep.g, deep.b));
  if (u1.z > u1.x) { return half4(half3(min(float3(c.rgb) * (1.0 - flame) + aura * float(c.a), float(c.a))), c.a); }
  // Its light also catches the rim of the picture itself.
  float3 rgb = float3(c.rgb) + u3.rgb * u3.a * min(u2.x, 1.0) * 0.6 * smoothstep(0.95, 0.45, hug) * (float(c.a) - 0.6 * float3(c.rgb));
  float rest = 1.0 - float(c.a);
  return half4(half3(rgb + aura * rest), half(float(c.a) + min(solid, 1.0) * rest));
}`, 3, 2, HASH, NOISE),

  /** Columns of invented signs running down a dark screen. */
  glyphRain: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // amount, scroll, phase, darken
uniform float4 u2; // colour
half4 main(float2 p) {
  half4 c = image.eval(p);
  half4 done = c;
  if (!(c.a <= 0.0)) {
    float2 q = (p - u0.xy) * u0.z;
    float3 light = float3(0.0);
    for (int l = 0; l < 2; l++) {
      float2 cell = l == 0 ? float2(34.0, 44.0) : float2(20.0, 26.0);
      float2 g = q / cell + float2(9.5, 4.5) * float(l) + 0.5;
      float2 i = floor(g);
      float4 h = ptRand(float2(i.x, 5.0 + 60.0 * float(l)));
      if (!(h.w > u1.x * 1.05)) {
        float run = u1.y * (0.75 + 0.25 * floor(h.x * 4.0)) + h.y * 32.0;
        float behind = mod(run - i.y, 32.0);
        float tail = 9.0 + 14.0 * h.z;
        float lit = max(1.0 - behind / tail, 0.0);
        if (!(lit <= 0.0)) {
          float4 e = ptRand(float2(i.x + 300.0 * float(l), mod(i.y, 256.0)));
          // Signs change now and then.
          float cycles = 3.0 + floor(e.x * 14.0);
          float4 a = ptRand(float2(i.x * 3.0 + mod(floor(u1.z * cycles + e.y), cycles), i.y + 91.0 * float(l)));
          float4 b = ptRand(float2(a.x * 211.0 + 1.0, a.y * 97.0 + 2.0));
          float2 v = (g - i - 0.5) * float2(1.0, 1.3) * 2.0;
          float2 p0 = float2(floor(a.x * 3.0) - 1.0, floor(a.y * 2.0) - 1.0) * float2(0.52, 0.80);
          float2 p1 = float2(floor(a.z * 3.0) - 1.0, floor(a.w * 2.0)) * float2(0.52, 0.80);
          float2 p2 = float2(floor(b.x * 3.0) - 1.0, floor(b.y * 3.0) - 1.0) * float2(0.52, 0.80);
          float2 corner = b.z < 0.5 ? float2(p0.x, p1.y) : float2(p1.x, p0.y);
          float d = min(ptSegment(v, p0, corner), ptSegment(v, corner, p1));
          d = min(d, b.w < 0.7 ? ptSegment(v, p2, float2(-p2.x, p2.y)) : ptSegment(v, p2, float2(0.0)));
          d = min(d, length(v - float2(p1.x * -1.0, p0.y)) + 0.02);
          float px = 2.0 * u0.z / cell.x;
          float s = clamp((0.13 - d) / px + 0.5, 0.0, 1.0);
          float haze = max(1.0 - d / 0.55, 0.0);
          float head = smoothstep(1.6, 0.4, behind);
          float power = (lit * lit * (0.55 + 0.45 * e.z) + head) * (l == 0 ? 1.0 : 0.42);
          light += power * (mix(u2.rgb, float3(1.0), 0.75 * head) * s * 2.0 + u2.rgb * haze * haze * 0.35) * clamp((u1.x * 1.05 - h.w) * 8.0, 0.0, 1.0);
        }
      }
    }
    c.rgb *= half(1.0 - u1.w);
    done = ptShine(c, light * u2.a);
  }
  return done;
}`, PT_RAND, PT_DRAW, PT_SEGMENT),

  /** A grid that lies over the shapes in the picture and lights up where a beam passes. */
  scanGrid: ownPixel(`
uniform float4 u0; // frame
uniform float4 u1; // strength, beam position, cell px, relief
uniform float4 u2; // colour
uniform float4 u3; // direction cos, sin, half span
half4 main(float2 p) {
  half4 c = image.eval(p);
  if (c.a <= 0.0) { return c; }
  float lit = dot(float3(c.rgb), float3(0.2126, 0.7152, 0.0722)) / float(c.a);
  float2 q = turn((p - u0.xy) * u0.z, float2(u3.x, -u3.y));
  float2 r = q + float2(0.0, (lit - 0.5) * u1.w * u1.z);
  float2 g = r / u1.z;
  float2 f = abs(fract(g + 0.5) - 0.5) * u1.z * u0.w;
  float w = 0.9 * u0.w;
  float line = max(ptLine(f.x, w), ptLine(f.y, w));
  float2 m = f / u0.w;
  float node = clamp((7.0 - max(m.x, m.y)) * u0.w + 0.5, 0.0, 1.0) * clamp((1.9 - min(m.x, m.y)) * u0.w + 0.5, 0.0, 1.0);
  // The beam runs down; what it has passed glows for a while.
  float at = (r.y / u3.z * 0.5 + 0.5);
  float since = u1.y - at;
  float trail = since > 0.0 ? exp(-since * 5.0) : 0.0;
  float d = abs(since) * 2.0 * u3.z;
  float beam = ptDisc(d * u0.w, 2.2 * u0.w, 1.0) + 0.5 * exp(-d / 26.0);
  // Some squares stay lit a moment longer.
  float4 h = ptRand(mod(floor(g + 0.5), 128.0) + 77.0);
  float square = step(h.x, 0.16) * trail * 0.30;
  float3 light = 1.0 - exp(-u1.x * (u2.rgb * (square + 0.10 * trail + beam * 1.4) + mix(u2.rgb, float3(1.0), 0.7) * beam * 1.2));
  light += line * (1.0 - exp(-u1.x * u2.rgb * (0.55 + 2.0 * trail)));
  light += node * (1.0 - exp(-u1.x * u2.rgb * (0.5 + 1.8 * trail)));
  return ptAdd(c, light * u2.a);
}`, PT_RAND, PT_DRAW, PT_LINE, PT_ADD, TURN),
} satisfies Record<string, ShaderSource>;
