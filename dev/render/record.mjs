// A Skia API that writes down what the compositor does instead of drawing it, so
// native/ can replay it. It implements exactly the calls src/canvas makes, with
// the argument rules of react-native-skia's native code: a call missing here, or
// used in a way native code would refuse, throws. Paths and text measuring are
// answered by CanvasKit.

let nextId = 1;
const list = (v) => (v ? Array.from(v) : null);
const box = (r) => [r.x, r.y, r.width, r.height];
const finite = (values, what) => {
  for (const v of values) if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what}: ${values}`);
  return values;
};

export function makeRecorder(Skia) {
  let defs = [];
  let live = 0;
  const images = new Map();

  class Native {
    constructor(kind, def) {
      this.id = nextId++;
      this.kind = kind;
      this.gone = false;
      live++;
      if (def) defs.push({ id: this.id, kind, ...def });
    }
    dispose() {
      if (this.gone) throw new Error(`${this.kind} released twice`);
      this.gone = true;
      live--;
    }
  }
  const ref = (object, ...kinds) => {
    if (object === null || object === undefined) return null;
    if (object.gone) throw new Error(`Attempted to access a disposed object (${object.kind})`);
    if (!kinds.includes(object.kind)) throw new Error(`${object.kind} used as ${kinds}`);
    return object.id;
  };
  const SHADERS = ['imageShader', 'effectShader', 'linear', 'radial', 'pictureShader'];
  const FILTERS = ['runtime', 'blur', 'shadow', 'offset', 'blendFilter', 'pictureFilter', 'crop'];

  class Paint extends Native {
    constructor() {
      super('paint');
      this.reset();
      // The library's constructor does this.
      this.s.aa = true;
    }
    reset() { this.s = { aa: false, color: [0, 0, 0, 1], alpha: null, blend: 3, style: 0, width: 0, cap: 0, join: 0, miter: 4, shader: null, filter: null, luma: false, blur: null }; }
    setAntiAlias(v) { this.s.aa = v; }
    setColor(v) { this.s.color = finite(list(v), 'color'); this.s.alpha = null; }
    setAlphaf(v) { this.s.alpha = finite([v], 'alpha')[0]; }
    setBlendMode(v) { this.s.blend = v; }
    setStyle(v) { this.s.style = v; }
    setStrokeWidth(v) { this.s.width = finite([v], 'stroke width')[0]; }
    setStrokeCap(v) { this.s.cap = v; }
    setStrokeJoin(v) { this.s.join = v; }
    setStrokeMiter(v) { this.s.miter = v; }
    setShader(v) { this.s.shader = ref(v, ...SHADERS); }
    setImageFilter(v) { this.s.filter = ref(v, ...FILTERS); }
    setMaskFilter(v) { ref(v, 'maskBlur'); this.s.blur = v ? v.sigma : null; }
    setColorFilter(v) { ref(v, 'luma'); this.s.luma = v !== null; }
  }
  const paintOf = (p) => { ref(p, 'paint'); return { ...p.s }; };

  class Path extends Native {
    constructor(real) {
      super('path', { svg: real.toSVGString() || 'M0 0' });
      this.real = real;
    }
  }

  class Canvas {
    constructor() {
      this.ops = [];
      this.depth = 1;
    }
    save() { this.ops.push(['save']); return this.depth++; }
    saveLayer(paint, bounds) {
      if (paint === null) throw new Error('native saveLayer takes undefined, not null');
      // Native code keeps a pointer to the rect: a plain object would be freed by then.
      if (bounds) ref(bounds, 'rect');
      this.ops.push(['saveLayer', paint ? paintOf(paint) : null, bounds ? finite(box(bounds), 'bounds') : null]);
      return this.depth++;
    }
    restore() {
      if (this.depth <= 1) throw new Error('restore without save');
      this.depth--;
      this.ops.push(['restore']);
    }
    restoreToCount(n) { while (this.depth > n) this.restore(); }
    translate(x, y) { this.ops.push(['translate', ...finite([x, y], 'translate')]); }
    scale(x, y) { this.ops.push(['scale', ...finite([x, y], 'scale')]); }
    concat(m) {
      if (!Array.isArray(m) || (m.length !== 9 && m.length !== 16)) throw new Error('concat needs 9 or 16 numbers');
      this.ops.push(['concat', finite(m, 'matrix')]);
    }
    clipRect(r, op, aa) { this.ops.push(['clipRect', finite(box(r), 'clip'), op, aa]); }
    clipPath(p, op, aa) { this.ops.push(['clipPath', ref(p, 'path'), op, aa]); }
    drawPaint(p) { this.ops.push(['drawPaint', paintOf(p)]); }
    drawColor(c) { this.ops.push(['drawColor', finite(list(c), 'color')]); }
    drawPicture(p) { this.ops.push(['drawPicture', ref(p, 'picture')]); }
    drawRect(r, p) { this.ops.push(['drawRect', finite(box(r), 'rect'), paintOf(p)]); }
    drawRRect(r, p) { this.ops.push(['drawRRect', finite(box(r.rect), 'rrect'), r.rx, r.ry, paintOf(p)]); }
    drawPath(path, p) { this.ops.push(['drawPath', ref(path, 'path'), paintOf(p)]); }
    drawImageOptions(image, x, y, filter, mip, p) {
      this.ops.push(['drawImage', ref(image, 'image'), ...finite([x, y], 'position'), filter, mip, paintOf(p)]);
    }
    drawImageRectOptions(image, src, dst, filter, mip, p) {
      this.ops.push(['drawImageRect', ref(image, 'image'), finite(box(src), 'src'), finite(box(dst), 'dst'), filter, mip, paintOf(p)]);
    }
  }

  const pathBuilder = () => {
    const real = Skia.PathBuilder.Make();
    const b = new Native('pathBuilder');
    for (const name of ['moveTo', 'lineTo', 'cubicTo', 'conicTo', 'close', 'addRect', 'addRRect', 'addOval', 'transform']) {
      b[name] = (...args) => { real[name](...args); return b; };
    }
    b.build = () => new Path(real.build());
    return b;
  };

  const ImageFilter = {
    MakeRuntimeShaderWithChildren(builder, reach, names, inputs) {
      ref(builder, 'shaderBuilder');
      if (names.length !== inputs.length) throw new Error('names and inputs differ');
      const want = ['image', 'aux', 'mask'].slice(0, names.length);
      if (names.join() !== want.join()) throw new Error(`children ${names}`);
      return new Native('runtime', {
        effect: builder.effect, uniforms: builder.uniforms, reach: finite([reach], 'reach')[0],
        inputs: inputs.map((i) => ref(i, ...FILTERS)),
      });
    },
    MakeBlur(sx, sy, tile, input, crop) {
      if (sx !== sy) throw new Error('uneven blur');
      return new Native('blur', { sigma: finite([sx], 'sigma')[0], tile, input: ref(input, ...FILTERS), crop: crop ? box(crop) : null });
    },
    MakeDropShadow(dx, dy, sigma, _sy, color, input) {
      return new Native('shadow', { dx, dy, sigma, color: list(color), input: ref(input, ...FILTERS) });
    },
    MakeOffset: (dx, dy) => new Native('offset', { dx, dy }),
    MakeBlend(mode, back, front) {
      if (!back) throw new Error('native MakeBlend needs a background');
      return new Native('blendFilter', { mode, back: ref(back, ...FILTERS), front: ref(front, ...FILTERS) });
    },
    MakeCrop: (rect, tile, input) => new Native('crop', { rect: finite(box(rect), 'crop'), tile, input: ref(input, ...FILTERS) }),
    MakePicture: (picture, rect) => new Native('pictureFilter', { picture: ref(picture, 'picture'), rect: box(rect) }),
  };

  const matrixOf = (m) => { if (!m) return null; ref(m, 'matrix'); return m.values; };

  const api = {
    XYWHRect: (x, y, width, height) => Object.assign(new Native('rect'), { x, y, width, height }),
    Paint: () => new Paint(),
    PathBuilder: { Make: pathBuilder },
    Path: { Trim: (p, a, b, c) => { ref(p, 'path'); const r = Skia.Path.Trim(p.real, a, b, c); return r && new Path(r); } },
    Matrix: (m) => Object.assign(new Native('matrix'), { values: finite(Array.from(m), 'matrix') }),
    RuntimeEffect: {
      Make(source) {
        const real = Skia.RuntimeEffect.Make(source);
        if (!real) return null;
        const id = nextId++;
        defs.push({ id, kind: 'effect', source });
        const e = { id, kind: 'effect', gone: false, count: real.getUniformFloatCount() };
        e.makeShaderWithChildren = (uniforms, children) => {
          if (uniforms.length !== e.count) throw new Error(`${uniforms.length} uniforms, shader has ${e.count}`);
          return new Native('effectShader', { effect: id, uniforms: finite(uniforms, 'uniforms'), children: children.map((c) => ref(c, ...SHADERS)) });
        };
        return e;
      },
    },
    RuntimeShaderBuilder(effect) {
      const b = new Native('shaderBuilder');
      b.effect = ref(effect, 'effect');
      b.uniforms = null;
      b.setUniform = (name, value) => {
        if (name !== 'u' || value.length !== effect.count) throw new Error(`uniform ${name} = ${value}`);
        b.uniforms = [...finite(value, name)];
      };
      return b;
    },
    ImageFilter,
    MaskFilter: {
      MakeBlur(style, sigma, respectCTM) {
        if (style !== 0 || respectCTM !== true) throw new Error('only normal blurs in canvas units');
        return Object.assign(new Native('maskBlur'), { sigma: finite([sigma], 'sigma')[0] });
      },
    },
    ColorFilter: { MakeLumaColorFilter: () => new Native('luma') },
    Shader: {
      MakeLinearGradient: (a, b, colors, stops, tile, m) =>
        new Native('linear', { a: [a.x, a.y], b: [b.x, b.y], colors: colors.map(list), stops: list(stops), tile, matrix: matrixOf(m) }),
      MakeRadialGradient: (a, r, colors, stops, tile, m) =>
        new Native('radial', { a: [a.x, a.y], r, colors: colors.map(list), stops: list(stops), tile, matrix: matrixOf(m) }),
    },
    PictureRecorder() {
      const r = new Native('recorder');
      let canvas = null;
      let bounds = null;
      r.beginRecording = (b) => { bounds = b ? box(b) : [0, 0, 2e6, 2e6]; canvas = new Canvas(); return canvas; };
      r.finishRecordingAsPicture = () => {
        const picture = new Native('picture', { bounds, ops: canvas.ops });
        picture.makeShader = (tx, ty, filter, matrix, rect) => {
          // As with saveLayer, native code keeps a pointer to the rect.
          ref(rect, 'rect');
          return new Native('pictureShader', { picture: ref(picture, 'picture'), tx, ty, filter, matrix: matrixOf(matrix), rect: finite(box(rect), 'tile') });
        };
        return picture;
      };
      return r;
    },
    ParagraphBuilder: {
      Make(style, provider) {
        const real = Skia.ParagraphBuilder.Make(style, provider);
        const plain = (s) => JSON.parse(JSON.stringify(s, (_, v) => (v instanceof Float32Array ? Array.from(v) : v)));
        let text = '';
        let pushed = null;
        let paint = null;
        // Like the native one, this builder has no dispose().
        return {
          pushStyle(s, p) {
            pushed = plain(s);
            paint = p ? paintOf(p) : null;
            real.pushStyle(s);
            return this;
          },
          addText(t) { text += t; real.addText(t); return this; },
          build() {
            const para = real.build();
            const p = new Native('paragraph');
            let width = 0;
            let defined = 0;
            p.layout = (w) => { width = w; para.layout(w); };
            p.getHeight = () => para.getHeight();
            p.getLongestLine = () => para.getLongestLine();
            p.getMaxIntrinsicWidth = () => para.getMaxIntrinsicWidth();
            p.paint = (canvas, x, y) => {
              ref(p, 'paragraph');
              if (defined !== round) {
                defined = round;
                defs.push({ id: p.id, kind: 'paragraph', style: plain(style), pushed, paint, text, width, height: para.getHeight(), longest: para.getLongestLine() });
              }
              canvas.ops.push(['paragraph', p.id, x, y]);
            };
            return p;
          },
        };
      },
    },
  };
  let round = 1;

  return {
    api,
    /** An image the compositor can use, standing for a CanvasKit one. */
    image(real) {
      if (!images.has(real)) {
        const id = nextId++;
        images.set(real, {
          id, kind: 'image', gone: false, real,
          width: () => real.width(), height: () => real.height(), getImageInfo: () => real.getImageInfo(),
          makeShaderOptions: (tx, ty, filter, mip, m) => new Native('imageShader', { image: id, tx, ty, filter, mip, matrix: matrixOf(m) }),
        });
      }
      return images.get(real);
    },
    /** Records one picture. */
    take(name, w, h, draw) {
      const canvas = new Canvas();
      const before = live;
      draw(canvas);
      if (canvas.depth !== 1) throw new Error(`${name}: ${canvas.depth - 1} saves left open`);
      const taken = { name, w, h, defs, ops: canvas.ops, objects: live - before };
      defs = [];
      round++;
      return taken;
    },
    images: () => [...images.values()],
  };
}
