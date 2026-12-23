// Serves an exported build and opens it in Chromium. Shared by the harness scripts.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, '../..');
const wasm = path.join(repo, 'node_modules/canvaskit-wasm/bin/full/canvaskit.wasm');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
};

/** Messages that come from the harness itself: no dev server, software GL. */
const NOISE = ['WebSocket connection to', 'GL Driver Message', 'swiftshader'];

function loadPlaywright() {
  const roots = [path.join(repo, 'package.json')];
  try {
    roots.push(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'x.js'));
  } catch {
    // Only the local copy is tried.
  }
  for (const root of roots) {
    try {
      return createRequire(root)('playwright');
    } catch {
      // Try the next place.
    }
  }
  throw new Error('Playwright was not found. Install it globally: npm i -g playwright');
}

export async function serve(dir) {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = name === '/canvaskit.wasm' ? wasm : path.join(dir, path.normalize(name));
    if (!file.startsWith(dir) && file !== wasm) return res.writeHead(403).end();
    if (name === '/') file = path.join(dir, 'index.html');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

/** Edge to edge on Android: room for the status bar and the gesture bar, dp. */
const INSETS = { top: 34, topMax: 34, bottom: 22, bottomMax: 22 };

/** A phone-sized page of the app. `log` collects console errors and page errors. */
export async function openApp({ dir = '/tmp/mc-web', width = 392, height = 850, scale = 2 } = {}) {
  const { chromium } = loadPlaywright();
  const server = await serve(dir);
  const browser = await chromium.launch({
    args: ['--disable-component-update', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    hasTouch: true,
  });
  const page = await context.newPage();
  // React's development build writes the props of every component into the browser's performance log. With a Skia picture
  // among them that is all of CanvasKit: gigabytes, until the tab crashes. A release build has no such log.
  await page.addInitScript(() => { console.timeStamp = undefined; });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS });
  const log = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    if (!NOISE.some((n) => m.text().includes(n))) log.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => log.push(`[pageerror] ${e.stack ?? e.message}`));
  page.on('requestfailed', (r) => log.push(`[request] ${r.url()} ${r.failure()?.errorText}`));
  // Files of the in-memory file system (shims/expo-file-system-native.ts).
  await page.route('**/__fs/**', async (route) => {
    const data = await page.evaluate((uri) => globalThis.__harnessFiles?.read(uri) ?? null, route.request().url());
    if (data === null) return route.fulfill({ status: 404 });
    return route.fulfill({ body: Buffer.from(data, 'base64') });
  });
  await page.goto(server.url);
  // The browser's own focus ring would hide how fields look on a phone.
  await page.addStyleTag({ content: '*:focus { outline: none !important; }' });
  return {
    page,
    log,
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}
