/**
 * Power spectrum of real, Hann-windowed frames. `size` must be a power of two.
 * A real transform of N samples is done as one complex transform of N / 2.
 */
export type SpectrumPlan = {
  size: number;
  window: Float32Array;
  /** Bit-reversed index of each complex input. */
  order: Uint16Array;
  cos: Float32Array;
  sin: Float32Array;
  re: Float32Array;
  im: Float32Array;
};

export function createSpectrumPlan(size: number): SpectrumPlan {
  if (size < 8 || (size & (size - 1)) !== 0) throw new Error('FFT size must be a power of two');
  const half = size >> 1;
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size);
  let bits = 0;
  while (1 << bits < half) bits++;
  const order = new Uint16Array(half);
  for (let i = 0; i < half; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    order[i] = r;
  }
  const cos = new Float32Array(size);
  const sin = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = Math.sin((2 * Math.PI * i) / size);
  }
  return { size, window, order, cos, sin, re: new Float32Array(half), im: new Float32Array(half) };
}

/** Writes |X[k]|² for k = 0 .. size/2 - 1 into `out`. */
export function powerSpectrum(plan: SpectrumPlan, input: Float32Array, offset: number, out: Float32Array): void {
  const { size, window, order, cos, sin, re, im } = plan;
  const half = size >> 1;
  for (let i = 0; i < half; i++) {
    const at = 2 * i;
    const to = order[i]!;
    re[to] = input[offset + at]! * window[at]!;
    im[to] = input[offset + at + 1]! * window[at + 1]!;
  }
  // The first two rounds only multiply by 1 and -i, so they are done together without multiplying.
  for (let a = 0; a + 3 < half; a += 4) {
    const r0 = re[a]! + re[a + 1]!;
    const i0 = im[a]! + im[a + 1]!;
    const r1 = re[a]! - re[a + 1]!;
    const i1 = im[a]! - im[a + 1]!;
    const r2 = re[a + 2]! + re[a + 3]!;
    const i2 = im[a + 2]! + im[a + 3]!;
    const r3 = re[a + 2]! - re[a + 3]!;
    const i3 = im[a + 2]! - im[a + 3]!;
    re[a] = r0 + r2;
    im[a] = i0 + i2;
    re[a + 2] = r0 - r2;
    im[a + 2] = i0 - i2;
    re[a + 1] = r1 + i3;
    im[a + 1] = i1 - r3;
    re[a + 3] = r1 - i3;
    im[a + 3] = i1 + r3;
  }
  // Each following round visits a factor once and applies it to all groups.
  for (let span = 4; span < half; span <<= 1) {
    const step = half / span;
    const jump = span << 1;
    for (let k = 0, t = 0; k < span; k++, t += step) {
      const wr = cos[t]!;
      const wi = -sin[t]!;
      for (let a = k, b = k + span; b < half; a += jump, b += jump) {
        const br = re[b]!;
        const bi = im[b]!;
        const tr = br * wr - bi * wi;
        const ti = br * wi + bi * wr;
        const ar = re[a]!;
        const ai = im[a]!;
        re[b] = ar - tr;
        im[b] = ai - ti;
        re[a] = ar + tr;
        im[a] = ai + ti;
      }
    }
  }
  const dc = re[0]! + im[0]!;
  out[0] = dc * dc;
  for (let k = 1; k < half; k++) {
    const m = half - k;
    const er = 0.5 * (re[k]! + re[m]!);
    const ei = 0.5 * (im[k]! - im[m]!);
    const or = 0.5 * (im[k]! + im[m]!);
    const oi = -0.5 * (re[k]! - re[m]!);
    const wr = cos[k]!;
    const wi = -sin[k]!;
    const xr = er + or * wr - oi * wi;
    const xi = ei + or * wi + oi * wr;
    out[k] = xr * xr + xi * xi;
  }
}
