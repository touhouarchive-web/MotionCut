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
  /** How much of the layer is revealed: 0 hidden, 1 fully shown. */
  wipe: number;
  /** Where the reveal begins: 0 left, 1 right, 2 top, 3 bottom, 4 the middle, sideways, 5 the middle, up and down. */
  wipeFrom: number;
  /** Turn in space, degrees: about the level axis and about the upright one. */
  turnX: number;
  turnY: number;
  /** Slant, degrees. */
  skewX: number;
  /** The point that scaling and turning leave where it is: -1 = left or top edge, 1 = right or bottom edge. Both 0: the layer's anchor. */
  pivotX: number;
  pivotY: number;
  /** Motion blur, px, and its direction, degrees. */
  smear: number;
  smearAngle: number;
  /** Colours apart, px. */
  split: number;
  /** Torn rows, 0..100. */
  glitch: number;
  /** Light around the layer, 0..100. */
  glow: number;
  /** Height of the waves that run through the layer, px. */
  wave: number;
  /** Size of mosaic squares, px. */
  pixels: number;
};

/** Tabs of the pickers. Every kind of animation uses the same ones, and leaves out those it has nothing for. */
export type AnimationGroup = 'basic' | 'move' | 'zoom' | 'bounce' | 'turn' | 'glitch';

export const ANIMATION_GROUPS: { id: AnimationGroup; label: string }[] = [
  { id: 'basic', label: 'Basic' },
  { id: 'move', label: 'Slide' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'turn', label: 'Spin' },
  { id: 'glitch', label: 'Glitch' },
];

export type AnimationPreset = {
  id: string;
  label: string;
  slot: ClipAnimationSlot;
  group: AnimationGroup;
  /** MaterialCommunityIcons name. */
  icon: string;
  /** Good starting length, seconds. For a combo, one loop. */
  defaultDuration: number;
};

export const ANIMATION_PRESETS: AnimationPreset[] = [
  { id: 'fadeIn', label: 'Fade', slot: 'in', group: 'basic', icon: 'opacity', defaultDuration: 0.4 },
  { id: 'slideRightIn', label: 'Slide right', slot: 'in', group: 'move', icon: 'chevron-double-right', defaultDuration: 0.5 },
  { id: 'slideLeftIn', label: 'Slide left', slot: 'in', group: 'move', icon: 'chevron-double-left', defaultDuration: 0.5 },
  { id: 'slideDownIn', label: 'Slide down', slot: 'in', group: 'move', icon: 'chevron-double-down', defaultDuration: 0.5 },
  { id: 'slideUpIn', label: 'Slide up', slot: 'in', group: 'move', icon: 'chevron-double-up', defaultDuration: 0.5 },
  { id: 'zoomInIn', label: 'Zoom in', slot: 'in', group: 'zoom', icon: 'magnify-plus-outline', defaultDuration: 0.5 },
  { id: 'zoomOutIn', label: 'Zoom out', slot: 'in', group: 'zoom', icon: 'magnify-minus-outline', defaultDuration: 0.5 },
  { id: 'spinIn', label: 'Spin', slot: 'in', group: 'turn', icon: 'rotate-right', defaultDuration: 0.5 },
  { id: 'dropIn', label: 'Drop', slot: 'in', group: 'bounce', icon: 'tray-arrow-down', defaultDuration: 0.9 },
  { id: 'bounceIn', label: 'Bounce', slot: 'in', group: 'bounce', icon: 'basketball', defaultDuration: 0.9 },
  { id: 'popIn', label: 'Pop', slot: 'in', group: 'zoom', icon: 'circle-expand', defaultDuration: 0.4 },
  { id: 'flipIn', label: 'Flip', slot: 'in', group: 'turn', icon: 'flip-horizontal', defaultDuration: 0.5 },
  { id: 'blurIn', label: 'Blur', slot: 'in', group: 'basic', icon: 'blur', defaultDuration: 0.5 },
  { id: 'wipeIn', label: 'Wipe', slot: 'in', group: 'basic', icon: 'transition-masked', defaultDuration: 0.5 },
  { id: 'swingIn', label: 'Swing', slot: 'in', group: 'bounce', icon: 'bell-ring-outline', defaultDuration: 1.0 },
  { id: 'shakeIn', label: 'Shake', slot: 'in', group: 'bounce', icon: 'vibrate', defaultDuration: 0.6 },
  { id: 'riseIn', label: 'Rise', slot: 'in', group: 'move', icon: 'arrow-up-bold', defaultDuration: 0.5 },
  { id: 'stretchIn', label: 'Stretch', slot: 'in', group: 'zoom', icon: 'arrow-expand-horizontal', defaultDuration: 0.5 },
  { id: 'rollIn', label: 'Roll', slot: 'in', group: 'turn', icon: 'rotate-3d-variant', defaultDuration: 0.5 },
  { id: 'flickerIn', label: 'Flicker', slot: 'in', group: 'glitch', icon: 'flash-outline', defaultDuration: 0.6 },
  { id: 'whipRightIn', label: 'Whip right', slot: 'in', group: 'move', icon: 'weather-windy', defaultDuration: 0.6 },
  { id: 'whipLeftIn', label: 'Whip left', slot: 'in', group: 'move', icon: 'weather-windy', defaultDuration: 0.6 },
  { id: 'smearIn', label: 'Blur slide', slot: 'in', group: 'move', icon: 'blur-linear', defaultDuration: 0.6 },
  { id: 'curtainIn', label: 'Curtain', slot: 'in', group: 'basic', icon: 'curtains', defaultDuration: 0.6 },
  { id: 'revealIn', label: 'Reveal up', slot: 'in', group: 'basic', icon: 'arrow-expand-up', defaultDuration: 0.5 },
  { id: 'typeIn', label: 'Typewriter', slot: 'in', group: 'basic', icon: 'typewriter', defaultDuration: 1.0 },
  { id: 'slamIn', label: 'Slam', slot: 'in', group: 'zoom', icon: 'hammer', defaultDuration: 0.7 },
  { id: 'jellyPopIn', label: 'Jelly pop', slot: 'in', group: 'bounce', icon: 'octagram', defaultDuration: 0.9 },
  { id: 'squashIn', label: 'Squash drop', slot: 'in', group: 'bounce', icon: 'arrow-collapse-down', defaultDuration: 1.0 },
  { id: 'rubberIn', label: 'Rubber', slot: 'in', group: 'bounce', icon: 'arrow-expand-vertical', defaultDuration: 0.9 },
  { id: 'tvIn', label: 'TV on', slot: 'in', group: 'zoom', icon: 'television', defaultDuration: 0.5 },
  { id: 'unfoldIn', label: 'Unfold', slot: 'in', group: 'turn', icon: 'map-outline', defaultDuration: 0.9 },
  { id: 'doorIn', label: 'Door', slot: 'in', group: 'turn', icon: 'door-open', defaultDuration: 0.9 },
  { id: 'tiltIn', label: 'Tilt', slot: 'in', group: 'turn', icon: 'perspective-less', defaultDuration: 0.7 },
  { id: 'tumbleIn', label: 'Tumble', slot: 'in', group: 'turn', icon: 'dice-multiple-outline', defaultDuration: 0.8 },
  { id: 'turntableIn', label: 'Turntable', slot: 'in', group: 'turn', icon: 'rotate-360', defaultDuration: 0.9 },
  { id: 'spiralIn', label: 'Spiral', slot: 'in', group: 'turn', icon: 'weather-hurricane', defaultDuration: 0.9 },
  { id: 'glitchIn', label: 'Glitch', slot: 'in', group: 'glitch', icon: 'television-classic-off', defaultDuration: 0.6 },
  { id: 'rgbIn', label: 'RGB snap', slot: 'in', group: 'glitch', icon: 'palette-outline', defaultDuration: 0.5 },
  { id: 'neonIn', label: 'Neon', slot: 'in', group: 'glitch', icon: 'lightbulb-on-outline', defaultDuration: 0.9 },
  { id: 'pixelIn', label: 'Pixels', slot: 'in', group: 'glitch', icon: 'grid', defaultDuration: 0.6 },
  { id: 'rippleIn', label: 'Wave', slot: 'in', group: 'glitch', icon: 'waves', defaultDuration: 0.8 },
  { id: 'fadeOut', label: 'Fade', slot: 'out', group: 'basic', icon: 'opacity', defaultDuration: 0.4 },
  { id: 'slideRightOut', label: 'Slide right', slot: 'out', group: 'move', icon: 'chevron-double-right', defaultDuration: 0.5 },
  { id: 'slideLeftOut', label: 'Slide left', slot: 'out', group: 'move', icon: 'chevron-double-left', defaultDuration: 0.5 },
  { id: 'slideDownOut', label: 'Slide down', slot: 'out', group: 'move', icon: 'chevron-double-down', defaultDuration: 0.5 },
  { id: 'slideUpOut', label: 'Slide up', slot: 'out', group: 'move', icon: 'chevron-double-up', defaultDuration: 0.5 },
  { id: 'zoomInOut', label: 'Zoom in', slot: 'out', group: 'zoom', icon: 'magnify-plus-outline', defaultDuration: 0.5 },
  { id: 'zoomOutOut', label: 'Zoom out', slot: 'out', group: 'zoom', icon: 'magnify-minus-outline', defaultDuration: 0.5 },
  { id: 'spinOut', label: 'Spin', slot: 'out', group: 'turn', icon: 'rotate-left', defaultDuration: 0.5 },
  { id: 'dropOut', label: 'Drop', slot: 'out', group: 'bounce', icon: 'tray-arrow-down', defaultDuration: 0.5 },
  { id: 'bounceOut', label: 'Bounce', slot: 'out', group: 'bounce', icon: 'basketball', defaultDuration: 0.8 },
  { id: 'popOut', label: 'Pop', slot: 'out', group: 'zoom', icon: 'circle-expand', defaultDuration: 0.4 },
  { id: 'flipOut', label: 'Flip', slot: 'out', group: 'turn', icon: 'flip-horizontal', defaultDuration: 0.5 },
  { id: 'blurOut', label: 'Blur', slot: 'out', group: 'basic', icon: 'blur', defaultDuration: 0.5 },
  { id: 'wipeOut', label: 'Wipe', slot: 'out', group: 'basic', icon: 'transition-masked', defaultDuration: 0.5 },
  { id: 'swingOut', label: 'Swing', slot: 'out', group: 'bounce', icon: 'bell-ring-outline', defaultDuration: 0.8 },
  { id: 'shakeOut', label: 'Shake', slot: 'out', group: 'bounce', icon: 'vibrate', defaultDuration: 0.6 },
  { id: 'sinkOut', label: 'Sink', slot: 'out', group: 'move', icon: 'arrow-down-bold', defaultDuration: 0.5 },
  { id: 'stretchOut', label: 'Stretch', slot: 'out', group: 'zoom', icon: 'arrow-expand-horizontal', defaultDuration: 0.5 },
  { id: 'rollOut', label: 'Roll', slot: 'out', group: 'turn', icon: 'rotate-3d-variant', defaultDuration: 0.5 },
  { id: 'flickerOut', label: 'Flicker', slot: 'out', group: 'glitch', icon: 'flash-outline', defaultDuration: 0.5 },
  { id: 'whipRightOut', label: 'Whip right', slot: 'out', group: 'move', icon: 'weather-windy', defaultDuration: 0.5 },
  { id: 'whipLeftOut', label: 'Whip left', slot: 'out', group: 'move', icon: 'weather-windy', defaultDuration: 0.5 },
  { id: 'smearOut', label: 'Blur slide', slot: 'out', group: 'move', icon: 'blur-linear', defaultDuration: 0.5 },
  { id: 'curtainOut', label: 'Curtain', slot: 'out', group: 'basic', icon: 'curtains', defaultDuration: 0.5 },
  { id: 'revealOut', label: 'Reveal down', slot: 'out', group: 'basic', icon: 'arrow-expand-up', defaultDuration: 0.5 },
  { id: 'typeOut', label: 'Typewriter', slot: 'out', group: 'basic', icon: 'typewriter', defaultDuration: 0.8 },
  { id: 'slamOut', label: 'Fly at you', slot: 'out', group: 'zoom', icon: 'hammer', defaultDuration: 0.4 },
  { id: 'jellyPopOut', label: 'Jelly pop', slot: 'out', group: 'bounce', icon: 'octagram', defaultDuration: 0.6 },
  { id: 'squashOut', label: 'Jump out', slot: 'out', group: 'bounce', icon: 'arrow-collapse-down', defaultDuration: 0.8 },
  { id: 'rubberOut', label: 'Rubber', slot: 'out', group: 'bounce', icon: 'arrow-expand-vertical', defaultDuration: 0.6 },
  { id: 'tvOut', label: 'TV off', slot: 'out', group: 'zoom', icon: 'television', defaultDuration: 0.4 },
  { id: 'unfoldOut', label: 'Fold up', slot: 'out', group: 'turn', icon: 'map-outline', defaultDuration: 0.6 },
  { id: 'doorOut', label: 'Door', slot: 'out', group: 'turn', icon: 'door-open', defaultDuration: 0.6 },
  { id: 'tiltOut', label: 'Tilt', slot: 'out', group: 'turn', icon: 'perspective-less', defaultDuration: 0.6 },
  { id: 'tumbleOut', label: 'Tumble', slot: 'out', group: 'turn', icon: 'dice-multiple-outline', defaultDuration: 0.7 },
  { id: 'turntableOut', label: 'Turntable', slot: 'out', group: 'turn', icon: 'rotate-360', defaultDuration: 0.7 },
  { id: 'spiralOut', label: 'Spiral', slot: 'out', group: 'turn', icon: 'weather-hurricane', defaultDuration: 0.7 },
  { id: 'glitchOut', label: 'Glitch', slot: 'out', group: 'glitch', icon: 'television-classic-off', defaultDuration: 0.5 },
  { id: 'rgbOut', label: 'RGB snap', slot: 'out', group: 'glitch', icon: 'palette-outline', defaultDuration: 0.4 },
  { id: 'neonOut', label: 'Neon', slot: 'out', group: 'glitch', icon: 'lightbulb-on-outline', defaultDuration: 0.7 },
  { id: 'pixelOut', label: 'Pixels', slot: 'out', group: 'glitch', icon: 'grid', defaultDuration: 0.5 },
  { id: 'rippleOut', label: 'Wave', slot: 'out', group: 'glitch', icon: 'waves', defaultDuration: 0.7 },
  { id: 'hingeOut', label: 'Hinge', slot: 'out', group: 'bounce', icon: 'image-broken-variant', defaultDuration: 1.2 },
  { id: 'pulseLoop', label: 'Pulse', slot: 'combo', group: 'zoom', icon: 'pulse', defaultDuration: 1 },
  { id: 'floatLoop', label: 'Float', slot: 'combo', group: 'move', icon: 'balloon', defaultDuration: 2 },
  { id: 'wobbleLoop', label: 'Wobble', slot: 'combo', group: 'bounce', icon: 'sine-wave', defaultDuration: 1 },
  { id: 'rockLoop', label: 'Rock', slot: 'combo', group: 'bounce', icon: 'seesaw', defaultDuration: 1.2 },
  { id: 'heartbeatLoop', label: 'Heartbeat', slot: 'combo', group: 'zoom', icon: 'heart-pulse', defaultDuration: 1 },
  { id: 'shakeLoop', label: 'Shake', slot: 'combo', group: 'bounce', icon: 'vibrate', defaultDuration: 1 },
  { id: 'turnLoop', label: 'Turn', slot: 'combo', group: 'turn', icon: 'rotate-right', defaultDuration: 3 },
  { id: 'flickerLoop', label: 'Flicker', slot: 'combo', group: 'glitch', icon: 'flash-outline', defaultDuration: 1 },
  { id: 'swayLoop', label: 'Sway', slot: 'combo', group: 'move', icon: 'weather-windy', defaultDuration: 2 },
  { id: 'breatheLoop', label: 'Breathe', slot: 'combo', group: 'zoom', icon: 'arrow-expand', defaultDuration: 3 },
  { id: 'hopLoop', label: 'Hop', slot: 'combo', group: 'bounce', icon: 'basketball', defaultDuration: 0.6 },
  { id: 'coinLoop', label: 'Coin flip', slot: 'combo', group: 'turn', icon: 'flip-horizontal', defaultDuration: 1.5 },
  { id: 'jellyLoop', label: 'Jelly', slot: 'combo', group: 'bounce', icon: 'waves', defaultDuration: 0.8 },
  { id: 'orbitLoop', label: 'Orbit', slot: 'combo', group: 'move', icon: 'earth', defaultDuration: 2.5 },
  { id: 'beatLoop', label: 'Beat zoom', slot: 'combo', group: 'zoom', icon: 'music-note', defaultDuration: 0.5 },
  { id: 'driftLoop', label: 'Slow drift', slot: 'combo', group: 'zoom', icon: 'image-filter-center-focus', defaultDuration: 4 },
  { id: 'quakeLoop', label: 'Quake', slot: 'combo', group: 'bounce', icon: 'earth', defaultDuration: 0.6 },
  { id: 'pendulumLoop', label: 'Pendulum', slot: 'combo', group: 'bounce', icon: 'metronome', defaultDuration: 1.6 },
  { id: 'boingLoop', label: 'Boing', slot: 'combo', group: 'bounce', icon: 'arrow-expand-vertical', defaultDuration: 0.8 },
  { id: 'tickLoop', label: 'Tick', slot: 'combo', group: 'turn', icon: 'clock-outline', defaultDuration: 4 },
  { id: 'hoverLoop', label: 'Hover 3D', slot: 'combo', group: 'turn', icon: 'cube-outline', defaultDuration: 3 },
  { id: 'spin3dLoop', label: 'Spin 3D', slot: 'combo', group: 'turn', icon: 'rotate-orbit', defaultDuration: 2.5 },
  { id: 'figureLoop', label: 'Figure eight', slot: 'combo', group: 'move', icon: 'infinity', defaultDuration: 3 },
  { id: 'stopMotionLoop', label: 'Stop motion', slot: 'combo', group: 'move', icon: 'filmstrip', defaultDuration: 1 },
  { id: 'neonLoop', label: 'Neon', slot: 'combo', group: 'glitch', icon: 'lightbulb-on-outline', defaultDuration: 2 },
  { id: 'glitchLoop', label: 'Glitch', slot: 'combo', group: 'glitch', icon: 'television-classic-off', defaultDuration: 1.2 },
  { id: 'rgbLoop', label: 'RGB pulse', slot: 'combo', group: 'glitch', icon: 'palette-outline', defaultDuration: 1 },
  { id: 'waveLoop', label: 'Wave', slot: 'combo', group: 'glitch', icon: 'waves', defaultDuration: 2 },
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
  whipRightIn: 'whipRight', whipLeftIn: 'whipLeft', smearIn: 'smear', curtainIn: 'curtain', revealIn: 'reveal',
  typeIn: 'type', slamIn: 'slam', jellyPopIn: 'jellyPop', squashIn: 'squash', rubberIn: 'rubber', tvIn: 'tv',
  unfoldIn: 'unfold', doorIn: 'door', tiltIn: 'tilt', tumbleIn: 'tumble', turntableIn: 'turntable',
  spiralIn: 'spiral', glitchIn: 'glitch', rgbIn: 'rgb', neonIn: 'neon', pixelIn: 'pixel', rippleIn: 'ripple',
  whipRightOut: 'whipLeft', whipLeftOut: 'whipRight', smearOut: 'smear', curtainOut: 'curtain', revealOut: 'reveal',
  typeOut: 'type', slamOut: 'slam', jellyPopOut: 'jellyPop', squashOut: 'squash', rubberOut: 'rubber', tvOut: 'tv',
  unfoldOut: 'unfold', doorOut: 'door', tiltOut: 'tilt', tumbleOut: 'tumble', turntableOut: 'turntable',
  spiralOut: 'spiral', glitchOut: 'glitch', rgbOut: 'rgb', neonOut: 'neon', pixelOut: 'pixel', rippleOut: 'ripple',
  hingeOut: 'hinge',
  beatLoop: 'beat', driftLoop: 'drift', quakeLoop: 'quake', pendulumLoop: 'pendulum',
  boingLoop: 'boing', tickLoop: 'tick', hoverLoop: 'hover', spin3dLoop: 'spin3d', figureLoop: 'figure',
  stopMotionLoop: 'stopMotion', neonLoop: 'neon', glitchLoop: 'glitch', rgbLoop: 'rgb', waveLoop: 'wave',
};

const TAU = Math.PI * 2;

export function neutralDelta(): ClipDelta {
  'worklet';
  return {
    x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, blur: 0, wipe: 1, wipeFrom: 0,
    turnX: 0, turnY: 0, skewX: 0, pivotX: 0, pivotY: 0,
    smear: 0, smearAngle: 0, split: 0, glitch: 0, glow: 0, wave: 0, pixels: 0,
  };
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

/** A short bump of height 1 centred on `at`. */
function beat(phase: number, at: number, width: number): number {
  'worklet';
  const u = (phase - at) / width;
  return u > -1 && u < 1 ? (Math.cos(u * Math.PI) + 1) / 2 : 0;
}

/** A jump of height 1 between two moments. */
function hop(v: number, from: number, to: number): number {
  'worklet';
  const x = (v - from) / (to - from);
  return x > 0 && x < 1 ? 4 * x * (1 - x) : 0;
}

/** Smooth step from 0 to 1 between two moments. */
function rise(v: number, from: number, to: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

/** 1 between two moments, with short ramps. */
function span(v: number, from: number, to: number): number {
  'worklet';
  return rise(v, from, from + 0.015) - rise(v, to, to + 0.015);
}

/** 0 → 1 with overshoot: a spring that comes to rest exactly at the end. */
function spring(v: number, turns: number, decay: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, v));
  return 1 - Math.cos(u * turns * TAU) * Math.exp(-decay * u) * (1 - u);
}

/** What is left of a blow: a swing around 0 that dies out. */
function ring(v: number, turns: number, decay: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, v));
  return Math.sin(u * turns * TAU) * Math.exp(-decay * u) * (1 - u) * (1 - u);
}

/** A fixed random number 0..1 for every whole number. */
function dice(n: number): number {
  'worklet';
  const x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Entrances with more to them than one curve: they arrive, hit, and settle. See
 * `applyEntrance`. Lengths in px are for a 1080 px frame, times `unit`.
 */
function applyCharacter(d: ClipDelta, move: string, v: number, exiting: boolean, w: number, h: number, unit: number): void {
  'worklet';
  const rest = 1 - outCubic(v);
  const gone = 1 - v;
  const short = w < h ? w : h;
  switch (move) {
    case 'whipRight':
    case 'whipLeft': {
      const side = move === 'whipRight' ? -1 : 1;
      const left = Math.max(0, 1 - v / 0.45);
      const after = ring((v - 0.26) / 0.74, 1.3, 2.6);
      d.x += side * w * (1.1 * left * left * left - 0.07 * after);
      d.skewX += side * (20 * Math.pow(left, 1.5) - 11 * after);
      d.smear += 380 * left * left * unit;
      return;
    }
    case 'smear':
      d.x += 0.34 * w * rest;
      d.smear += 300 * rest * rest * unit;
      d.opacity *= quickFade(v, 0.5);
      return;
    case 'curtain':
      d.wipe *= v * v * (3 - 2 * v);
      d.wipeFrom = 4;
      d.scaleX *= 1 + 0.16 * rest;
      d.scaleY *= 1 + 0.16 * rest;
      return;
    case 'reveal':
      d.wipe *= 1 - rest;
      d.wipeFrom = 3;
      d.y += 0.05 * h * rest;
      return;
    case 'type':
      d.wipe *= Math.floor(v * 14 + 1e-6) / 14;
      return;
    case 'slam': {
      if (exiting) {
        // Backs off a little, then flies past the viewer.
        const fly = gone * gone * gone;
        const s = 1 + 2.8 * fly - 0.10 * beat(gone, 0.28, 0.28);
        d.scaleX *= s;
        d.scaleY *= s;
        d.blur += 34 * fly * unit;
        d.opacity *= 1 - rise(gone, 0.55, 1);
        return;
      }
      const hit = 0.38;
      const fall = Math.min(1, v / hit);
      const far = 1 - fall * fall * fall;
      const shock = ring((v - hit) / (1 - hit), 2.5, 2.4);
      const s = 1 + 2.3 * far - 0.11 * shock;
      d.scaleX *= s;
      d.scaleY *= s;
      d.y += 0.045 * short * shock;
      d.rotation += 2.5 * ring((v - hit) / (1 - hit), 3.5, 3);
      d.blur += 26 * far * unit;
      d.opacity *= quickFade(fall, 0.55);
      return;
    }
    case 'jellyPop':
      // Width and height swing at different speeds, so it wobbles like jelly.
      d.scaleX *= Math.max(0, spring(v, 2.1, 3.6));
      d.scaleY *= Math.max(0, spring(v, 1.6, 3.6));
      d.opacity *= quickFade(v, 0.08);
      return;
    case 'squash': {
      // Falls, lands on its lower edge and hops twice. Backwards it crouches and jumps.
      const fall = v < 0.36 ? 1 - (v / 0.36) * (v / 0.36) : 0;
      const flat = 0.36 * beat(v, 0.385, 0.075) + 0.17 * beat(v, 0.70, 0.06) + 0.07 * beat(v, 0.9, 0.05);
      const long = 0.18 * beat(v, 0.27, 0.13);
      d.y -= h * (1.05 * fall + 0.15 * hop(v, 0.41, 0.69) + 0.04 * hop(v, 0.71, 0.89));
      d.scaleX *= 1 + 0.75 * flat - 0.5 * long;
      d.scaleY *= 1 - flat + long;
      d.pivotY = 1;
      return;
    }
    case 'rubber': {
      const left = Math.max(0, 1 - v / 0.42);
      const after = ring((v - 0.24) / 0.76, 1.7, 2.4);
      const pull = 2.6 * left * (1 - left) - 0.34 * after;
      d.y += h * (1.08 * left * left * left - 0.05 * after);
      d.scaleY *= 1 + pull;
      d.scaleX *= 1 - 0.42 * pull;
      d.pivotY = 1;
      return;
    }
    case 'tv': {
      // A bright line, then the picture opens.
      const open = rise(v, 0.2, 0.54);
      d.scaleX *= rise(v, 0, 0.2) * (1 + 0.04 * beat(v, 0.56, 0.2));
      d.scaleY *= 0.014 + 0.986 * open + 0.05 * beat(v, 0.62, 0.2);
      d.glow += 100 * (1 - rise(v, 0.35, 1));
      d.opacity *= quickFade(v, 0.05);
      return;
    }
    case 'unfold':
      d.turnX += 88 * (exiting ? gone * gone : 1 - spring(v, 1.3, 3));
      d.pivotY = -1;
      d.opacity *= quickFade(v, 0.14);
      return;
    case 'door':
      d.turnY += 88 * (exiting ? gone * gone : 1 - spring(v, 1.2, 3.2));
      d.pivotX = -1;
      d.opacity *= quickFade(v, 0.14);
      return;
    case 'tilt':
      d.turnX += 62 * rest;
      d.y += 0.2 * h * rest;
      d.scaleX *= 1 - 0.25 * rest;
      d.scaleY *= 1 - 0.25 * rest;
      d.opacity *= quickFade(v, 0.45);
      return;
    case 'tumble':
      d.x += 0.5 * w * rest;
      d.y -= 0.6 * h * rest;
      d.rotation += 160 * rest - 14 * ring((v - 0.3) / 0.7, 1.2, 2);
      d.turnX += 210 * rest;
      d.turnY += 80 * rest;
      d.scaleX *= 1 - 0.35 * rest;
      d.scaleY *= 1 - 0.35 * rest;
      d.opacity *= quickFade(v, 0.2);
      return;
    case 'turntable':
      d.turnY -= 540 * rest;
      d.scaleX *= 1 - 0.7 * rest;
      d.scaleY *= 1 - 0.7 * rest;
      d.opacity *= quickFade(v, 0.2);
      return;
    case 'spiral': {
      const a = 1.25 * TAU * rest;
      const radius = 0.62 * short * rest;
      d.x += Math.cos(a) * radius;
      d.y += Math.sin(a) * radius;
      d.rotation -= 330 * rest;
      d.scaleX *= 1 - 0.88 * rest;
      d.scaleY *= 1 - 0.88 * rest;
      d.opacity *= quickFade(v, 0.25);
      return;
    }
    case 'glitch': {
      const k = Math.floor(v * 15 + 1e-6);
      const left = 1 - k / 15;
      d.opacity *= k === 0 || dice(k * 7) > 0.3 + 0.95 * (1 - left) ? 0 : 1;
      d.x += (dice(k + 11) - 0.5) * 0.42 * short * left * left;
      d.y += (dice(k + 29) - 0.5) * 0.10 * short * left * left;
      d.scaleX *= 1 + (dice(k + 47) - 0.5) * 0.5 * left * left;
      d.glitch += 100 * left;
      d.split += 34 * left * unit;
      return;
    }
    case 'rgb':
      d.split += 120 * rest * rest * unit;
      d.scaleX *= 1 + 0.32 * rest - 0.05 * ring((v - 0.4) / 0.6, 1, 1);
      d.scaleY *= 1 + 0.32 * rest - 0.05 * ring((v - 0.4) / 0.6, 1, 1);
      d.opacity *= quickFade(v, 0.3);
      return;
    case 'neon': {
      // Two failed starts, on, one more dip.
      const lit = 0.5 * span(v, 0.06, 0.11) + 0.8 * span(v, 0.2, 0.28) + rise(v, 0.4, 0.415) - 0.8 * span(v, 0.5, 0.55);
      d.opacity *= lit;
      d.glow += 100 * lit * (1 - rise(v, 0.6, 1));
      return;
    }
    case 'pixel':
      d.pixels += 130 * Math.pow(1 - Math.floor(v * 8 + 1e-6) / 8, 1.6) * unit;
      d.opacity *= quickFade(v, 0.3);
      return;
    case 'ripple':
      d.wave += 95 * gone * gone * unit;
      d.scaleY *= 1 + 0.1 * rest;
      d.opacity *= quickFade(v, 0.4);
      return;
    case 'hinge': {
      // Loses its hold on the right, swings from the left corner, then falls.
      const drop = Math.max(0, (gone - 0.66) / 0.34);
      d.rotation += 64 * spring(gone / 0.66, 1.25, 1.3) + 16 * drop * drop;
      d.y += 1.35 * h * drop * drop;
      d.pivotX = -1;
      d.pivotY = -1;
      return;
    }
    default:
      return;
  }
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
      applyCharacter(d, move, v, exiting, w, h, blurUnit);
  }
}

/** Loops. Each starts and ends its cycle untouched, so it can begin at any moment. */
function applyLoop(d: ClipDelta, move: string, phase: number, w: number, h: number, unit: number): void {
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
    case 'beat': {
      // In at once, out slowly.
      const hit = phase < 0.07 ? rise(phase, 0, 0.07) : Math.exp(-4.5 * (phase - 0.07)) * (1 - (phase - 0.07) / 0.93);
      d.scaleX *= 1 + 0.15 * hit;
      d.scaleY *= 1 + 0.15 * hit;
      return;
    }
    case 'drift': {
      const s = 1 + 0.06 * (1 - Math.cos(phase * TAU));
      d.scaleX *= s;
      d.scaleY *= s;
      d.x += 0.02 * w * wave;
      return;
    }
    case 'quake':
      d.x += 0.024 * short * (Math.sin(phase * TAU * 5) + 0.7 * Math.sin(phase * TAU * 9));
      d.y += 0.024 * short * (Math.sin(phase * TAU * 7) - 0.7 * Math.sin(phase * TAU * 4));
      d.rotation += 1.8 * Math.sin(phase * TAU * 6);
      d.smear += 26 * (1 - Math.cos(phase * TAU * 3)) * unit;
      d.smearAngle = 25;
      return;
    case 'pendulum':
      d.rotation += 15 * wave;
      d.pivotY = -1;
      return;
    case 'boing': {
      // Crouch, jump, land.
      const flat = 0.24 * beat(phase, 0.18, 0.16) + 0.26 * beat(phase, 0.84, 0.11) - 0.17 * beat(phase, 0.36, 0.12) - 0.10 * beat(phase, 0.7, 0.1);
      d.y -= 0.17 * short * hop(phase, 0.28, 0.78);
      d.scaleY *= 1 - flat;
      d.scaleX *= 1 + 0.7 * flat;
      d.pivotY = 1;
      return;
    }
    case 'tick': {
      const n = Math.floor(phase * 8);
      d.rotation += 45 * (n + spring((phase * 8 - n) / 0.7, 1.6, 4));
      return;
    }
    case 'hover':
      d.turnY += 20 * wave;
      d.turnX += 11 * Math.sin(phase * TAU * 2);
      d.y -= 0.012 * short * Math.sin(phase * TAU * 2);
      return;
    case 'spin3d':
      d.turnY += 360 * phase;
      return;
    case 'figure':
      d.x += 0.06 * short * wave;
      d.y += 0.03 * short * Math.sin(phase * TAU * 2);
      d.rotation += 2 * wave;
      return;
    case 'stopMotion': {
      // Eight poses, held.
      const k = Math.floor(phase * 8);
      if (k === 0) return;
      d.x += 0.022 * short * (dice(k) - 0.5);
      d.y += 0.022 * short * (dice(k + 20) - 0.5);
      d.rotation += 5 * (dice(k + 40) - 0.5);
      d.scaleX *= 1 + 0.03 * (dice(k + 60) - 0.5);
      d.scaleY *= 1 + 0.03 * (dice(k + 80) - 0.5);
      return;
    }
    case 'neon': {
      const lit = 1 - 0.75 * span(phase, 0.3, 0.33) - 0.6 * span(phase, 0.37, 0.41) - 0.35 * span(phase, 0.72, 0.78);
      const wake = Math.sin(phase * Math.PI);
      d.opacity *= lit;
      d.glow += 80 * lit * wake * wake;
      return;
    }
    case 'glitch': {
      const burst = span(phase, 0.14, 0.30) + 0.7 * span(phase, 0.62, 0.72);
      if (burst <= 0) return;
      const k = Math.floor(phase * 24);
      d.glitch += 85 * burst;
      d.split += 26 * burst * unit;
      d.x += 0.05 * short * (dice(k) - 0.5) * burst;
      return;
    }
    case 'rgb': {
      const pulse = beat(phase, 0.18, 0.18) + 0.55 * beat(phase, 0.52, 0.16);
      d.split += 34 * pulse * unit;
      d.scaleX *= 1 + 0.03 * pulse;
      d.scaleY *= 1 + 0.03 * pulse;
      return;
    }
    case 'wave': {
      const swell = Math.sin(phase * Math.PI);
      d.wave += 34 * swell * swell * unit;
      return;
    }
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
    applyLoop(d, MOVES[loop.preset] ?? '', cycles - Math.floor(cycles), w, h, blurUnit);
  }
  if (start && inLength > 0 && localTime < inLength) {
    applyEntrance(d, MOVES[start.preset] ?? '', Math.max(0, localTime / inLength), false, w, h, blurUnit);
  }
  if (end && outLength > 0 && localTime > total - outLength) {
    applyEntrance(d, MOVES[end.preset] ?? '', Math.max(0, (total - localTime) / outLength), true, w, h, blurUnit);
  }
  return d;
}
