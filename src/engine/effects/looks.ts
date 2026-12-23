/**
 * Ready-made looks: a few effects with settings that belong together. One tap
 * puts them on a layer, and from then on they are effects like any others.
 */
import { createEffect } from '../factories';
import type { Effect, EffectType } from '../types';
import type { EffectSample } from './define';

/** An effect with the settings that differ from its defaults. Lengths in px are meant for 1080p. */
export type EffectStep = { type: EffectType; preset?: string | null; params?: Record<string, number | string> };

export type LookGroup = 'cinematic' | 'dreamy' | 'retro' | 'glitch' | 'horror' | 'party' | 'anime' | 'travel' | 'text';

export type Look = {
  id: string;
  label: string;
  group: LookGroup;
  steps: EffectStep[];
  /** The two or three settings that change its character most: index of the effect, its parameter, and a name. */
  knobs: [step: number, key: string, label: string][];
  /** What its picture in the menus shows, if not a landscape. */
  subject?: EffectSample['subject'];
  /** The moment its picture shows, seconds. */
  time?: number;
};

export const LOOK_GROUPS: { id: LookGroup; label: string }[] = [
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'dreamy', label: 'Dreamy' },
  { id: 'retro', label: 'Retro' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'horror', label: 'Horror' },
  { id: 'party', label: 'Party' },
  { id: 'anime', label: 'Anime' },
  { id: 'travel', label: 'Travel' },
  { id: 'text', label: 'Text' },
];

const step = (type: EffectType, params: Record<string, number | string> = {}): EffectStep => ({ type, params });
const filter = (preset: string, intensity: number): EffectStep => ({ type: 'filter', preset, params: { intensity } });

export const LOOKS: Look[] = [
  // ───────────── Cinematic ─────────────
  {
    id: 'afterglow', label: 'Afterglow', group: 'cinematic',
    steps: [filter('lastLight', 75), step('softBloom', { amount: 55, size: 80, threshold: 35, warmth: 45 }), step('vignette', { amount: 45, size: 62, feather: 85 })],
    knobs: [[0, 'intensity', 'Colour'], [1, 'amount', 'Glow'], [2, 'amount', 'Edges']],
  },
  {
    id: 'openingShot', label: 'Opening shot', group: 'cinematic',
    steps: [filter('bigScreen', 90), step('anamorphicStreak', { amount: 130, length: 65, threshold: 58 }), step('cropEdges', { left: 0, right: 0, top: 11, bottom: 11 }), step('grain', { amount: 9, size: 2 })],
    knobs: [[0, 'intensity', 'Colour'], [1, 'amount', 'Streaks'], [3, 'amount', 'Grain']],
  },
  {
    id: 'coldCase', label: 'Cold case', group: 'cinematic',
    steps: [filter('lowTide', 80), step('fogDrift', { amount: 38, height: 60, speed: 60, color: '#C9D6E2' }), step('vignette', { amount: 60, size: 50, feather: 80 }), step('grain', { amount: 10 })],
    knobs: [[1, 'amount', 'Fog'], [2, 'amount', 'Edges'], [0, 'intensity', 'Colour']],
  },
  {
    id: 'dustRoad', label: 'Dust road', group: 'cinematic',
    steps: [filter('desertRoad', 85), step('dustMotes', { amount: 75, size: 140, beams: 80, angle: 50 }), step('halation', { amount: 80, size: 30, threshold: 65 })],
    knobs: [[1, 'amount', 'Dust'], [1, 'beams', 'Beams'], [0, 'intensity', 'Colour']],
  },
  {
    id: 'silverRain', label: 'Silver rain', group: 'cinematic',
    steps: [filter('noir', 85), step('rainfall', { amount: 80, size: 120, wind: 14, splashes: 30 }), step('vignette', { amount: 50, size: 55, feather: 80 })],
    knobs: [[1, 'amount', 'Rain'], [1, 'wind', 'Wind'], [2, 'amount', 'Edges']],
  },

  // ───────────── Dreamy ─────────────
  {
    id: 'softLanding', label: 'Soft landing', group: 'dreamy',
    steps: [filter('peach', 60), step('softBloom', { amount: 70, size: 110, threshold: 15, warmth: 30 }), step('bokehLights', { amount: 50, size: 42, density: 45, speed: 0.5, color: '#FFD49A', color2: '#FF9EC0' })],
    knobs: [[1, 'amount', 'Glow'], [2, 'amount', 'Lights'], [0, 'intensity', 'Colour']],
  },
  {
    id: 'slowSway', label: 'Slow sway', group: 'dreamy',
    steps: [step('chillShake', { horizontal: 80, vertical: 80, bpm: 80 }), filter('dream', 75), step('softBloom', { amount: 60, size: 90, threshold: 25, warmth: 10 })],
    knobs: [[0, 'horizontal', 'Sideways'], [0, 'vertical', 'Up and down'], [0, 'bpm', 'BPM']], time: 0.9,
  },
  {
    id: 'moonGarden', label: 'Moon garden', group: 'dreamy',
    steps: [filter('moonlit', 90), step('fireflies', { amount: 75, size: 150, glow: 80 }), step('softBloom', { amount: 45, size: 70, threshold: 35, warmth: -20 })],
    knobs: [[1, 'amount', 'Fireflies'], [1, 'size', 'Size'], [0, 'intensity', 'Night']],
  },
  {
    id: 'stillWater', label: 'Still water', group: 'dreamy',
    steps: [step('waterMirror', { level: 60, amount: 35, speed: 0.6, depth: 40 }), filter('lagoon', 60), step('softBloom', { amount: 50, size: 70, threshold: 35 })],
    knobs: [[0, 'level', 'Water line'], [0, 'amount', 'Waves'], [2, 'amount', 'Glow']],
  },
  {
    id: 'stardust', label: 'Stardust', group: 'dreamy',
    steps: [filter('rosewood', 60), step('glitter', { amount: 55, size: 150, highlights: 30, rainbow: 40 }), step('twinkles', { amount: 45, size: 85 }), step('softBloom', { amount: 55, size: 70, threshold: 30 })],
    knobs: [[1, 'amount', 'Glitter'], [2, 'amount', 'Stars'], [3, 'amount', 'Glow']],
  },

  // ───────────── Retro ─────────────
  {
    id: 'rentalTape', label: 'Rental tape', group: 'retro',
    steps: [filter('mixtape', 70), step('vhs', { amount: 90, bleed: 65, noise: 50, tracking: 60, wobble: 40 }), step('scanLines', { amount: 28, size: 7, speed: 0 })],
    knobs: [[1, 'amount', 'Tape'], [1, 'tracking', 'Tracking'], [2, 'amount', 'Lines']],
  },
  {
    id: 'atticReel', label: 'Attic reel', group: 'retro',
    steps: [step('oldFilm', { amount: 100, sepia: 70, scratches: 65, dust: 65, flicker: 50 }), step('vignette', { amount: 65, size: 48, feather: 70 }), step('halation', { amount: 60, size: 40, color: '#FFB070' })],
    knobs: [[0, 'scratches', 'Scratches'], [0, 'sepia', 'Sepia'], [1, 'amount', 'Edges']],
  },
  {
    id: 'summerReel', label: 'Summer reel', group: 'retro',
    steps: [filter('dusty70s', 70), step('homeMovie', { warmth: 80, grain: 45, shake: 35, frame: 70 }), step('lightLeak', { amount: 70, size: 55, speed: 0.8 })],
    knobs: [[2, 'amount', 'Light leak'], [1, 'shake', 'Shake'], [1, 'grain', 'Grain']],
  },
  {
    id: 'highScore', label: 'High score', group: 'retro',
    steps: [step('eightBit', { size: 14, steps: 4, dither: 50, boost: 60 }), step('crtScreen', { size: 8, lines: 50, dots: 30, curve: 40, glow: 55 })],
    knobs: [[0, 'size', 'Pixels'], [0, 'steps', 'Colours'], [1, 'curve', 'Curve']],
  },
  {
    id: 'sundayPaper', label: 'Sunday paper', group: 'retro',
    steps: [step('cartoon', { steps: 5, smooth: 12, weight: 5, saturation: 140 }), step('cmykPrint', { size: 12, ink: 105, misprint: 5 })],
    knobs: [[1, 'size', 'Dots'], [1, 'misprint', 'Misprint'], [0, 'weight', 'Outlines']],
  },
  {
    id: 'flipPhone', label: 'Flip phone', group: 'retro',
    steps: [filter('flash90s', 75), step('pixelate', { size: 9 }), step('sharpen', { amount: 90, radius: 7, guard: 0 }), step('camcorder', { opacity: 90, size: 110 })],
    knobs: [[1, 'size', 'Pixels'], [0, 'intensity', 'Colour'], [3, 'opacity', 'Display']],
  },

  // ───────────── Glitch ─────────────
  {
    id: 'signalLost', label: 'Signal lost', group: 'glitch',
    steps: [step('badSignal', { amount: 85, tearing: 60, rolling: 45, ghost: 55, snow: 45 }), step('rgbShake', { distance: 40, rate: 1.5, zoom: 15 }), step('scanLines', { amount: 35, size: 8 })],
    knobs: [[0, 'tearing', 'Tearing'], [0, 'snow', 'Snow'], [1, 'distance', 'Colour split']], time: 0.8,
  },
  {
    id: 'corruptFile', label: 'Corrupt file', group: 'glitch',
    steps: [step('dataMosh', { amount: 130, size: 36, speed: 0.6 }), step('digitalGlitch', { amount: 70, size: 60, rate: 1.8, length: 60, errors: 60 })],
    knobs: [[1, 'amount', 'Glitch'], [1, 'rate', 'How often'], [0, 'amount', 'Smear']], time: 1.5,
  },
  {
    id: 'mainframe', label: 'Mainframe', group: 'glitch',
    steps: [step('duotone', { dark: '#020C06', light: '#7CFFB0', contrast: 45 }), step('glyphRain', { amount: 85, size: 130, darken: 45, color: '#3CFF7A' }), step('glitch', { amount: 30, speed: 8, blockSize: 40 }), step('scanLines', { amount: 35, size: 6, speed: 1 })],
    knobs: [[1, 'amount', 'Signs'], [2, 'amount', 'Glitch'], [1, 'size', 'Size']],
  },
  {
    id: 'cutUp', label: 'Cut-up', group: 'glitch',
    steps: [step('slices', { amount: 28, count: 14, random: 80, stagger: 40, speed: 1.2 }), step('chromaticAberration', { amount: 18 }), filter('cyber', 60)],
    knobs: [[0, 'amount', 'Shift'], [0, 'count', 'Slices'], [1, 'amount', 'Colour split']],
  },
  {
    id: 'meltdown', label: 'Meltdown', group: 'glitch',
    steps: [filter('ultraviolet', 75), step('pixelSort', { amount: 90, threshold: 40, size: 620, width: 5 }), step('digitalGlitch', { amount: 45, size: 80, rate: 1.2, errors: 30 })],
    knobs: [[1, 'size', 'Drip'], [1, 'threshold', 'From'], [2, 'amount', 'Glitch']],
  },

  // ───────────── Horror ─────────────
  {
    id: 'foundFootage', label: 'Found footage', group: 'horror',
    steps: [step('handheld', { amount: 60, tilt: 2, tremble: 50 }), step('nightVision', { gain: 60, noise: 55, edges: 75 }), step('camcorder', { opacity: 90, size: 110 })],
    knobs: [[0, 'amount', 'Shake'], [1, 'noise', 'Noise'], [1, 'gain', 'Gain']],
  },
  {
    id: 'cellarLight', label: 'Cellar light', group: 'horror',
    steps: [filter('basement', 90), step('spotlight', { amount: 85, size: 38, color: '#FFE2A8' }), step('lightFlicker', { amount: 60, speed: 9, uneven: 85 }), step('grain', { amount: 30, size: 3 })],
    knobs: [[2, 'amount', 'Flicker'], [1, 'size', 'Light'], [3, 'amount', 'Grain']],
  },
  {
    id: 'badDream', label: 'Bad dream', group: 'horror',
    steps: [step('doubleVision', { distance: 60, ghost: 85, radius: 14, speed: 0.6 }), filter('redCurtain', 100), step('heartbeat', { amount: 12, bpm: 66 }), step('vignette', { amount: 85, size: 40, feather: 70 })],
    knobs: [[0, 'distance', 'Double vision'], [2, 'amount', 'Heartbeat'], [3, 'amount', 'Edges']],
  },
  {
    id: 'coldBreath', label: 'Cold breath', group: 'horror',
    steps: [step('dayForNight', { darkness: 65, color: 20, moon: '#8FB0D8' }), step('fogDrift', { amount: 70, height: 60, speed: 70, color: '#B8C8D8' }), step('vignette', { amount: 75, size: 45, feather: 75 })],
    knobs: [[1, 'amount', 'Fog'], [0, 'darkness', 'Darkness'], [2, 'amount', 'Edges']],
  },
  {
    id: 'lastBroadcast', label: 'Last broadcast', group: 'horror',
    steps: [filter('charcoal', 90), step('jitter', { position: 10, rotation: 0.5, rate: 10, chance: 60 }), step('tvStatic', { amount: 32, size: 4, contrast: 70 }), step('crtScreen', { size: 9, lines: 60, dots: 0, curve: 45, corners: 70 })],
    knobs: [[2, 'amount', 'Static'], [1, 'position', 'Jitter'], [3, 'curve', 'Curve']],
  },

  // ───────────── Party ─────────────
  {
    id: 'mainStage', label: 'Main stage', group: 'party',
    steps: [step('beatPulse', { amount: 14, bpm: 128 }), step('clubStrobe', { amount: 85, bpm: 128, dark: 65 }), step('anamorphicStreak', { amount: 90, length: 50, threshold: 65, color: '#8FA8FF' })],
    knobs: [[1, 'amount', 'Strobe'], [0, 'amount', 'Pulse'], [1, 'dark', 'Darkness']], time: 0.05,
  },
  {
    id: 'mirrorBall', label: 'Mirror ball', group: 'party',
    steps: [filter('ultraviolet', 45), step('discoBall', { amount: 78, size: 36, colors: 85, dark: 45 }), step('softBloom', { amount: 40, size: 60, threshold: 40 })],
    knobs: [[1, 'amount', 'Lights'], [1, 'size', 'Size'], [1, 'speed', 'Speed']],
  },
  {
    id: 'confettiDrop', label: 'Confetti drop', group: 'party',
    steps: [step('vibrance', { amount: 70, saturation: 10 }), step('confetti', { amount: 80, size: 150 }), step('beatFlash', { amount: 35, bpm: 120, decay: 40 })],
    knobs: [[1, 'amount', 'Confetti'], [1, 'size', 'Size'], [2, 'amount', 'Flash']],
  },
  {
    id: 'bassDrop', label: 'Bass drop', group: 'party',
    steps: [step('zoomPunch', { amount: 28, every: 0.94, blur: 70 }), step('rgbPulse', { amount: 55, bpm: 128, zoom: 30 }), step('colorPulse', { first: '#FF2E88', second: '#2E6BFF', speed: 1.07, amount: 55, snap: 60 })],
    knobs: [[0, 'amount', 'Punch'], [1, 'amount', 'Colour split'], [2, 'amount', 'Lights']], time: 0.05,
  },
  {
    id: 'neonFloor', label: 'Neon floor', group: 'party',
    steps: [step('neonEdges', { amount: 100, width: 5, glow: 50, dark: 85 }), step('hueCycle', { speed: 0.5, spread: 80, color: 140 }), step('beatPulse', { amount: 16, bpm: 120 })],
    knobs: [[0, 'glow', 'Glow'], [1, 'speed', 'Colours'], [2, 'amount', 'Pulse']],
  },

  // ───────────── Anime ─────────────
  {
    id: 'openingTheme', label: 'Opening theme', group: 'anime',
    steps: [step('chillShake', { horizontal: 110, vertical: 90, bpm: 100 }), filter('animeSky', 90), step('petals', { amount: 65, size: 160 }), step('softBloom', { amount: 45, size: 70, threshold: 40 })],
    knobs: [[0, 'horizontal', 'Sway'], [2, 'amount', 'Petals'], [3, 'amount', 'Glow']], time: 0.9,
  },
  {
    id: 'powerUp', label: 'Power up', group: 'anime',
    steps: [step('autoShake', { position: 24, rotation: 1, rate: 16, blur: 30 }), step('richContrast', { amount: 70, color: 60 }), step('focusLines', { amount: 75, opening: 48, width: 120, color: '#FFF3C0' })],
    knobs: [[2, 'amount', 'Lines'], [2, 'opening', 'Opening'], [0, 'position', 'Shake']],
  },
  {
    id: 'inkBattle', label: 'Ink battle', group: 'anime',
    steps: [step('mangaInk', { blacks: 45, hatching: 45, weight: 5 }), step('rushLines', { amount: 60, width: 130, clear: 45, color: '#FFFFFF' }), step('jitter', { position: 8, rotation: 0.4, rate: 10 })],
    knobs: [[0, 'blacks', 'Blacks'], [1, 'amount', 'Lines'], [2, 'position', 'Jitter']],
  },
  {
    id: 'finalBlow', label: 'Final blow', group: 'anime',
    steps: [step('duotone', { dark: '#14040A', light: '#FF3B2E', contrast: 70 }), step('impactBurst', { size: 90, spikes: 20, rate: 1, color: '#FFF6E0' }), step('focusLines', { amount: 80, opening: 40, color: '#000000', width: 140 })],
    knobs: [[1, 'size', 'Burst'], [2, 'amount', 'Lines'], [0, 'amount', 'Colour']], time: 0.14,
  },
  {
    id: 'rooftopWind', label: 'Rooftop wind', group: 'anime',
    steps: [step('celShade', { shadow: 45, strength: 55, highlight: 45, weight: 2.5 }), filter('animeSky', 70), step('cloudBank', { amount: 24, size: 130, speed: 120 })],
    knobs: [[0, 'strength', 'Shading'], [2, 'amount', 'Clouds'], [1, 'intensity', 'Colour']],
  },

  // ───────────── Travel ─────────────
  {
    id: 'goldenCoast', label: 'Golden coast', group: 'travel',
    steps: [filter('goldenHour', 80), step('sunRays', { amount: 70, length: 65, threshold: 60 }), step('lensFlare', { amount: 45, size: 80, ghosts: 60 })],
    knobs: [[1, 'amount', 'Rays'], [2, 'amount', 'Flare'], [0, 'intensity', 'Colour']],
  },
  {
    id: 'modelTown', label: 'Model town', group: 'travel',
    steps: [step('tiltShift', { radius: 45, position: 60, width: 18, softness: 45, miniature: 80 }), step('stopMotion', { rate: 10, movement: 0, slips: 0, flicker: 15 })],
    knobs: [[0, 'position', 'Position'], [0, 'radius', 'Blur'], [0, 'miniature', 'Colour']],
  },
  {
    id: 'windowSeat', label: 'Window seat', group: 'travel',
    steps: [filter('alpine', 75), step('cloudBank', { amount: 42, size: 160, speed: 60 }), step('lightLeak', { amount: 35, size: 40, color: '#FFD9A0', color2: '#FFB08A' }), step('vignette', { amount: 30, size: 65, feather: 80 })],
    knobs: [[1, 'amount', 'Clouds'], [2, 'amount', 'Light'], [0, 'intensity', 'Colour']],
  },
  {
    id: 'deepJungle', label: 'Deep jungle', group: 'travel',
    steps: [step('handheld', { amount: 30, tilt: 1 }), filter('moss', 85), step('dustMotes', { amount: 60, size: 130, beams: 90, color: '#EAF5C8' }), step('softBloom', { amount: 35, size: 60, threshold: 45 })],
    knobs: [[2, 'beams', 'Beams'], [2, 'amount', 'Dust'], [0, 'amount', 'Camera']],
  },
  {
    id: 'firstSnow', label: 'First snow', group: 'travel',
    steps: [filter('nordic', 80), step('snowfall', { amount: 70, size: 150, softness: 60 }), step('softBloom', { amount: 40, size: 70, threshold: 40, warmth: -10 })],
    knobs: [[1, 'amount', 'Snow'], [1, 'wind', 'Wind'], [0, 'intensity', 'Colour']],
  },

  // ───────────── Text ─────────────
  {
    id: 'neonSign', label: 'Neon sign', group: 'text', subject: 'text',
    steps: [step('neonTube', { color: '#FF2FA0', width: 9, glow: 45, strength: 110, flicker: 35 }), step('outerGlow', { color: '#FF2FA0', size: 200, strength: 28 })],
    knobs: [[0, 'color', 'Tube'], [0, 'flicker', 'Flicker'], [1, 'strength', 'Glow']],
  },
  {
    id: 'chromeSheen', label: 'Chrome sheen', group: 'text', subject: 'text', time: 0.62,
    steps: [step('gradientFill', { color: '#F7FAFF', color2: '#5C6C86', angle: 90, length: 55, detail: 0 }), step('bevel', { size: 14, strength: 100, softness: 10 }), step('shineSweep', { amount: 100, width: 24 }), step('dropShadow', { color: '#0A1020', opacity: 60, distance: 10, blur: 18 })],
    knobs: [[2, 'speed', 'Sheen'], [1, 'size', 'Edge'], [0, 'color2', 'Metal']],
  },
  {
    id: 'comicPop', label: 'Comic pop', group: 'text', subject: 'text',
    steps: [step('gradientFill', { color: '#FFE44D', color2: '#FF8A1F', angle: 90, length: 80, detail: 0 }), step('border', { color: '#14172B', width: 9 }), step('extrude', { color: '#E0322F', depth: 26, angle: 55, shading: 45 }), step('border', { color: '#FFFFFF', width: 7 })],
    knobs: [[2, 'depth', 'Depth'], [2, 'color', 'Block'], [0, 'color', 'Fill']],
  },
  {
    id: 'burningEdge', label: 'Burning edge', group: 'text', subject: 'text',
    steps: [step('gradientFill', { color: '#FFF0B0', color2: '#FF6A14', angle: 90, length: 70, detail: 0 }), step('roughEdges', { amount: 13, size: 40, paper: 5, color: '#FFB040', redraw: 6 }), step('powerAura', { amount: 80, reach: 55, color: '#FF5A0A', core: '#FFE9A0' })],
    knobs: [[2, 'reach', 'Flames'], [1, 'amount', 'Bite'], [2, 'color', 'Fire']],
  },
  {
    id: 'projection', label: 'Projection', group: 'text', subject: 'text', time: 0.8,
    steps: [step('hologram', { amount: 100, color: '#3FD0FF', lines: 60, size: 11, clear: 45, glitch: 60 }), step('outerGlow', { color: '#2FB4FF', size: 80, strength: 110 }), step('chromaticAberration', { amount: 7 })],
    knobs: [[0, 'color', 'Light'], [0, 'glitch', 'Glitch'], [1, 'strength', 'Glow']],
  },
  {
    id: 'goldFoil', label: 'Gold foil', group: 'text', subject: 'text', time: 0.62,
    steps: [step('gradientFill', { color: '#FFF3B8', color2: '#B8791B', angle: 70, length: 60, detail: 0 }), step('bevel', { size: 12, strength: 100, softness: 15 }), step('shineSweep', { amount: 90, width: 18, color: '#FFFBE0' }), step('dropShadow', { color: '#2A1600', opacity: 55, distance: 10, blur: 16 })],
    knobs: [[2, 'speed', 'Shine'], [1, 'size', 'Edge'], [0, 'color2', 'Gold']],
  },
  {
    id: 'liveWire', label: 'Live wire', group: 'text', subject: 'text',
    steps: [step('innerGlow', { color: '#8FD0FF', size: 40, strength: 90 }), step('electricOutline', { amount: 90, reach: 34, width: 150, color: '#46A6FF' }), step('outerGlow', { color: '#2A6BFF', size: 90, strength: 100 })],
    knobs: [[1, 'amount', 'Sparks'], [1, 'reach', 'Reach'], [1, 'color', 'Colour']],
  },
  {
    id: 'stickerSheet', label: 'Sticker sheet', group: 'text', subject: 'text',
    steps: [step('gradientFill', { color: '#FF5FA2', color2: '#7A5CFF', angle: 45, length: 100, detail: 0 }), step('sticker', { color: '#FFFFFF', width: 16, shadow: 50, sheen: 35 }), step('stopMotion', { rate: 5, movement: 6, slips: 20, flicker: 0, hideEdges: 0 })],
    knobs: [[1, 'width', 'Border'], [0, 'color', 'First colour'], [0, 'color2', 'Second colour']],
  },
];

/** The effect a step describes, new. */
export function effectFrom({ type, preset = null, params = {} }: EffectStep): Effect {
  const effect = createEffect(type, preset);
  for (const [key, value] of Object.entries(params)) {
    const animatable = effect.params[key];
    if (animatable && typeof animatable.value === typeof value) animatable.value = value;
  }
  return effect;
}
