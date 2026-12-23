// skConst.ts and blend.ts hold Skia's enum values as numbers. Check them against the library.
import * as C from '@/canvas/shaders/skConst';
import { skBlendMode } from '@/canvas/blend';
import { BlendMode } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Paint/BlendMode';
import { PaintStyle, StrokeCap, StrokeJoin } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Paint/Paint';
import { TileMode } from '../../node_modules/@shopify/react-native-skia/src/skia/types/ImageFilter/ImageFilter';
import { ClipOp } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Canvas';
import { FilterMode, MipmapMode } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Image/Image';
import { BlurStyle } from '../../node_modules/@shopify/react-native-skia/src/skia/types/MaskFilter';
import { AlphaType } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Image/ImageFactory';
import { TextAlign } from '../../node_modules/@shopify/react-native-skia/src/skia/types/Paragraph/ParagraphStyle';

const NAMES = {
  normal: 'SrcOver', add: 'Plus', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', difference: 'Difference',
  darken: 'Darken', lighten: 'Lighten', colorDodge: 'ColorDodge', colorBurn: 'ColorBurn', hardLight: 'HardLight',
  softLight: 'SoftLight', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity',
};

export function checkEnums() {
  const same = (name, a, b) => {
    if (a !== b || a === undefined) throw new Error(`${name}: ${a} should be ${b}`);
  };
  for (const mode of Object.keys(NAMES)) same(mode, skBlendMode(mode), BlendMode[NAMES[mode]]);
  same('BM_SRC_OVER', C.BM_SRC_OVER, BlendMode.SrcOver);
  same('BM_DST_IN', C.BM_DST_IN, BlendMode.DstIn);
  same('BM_DST_OUT', C.BM_DST_OUT, BlendMode.DstOut);
  same('BM_PLUS', C.BM_PLUS, BlendMode.Plus);
  same('TILE_CLAMP', C.TILE_CLAMP, TileMode.Clamp);
  same('TILE_DECAL', C.TILE_DECAL, TileMode.Decal);
  same('CLIP_DIFFERENCE', C.CLIP_DIFFERENCE, ClipOp.Difference);
  same('CLIP_INTERSECT', C.CLIP_INTERSECT, ClipOp.Intersect);
  same('FILTER_LINEAR', C.FILTER_LINEAR, FilterMode.Linear);
  same('MIPMAP_NONE', C.MIPMAP_NONE, MipmapMode.None);
  same('MIPMAP_LINEAR', C.MIPMAP_LINEAR, MipmapMode.Linear);
  same('STYLE_STROKE', C.STYLE_STROKE, PaintStyle.Stroke);
  same('CAP_BUTT', C.CAP_BUTT, StrokeCap.Butt);
  same('CAP_ROUND', C.CAP_ROUND, StrokeCap.Round);
  same('CAP_SQUARE', C.CAP_SQUARE, StrokeCap.Square);
  same('JOIN_MITER', C.JOIN_MITER, StrokeJoin.Miter);
  same('JOIN_ROUND', C.JOIN_ROUND, StrokeJoin.Round);
  same('JOIN_BEVEL', C.JOIN_BEVEL, StrokeJoin.Bevel);
  same('BLUR_NORMAL', C.BLUR_NORMAL, BlurStyle.Normal);
  same('ALPHA_OPAQUE', C.ALPHA_OPAQUE, AlphaType.Opaque);
  same('align left', 0, TextAlign.Left);
  same('align right', 1, TextAlign.Right);
  same('align center', 2, TextAlign.Center);
}
