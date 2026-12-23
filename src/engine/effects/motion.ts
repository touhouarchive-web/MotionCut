import { angle, color, num, toggle, type PackEffect } from './define';

/** Two categories: 'motion' moves a layer by itself, 'repeat' draws it several times. */
export type MotionEffect =
  | 'chillShake' | 'mirrorShift' | 'autoShake' | 'handheld' | 'beatPulse' | 'heartbeat' | 'zoomPunch' | 'jitter' | 'wiggle' | 'floating' | 'swing'
  | 'spin' | 'bounce' | 'squashStretch' | 'earthquake' | 'stopMotion' | 'rubberWobble' | 'flip3d' | 'sway3d'
  | 'mirror' | 'quadMirror' | 'kaleidoscope' | 'linearRepeat' | 'radialRepeat' | 'gridRepeat' | 'infiniteZoom'
  | 'splitScreen' | 'echoTrail' | 'endlessScroll';

/** On a solid picture: zoom in just enough and mirror the rest, so that no gap shows. Off, the whole picture moves. */
const hideEdges = toggle('hideEdges', 'Hide edges', true);
const blur = (amount: number) => num('blur', 'Motion blur', 0, 100, amount, '%');

export const MOTION_EFFECTS: Record<MotionEffect, PackEffect> = {
  chillShake: {
    label: 'Chill shake', category: 'motion', icon: 'lucide:waves',
    params: [
      num('horizontal', 'Sway sideways', 0, 300, 100, '%'), num('vertical', 'Sway up and down', 0, 300, 100, '%'), num('bpm', 'Beats per minute', 20, 300, 120),
      num('ease', 'Ease', 0, 100, 100, '%'), num('offset', 'Beat offset', 0, 100, 0, '%'), blur(0),
    ],
    sample: { params: { horizontal: 260, vertical: 260 }, time: 0.75 },
  },
  mirrorShift: {
    label: 'Mirror shift', category: 'motion', icon: 'lucide:move',
    params: [
      angle('rotate', 'Rotate', 0), num('range', 'Range', 10, 200, 100, '%'), num('blur', 'Blur', 0, 100, 0, '%'), num('atmosphere', 'Atmosphere', 0, 100, 0, '%'),
      num('horizontal', 'Horizontal', 0, 100, 50, '', 0.1), num('vertical', 'Vertical', 0, 100, 50, '', 0.1),
    ],
    sample: { params: { rotate: 8, range: 62, blur: 25, atmosphere: 60 } },
  },
  autoShake: {
    label: 'Auto shake', category: 'motion', icon: 'lucide:vibrate',
    params: [
      num('position', 'Position', 0, 300, 40, 'px'), num('rotation', 'Rotation', 0, 45, 2, '°', 0.1), num('zoom', 'Zoom', 0, 100, 5, '%'),
      num('rate', 'Shakes per second', 0.5, 30, 10, '', 0.5), num('smooth', 'Smoothness', 0, 100, 60, '%'), blur(50), hideEdges,
    ],
    sample: { params: { position: 90, rotation: 9, zoom: 12, blur: 100, hideEdges: 0 }, time: 0.43 },
  },
  handheld: {
    label: 'Handheld camera', category: 'motion', icon: 'lucide:video',
    params: [
      num('amount', 'Amount', 0, 200, 45, 'px'), num('tilt', 'Tilt', 0, 20, 1.5, '°', 0.1), num('speed', 'Speed', 0, 5, 1, '', 0.05),
      num('tremble', 'Tremble', 0, 100, 30, '%'), hideEdges,
    ],
    sample: { params: { amount: 90, tilt: 8, hideEdges: 0 }, time: 1.2 },
  },
  beatPulse: {
    label: 'Beat pulse', category: 'motion', icon: 'lucide:activity',
    params: [
      num('amount', 'Amount', 0, 200, 18, '%'), num('bpm', 'Beats per minute', 20, 300, 120), num('attack', 'Attack', 1, 90, 10, '%'),
      num('decay', 'Decay', 5, 100, 70, '%'), num('offset', 'Beat offset', 0, 100, 0, '%'), hideEdges,
    ],
    sample: { params: { amount: 45, hideEdges: 0 }, time: 0.06 },
  },
  heartbeat: {
    label: 'Heartbeat', category: 'motion', icon: 'lucide:heart-pulse',
    params: [
      num('amount', 'Amount', 0, 100, 14, '%'), num('bpm', 'Beats per minute', 20, 200, 72), num('second', 'Second beat', 0, 100, 65, '%'), hideEdges,
    ],
    sample: { params: { amount: 40 }, subject: 'shape', time: 0.07 },
  },
  zoomPunch: {
    label: 'Zoom punch', category: 'motion', icon: 'lucide:zoom-in',
    params: [
      num('amount', 'Zoom', 0, 300, 35, '%'), num('every', 'Seconds apart', 0.2, 10, 1, '', 0.05), num('hold', 'Hold', 0, 90, 45, '%'),
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'), blur(60),
    ],
    sample: { params: { amount: 110, blur: 100 }, time: 0.045 },
  },
  jitter: {
    label: 'Jitter', category: 'motion', icon: 'lucide:zap',
    params: [
      num('position', 'Position', 0, 200, 18, 'px'), num('rotation', 'Rotation', 0, 45, 1.5, '°', 0.1), num('rate', 'Steps per second', 1, 60, 12),
      num('chance', 'How often', 0, 100, 100, '%'), hideEdges,
    ],
    sample: { params: { position: 70, rotation: 10, hideEdges: 0 }, time: 0.3 },
  },
  wiggle: {
    label: 'Wiggle', category: 'motion', icon: 'lucide:line-squiggle',
    params: [
      num('amountX', 'Amount X', 0, 500, 60, 'px'), num('rateX', 'Frequency X', 0, 20, 1.5, '', 0.1), num('amountY', 'Amount Y', 0, 500, 30, 'px'),
      num('rateY', 'Frequency Y', 0, 20, 2.5, '', 0.1), num('rotation', 'Rotation', 0, 90, 2, '°', 0.5), hideEdges,
    ],
    sample: { params: { amountX: 160, amountY: 90, rotation: 14, hideEdges: 0 }, time: 0.9 },
  },
  floating: {
    label: 'Float', category: 'motion', icon: 'lucide:feather',
    params: [
      num('height', 'Height', 0, 300, 36, 'px'), num('sway', 'Sway', 0, 300, 16, 'px'), num('tilt', 'Tilt', 0, 45, 2, '°', 0.1),
      num('speed', 'Speed', 0, 5, 0.4, '', 0.05), hideEdges,
    ],
    sample: { params: { height: 110, sway: 60, tilt: 9, hideEdges: 0 }, time: 0.7 },
  },
  swing: {
    label: 'Swing', category: 'motion', icon: 'lucide:metronome',
    params: [
      angle('angle', 'Angle', 10), num('speed', 'Speed', 0, 10, 0.7, '', 0.05), num('pivot', 'Pivot height', -100, 200, 0, '%'), blur(30), hideEdges,
    ],
    sample: { params: { angle: 22, hideEdges: 0 }, time: 0.36 },
  },
  spin: {
    label: 'Spin', category: 'motion', icon: 'lucide:refresh-cw',
    params: [
      num('speed', 'Turns per second', -10, 10, 0.5, '', 0.05), num('burst', 'Ease each turn', 0, 100, 0, '%'), blur(50), hideEdges,
    ],
    sample: { params: { hideEdges: 0 }, time: 0.2 },
  },
  bounce: {
    label: 'Bounce', category: 'motion', icon: 'lucide:volleyball',
    params: [
      num('height', 'Height', 0, 800, 120, 'px'), num('speed', 'Bounces per second', 0, 10, 1.6, '', 0.1), num('squash', 'Squash', 0, 100, 35, '%'), hideEdges,
    ],
    sample: { params: { height: 240, squash: 80 }, subject: 'shape', time: 0.02 },
  },
  squashStretch: {
    label: 'Squash and stretch', category: 'motion', icon: 'lucide:unfold-vertical',
    params: [
      num('amount', 'Amount', 0, 60, 18, '%'), num('speed', 'Speed', 0, 10, 1.5, '', 0.1), num('elastic', 'Elastic', 0, 100, 40, '%'),
      num('pivot', 'Pivot height', 0, 100, 100, '%'), hideEdges,
    ],
    sample: { params: { amount: 38, elastic: 0, hideEdges: 0 }, time: 0.5 },
  },
  earthquake: {
    label: 'Earthquake', category: 'motion', icon: 'lucide:audio-lines',
    params: [
      num('strength', 'Strength', 0, 300, 60, 'px'), num('speed', 'Speed', 0.1, 4, 1, '', 0.05), num('bursts', 'Bursts', 0, 100, 50, '%'), blur(80), hideEdges,
    ],
    sample: { params: { strength: 170, blur: 100, bursts: 0 }, time: 0.47 },
  },
  stopMotion: {
    label: 'Stop motion', category: 'motion', icon: 'lucide:clapperboard',
    params: [
      num('rate', 'Poses per second', 1, 30, 8), num('movement', 'Movement', 0, 200, 36, 'px'), num('slips', 'Slips', 0, 100, 45, '%'),
      num('flicker', 'Light flicker', 0, 100, 25, '%'), hideEdges,
    ],
    sample: { params: { movement: 90, slips: 100, hideEdges: 0 }, time: 0.9 },
  },
  rubberWobble: {
    label: 'Rubber wobble', category: 'motion', icon: 'lucide:dessert',
    params: [
      num('amount', 'Amount', 0, 300, 60, 'px'), num('speed', 'Speed', 0, 10, 1.2, '', 0.1), num('bend', 'Bend', 0, 100, 60, '%'), hideEdges,
    ],
    sample: { params: { amount: 120, bend: 100, hideEdges: 0 }, time: 0.2 },
  },
  flip3d: {
    label: '3D flip', category: 'motion', icon: 'lucide:rotate-3d',
    params: [
      num('speed', 'Turns per second', -10, 10, 0.4, '', 0.05), angle('angle', 'Start angle', 0), angle('axis', 'Axis', 0),
      num('ease', 'Ease each turn', 0, 100, 0, '%'), num('depth', 'Perspective', 0, 100, 50, '%'), num('shade', 'Shading', 0, 100, 40, '%'),
    ],
    sample: { params: { speed: 0, angle: 48, depth: 80 } },
  },
  sway3d: {
    label: '3D sway', category: 'motion', icon: 'lucide:move-3d',
    params: [
      num('amount', 'Amount', 0, 60, 14, '°'), num('speed', 'Speed', 0, 5, 0.4, '', 0.05), num('upDown', 'Up and down', 0, 100, 60, '%'),
      num('depth', 'Perspective', 0, 100, 60, '%'), hideEdges,
    ],
    sample: { params: { amount: 34, depth: 90, hideEdges: 0 }, time: 0.35 },
  },

  mirror: {
    label: 'Mirror', category: 'repeat', icon: 'lucide:flip-horizontal-2',
    params: [angle('angle', 'Side', 0), num('center', 'Centre', 0, 100, 50, '%')],
  },
  quadMirror: {
    label: 'Quad mirror', category: 'repeat', icon: 'lucide:grid-2x2',
    params: [
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 65, '%'), angle('angle', 'Turn', 0), num('zoom', 'Zoom', 25, 400, 100, '%'),
    ],
    sample: { params: { centerX: 54, centerY: 80 } },
  },
  kaleidoscope: {
    label: 'Kaleidoscope', category: 'repeat', icon: 'lucide:aperture',
    params: [
      num('segments', 'Segments', 2, 24, 8), angle('angle', 'Turn', 0), num('speed', 'Turns per minute', -60, 60, 3), num('zoom', 'Zoom', 25, 400, 100, '%'),
      num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'),
    ],
  },
  linearRepeat: {
    label: 'Linear repeat', category: 'repeat', icon: 'lucide:gallery-horizontal-end',
    params: [
      num('copies', 'Copies', 1, 12, 6), num('offsetX', 'Offset X', -1000, 1000, 70, 'px'), num('offsetY', 'Offset Y', -1000, 1000, 50, 'px'),
      num('scale', 'Size of each next', 50, 150, 85, '%'), angle('turn', 'Turn of each next', 0), num('fade', 'Fade of each next', 0, 100, 0, '%'),
      toggle('firstOnTop', 'First on top'),
    ],
  },
  radialRepeat: {
    label: 'Radial repeat', category: 'repeat', icon: 'lucide:loader-pinwheel',
    params: [
      num('copies', 'Copies', 1, 12, 8), num('radius', 'Radius', 0, 1500, 290, 'px'), num('size', 'Size', 5, 200, 26, '%'),
      angle('angle', 'Turn', 0), num('speed', 'Turns per minute', -60, 60, 4), toggle('outward', 'Face outward', true),
    ],
  },
  gridRepeat: {
    label: 'Grid repeat', category: 'repeat', icon: 'lucide:layout-grid',
    params: [
      num('columns', 'Columns', 1, 12, 4), num('rows', 'Rows', 1, 12, 4), num('size', 'Size', 5, 200, 23, '%'), num('gap', 'Gap', 0, 300, 16, 'px'),
      num('shift', 'Row offset', -100, 100, 0, '%'), num('stagger', 'Stagger', 0, 100, 40, '%'),
    ],
  },
  infiniteZoom: {
    label: 'Infinite zoom', category: 'repeat', icon: 'lucide:square-square',
    params: [
      num('size', 'Size of each next', 20, 95, 65, '%'), num('speed', 'Speed', -10, 10, 0.6, '', 0.05), angle('twist', 'Twist', 0),
      num('shade', 'Fade to dark', 0, 100, 15, '%'), num('centerX', 'Centre X', 0, 100, 50, '%'), num('centerY', 'Centre Y', 0, 100, 50, '%'),
    ],
  },
  splitScreen: {
    label: 'Split screen', category: 'repeat', icon: 'lucide:columns-3',
    params: [
      num('columns', 'Columns', 1, 6, 3), num('rows', 'Rows', 1, 6, 1), num('offset', 'Offset', -100, 100, 0, '%'), num('zoom', 'Zoom', 50, 300, 100, '%'),
      num('gap', 'Gap', 0, 100, 10, 'px'),
    ],
  },
  echoTrail: {
    label: 'Echo trail', category: 'repeat', icon: 'lucide:wind',
    params: [
      num('copies', 'Copies', 1, 12, 8), num('distance', 'Distance', 0, 200, 30, 'px'), angle('angle', 'Angle', 180), num('fade', 'Fade', 0, 100, 25, '%'),
      color('color', 'Tint', '#5AA0FF'), num('tint', 'Tint strength', 0, 100, 40, '%'),
    ],
    sample: { params: { distance: 26, angle: 155, tint: 90 }, subject: 'text' },
  },
  endlessScroll: {
    label: 'Endless scroll', category: 'repeat', icon: 'lucide:move-horizontal',
    params: [
      num('speedX', 'Speed X', -4000, 4000, 300, 'px'), num('speedY', 'Speed Y', -4000, 4000, 0, 'px'), num('size', 'Size', 10, 200, 100, '%'),
      toggle('mirror', 'Mirror', true), blur(40),
    ],
    sample: { params: { speedY: 130, size: 60, blur: 0 }, time: 0.9 },
  },
};
