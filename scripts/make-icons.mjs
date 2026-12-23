// Draws the MotionCut icon set and writes the PNGs into assets/.
//
//   npm run icons
//
// The renderer (@resvg/resvg-js) is only needed here, so it is not an app dependency:
// the script installs it into a temp folder the first time it runs.
//
// The mark: a keyframe diamond cut in two by a playhead. The halves have slipped apart
// along the cut, one cyan and one green, and the round eye in the middle belongs to a
// chameleon: one engine, two skins.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESVG = '@resvg/resvg-js@2.6.2';
const SIZE = 1024;
const C = SIZE / 2;

const BG = '#0F0F0F';
const CYAN = '#22E1E6';
const GREEN = '#3DDC84';
const WHITE = '#FFFFFF';

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');

function loadResvg() {
  const dir = join(tmpdir(), 'motioncut-icon-renderer');
  if (!existsSync(join(dir, 'node_modules', '@resvg', 'resvg-js'))) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"private":true}\n');
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--silent', RESVG], {
      cwd: dir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
  }
  return createRequire(join(dir, 'package.json'))('@resvg/resvg-js').Resvg;
}

/** Polygon with every corner rounded. Each point is [x, y, cornerRadius]. */
function roundedPolygon(points) {
  const n = points.length;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = points[(i + n - 1) % n];
    const [x, y, r] = points[i];
    const [nx, ny] = points[(i + 1) % n];
    const inLen = Math.hypot(px - x, py - y);
    const outLen = Math.hypot(nx - x, ny - y);
    const ux = (px - x) / inLen;
    const uy = (py - y) / inLen;
    const vx = (nx - x) / outLen;
    const vy = (ny - y) / outLen;
    const half = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) / 2;
    const cut = Math.min(r / Math.tan(half), inLen / 2, outLen / 2);
    const radius = cut * Math.tan(half);
    const sweep = ux * vy - uy * vx < 0 ? 1 : 0;
    const f = (v) => v.toFixed(2);
    parts.push(
      `${i === 0 ? 'M' : 'L'}${f(x + ux * cut)} ${f(y + uy * cut)}`,
      `A${f(radius)} ${f(radius)} 0 0 ${sweep} ${f(x + vx * cut)} ${f(y + vy * cut)}`,
    );
  }
  return `${parts.join(' ')} Z`;
}

/**
 * The mark, centred on the canvas.
 * `mono` draws it as one flat colour for Android's themed icons.
 */
function mark(scale, { mono = false } = {}) {
  const R = 330; // half diagonal of the diamond
  const gap = 23; // half width of the cut
  const slip = 46; // how far each half slides along the cut
  const eye = 118;

  // Right half, as if the cut were at x = 0. The left half is its mirror image.
  const half = (dir) =>
    roundedPolygon([
      [dir * gap, -(R - gap), 20],
      [dir * R, 0, 52],
      [dir * gap, R - gap, 20],
    ]);

  const left = mono ? WHITE : 'url(#cyan)';
  const right = mono ? WHITE : 'url(#green)';

  return `
    <defs>
      <linearGradient id="cyan" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#5CF3F2"/><stop offset="0.55" stop-color="${CYAN}"/><stop offset="1" stop-color="#12B9D6"/>
      </linearGradient>
      <linearGradient id="green" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6BF0A4"/><stop offset="0.5" stop-color="${GREEN}"/><stop offset="1" stop-color="#1FB56A"/>
      </linearGradient>
      <mask id="eye" maskUnits="userSpaceOnUse" x="-600" y="-600" width="1200" height="1200">
        <rect x="-600" y="-600" width="1200" height="1200" fill="#fff"/>
        <circle r="${eye}" fill="#000"/>
      </mask>
    </defs>
    <g transform="translate(${C} ${C}) scale(${scale})">
      <g mask="url(#eye)">
        <path d="${half(-1)}" transform="translate(0 ${-slip})" fill="${left}"/>
        <path d="${half(1)}" transform="translate(0 ${slip})" fill="${right}"/>
      </g>
      <circle r="${eye * 0.5}" fill="${WHITE}"/>
    </g>`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`;

const background = `
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.42" r="0.75">
      <stop offset="0" stop-color="#1D2021"/><stop offset="1" stop-color="${BG}"/>
    </radialGradient>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" fill="url(#bg)"/>`;

// Android shows only the middle 72 of an adaptive icon's 108 units and guarantees a circle
// 66 units wide, so the mark is smaller there than in the plain icon.
const files = {
  'icon.png': svg(background + mark(1.12)),
  'adaptive-foreground.png': svg(mark(0.74)),
  'adaptive-background.png': svg(background),
  'adaptive-monochrome.png': svg(mark(0.74, { mono: true })),
  'splash-icon.png': svg(mark(1.15)),
};

const Resvg = loadResvg();
mkdirSync(assetsDir, { recursive: true });
for (const [name, source] of Object.entries(files)) {
  const png = new Resvg(source, { fitTo: { mode: 'original' } }).render().asPng();
  writeFileSync(join(assetsDir, name), png);
  console.log(`assets/${name}  ${(png.length / 1024).toFixed(0)} KB`);
}
