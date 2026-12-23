// Test pictures, drawn with Skia so the repo needs no image files.

const rect = (x, y, width, height) => ({ x, y, width, height });

function paintOf(Skia, color, set) {
  const p = Skia.Paint();
  p.setColor(Skia.Color(color));
  if (set) set(p);
  return p;
}

function surface(Skia, w, h, draw) {
  const s = Skia.Surface.Make(w, h);
  draw(s.getCanvas());
  s.flush();
  return s.makeImageSnapshot();
}

/** PNG round trip: an image without transparency comes back marked opaque, like a decoded photo. */
function opaque(Skia, image) {
  const w = image.width();
  const h = image.height();
  const px = image.readPixels(0, 0, { width: w, height: h, colorType: 4, alphaType: 3 });
  return Skia.Image.MakeImage({ width: w, height: h, colorType: 4, alphaType: 1 }, Skia.Data.fromBytes(new Uint8Array(px.buffer.slice(px.byteOffset, px.byteOffset + px.byteLength))), w * 4);
}

/** A landscape with everything a grade should be judged on: sky, skin, foliage, greys, deep shadow. */
export function photo(Skia, w, h, night = false) {
  const img = surface(Skia, w, h, (c) => {
    const sky = Skia.Paint();
    const top = night ? '#1b2350' : '#3f7fd0';
    const low = night ? '#d86a4a' : '#ffe3b8';
    sky.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: 0, y: h * 0.62 }, [Skia.Color(top), Skia.Color(low)], null, 0));
    c.drawRect(rect(0, 0, w, h), sky);
    c.drawCircle(w * 0.72, h * 0.3, Math.min(w, h) * 0.09, paintOf(Skia, night ? '#fff6d8' : '#fffdf0'));
    const hill = (y, amp, color, phase) => {
      const b = Skia.PathBuilder.Make().moveTo(0, h);
      for (let i = 0; i <= 40; i++) b.lineTo((w * i) / 40, y - amp * Math.sin(i * 0.23 + phase) - amp * 0.4 * Math.sin(i * 0.61 + phase * 2));
      c.drawPath(b.lineTo(w, h).close().build(), paintOf(Skia, color));
    };
    hill(h * 0.56, h * 0.06, night ? '#5a4a78' : '#7fa0b8', 0.4);
    hill(h * 0.64, h * 0.05, night ? '#33305a' : '#4f8a4c', 1.7);
    hill(h * 0.74, h * 0.04, night ? '#1c1c38' : '#2c5a2a', 3.1);
    // A figure: skin, red shirt, dark trousers.
    const u = Math.min(w, h) * 0.01;
    const x = w * 0.32;
    const y = h * 0.6;
    c.drawRRect({ rect: rect(x - 7 * u, y + 4 * u, 14 * u, 18 * u), rx: 4 * u, ry: 4 * u }, paintOf(Skia, '#c8322e'));
    c.drawRRect({ rect: rect(x - 6 * u, y + 20 * u, 12 * u, 16 * u), rx: 2 * u, ry: 2 * u }, paintOf(Skia, '#1d2230'));
    c.drawCircle(x, y - 2 * u, 6 * u, paintOf(Skia, '#e5b08c'));
    c.drawArc(rect(x - 6.6 * u, y - 9 * u, 13.2 * u, 11 * u), 180, 180, true, paintOf(Skia, '#3a241a'));
    // Grey and colour steps along the bottom, for reading curves and hues.
    const colors = ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff', '#e02020', '#e0c020', '#20b040', '#20c0d0', '#3040e0', '#c030c0'];
    const cw = w / colors.length;
    colors.forEach((color, i) => c.drawRect(rect(i * cw, h * 0.92, cw + 1, h * 0.08), paintOf(Skia, color)));
    // Thin lines show blur, resampling and stretching.
    const line = paintOf(Skia, '#ffffff', (p) => { p.setStyle(1); p.setStrokeWidth(Math.max(1, u * 0.4)); });
    c.drawRect(rect(u * 2, u * 2, w - u * 4, h - u * 4), line);
    for (let i = 1; i < 8; i++) c.drawLine(w * 0.8 + i * u * 2, h * 0.78, w * 0.8 + i * u * 2, h * 0.88, line);
  });
  return opaque(Skia, img);
}

/** An actor on an unevenly lit green screen, with hair-thin strands and green spill on the edges. */
export function greenScreen(Skia, w, h) {
  const img = surface(Skia, w, h, (c) => {
    const g = Skia.Paint();
    g.setShader(Skia.Shader.MakeRadialGradient({ x: w * 0.5, y: h * 0.4 }, Math.max(w, h) * 0.75, [Skia.Color('#38d850'), Skia.Color('#1f9a38')], null, 0));
    c.drawRect(rect(0, 0, w, h), g);
    const u = Math.min(w, h) * 0.01;
    const x = w / 2;
    const y = h * 0.42;
    c.drawRRect({ rect: rect(x - 23 * u, y + 20 * u, 46 * u, 90 * u), rx: 14 * u, ry: 14 * u }, paintOf(Skia, '#5a8060'));
    c.drawRRect({ rect: rect(x - 22 * u, y + 21 * u, 44 * u, 90 * u), rx: 13 * u, ry: 13 * u }, paintOf(Skia, '#e8e4dc'));
    c.drawRect(rect(x - 4 * u, y + 24 * u, 8 * u, 60 * u), paintOf(Skia, '#22304a'));
    const hair = paintOf(Skia, '#3a2418', (p) => { p.setStyle(1); p.setStrokeWidth(u * 0.5); });
    for (let i = 0; i < 26; i++) {
      const a = Math.PI + (Math.PI * i) / 25;
      c.drawLine(x + Math.cos(a) * 14 * u, y + Math.sin(a) * 14 * u, x + Math.cos(a) * 22 * u, y + Math.sin(a) * 22 * u, hair);
    }
    c.drawCircle(x, y, 17 * u, paintOf(Skia, '#3a2418'));
    c.drawOval(rect(x - 12 * u, y - 10 * u, 24 * u, 31 * u), paintOf(Skia, '#dba582'));
    c.drawOval(rect(x - 12 * u, y - 10 * u, 5 * u, 31 * u), paintOf(Skia, '#a8a070'));
    c.drawCircle(x - 5 * u, y + 3 * u, 1.6 * u, paintOf(Skia, '#20242c'));
    c.drawCircle(x + 5 * u, y + 3 * u, 1.6 * u, paintOf(Skia, '#20242c'));
  });
  return opaque(Skia, img);
}

/** Transparent sticker with a hole and a soft edge. */
export function sticker(Skia, w, h) {
  return surface(Skia, w, h, (c) => {
    const r = Math.min(w, h) * 0.42;
    const p = Skia.Paint();
    p.setShader(Skia.Shader.MakeRadialGradient({ x: w * 0.4, y: h * 0.35 }, r * 1.6, [Skia.Color('#ffd84a'), Skia.Color('#f2542d')], null, 0));
    p.setStyle(1);
    p.setStrokeWidth(r * 0.5);
    c.drawCircle(w / 2, h / 2, r * 0.7, p);
    c.drawCircle(w / 2, h / 2, r * 0.2, paintOf(Skia, '#1c6cf2'));
  });
}
