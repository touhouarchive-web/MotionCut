import type { ID, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import {
  AMBER, CORAL, createKit, FALL, GREEN, HOLD, IN, IN_OUT, INK, type Key, type Kit, LINEAR, OUT, PAPER, POP, RISE, SKY, VIOLET,
} from './elementKit';
import { corner, line, polyline, smooth } from './paths';

/**
 * Ready-made animated elements. Each is drawn by code from ordinary shape and
 * text layers and arrives as one group, so everything in it can be opened,
 * recoloured, retimed and rewritten.
 */
export type ElementDef = {
  id: string;
  label: string;
  hint: string;
  icon: string;
  color: string;
  /** Seconds. */
  duration: number;
  /** Adds the parts to the kit, back to front. */
  build: (kit: Kit) => void;
};

/** Fades in over `inTime` and out again before the element ends. */
const fadeInOut = (duration: number, delay = 0, inTime = 0.3, outTime = 0.35): Key[] => [
  [delay, 0, OUT],
  [delay + inTime, 1, LINEAR],
  [duration - outTime, 1, IN],
  [duration, 0],
];

function lowerThird({ shape, text, halfW, halfH, duration }: Kit): void {
  const width = Math.min(760, halfW * 2 - 120);
  const left = -halfW + 60;
  const y = halfH * 0.62;
  const outAt = duration - 0.5;
  // Width and position share their easing, so the left edge stands still while the panel grows.
  const grow = (from: number, w: number, x0: number): { w: Key[]; x: Key[] } => ({
    w: [[from, 0, OUT], [from + 0.6, w, LINEAR], [outAt, w, IN], [duration, 0]],
    x: [[from, x0, OUT], [from + 0.6, x0 + w / 2, LINEAR], [outAt, x0 + w / 2, IN], [duration, x0]],
  });
  const panel = grow(0.1, width, left);
  shape({ name: 'Panel', fill: `${INK}E6`, h: 168, w: panel.w, x: panel.x, y });
  const bar = grow(0, 14, left);
  shape({ name: 'Accent', fill: GREEN, h: 168, w: bar.w, x: bar.x, y });
  const x = left + 7 + width / 2;
  text({ name: 'Name', text: 'Your name', font: 'Montserrat', size: 58, bold: true, x: [[0.35, x - 40, OUT], [0.9, x]], y: y - 30, opacity: fadeInOut(duration - 0.3, 0.35) });
  text({ name: 'Role', text: 'What you do', font: 'Montserrat', size: 34, color: '#C9D0DB', x: [[0.45, x - 40, OUT], [1, x]], y: y + 38, opacity: fadeInOut(duration - 0.3, 0.45) });
}

function titleCard({ shape, text, duration }: Kit): void {
  text({ name: 'Title', text: 'BIG TITLE', font: 'Bebas Neue', size: 170, spacing: 6, y: [[0, 40, OUT], [0.7, -50]], opacity: fadeInOut(duration) });
  shape({
    name: 'Line',
    path: line(-260, 60, 260, 60),
    stroke: AMBER,
    strokeWidth: 10,
    trimStart: [[0, 0.5, OUT], [0.3, 0.5, OUT], [0.9, 0, LINEAR], [duration - 0.5, 0, IN], [duration - 0.1, 0.5]],
    trimEnd: [[0, 0.5, OUT], [0.3, 0.5, OUT], [0.9, 1, LINEAR], [duration - 0.5, 1, IN], [duration - 0.1, 0.5]],
  });
  text({ name: 'Subtitle', text: 'A line that says more', size: 46, color: '#D7DCE5', y: [[0.45, 150, OUT], [1, 120]], opacity: fadeInOut(duration, 0.45) });
}

function countdown({ shape, text, frame }: Kit): void {
  shape({ name: 'Disc', kind: 'ellipse', w: 380, h: 380, fill: `${INK}B3`, scale: [[0, 0.6, POP], [0.35, 1]], opacity: [[0, 0, OUT], [0.2, 1]] });
  shape({ name: 'Track', kind: 'ellipse', w: 380, h: 380, stroke: '#FFFFFF33', strokeWidth: 22 });
  shape({
    name: 'Ring',
    kind: 'ellipse',
    w: 380,
    h: 380,
    rotation: -90,
    stroke: CORAL,
    strokeWidth: 22,
    trimEnd: [0, 1, 2].flatMap((s): Key[] => [[s, 1, LINEAR], [s + 1 - frame, 0, HOLD]]),
  });
  ['3', '2', '1'].forEach((digit, i) => {
    // Keyframe times are the layer's own, and each digit is a layer of one second.
    text({ name: `Number ${digit}`, text: digit, font: 'Anton', size: 210, from: i, to: i + 1, scale: [[0, 1.5, OUT], [0.3, 1, LINEAR], [0.8, 1, IN], [1, 0.7]], opacity: [[0, 0, OUT], [0.15, 1, LINEAR], [0.8, 1, IN], [1, 0]] });
  });
}

function burst({ shape }: Kit): void {
  const colors = [AMBER, CORAL, PAPER];
  const rays = 12;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const long = i % 2 === 0;
    const r1 = 90;
    const r2 = long ? 330 : 250;
    shape({
      name: `Ray ${i + 1}`,
      path: line(Math.cos(a) * r1, Math.sin(a) * r1, Math.cos(a) * r2, Math.sin(a) * r2),
      stroke: colors[i % colors.length]!,
      strokeWidth: long ? 16 : 11,
      trimEnd: [[0, 0, OUT], [0.45, 1]],
      trimStart: [[0.12, 0, OUT], [0.75, 1]],
      opacity: [[0.6, 1, LINEAR], [0.8, 0]],
    });
  }
}

function arrow({ shape, rig, follow, duration }: Kit): void {
  // The whole arrow sways a little after it has been drawn.
  const hand = rig({ name: 'Sway', rotation: [[0.7, 0, IN_OUT], [1.3, -4, IN_OUT], [1.9, 3, IN_OUT], [2.5, -2, IN_OUT], [3, 0]] });
  const fade: Key[] = [[duration - 0.3, 1, IN], [duration, 0]];
  const shaft = shape({
    name: 'Shaft',
    path: { closed: false, nodes: [{ ...corner(-280, 170), outX: 40, outY: -230 }, { ...corner(230, -90), inX: -230, inY: -150 }] },
    stroke: CORAL,
    strokeWidth: 26,
    trimEnd: [[0, 0, IN_OUT], [0.55, 1]],
    opacity: fade,
  });
  const head = shape({
    name: 'Head',
    // Both barbs lie 38 degrees off the direction in which the shaft arrives.
    path: polyline([[112, -75], [234, -87], [196, -204]]),
    stroke: CORAL,
    strokeWidth: 26,
    trimStart: [[0.5, 0.5, OUT], [0.8, 0]],
    trimEnd: [[0.5, 0.5, OUT], [0.8, 1]],
    opacity: [[0, 0, HOLD], [0.5, 1, LINEAR], ...fade],
  });
  follow(shaft, hand);
  follow(head, hand);
}

function callout({ shape, text, duration }: Kit): void {
  const fade = fadeInOut(duration, 0, 0.15);
  shape({ name: 'Ripple', kind: 'ellipse', w: [[0, 30, OUT], [0.8, 130]], h: [[0, 30, OUT], [0.8, 130]], x: -260, y: 190, stroke: SKY, strokeWidth: 6, opacity: [[0, 1, OUT], [0.8, 0]] });
  shape({ name: 'Dot', kind: 'ellipse', w: 40, h: 40, x: -260, y: 190, fill: SKY, scale: [[0, 0, POP], [0.35, 1]], opacity: fade });
  shape({ name: 'Leader', path: polyline([[-260, 190], [-120, 20], [340, 20]]), stroke: PAPER, strokeWidth: 7, trimEnd: [[0.2, 0, IN_OUT], [0.85, 1]], opacity: fade });
  // Centred over the flat part of the line.
  const x = 110;
  text({ x, name: 'Label', text: 'Look at this', size: 60, bold: true, y: [[0.6, 10, OUT], [1.05, -28]], opacity: fadeInOut(duration, 0.6) });
  text({ x, name: 'Detail', text: 'Add a short note', size: 36, color: '#C9D0DB', y: [[0.7, 30, OUT], [1.15, 62]], opacity: fadeInOut(duration, 0.7) });
}

function pulse({ shape, duration }: Kit): void {
  [0, 0.4, 0.8].forEach((delay, i) => {
    const size: Key[] = [[delay, 60, RISE], [delay + 1.6, 620]];
    shape({ name: `Ring ${i + 1}`, kind: 'ellipse', w: size, h: size, stroke: [SKY, VIOLET, SKY][i]!, strokeWidth: [[delay, 26, LINEAR], [delay + 1.6, 6]], opacity: [[0, 0, HOLD], [delay, 1, LINEAR], [Math.min(duration, delay + 1.6), 0]] });
  });
  shape({ name: 'Core', kind: 'ellipse', w: 64, h: 64, fill: PAPER, scale: [[0, 0, POP], [0.3, 1, IN_OUT], [0.9, 1.2, IN_OUT], [1.5, 1, LINEAR], [duration - 0.3, 1, IN], [duration, 0]] });
}

function badge({ shape, text, duration }: Kit): void {
  const pop: Key[] = [[0, 0, POP], [0.45, 1, LINEAR], [duration - 0.3, 1, IN], [duration, 0]];
  shape({ name: 'Seal', kind: 'star', points: 18, inner: 0.88, w: 400, h: 400, fill: VIOLET, fill2: CORAL, fillAngle: 60, scale: pop, rotation: [[0, -40, LINEAR], [duration, 80]] });
  shape({ name: 'Inner ring', kind: 'ellipse', w: 300, h: 300, stroke: '#FFFFFF99', strokeWidth: 5, scale: pop });
  text({ name: 'Word', text: 'NEW', font: 'Bangers', size: 120, spacing: 4, scale: [[0.15, 0, POP], [0.6, 1, LINEAR], [duration - 0.3, 1, IN], [duration, 0]], rotation: -8 });
}

function progress({ shape, text, duration }: Kit): void {
  const width = 640;
  const fade = fadeInOut(duration, 0, 0.25, 0.3);
  const doneAt = duration - 0.6;
  shape({ name: 'Track', w: width, h: 34, radius: 17, y: 30, fill: '#FFFFFF33', opacity: fade });
  const steps: [number, number][] = [[0.2, 0.06], [0.9, 0.38], [1.5, 0.52], [2.3, 0.86], [doneAt, 1]];
  shape({
    name: 'Bar',
    h: 34,
    radius: 17,
    y: 30,
    fill: GREEN,
    fill2: SKY,
    fillAngle: 0,
    w: steps.map(([t, p]): Key => [t, width * p, IN_OUT]),
    x: steps.map(([t, p]): Key => [t, (-width + width * p) / 2, IN_OUT]),
    opacity: fade,
  });
  text({ name: 'Label', text: 'Loading', size: 46, bold: true, y: -40, opacity: fade });
}

function marker({ shape, text, duration }: Kit): void {
  shape({ name: 'Marker', path: line(-300, 6, 300, -6), stroke: '#FFC24BE6', strokeWidth: 104, trimEnd: [[0, 0, IN_OUT], [0.5, 1, LINEAR]], opacity: [[duration - 0.3, 1, IN], [duration, 0]] });
  text({ name: 'Words', text: 'Mark my words', font: 'Permanent Marker', size: 72, color: INK, y: [[0.3, 24, OUT], [0.75, 0]], opacity: fadeInOut(duration, 0.3) });
}

/** A repeatable pseudo-random number 0..1, so that the element looks the same every time. */
const scatter = (seed: number): number => {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

function confetti({ shape, duration }: Kit): void {
  const colors = [GREEN, CORAL, AMBER, VIOLET, SKY];
  for (let i = 0; i < 20; i++) {
    const side = (i / 19 - 0.5) * 2;
    const reach = 120 + 380 * scatter(i);
    const top = -(160 + 300 * scatter(i + 40));
    const peak = 0.5 + 0.25 * scatter(i + 80);
    const round = i % 4 === 0;
    const size = 20 + 18 * scatter(i + 120);
    shape({
      name: `Piece ${i + 1}`,
      kind: round ? 'ellipse' : 'rectangle',
      w: round ? size : size * 1.6,
      h: size,
      radius: round ? undefined : 4,
      fill: colors[i % colors.length]!,
      x: [[0, 0, RISE], [duration, side * reach]],
      y: [[0, 60, RISE], [peak, top, FALL], [duration, 460]],
      rotation: [[0, 0, LINEAR], [duration, (scatter(i + 160) - 0.5) * 1400]],
      scale: [[0, 0, OUT], [0.12, 1]],
      opacity: [[duration - 0.4, 1, LINEAR], [duration, 0]],
    });
  }
}

function speechBubble({ shape, text, rig, follow, duration }: Kit): void {
  // Everything grows out of the tip of the tail.
  const tip = { x: -190, y: 210 };
  const grow = rig({ name: 'Tip', ...tip, scale: [[0, 0, POP], [0.4, 1, LINEAR], [duration - 0.25, 1, IN], [duration, 0]] });
  const local = (x: number, y: number) => ({ x: x - tip.x, y: y - tip.y });
  const tail = shape({ name: 'Tail', path: polyline([[tip.x, tip.y], [-130, 90], [-20, 90]], true), fill: PAPER });
  // A path is centred on its own box when it is created; move that centre into the rig's space.
  tail.transform.x.value -= grow.transform.x.value;
  tail.transform.y.value -= grow.transform.y.value;
  const body = shape({ name: 'Bubble', w: 600, h: 230, radius: 60, fill: PAPER, ...local(0, -10) });
  const words = text({ name: 'Words', text: 'Say something', font: 'Fredoka', size: 66, bold: true, color: INK, ...local(0, -10) });
  for (const part of [tail, body, words]) follow(part, grow);
}

function viewfinder({ shape, text, halfW, halfH, duration }: Kit): void {
  const x = halfW - 90;
  const y = halfH - 90;
  const arm = 110;
  const corners: [string, number, number][] = [['Top left', -1, -1], ['Top right', 1, -1], ['Bottom right', 1, 1], ['Bottom left', -1, 1]];
  corners.forEach(([name, sx, sy], i) => {
    shape({
      name,
      path: polyline([[sx * (x - arm), sy * y], [sx * x, sy * y], [sx * x, sy * (y - arm)]]),
      stroke: PAPER,
      strokeWidth: 8,
      trimStart: [[i * 0.06, 0.5, OUT], [i * 0.06 + 0.45, 0]],
      trimEnd: [[i * 0.06, 0.5, OUT], [i * 0.06 + 0.45, 1]],
      opacity: fadeInOut(duration, i * 0.06, 0.1),
    });
  });
  const blink: Key[] = [];
  for (let t = 0; t < duration - 0.01; t += 0.5) blink.push([t, blink.length % 2 === 0 ? 1 : 0, HOLD]);
  shape({ name: 'Record light', kind: 'ellipse', w: 30, h: 30, fill: CORAL, x: -x + 60, y: -y + 62, opacity: blink });
  text({ name: 'Record text', text: 'REC', font: 'JetBrains Mono', size: 40, bold: true, x: -x + 132, y: -y + 62, opacity: fadeInOut(duration) });
}

function underline({ shape, text, duration }: Kit): void {
  text({ name: 'Words', text: 'Really good', font: 'Caveat', size: 130, bold: true, y: -20, scale: [[0, 0.8, POP], [0.35, 1]], opacity: fadeInOut(duration, 0, 0.2) });
  const wave = { closed: false, nodes: [smooth(-290, 70, 40, -30), smooth(-100, 66, 50, 26), smooth(100, 66, 50, -26), smooth(290, 60, 40, 24)] };
  shape({ name: 'Scribble', path: wave, stroke: GREEN, strokeWidth: 16, trimEnd: [[0.3, 0, IN_OUT], [0.95, 1]], opacity: [[duration - 0.3, 1, IN], [duration, 0]] });
}

export const ELEMENTS: ElementDef[] = [
  { id: 'lowerThird', label: 'Name bar', hint: 'Name and role, low on the left', icon: 'lucide:id-card', color: GREEN, duration: 4, build: lowerThird },
  { id: 'titleCard', label: 'Title card', hint: 'A title with a line and a subtitle', icon: 'lucide:heading-1', color: AMBER, duration: 4, build: titleCard },
  { id: 'countdown', label: 'Countdown', hint: '3, 2, 1 in a ring', icon: 'lucide:hourglass', color: CORAL, duration: 3, build: countdown },
  { id: 'burst', label: 'Burst', hint: 'Lines shooting outwards', icon: 'lucide:sparkles', color: AMBER, duration: 0.9, build: burst },
  { id: 'arrow', label: 'Drawn arrow', hint: 'An arrow that draws itself', icon: 'lucide:arrow-up-right', color: CORAL, duration: 3, build: arrow },
  { id: 'callout', label: 'Call-out', hint: 'A dot, a line and a note', icon: 'lucide:map-pin', color: SKY, duration: 4, build: callout },
  { id: 'pulse', label: 'Pulse rings', hint: 'Rings spreading from a point', icon: 'lucide:target', color: VIOLET, duration: 2.4, build: pulse },
  { id: 'badge', label: 'Badge', hint: 'A turning seal with a word', icon: 'lucide:badge', color: VIOLET, duration: 3, build: badge },
  { id: 'progress', label: 'Progress bar', hint: 'A bar that fills up', icon: 'lucide:loader', color: GREEN, duration: 3.6, build: progress },
  { id: 'marker', label: 'Marker', hint: 'Words with a highlighter behind', icon: 'lucide:highlighter', color: AMBER, duration: 3, build: marker },
  { id: 'underline', label: 'Underline', hint: 'Words with a scribbled line', icon: 'lucide:underline', color: GREEN, duration: 3, build: underline },
  { id: 'confetti', label: 'Confetti', hint: 'A pop of coloured pieces', icon: 'lucide:party-popper', color: CORAL, duration: 2.2, build: confetti },
  { id: 'speechBubble', label: 'Speech bubble', hint: 'Pops out of its tail', icon: 'lucide:message-square', color: PAPER, duration: 3, build: speechBubble },
  { id: 'viewfinder', label: 'Viewfinder', hint: 'Camera corners and a record light', icon: 'lucide:scan', color: PAPER, duration: 4, build: viewfinder },
];

/** The parts of an element, back to front, starting at 0. */
export function buildElement(def: ElementDef, size: { width: number; height: number }, fps: number): Layer[] {
  const layers: Layer[] = [];
  def.build(createKit(size, fps, def.duration, layers));
  return layers;
}

/** Adds an element at `time` as one group and one undo step. Returns the group's id. */
export function insertElement(elementId: string, time: number): ID | null {
  const def = ELEMENTS.find((e) => e.id === elementId);
  const store = useProjectStore.getState();
  const comp = store.project && store.activeCompId ? store.project.comps[store.activeCompId] : null;
  if (!def || !store.project || !comp) return null;
  const parts = buildElement(def, comp, store.project.fps);
  store.beginGesture();
  try {
    const ids = store.pasteLayers(parts, time);
    if (ids.length === 0) return null;
    // Ungrouped parts are still better than nothing.
    return store.groupLayers(ids, { name: def.label }) ?? ids[0] ?? null;
  } finally {
    store.endGesture();
  }
}
