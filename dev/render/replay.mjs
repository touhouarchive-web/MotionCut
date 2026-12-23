// --native: records the same sheet as calls to native Skia, replays it with
// native/ (built on demand with cargo) and compares it with CanvasKit's result.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

let binary = null;
function build(root, out) {
  if (binary) return binary;
  const target = path.join(out, 'native-target');
  const made = spawnSync('cargo', ['build', '--quiet', '--manifest-path', path.join(root, 'dev/render/native/Cargo.toml')], {
    stdio: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target },
  });
  binary = path.join(target, 'debug/mc-replay');
  if (made.status !== 0 || !existsSync(binary)) throw new Error('The native replayer did not build');
  return binary;
}

export function replay({ Skia, CanvasKit, name, sheet, cases, originals, fonts, fontFiles, labelFace, out, root, gl, makeRecorder, before = 0 }) {
  const { width: w, height: h } = sheet;
  const recorder = makeRecorder(Skia);
  const dir = path.join(out, gl ? 'gl' : 'native');
  mkdirSync(dir, { recursive: true });
  let problems = 0;

  // The compositor must take its phone path, with nothing left over from the browser one.
  globalThis.SkiaApi = recorder.api;
  delete globalThis.CanvasKit;
  const forget = () => {
    delete globalThis.__motionCutCanvas;
    delete globalThis.__motionCutLayers;
  };
  forget();
  const taken = [];
  try {
    for (const c of cases) {
      const lab = c.lab;
      const swap = (map, get, put) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, put(v, recorder.image(get(v)))]));
      const saved = { images: lab.images, frames: lab.frames };
      lab.images = swap(lab.images, (v) => v, (_, image) => image);
      lab.frames = swap(lab.frames, (v) => v.image, (v, image) => ({ ...v, image }));
      try {
        const frame = () => recorder.take(c.name, w, h, (canvas) => lab.draw(canvas, w, h, fonts, c.overrides ?? null));
        const defs = [];
        for (let k = 0; k < before; k++) defs.push(...frame().defs);
        const last = frame();
        taken.push({ ...last, defs: defs.concat(last.defs) });
      } catch (error) {
        problems++;
        console.log(`FAIL native ${name} / ${c.name}:`, error);
        taken.push({ name: c.name, w, h, defs: [], ops: [], objects: 0 });
      }
      Object.assign(lab, saved);
    }
  } finally {
    globalThis.SkiaApi = Skia;
    globalThis.CanvasKit = CanvasKit;
    forget();
  }
  const images = recorder.images().map((i) => {
    const iw = i.width();
    const ih = i.height();
    const file = path.join(dir, `image-${i.id}.rgba`);
    const px = i.real.readPixels(0, 0, { width: iw, height: ih, colorType: 4, alphaType: 3 });
    writeFileSync(file, Buffer.from(px.buffer, px.byteOffset, px.byteLength));
    return { id: i.id, w: iw, h: ih, path: file, opaque: i.getImageInfo().alphaType === 1 };
  });
  const recording = path.join(dir, `${name}.json`);
  writeFileSync(recording, JSON.stringify({ fonts: fontFiles, images, cases: taken }));
  const run = spawnSync(build(root, out), [recording, dir, gl ? 'gl' : 'raster'], {
    stdio: 'inherit',
    // Mesa without a display.
    env: { ...process.env, EGL_PLATFORM: 'surfaceless', LIBGL_ALWAYS_SOFTWARE: '1' },
  });
  if (run.status !== 0) {
    console.log(`FAIL native replay of ${name}`);
    return problems + 1;
  }

  const columns = sheet.columns ?? 4;
  const gap = 8;
  const label = 22;
  const page = Skia.Surface.Make(columns * (w + gap) + gap, Math.ceil(cases.length / columns) * (h + gap + label) + gap);
  const canvas = page.getCanvas();
  canvas.clear(Skia.Color('#2a2a30'));
  const font = Skia.Font(labelFace, 14);
  const ink = Skia.Paint();
  const off = [];
  cases.forEach((c, i) => {
    const px = readFileSync(path.join(dir, `${i}.rgba`));
    // Same checkerboard as main.mjs, so transparent results compare too.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = px[o + 3] / 255;
      if (a === 1) continue;
      const even = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0;
      const back = even ? [0x5a, 0x5a, 0x64] : [0x74, 0x74, 0x7e];
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(px[o + k] * a + back[k] * (1 - a));
      px[o + 3] = 255;
    }
    const other = originals[i];
    let sum = 0;
    let bad = 0;
    for (let o = 0; o < px.length; o += 4) {
      const d = Math.max(Math.abs(px[o] - other[o]), Math.abs(px[o + 1] - other[o + 1]), Math.abs(px[o + 2] - other[o + 2]));
      sum += d;
      if (d > 40) bad++;
    }
    const mean = sum / (w * h);
    const share = (bad / (w * h)) * 100;
    const differs = mean > 2.5 || share > 1.5;
    if (differs) off.push(`${c.name} (mean ${mean.toFixed(1)}, ${share.toFixed(1)}% far off)`);
    const x = gap + (i % columns) * (w + gap);
    const y = gap + Math.floor(i / columns) * (h + gap + label);
    const image = Skia.Image.MakeImage({ width: w, height: h, colorType: 4, alphaType: 1 }, Skia.Data.fromBytes(new Uint8Array(px)), w * 4);
    canvas.drawImage(image, x, y);
    ink.setColor(Skia.Color(differs ? '#ff8080' : '#ffffff'));
    canvas.drawText(c.name, x, y + h + 16, ink, font);
  });
  page.flush();
  const file = path.join(out, `${name}-${gl ? 'gl' : 'native'}.png`);
  writeFileSync(file, page.makeImageSnapshot().encodeToBytes());
  const objects = Math.max(...taken.map((t) => t.objects));
  console.log(`${file}  ${off.length === 0 ? 'same as CanvasKit' : `differs in: ${off.join('; ')}`}  (native objects kept after a frame: up to ${objects})`);
  return problems;
}
