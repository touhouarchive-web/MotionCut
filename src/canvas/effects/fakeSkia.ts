/**
 * Skia for unit tests: draws nothing, writes down every canvas call and keeps
 * count of native objects that nobody released. Pictures are checked by
 * dev/render; this is for what a picture can't show.
 */
type Dict = Record<string, unknown>;

export type Call = { name: string; args: unknown[]; paint: Dict | null };

export class FakeObject {
  static live = 0;
  gone = false;
  static made = 0;
  constructor(
    public kind: string,
    public info: Dict = {},
  ) {
    FakeObject.live++;
    FakeObject.made++;
  }
  dispose(): void {
    if (this.gone) throw new Error(`${this.kind} released twice`);
    this.gone = true;
    FakeObject.live--;
  }
}

function use(object: unknown): void {
  if (object instanceof FakeObject && object.gone) throw new Error(`${object.kind} used after release`);
}

class FakePaint extends FakeObject {
  state: Dict = {};
  constructor() {
    super('paint');
  }
  reset() { this.state = {}; }
  setAntiAlias() {}
  setColor(c: Float32Array) { this.state.alpha = c[3]; }
  setAlphaf(a: number) { this.state.alpha = a; }
  setBlendMode(m: number) { this.state.blend = m; }
  setShader(s: unknown) { use(s); this.state.shader = s; }
  setImageFilter(f: unknown) { use(f); this.state.filter = f; }
  setMaskFilter(f: unknown) { use(f); this.state.maskFilter = f; }
  setColorFilter(f: unknown) { use(f); this.state.colorFilter = f; }
  setStyle(s: number) { this.state.style = s; }
  setStrokeWidth(w: number) { this.state.width = w; }
  setStrokeCap() {}
  setStrokeJoin() {}
  setStrokeMiter() {}
}

export class FakeCanvas {
  calls: Call[] = [];
  depth = 1;
  private log(name: string, args: unknown[]) {
    for (const a of args) use(a);
    const paint = args.find((a): a is FakePaint => a instanceof FakePaint);
    this.calls.push({ name, args, paint: paint ? { ...paint.state } : null });
  }
  save() { this.log('save', []); return this.depth++; }
  saveLayer(...args: unknown[]) {
    const bounds = args[1];
    if (bounds !== undefined && !(bounds instanceof FakeObject)) throw new Error('saveLayer bounds must be a native rect');
    this.log('saveLayer', args);
    return this.depth++;
  }
  restore() {
    if (this.depth <= 1) throw new Error('restore without save');
    this.depth--;
    this.log('restore', []);
  }
  restoreToCount(n: number) { while (this.depth > n) this.restore(); }
  translate(...a: number[]) { this.log('translate', a); }
  scale(...a: number[]) { this.log('scale', a); }
  concat(...a: unknown[]) { this.log('concat', a); }
  clipRect(...a: unknown[]) { this.log('clipRect', a); }
  clipPath(...a: unknown[]) { this.log('clipPath', a); }
  drawPaint(...a: unknown[]) { this.log('drawPaint', a); }
  drawColor(...a: unknown[]) { this.log('drawColor', a); }
  drawPicture(...a: unknown[]) { this.log('drawPicture', a); }
  drawRect(...a: unknown[]) { this.log('drawRect', a); }
  drawRRect(...a: unknown[]) { this.log('drawRRect', a); }
  drawPath(...a: unknown[]) { this.log('drawPath', a); }
  drawImageRectOptions(...a: unknown[]) { this.log('drawImageRectOptions', a); }
  drawImageOptions(...a: unknown[]) { this.log('drawImageOptions', a); }
  paragraph(text: string) { this.log('paragraph', [text]); }
  /** Names of the calls that put something on the canvas or open a layer. */
  drawn(): string[] {
    return this.calls.map((c) => c.name).filter((n) => n.startsWith('draw') || n === 'saveLayer' || n === 'paragraph');
  }
}

/** A decoded picture; `opaque` is what a JPEG or a video frame says of itself. */
export function fakeImage(width: number, height: number, opaque = true) {
  const image = new FakeObject('image', { width, height });
  FakeObject.live--;
  return Object.assign(image, {
    width: () => width,
    height: () => height,
    getImageInfo: () => ({ alphaType: opaque ? 1 : 2 }),
    makeShaderOptions: (...args: unknown[]) => {
      args.forEach(use);
      return new FakeObject('imageShader');
    },
  });
}

const make = (kind: string) => (...args: unknown[]) => {
  for (const a of args.flat()) use(a);
  return new FakeObject(kind, { args });
};

function pathBuilder() {
  const b = new FakeObject('pathBuilder') as FakeObject & Record<string, unknown>;
  for (const name of ['moveTo', 'lineTo', 'cubicTo', 'conicTo', 'close', 'addRect', 'addRRect', 'addOval', 'transform']) {
    b[name] = () => b;
  }
  b.build = () => new FakeObject('path');
  return b;
}

function paragraphBuilder() {
  let text = '';
  let size = 10;
  // The native builder has no dispose either.
  const builder = {
    pushStyle: (style: { fontSize: number }) => { size = style.fontSize; return builder; },
    addText: (t: string) => { text += t; return builder; },
    build: () => {
      const width = text.length * size * 0.5;
      return Object.assign(new FakeObject('paragraph'), {
        layout: () => {},
        getHeight: () => size * 1.2,
        getLongestLine: () => width,
        getMaxIntrinsicWidth: () => width,
        paint: (canvas: FakeCanvas) => canvas.paragraph(text),
      });
    },
  };
  return builder;
}

export const Skia = {
  Paint: () => new FakePaint(),
  XYWHRect: (x: number, y: number, width: number, height: number) => Object.assign(new FakeObject('rect'), { x, y, width, height }),
  Matrix: make('matrix'),
  PathBuilder: { Make: pathBuilder },
  Path: { Trim: make('path') },
  RuntimeEffect: { Make: () => Object.assign(new FakeObject('effect'), { makeShaderWithChildren: make('effectShader') }) },
  RuntimeShaderBuilder: () => Object.assign(new FakeObject('shaderBuilder'), { setUniform: () => {} }),
  ImageFilter: {
    MakeRuntimeShaderWithChildren: make('runtime'),
    MakeBlur: make('blur'),
    MakeDropShadow: make('shadow'),
    MakeOffset: make('offset'),
    MakeBlend: make('blend'),
    MakePicture: make('pictureFilter'),
    MakeCrop: make('crop'),
  },
  MaskFilter: { MakeBlur: make('maskBlur') },
  ColorFilter: { MakeLumaColorFilter: make('luma') },
  Shader: { MakeLinearGradient: make('linear'), MakeRadialGradient: make('radial') },
  PictureRecorder: () => {
    let canvas = new FakeCanvas();
    return Object.assign(new FakeObject('recorder'), {
      beginRecording: () => (canvas = new FakeCanvas()),
      finishRecordingAsPicture: () => {
        const picture = new FakeObject('picture', { calls: canvas.calls });
        return Object.assign(picture, {
          makeShader: (...args: unknown[]) => {
            const box = args[4];
            // Native code keeps a pointer to the rect, too.
            if (!(box instanceof FakeObject)) throw new Error('makeShader needs a native rect');
            return new FakeObject('pictureShader', { picture });
          },
        });
      },
    });
  },
  ParagraphBuilder: { Make: paragraphBuilder },
};
