/**
 * Clip-to-clip transitions as plain numbers, one set per side.
 *
 * How two clips are put together decides whether a transition looks right:
 * - 'cross': both are drawn into one layer, the outgoing at 1 - a and the
 *   incoming ADDED at a. The sum is always full strength. Fading the two over
 *   the background instead would let it shine through halfway (75% coverage).
 * - 'inOnTop' / 'outOnTop': one covers the other, only the top one may fade.
 *
 * Transitions that need both pictures at once are in transitionShaders.ts.
 */
import type { TransitionType } from '@/engine/types';
import { aboutPoint, translate3 } from './space';
import type { Box, Mat3 } from './space';

/** Transitions for which a shader needs both pictures at once: transitionShaders.ts. */
const MIXED: Partial<Record<TransitionType, true>> = {
  lumaFade: true, ink: true,
  whipLeft: true, whipRight: true, whipUp: true, whipDown: true, pushBounce: true, stackSlide: true, splitDoors: true,
  slices: true, jellySlide: true, frameRoll: true,
  pullIn: true, pullOut: true, zoomThrough: true, punchZoom: true,
  whirlRight: true, whirlLeft: true, cubeTurn: true, cardFlip: true, fold: true,
  smear: true, radialBlur: true, lensBlur: true,
  flash: true, lightLeak: true, filmBurn: true, burnAway: true, lightSweep: true,
  glitchCut: true, rgbSplit: true, pixelate: true, shakeCut: true, tvStatic: true,
  iris: true, diamond: true, heart: true, star: true, clock: true, blinds: true, stripes: true, checker: true, honeycomb: true,
  ripple: true, twirl: true, liquid: true, drip: true, pageTurn: true, stretch: true, glassBars: true, shatter: true,
};
/** Moves of the whole frame. Clips that fill only a part of it do them within that part, and that takes a shader too. */
const FRAMED: Partial<Record<TransitionType, true>> = {
  slideLeft: true, slideRight: true, slideUp: true, slideDown: true, wipeLeft: true, wipeRight: true, wipeUp: true, wipeDown: true,
  zoomIn: true, zoomOut: true, spin: true,
};

/** Can this transition only be drawn with both pictures at once? `full`: the clips fill the frame. */
export function needsBoth(type: TransitionType, full: boolean): boolean {
  'worklet';
  return MIXED[type] === true || (!full && FRAMED[type] === true);
}

export type PairMode = 'cross' | 'inOnTop' | 'outOnTop';

export type TransitionSide = {
  alpha: number;
  /** Applied in composition px, on top of the layer's own matrix. */
  move: Mat3 | null;
  /** Visible part of the frame, composition px. */
  clip: Box | null;
  /** Extra blur radius, composition px. */
  blur: number;
  /** Colour and amount to mix in. */
  tint: [number, number, number, number] | null;
};

export function pairMode(type: TransitionType): PairMode {
  'worklet';
  if (type === 'dissolve' || type === 'blur') return 'cross';
  if (type === 'zoomIn' || type === 'zoomOut' || type === 'spin') return 'outOnTop';
  return 'inOnTop';
}

function clamp01(t: number): number {
  'worklet';
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smooth(from: number, to: number, t: number): number {
  'worklet';
  const u = clamp01((t - from) / (to - from));
  return u * u * (3 - 2 * u);
}

/** Slow, fast, slow. */
function inOut(t: number): number {
  'worklet';
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2;
}

/** Smallest scale at which a turned frame still covers itself. */
function coverScale(degrees: number, width: number, height: number): number {
  'worklet';
  const a = (degrees * Math.PI) / 180;
  return Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)) * Math.max(width / height, height / width);
}

export function transitionSide(
  type: TransitionType,
  role: 'out' | 'in',
  progress: number,
  width: number,
  height: number,
): TransitionSide {
  'worklet';
  const p = clamp01(progress);
  const out = role === 'out';
  const side: TransitionSide = { alpha: 1, move: null, clip: null, blur: 0, tint: null };
  switch (type) {
    case 'dissolve':
      side.alpha = out ? 1 - p : p;
      break;
    case 'blur': {
      const a = smooth(0.25, 0.75, p);
      side.alpha = out ? 1 - a : a;
      side.blur = Math.min(width, height) * 0.09 * (out ? smooth(0, 0.6, p) : 1 - smooth(0.4, 1, p));
      break;
    }
    case 'fadeBlack':
    case 'fadeWhite': {
      const c = type === 'fadeBlack' ? 0 : 1;
      const amount = out ? smooth(0, 0.5, p) : 1 - smooth(0.5, 1, p);
      side.tint = [c, c, c, amount];
      // The flat colour hides the cut in the middle.
      side.alpha = out === p < 0.5 ? 1 : 0;
      break;
    }
    case 'slideLeft':
    case 'slideRight':
    case 'slideUp':
    case 'slideDown': {
      const horizontal = type === 'slideLeft' || type === 'slideRight';
      const sign = type === 'slideLeft' || type === 'slideUp' ? -1 : 1;
      const travel = out ? inOut(p) : inOut(p) - 1;
      const d = sign * travel * (horizontal ? width : height);
      side.move = translate3(horizontal ? d : 0, horizontal ? 0 : d);
      break;
    }
    case 'wipeLeft':
    case 'wipeRight': {
      const e = inOut(p);
      const x = type === 'wipeLeft' ? width * (1 - e) : width * e;
      const rightPart = out === (type === 'wipeRight');
      side.clip = rightPart ? [x, 0, width, height] : [0, 0, x, height];
      break;
    }
    case 'wipeUp':
    case 'wipeDown': {
      const e = inOut(p);
      const y = type === 'wipeUp' ? height * (1 - e) : height * e;
      const lowerPart = out === (type === 'wipeDown');
      side.clip = lowerPart ? [0, y, width, height] : [0, 0, width, y];
      break;
    }
    case 'zoomIn':
      if (out) {
        side.alpha = 1 - smooth(0.4, 0.9, p);
        side.move = aboutPoint(width / 2, height / 2, 1 + 1.4 * p * p, 0);
      } else {
        // Reaches full size before the clip above starts to let it through.
        side.move = aboutPoint(width / 2, height / 2, 0.8 + 0.2 * smooth(0, 0.42, p), 0);
      }
      break;
    case 'zoomOut':
      if (out) {
        side.alpha = 1 - smooth(0.35, 0.85, p);
        side.move = aboutPoint(width / 2, height / 2, 1 - 0.55 * inOut(p), 0);
      } else {
        side.move = aboutPoint(width / 2, height / 2, 1 + 0.6 * (1 - p) * (1 - p), 0);
      }
      break;
    case 'spin': {
      const e = inOut(p);
      const angle = out ? 90 * e : 90 * (e - 1);
      side.alpha = out ? 1 - smooth(0.4, 0.6, p) : 1;
      side.move = aboutPoint(width / 2, height / 2, coverScale(angle, width, height), angle);
      break;
    }
    default:
      // A clip without its partner: there is nothing to mix it with, so it stays until the cut, or comes in there.
      if (MIXED[type]) side.alpha = out === p < 0.5 ? 1 : 0;
  }
  return side;
}
