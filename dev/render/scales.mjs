// --scales: preview and export must match. Draws each case small and K times
// larger (MC_SCALE, 2 by default), shrinks the large one, and compares.
const K = Number(process.env.MC_SCALE ?? 2);

export function compareScales({ Skia, sheets, wanted, fonts }) {
  let off = 0;
  for (const name of Object.keys(sheets).filter((n) => wanted.length === 0 || wanted.some((w) => n.includes(w)))) {
    const sheet = sheets[name];
    const { width: w, height: h } = sheet;
    const said = [];
    for (const c of sheet.cases(Skia, fonts)) {
      const shot = (k) => {
        const s = Skia.Surface.Make(w * k, h * k);
        s.getCanvas().clear(Skia.Color('#606068'));
        c.lab.draw(s.getCanvas(), w * k, h * k, fonts);
        s.flush();
        return s.makeImageSnapshot().readPixels(0, 0, { width: w * k, height: h * k, colorType: 4, alphaType: 3 });
      };
      const a = shot(1);
      const b = shot(K);
      let sum = 0;
      // 4 x 4 px blocks: resampling differences on single pixels don't matter, shifts and strengths do.
      let blocks = 0;
      for (let y = 0; y + 4 <= h; y += 4) for (let x = 0; x + 4 <= w; x += 4) {
        for (let ch = 0; ch < 3; ch++) {
          let p = 0;
          let q = 0;
          for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) p += a[((y + j) * w + x + i) * 4 + ch];
          for (let j = 0; j < 4 * K; j++) for (let i = 0; i < 4 * K; i++) q += b[((y * K + j) * w * K + x * K + i) * 4 + ch];
          sum += Math.abs(p / 16 - q / (16 * K * K));
          blocks++;
        }
      }
      const mean = sum / blocks;
      if (mean > 1.5) said.push(`${c.name} (${mean.toFixed(1)})`);
    }
    off += said.length;
    console.log(`${name}: ${said.length === 0 ? `same at 1x and ${K}x` : `differs: ${said.join('; ')}`}`);
  }
  return off;
}
