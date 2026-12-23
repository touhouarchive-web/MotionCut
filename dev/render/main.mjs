import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit';
import { JsiSkApi } from '../../node_modules/@shopify/react-native-skia/src/skia/web/JsiSkia';
import { sheets } from './scenes.mjs';
import { drawOptions, drawScene, useDrawScene } from './lab.mjs';
import { toRemote } from './worklets.mjs';
import { compareScales } from './scales.mjs';
import { checkEnums } from './enums.mjs';
import { makeRecorder } from './record.mjs';
import { replay } from './replay.mjs';

const root = process.env.MC_ROOT;
const out = process.env.MC_RENDER_OUT;
const args = process.argv.slice(2);
const native = args.includes('--native');
const wanted = args.filter((a) => !a.startsWith('--'));
/** Frames drawn before the one that counts, so that layers at rest are drawn from what was kept. */
const before = args.includes('--rest') ? 2 : 0;
if (before > 0) drawOptions.keepPixels = 1;
const quality = args.find((a) => a.startsWith('--quality='));
if (quality) drawOptions.quality = Number(quality.split('=')[1]);

const FAMILIES = {
  Inter: 'Inter', Montserrat: 'Montserrat', Fredoka: 'Fredoka', Anton: 'Anton', BebasNeue: 'Bebas Neue',
  PlayfairDisplay: 'Playfair Display', Pacifico: 'Pacifico', Caveat: 'Caveat', PermanentMarker: 'Permanent Marker',
  Bangers: 'Bangers', JetBrainsMono: 'JetBrains Mono', PressStart2P: 'Press Start 2P',
};

async function main() {
  const CanvasKit = await CanvasKitInit({
    locateFile: (file) => path.join(root, 'node_modules/canvaskit-wasm/bin/full', file),
  });
  // react-native-skia's web build sets the same global; the compositor tells the two Skias apart by it.
  globalThis.CanvasKit = CanvasKit;
  const Skia = JsiSkApi(CanvasKit);
  globalThis.SkiaApi = Skia;
  checkEnums();

  const provider = Skia.TypefaceFontProvider.Make();
  const fontFiles = [];
  const fontDir = path.join(root, 'assets/fonts');
  for (const file of readdirSync(fontDir).filter((f) => f.endsWith('.ttf'))) {
    const face = Skia.Typeface.MakeFreeTypeFaceFromData(Skia.Data.fromBytes(new Uint8Array(readFileSync(path.join(fontDir, file)))));
    provider.registerFont(face, FAMILIES[file.split('-')[0]]);
    fontFiles.push({ path: path.join(fontDir, file), family: FAMILIES[file.split('-')[0]] });
  }
  const fonts = { provider };
  const labelFace = Skia.Typeface.MakeFreeTypeFaceFromData(Skia.Data.fromBytes(new Uint8Array(readFileSync(path.join(fontDir, 'Inter-Regular.ttf')))));

  if (args.includes('--worklets')) {
    const { remote, count } = toRemote(drawScene, 'drawScene');
    console.log(`drawScene rebuilt from ${count} worklets`);
    useDrawScene(remote);
  }
  if (args.includes('--scales')) {
    process.exitCode = compareScales({ Skia, sheets, wanted, fonts }) === 0 ? 0 : 1;
    return;
  }

  const names = Object.keys(sheets).filter((n) => wanted.length === 0 || wanted.some((w) => n.includes(w)));
  let failures = 0;
  for (const name of names) {
    const sheet = sheets[name];
    const cases = sheet.cases(Skia, fonts);
    const { width: w, height: h } = sheet;
    const columns = sheet.columns ?? 4;
    const gap = 8;
    const label = 22;
    const rows = Math.ceil(cases.length / columns);
    const page = Skia.Surface.Make(columns * (w + gap) + gap, rows * (h + gap + label) + gap);
    const canvas = page.getCanvas();
    canvas.clear(Skia.Color('#2a2a30'));
    const font = Skia.Font(labelFace, 14);
    const ink = Skia.Paint();
    ink.setColor(Skia.Color('#ffffff'));
    const start = Date.now();
    const originals = [];
    cases.forEach((c, i) => {
      const x = gap + (i % columns) * (w + gap);
      const y = gap + Math.floor(i / columns) * (h + gap + label);
      const s = Skia.Surface.Make(w, h);
      try {
        const target = s.getCanvas();
        // Transparent results show on a checkerboard.
        const dark = Skia.Paint();
        for (let cy = 0; cy < h; cy += 16) for (let cx = 0; cx < w; cx += 16) {
          dark.setColor(Skia.Color((cx + cy) % 32 === 0 ? '#5a5a64' : '#74747e'));
          target.drawRect({ x: cx, y: cy, width: 16, height: 16 }, dark);
        }
        for (let k = 0; k < before; k++) c.lab.draw(Skia.Surface.Make(w, h).getCanvas(), w, h, fonts, c.overrides ?? null);
        c.lab.draw(target, w, h, fonts, c.overrides ?? null);
        s.flush();
        canvas.drawImage(s.makeImageSnapshot(), x, y);
        const px = s.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: 4, alphaType: 3 });
        originals[i] = px;
        if (c.check) {
          const said = c.check((px_, py) => Array.from(px.slice((py * w + px_) * 4, (py * w + px_) * 4 + 4)), w, h);
          if (said) {
            failures++;
            console.log(`CHECK ${name} / ${c.name}: ${said}`);
          }
        }
      } catch (error) {
        failures++;
        console.log(`FAIL ${name} / ${c.name}:`, error);
      }
      canvas.drawText(c.name, x, y + h + 16, ink, font);
    });
    page.flush();
    const file = path.join(out, `${name}.png`);
    writeFileSync(file, page.makeImageSnapshot().encodeToBytes());
    console.log(`${file}  ${cases.length} pictures  ${Date.now() - start} ms`);
    if (native) failures += replay({ Skia, CanvasKit, name, sheet, cases, originals, fonts, fontFiles, labelFace, out, root, gl: args.includes('--gl'), makeRecorder, before });
  }
  console.log(failures === 0 ? 'ok' : `${failures} problems`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
