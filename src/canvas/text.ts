/**
 * Text layout and drawing on Skia's Paragraph.
 *
 * Paragraph and not plain fonts: it shapes and wraps every script, and characters
 * the bundled fonts lack (emoji, Chinese, Japanese, Thai...) come from the
 * phone's own fonts. It works in worklets: the font provider is a native object
 * that can be handed to any runtime.
 *
 * `layoutText` is the one source of sizes: `measureText`, the background box and
 * drawing all use it, so they can't disagree. Layouts are cached per runtime.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkParagraph, SkTextStyle } from '@shopify/react-native-skia';
import type { DrawLayer, TextAlign, TextStyle } from '@/engine/types';
import type { FontMap } from './fonts';
import { keptPaint, setFlat } from './layerCache';
import type { LayerCache } from './layerCache';
import { beginFrame, endFrame, hexColor, release, runtimeCache, takePaint, track } from './shaders/runtime';
import { BM_SRC_OVER, JOIN_ROUND, STYLE_STROKE } from './shaders/skConst';

/** A text style at one instant: animated values resolved to numbers and colours. */
export type ResolvedTextStyle = {
  content: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color: string;
  align: TextAlign;
  letterSpacing: number;
  lineHeight: number;
  strokeColor: string;
  strokeWidth: number;
  background: TextStyle['background'];
  boxWidth: number | null;
};

/** Paragraph enum values, as numbers for the same reason as in skConst.ts. */
const ALIGN: Record<TextAlign, number> = { left: 0, right: 1, center: 2 };
const FALLBACK_FAMILY = 'Inter';
const CACHE_LIMIT = 48;

export type TextLayout = {
  fill: SkParagraph;
  stroke: SkParagraph | null;
  /** The text's own box, without background padding. */
  textWidth: number;
  textHeight: number;
  /** Where the paragraph starts, relative to the left edge of that box. */
  offsetX: number;
  /** Full box: with padding when there is a background. This is the layer's size. */
  width: number;
  height: number;
  /** Used to drop the layouts nobody asked for lately. */
  tick: number;
  /** Dropped: its paragraphs are released. */
  gone: boolean;
};

function numberValue(v: unknown, fallback: number): number {
  'worklet';
  return typeof v === 'number' && v === v ? v : fallback;
}

/** Style of a text layer with the values the engine resolved for this frame. */
export function resolvedTextStyle(text: TextStyle, values: DrawLayer['values']): ResolvedTextStyle {
  'worklet';
  const color = values['text.color'];
  const strokeColor = values['text.strokeColor'];
  return {
    content: text.content,
    fontFamily: text.fontFamily,
    fontSize: numberValue(values['text.fontSize'], text.fontSize.value),
    bold: text.bold,
    italic: text.italic,
    color: typeof color === 'string' ? color : text.color.value,
    align: text.align,
    letterSpacing: numberValue(values['text.letterSpacing'], text.letterSpacing.value),
    lineHeight: text.lineHeight,
    strokeColor: typeof strokeColor === 'string' ? strokeColor : text.strokeColor.value,
    strokeWidth: numberValue(values['text.strokeWidth'], text.strokeWidth.value),
    background: text.background,
    boxWidth: text.boxWidth,
  };
}

function makeParagraph(style: ResolvedTextStyle, fonts: FontMap, outline: boolean): SkParagraph {
  'worklet';
  const size = Math.max(1, style.fontSize);
  const families = style.fontFamily === FALLBACK_FAMILY ? [FALLBACK_FAMILY] : [style.fontFamily, FALLBACK_FAMILY];
  const fontStyle = { weight: style.bold ? 700 : 400, slant: style.italic ? 1 : 0 };
  const lineHeight = Math.max(0.1, style.lineHeight);
  const textStyle: SkTextStyle = {
    fontFamilies: families,
    fontSize: size,
    fontStyle,
    letterSpacing: style.letterSpacing,
    heightMultiplier: lineHeight,
    halfLeading: true,
    color: hexColor(style.color),
  };
  const builder = Skia.ParagraphBuilder.Make(
    {
      textAlign: ALIGN[style.align],
      disableHinting: true,
      textStyle,
      // Every line gets the same height, also one that mixes in a fallback font.
      strutStyle: {
        strutEnabled: true,
        forceStrutHeight: true,
        fontFamilies: families,
        fontStyle,
        fontSize: size,
        heightMultiplier: lineHeight,
        halfLeading: true,
      },
    },
    fonts.provider,
  );
  if (outline) {
    const paint = takePaint();
    paint.setStyle(STYLE_STROKE);
    // Half of a stroke lies under the fill, so this shows `strokeWidth` px.
    paint.setStrokeWidth(style.strokeWidth * 2);
    paint.setStrokeJoin(JOIN_ROUND);
    paint.setColor(hexColor(style.strokeColor));
    builder.pushStyle(textStyle, paint);
  } else {
    builder.pushStyle(textStyle);
  }
  // An empty paragraph has no height; a space keeps one line.
  builder.addText(style.content === '' ? ' ' : style.content);
  const paragraph = builder.build();
  release(builder);
  return paragraph;
}

function dropOldLayouts(): void {
  'worklet';
  const cache = runtimeCache();
  if (cache.textCount <= CACHE_LIMIT) return;
  const entries = cache.text as Record<string, TextLayout>;
  const keys = Object.keys(entries);
  keys.sort((a, b) => entries[a]!.tick - entries[b]!.tick);
  for (let i = 0; i < keys.length - CACHE_LIMIT / 2; i++) {
    const old = entries[keys[i]!]!;
    // The current frame may still be using it.
    track(old.fill);
    if (old.stroke) track(old.stroke);
    old.gone = true;
    delete entries[keys[i]!];
    cache.textCount--;
  }
}

export function layoutText(style: ResolvedTextStyle, fonts: FontMap): TextLayout {
  'worklet';
  const cache = runtimeCache();
  const entries = cache.text as Record<string, TextLayout>;
  const pad = style.background.enabled ? Math.max(0, style.background.padding) : 0;
  const outlined = style.strokeWidth > 0.01;
  const key = JSON.stringify([
    style.content, style.fontFamily, style.fontSize, style.bold, style.italic, style.color, style.align,
    style.letterSpacing, style.lineHeight, outlined ? style.strokeColor : '', outlined ? style.strokeWidth : 0,
    pad, style.boxWidth, fonts.id ?? '',
  ]);
  const known = entries[key];
  if (known) {
    known.tick = cache.tick;
    return known;
  }

  const fill = makeParagraph(style, fonts, false);
  // Without a wrap width: lay out once to learn the longest line, then exactly that wide, so alignment works.
  let limit = style.boxWidth !== null ? Math.max(1, style.boxWidth) : 0;
  if (style.boxWidth === null) {
    fill.layout(100000);
    limit = Math.ceil(fill.getMaxIntrinsicWidth()) + 1;
  }
  fill.layout(limit);
  let stroke: SkParagraph | null = null;
  if (outlined) {
    stroke = makeParagraph(style, fonts, true);
    stroke.layout(limit);
  }
  // Skia adds the spacing after every letter, the last one included.
  const trailing = Math.max(0, style.letterSpacing);
  const longest = fill.getLongestLine();
  const textWidth = Math.max(1, longest - trailing);
  const free = limit - longest;
  const start = style.align === 'left' ? 0 : style.align === 'right' ? free : free / 2;
  const textHeight = fill.getHeight();
  const made: TextLayout = {
    fill,
    stroke,
    textWidth,
    textHeight,
    offsetX: -start,
    width: textWidth + pad * 2,
    height: textHeight + pad * 2,
    tick: cache.tick,
    gone: false,
  };
  entries[key] = made;
  cache.textCount++;
  dropOldLayouts();
  return made;
}

/** A layer's text as it is now, or null when it is too small to see. Nothing is even looked up while its values stay the same. */
export function layerText(
  text: TextStyle,
  values: DrawLayer['values'],
  fonts: FontMap,
  cache: LayerCache,
): { style: ResolvedTextStyle; layout: TextLayout } | null {
  'worklet';
  const last = cache.text;
  if (last && last.values === values && last.fonts === fonts && !last.layout.gone) {
    last.layout.tick = runtimeCache().tick;
    return last;
  }
  const style = resolvedTextStyle(text, values);
  if (!(style.fontSize > 0.1)) return null;
  const layout = layoutText(style, fonts);
  cache.text = { values, fonts, style, layout };
  return cache.text;
}

/** Size of the text's box in layer px, as drawn. Works on the JS thread and in worklets. */
export function measureText(style: ResolvedTextStyle, fonts: FontMap): { width: number; height: number } {
  'worklet';
  beginFrame();
  try {
    const layout = layoutText(style, fonts);
    return { width: layout.width, height: layout.height };
  } finally {
    endFrame();
  }
}

/** How far ink may stick out of the text box: strokes, accents, swashes, slant. */
export function textBleed(style: ResolvedTextStyle): number {
  'worklet';
  return Math.max(0, style.strokeWidth) * 1.5 + style.fontSize * 0.6;
}

/** Draws the text centred on (0, 0). */
export function drawText(canvas: SkCanvas, style: ResolvedTextStyle, layout: TextLayout, cache: LayerCache): void {
  'worklet';
  if (style.background.enabled) {
    cache.fill = cache.fill ?? keptPaint();
    const paint = setFlat(cache.fill, style.background.color, 1, BM_SRC_OVER);
    const r = Math.max(0, Math.min(style.background.radius, layout.width / 2, layout.height / 2));
    const rect = { x: -layout.width / 2, y: -layout.height / 2, width: layout.width, height: layout.height };
    canvas.drawRRect({ rect, rx: r, ry: r }, paint);
  }
  const x = -layout.textWidth / 2 + layout.offsetX;
  const y = -layout.textHeight / 2;
  if (layout.stroke) layout.stroke.paint(canvas, x, y);
  layout.fill.paint(canvas, x, y);
}
