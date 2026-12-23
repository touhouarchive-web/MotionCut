/**
 * The few Skia enum values the compositor uses, as plain numbers.
 *
 * react-native-skia's enums are runtime objects: importing them would pull the
 * library into unit tests and copy whole enum tables into every worklet. The
 * render harness (dev/render) checks these against the real enums.
 */
import type {
  BlendMode,
  BlurStyle,
  ClipOp,
  FillType,
  FilterMode,
  MipmapMode,
  PaintStyle,
  StrokeCap,
  StrokeJoin,
  TileMode,
} from '@shopify/react-native-skia';

export const BM_SRC = 1 as BlendMode;
export const BM_SRC_OVER = 3 as BlendMode;
export const BM_DST_IN = 6 as BlendMode;
export const BM_DST_OUT = 8 as BlendMode;
export const BM_SRC_ATOP = 9 as BlendMode;
export const BM_PLUS = 12 as BlendMode;

export const TILE_CLAMP = 0 as TileMode;
export const TILE_DECAL = 3 as TileMode;

export const CLIP_DIFFERENCE = 0 as ClipOp;
export const CLIP_INTERSECT = 1 as ClipOp;

export const FILTER_LINEAR = 1 as FilterMode;
export const MIPMAP_NONE = 0 as MipmapMode;
export const MIPMAP_LINEAR = 2 as MipmapMode;

export const STYLE_FILL = 0 as PaintStyle;
export const STYLE_STROKE = 1 as PaintStyle;

export const CAP_BUTT = 0 as StrokeCap;
export const CAP_ROUND = 1 as StrokeCap;
export const CAP_SQUARE = 2 as StrokeCap;
export const JOIN_MITER = 0 as StrokeJoin;
export const JOIN_ROUND = 1 as StrokeJoin;
export const JOIN_BEVEL = 2 as StrokeJoin;

export const BLUR_NORMAL = 0 as BlurStyle;

export const FILL_EVEN_ODD = 1 as FillType;

/** SkAlphaType::kOpaque */
export const ALPHA_OPAQUE = 1;
