/**
 * One-tap clip animations: 'in' (entrance), 'out' (exit) and 'combo' (loop).
 *
 * They are computed as small changes on top of the layer's own transform, so
 * they never touch its keyframes and can be swapped or removed at any time.
 *
 * All worklets; helpers come before callers.
 */
import { applyEasing, cubicBezier } from './bezierMath';
import type { ClipAnimationSlot, ClipAnimations } from './types';

export type ClipDelta = {
  /** Added to the position. Fractions of the frame unless a frame size was passed. */
  x: number;
  y: number;
  /** Multiply the scale. */
  scaleX: number;
  scaleY: number;
  /** Added to the rotation, degrees. */
  rotation: number;
  /** Multiplies the opacity, 0..1. */
  opacity: number;
  /** Extra blur radius, px. */
  blur: number;
  /** How much of the layer is revealed, left to right: 0 hidden, 1 fully shown. */
  wipe: number;
};

export type AnimationPreset = {
  id: string;
  label: string;
  slot: ClipAnimationSlot;
  /** MaterialCommunityIcons name. */
  icon: string;
  /** Good starting length, seconds. For a combo, one loop. */
  defaultDuration: number;
};

export const ANIMATION_PRESETS: AnimationPreset[] = [
  { id: 'fadeIn', label: 'Fade', slot: 'in', icon: 'opacity', defaultDuration: 0.4 },
  { id: 'slideRightIn', label: 'Slide right', slot: 'in', icon: 'chevron-double-right', defaultDuration: 0.5 },
  { id: 'slideLeftIn', label: 'Slide left', slot: 'in', icon: 'chevron-double-left', defaultDuration: 0.5 },
  { id: 'slideDownIn', label: 'Slide down', slot: 'in', icon: 'chevron-double-down', defaultDuration: 0.5 },
  { id: 'slideUpIn', label: 'Slide up', slot: 'in', icon: 'chevron-double-up', defaultDuration: 0.5 },
  { id: 'zoomInIn', label: 'Zoom in', slot: 'in', icon: 'magnify-plus-outline', defaultDuration: 0.5 },
  { id: 'zoomOutIn', label: 'Zoom out', slot: 'in', icon: 'magnify-minus-outline', defaultDuration: 0.5 },
  { id: 'spinIn', label: 'Spin', slot: 'in', icon: 'rotate-right', defaultDuration: 0.5 },
  { id: 'dropIn', label: 'Drop', slot: 'in', icon: 'tray-arrow-down', defaultDuration: 0.9 },
  { id: 'bounceIn', label: 'Bounce', slot: 'in', icon: 'basketball', defaultDuration: 0.9 },
  { id: 'popIn', label: 'Pop', slot: 'in', icon: 'circle-expand', defaultDuration: 0.4 },
  { id: 'flipIn', label: 'Flip', slot: 'in', icon: 'flip-horizontal', defaultDuration: 0.5 },
  { id: 'blurIn', label: 'Blur', slot: 'in', icon: 'blur', defaultDuration: 0.5 },
  { id: 'wipeIn', label: 'Wipe', slot: 'in', icon: 'transition-masked', defaultDuration: 0.5 },
  { id: 'swingIn', label: 'Swing', slot: 'in', icon: 'bell-ring-outline', defaultDuration: 1.0 },
  { id: 'shakeIn', label: 'Shake', slot: 'in', icon: 'vibrate', defaultDuration: 0.6 },
  { id: 'riseIn', label: 'Rise', slot: 'in', icon: 'arrow-up-bold', defaultDuration: 0.5 },
  { id: 'stretchIn', label: 'Stretch', slot: 'in', icon: 'arrow-expand-horizontal', defaultDuration: 0.5 },
  { id: 'rollIn', label: 'Roll', slot: 'in', icon: 'rotate-3d-variant', defaultDuration: 0.5 },
  { id: 'flickerIn', label: 'Flicker', slot: 'in', icon: 'flash-outline', defaultDuration: 0.6 },
  { id: 'fadeOut', label: 'Fade', slot: 'out', icon: 'opacity', defaultDuration: 0.4 },
  { id: 'slideRightOut', label: 'Slide right', slot: 'out', icon: 'chevron-double-right', defaultDuration: 0.5 },
  { id: 'slideLeftOut', label: 'Slide left', slot: 'out', icon: 'chevron-double-left', defaultDuration: 0.5 },
  { id: 'slideDownOut', label: 'Slide down', slot: 'out', icon: 'chevron-double-down', defaultDuration: 0.5 },
  { id: 'slideUpOut', label: 'Slide up', slot: 'out', icon: 'chevron-double-up', defaultDuration: 0.5 },
  { id: 'zoomInOut', label: 'Zoom in', slot: 'out', icon: 'magnify-plus-outline', defaultDuration: 0.5 },
  { id: 'zoomOutOut', label: 'Zoom out', slot: 'out', icon: 'magnify-minus-outline', defaultDuration: 0.5 },
  { id: 'spinOut', label: 'Spin', slot: 'out', icon: 'rotate-left', defaultDuration: 0.5 },
  { id: 'dropOut', label: 'Drop', slot: 'out', icon: 'tray-arrow-down', defaultDuration: 0.5 },
  { id: 'bounceOut', label: 'Bounce', slot: 'out', icon: 'basketball', defaultDuration: 0.8 },
  { id: 'popOut', label: 'Pop', slot: 'out', icon: 'circle-expand', defaultDuration: 0.4 },
  { id: 'flipOut', label: 'Flip', slot: 'out', icon: 'flip-horizontal', defaultDuration: 0.5 },
  { id: 'blurOut', label: 'Blur', slot: 'out', icon: 'blur', defaultDuration: 0.5 },
  { id: 'wipeOut', label: 'Wipe', slot: 'out', icon: 'transition-masked', defaultDuration: 0.5 },
  { id: 'swingOut', label: 'Swing', slot: 'out', icon: 'bell-ring-outline', defaultDuration: 0.8 },
  { id: 'shakeOut', label: 'Shake', slot: 'out', icon: 'vibrate', defaultDuration: 0.6 },
  { id: 'sinkOut', label: 'Sink', slot: 'out', icon: 'arrow-down-bold', defaultDuration: 0.5 },
  { id: 'stretchOut', label: 'Stretch', slot: 'out', icon: 'arrow-expand-horizontal', defaultDuration: 0.5 },
  { id: 'rollOut', label: 'Roll', slot: 'out', icon: 'rotate-3d-variant', defaultDuration: 0.5 },
  { id: 'flickerOut', label: 'Flicker', slot: 'out', icon: 'flash-outline', defaultDuration: 0.5 },
  { id: 'pulseLoop', label: 'Pulse', slot: 'combo', icon: 'pulse', defaultDuration: 1 },
  { id: 'floatLoop', label: 'Float', slot: 'combo', icon: 'balloon', defaultDuration: 2 },
  { id: 'wobbleLoop', label: 'Wobble', slot: 'combo', icon: 'sine-wave', defaultDuration: 1 },
  { id: 'rockLoop', label: 'Rock', slot: 'combo', icon: 'seesaw', defaultDuration: 1.2 },
  { id: 'heartbeatLoop', label: 'Heartbeat', slot: 'combo', icon: 'heart-pulse', defaultDuration: 1 },
  { id: 'shakeLoop', label: 'Shake', slot: 'combo', icon: 'vibrate', defaultDuration: 1 },
  { id: 'turnLoop', label: 'Turn', slot: 'combo', icon: 'rotate-right', defaultDuration: 3 },
  { id: 'flickerLoop', label: 'Flicker', slot: 'combo', icon: 'flash-outline', defaultDuration: 1 },
  { id: 'swayLoop', label: 'Sway', slot: 'combo', icon: 'weather-windy', defaultDuration: 2 },
  { id: 'breatheLoop', label: 'Breathe', slot: 'combo', icon: 'arrow-expand', defaultDuration: 3 },
  { id: 'hopLoop', label: 'Hop', slot: 'combo', icon: 'basketball', defaultDuration: 0.6 },
  { id: 'coinLoop', label: 'Coin flip', slot: 'combo', icon: 'flip-horizontal', defaultDuration: 1.5 },
  { id: 'jellyLoop', label: 'Jelly', slot: 'combo', icon: 'waves', defaultDuration: 0.8 },
  { id: 'orbitLoop', label: 'Orbit', slot: 'combo', icon: 'earth', defaultDuration: 2.5 },
];

/** Preset id → the move it plays. An exit leaves the way the opposite entrance came in. */
const MOVES: Record<string, string> = {
  fadeIn: 'fade', slideRightIn: 'fromLeft', slideLeftIn: 'fromRight', slideDownIn: 'fromTop',
  slideUpIn: 'fromBottom', zoomInIn: 'grow', zoomOutIn: 'shrink', spinIn: 'spin', dropIn: 'drop',
  bounceIn: 'bounce', popIn: 'pop', flipIn: 'flip', blurIn: 'blur', wipeIn: 'wipe', swingIn: 'swing',
  shakeIn: 'shake', riseIn: 'rise', stretchIn: 'stretch', rollIn: 'roll', flickerIn: 'flicker',
  fadeOut: 'fade', slideRightOut: 'fromRight', slideLeftOut: 'fromLeft', slideDownOut: 'fromBottom',
  slideUpOut: 'fromTop', zoomInOut: 'shrink', zoomOutOut: 'grow', spinOut: 'spin', dropOut: 'drop',
  bounceOut: 'bounce', popOut: 'pop', flipOut: 'flip', blurOut: 'blur', wipeOut: 'wipe', swingOut: 'swing',
  shakeOut: 'shake', sinkOut: 'rise', stretchOut: 'stretch', rollOut: 'roll', flickerOut: 'flicker',
  pulseLoop: 'pulse', floatLoop: 'float', wobbleLoop: 'wobble', rockLoop: 'rock',
  heartbeatLoop: 'heartbeat', shakeLoop: 'shake', turnLoop: 'turn', flickerLoop: 'flicker',
  swayLoop: 'sway', breatheLoop: 'breathe', hopLoop: 'hop', coinLoop: 'coin', jellyLoop: 'jelly',
  orbitLoop: 'orbit',
};

const TAU = Math.PI * 2;

export function neutralDelta(): ClipDelta {
  'worklet';
  return { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, blur: 0, wipe: 1 };
}

function outCubic(t: number): number {
  'worklet';
  const u = 1 - t;
  return 1 - u * u * u;
}

/** Fades in during the first part (0..1) of the move, then stays solid. */
function quickFade(v: number, part: number): number {
  'worklet';
  return v >= part ? 1 : v / part;
}

/**
 * The state of an entrance when `v` (0..1) of it has played: hidden at 0,
 * untouched at 1. Exits play the same moves backwards; only 'drop' has a shape
 * of its own there, because a bounce in reverse looks wrong.
 */
function applyEntrance(
  d: ClipDelta,
  move: string,
  v: number,
  exiting: boolean,
  w: number,
  h: number,
  blurUnit: number,
): void {
  'worklet';
  if (v >= 1) return;
  const e = outCubic(v);
  const rest = 1 - e;
  const short = w < h ? w : h;
  switch (move) {
    case 'fade':
      d.opacity *= v;
      return;
    case 'fromLeft':
      d.x -= rest * w;
      return;
    case 'fromRight':
      d.x += rest * w;
      return;
    case 'fromTop':
      d.y -= rest * h;
      return;
    case 'fromBottom':
      d.y += rest * h;
      return;
    case 'grow':
      d.scaleX *= 1 - 0.65 * rest;
      d.scaleY *= 1 - 0.65 * rest;
      d.opacity *= quickFade(v, 0.6);
      return;
    case 'shrink':
      d.scaleX *= 1 + 0.9 * rest;
      d.scaleY *= 1 + 0.9 * rest;
      d.opacity *= quickFade(v, 0.6);
      return;
    case 'spin':
      d.rotation -= 200 * rest;
      d.scaleX *= 1 - 0.75 * rest;
      d.scaleY *= 1 - 0.75 * rest;
      d.opacity *= quickFade(v, 0.4);
      return;
    case 'drop': {
      if (exiting) {
        const fall = (1 - v) * (1 - v);
        d.y += fall * h;
        d.rotation += 12 * fall;
        return;
      }
      d.y -= (1 - applyEasing({ type: 'bounce', mode: 'out', bounces: 3, decay: 0.2 }, v)) * h;
      return;
    }
    case 'bounce': {
      const s = applyEasing({ type: 'elastic', mode: 'out', amplitude: 1, period: 0.38 }, v);
      d.scaleX *= Math.max(0, s);
      d.scaleY *= Math.max(0, s);
      d.opacity *= quickFade(v, 0.15);
      return;
    }
    case 'pop': {
      const s = cubicBezier([0.34, 1.7, 0.6, 1], v);
      d.scaleX *= Math.max(0, s);
      d.scaleY *= Math.max(0, s);
      d.opacity *= quickFade(v, 0.25);
      return;
    }
    case 'flip': {
      // Edge-on to flat: the width follows the cosine of the turn.
      const turn = cubicBezier([0.3, 1.3, 0.6, 1], v);
      d.scaleX *= Math.max(0, Math.sin((Math.min(turn, 2) * Math.PI) / 2));
      d.scaleY *= 1 - 0.12 * rest;
      return;
    }
    case 'blur':
      d.blur += 60 * rest * blurUnit;
      d.scaleX *= 1 + 0.12 * rest;
      d.scaleY *= 1 + 0.12 * rest;
      d.opacity *= quickFade(v, 0.7);
      return;
    case 'wipe':
      d.wipe *= v * v * (3 - 2 * v);
      return;
    case 'swing': {
      const angle = -50 * (1 - v) * (1 - v) * Math.cos(v * 2.5 * Math.PI);
      d.rotation += angle;
      d.x += 0.12 * short * Math.sin((-angle * Math.PI) / 180);
      d.opacity *= quickFade(v, 0.25);
      return;
    }
    case 'shake': {
      const strength = (1 - v) * (1 - v) * 0.09 * short;
      d.x += strength * Math.cos(v * 7 * Math.PI);
      d.rotation += 5 * (1 - v) * (1 - v) * Math.sin(v * 9 * Math.PI);
      d.opacity *= quickFade(v, 0.2);
      return;
    }
    case 'rise':
      d.y += 0.1 * h * rest;
      d.opacity *= quickFade(v, 0.8);
      return;
    case 'stretch':
      d.scaleX *= 1 + 1.6 * rest;
      d.scaleY *= 1 - 0.85 * rest;
      d.blur += 14 * rest * blurUnit;
      d.opacity *= quickFade(v, 0.3);
      return;
    case 'roll':
      d.x -= rest * w;
      d.rotation -= 270 * rest;
      return;
    case 'flicker': {
      const flash = Math.sin(v * 11 * Math.PI) * 0.5 + 0.5;
      d.opacity *= Math.min(1, v * v + (1 - v * v) * flash * quickFade(v, 0.3));
      return;
    }
    default:
      return;
  }
}

/** A short bump of height 1 centred on `at`. */
function beat(phase: number, at: number, width: number): number {
  'worklet';
  const u = (phase - at) / width;
  return u > -1 && u < 1 ? (Math.cos(u * Math.PI) + 1) / 2 : 0;
}

/** Loops. Each starts and ends its cycle untouched, so it can begin at any moment. */
function applyLoop(d: ClipDelta, move: string, phase: number, w: number, h: number): void {
  'worklet';
  const wave = Math.sin(phase * TAU);
  const short = w < h ? w : h;
  switch (move) {
    case 'pulse': {
      const s = 1 + 0.05 * (1 - Math.cos(phase * TAU));
      d.scaleX *= s;
      d.scaleY *= s;
      return;
    }
    case 'float':
      d.y -= 0.025 * short * wave;
      return;
    case 'wobble':
      d.rotation += 4 * wave;
      d.scaleX *= 1 + 0.05 * Math.sin(phase * TAU * 2);
      d.scaleY *= 1 - 0.05 * Math.sin(phase * TAU * 2);
      return;
    case 'rock':
      d.rotation += 9 * wave;
      return;
    case 'heartbeat': {
      const s = 1 + 0.16 * beat(phase, 0.16, 0.14) + 0.1 * beat(phase, 0.42, 0.14);
      d.scaleX *= s;
      d.scaleY *= s;
      return;
    }
    case 'shake':
      d.x += 0.008 * short * (Math.sin(phase * TAU * 7) + 0.6 * Math.sin(phase * TAU * 11));
      d.y += 0.008 * short * (Math.sin(phase * TAU * 9) - 0.6 * Math.sin(phase * TAU * 5));
      d.rotation += 0.8 * Math.sin(phase * TAU * 8);
      return;
    case 'turn':
      d.rotation += 360 * phase;
      return;
    case 'flicker':
      d.opacity *= 1 - 0.55 * beat(phase, 0.2, 0.06) - 0.75 * beat(phase, 0.34, 0.05) - 0.4 * beat(phase, 0.7, 0.08);
      return;
    case 'sway':
      d.x += 0.03 * short * wave;
      d.rotation += 3 * wave;
      return;
    case 'breathe': {
      const s = 1 + 0.1 * (1 - Math.cos(phase * TAU));
      d.scaleX *= s;
      d.scaleY *= s;
      return;
    }
    case 'hop': {
      const up = Math.abs(Math.sin(phase * Math.PI));
      const squash = 0.08 * (beat(phase, 0.06, 0.06) + beat(phase, 0.94, 0.06));
      d.y -= 0.07 * short * up;
      d.scaleX *= 1 + squash;
      d.scaleY *= 1 - squash;
      return;
    }
    case 'coin':
      d.scaleX *= Math.cos(phase * TAU);
      return;
    case 'jelly':
      d.scaleX *= 1 + 0.09 * wave;
      d.scaleY *= 1 - 0.09 * wave;
      return;
    case 'orbit':
      d.x += 0.03 * short * wave;
      d.y += 0.03 * short * (1 - Math.cos(phase * TAU));
      return;
    default:
      return;
  }
}

/**
 * Everything the layer's clip animations change at `localTime`.
 *
 * Without `frame`, x and y are fractions of the composition's width and height
 * and blur is for a 1080 px frame; with it, all are composition px. The skip
 * flags are for transitions, which replace the animation on their side of the
 * clip (otherwise the clip would be invisible during the overlap).
 */
export function clipAnimationDelta(
  layer: { duration: number; animations: ClipAnimations },
  localTime: number,
  frame?: { width: number; height: number },
  skipIn?: boolean,
  skipOut?: boolean,
): ClipDelta {
  'worklet';
  const d = neutralDelta();
  const start = skipIn ? null : layer.animations.in;
  const end = skipOut ? null : layer.animations.out;
  const loop = layer.animations.combo;
  const total = layer.duration;
  const w = frame ? frame.width : 1;
  const h = frame ? frame.height : 1;
  const blurUnit = frame ? Math.min(w, h) / 1080 : 1;

  let inLength = start ? Math.max(0, Math.min(start.duration, total)) : 0;
  let outLength = end ? Math.max(0, Math.min(end.duration, total)) : 0;
  if (inLength + outLength > total && inLength + outLength > 0) {
    const fit = total / (inLength + outLength);
    inLength *= fit;
    outLength *= fit;
  }

  if (loop && loop.duration > 0 && localTime > inLength) {
    const cycles = (localTime - inLength) / loop.duration;
    applyLoop(d, MOVES[loop.preset] ?? '', cycles - Math.floor(cycles), w, h);
  }
  if (start && inLength > 0 && localTime < inLength) {
    applyEntrance(d, MOVES[start.preset] ?? '', Math.max(0, localTime / inLength), false, w, h, blurUnit);
  }
  if (end && outLength > 0 && localTime > total - outLength) {
    applyEntrance(d, MOVES[end.preset] ?? '', Math.max(0, (total - localTime) / outLength), true, w, h, blurUnit);
  }
  return d;
}
