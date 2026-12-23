// Drives the real app in Chromium and takes screenshots for UI review.
//   bash dev/web/build.sh && node dev/web/shoot.mjs [part of a step name, ...]
// Output: /tmp/mc-shots/NN-name.png, plus console errors on stdout.
// Environment: MC_WIDTH, MC_HEIGHT (dp), MC_SHOTS (output folder), MC_WEB (build folder).
import fs from 'node:fs';
import path from 'node:path';

import { openApp } from './browser.mjs';

const OUT = process.env.MC_SHOTS ?? '/tmp/mc-shots';
const filters = (process.argv[2] ?? '').split(',').filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });

const { page, log, close } = await openApp({
  dir: process.env.MC_WEB ?? '/tmp/mc-web',
  width: Number(process.env.MC_WIDTH ?? 392),
  height: Number(process.env.MC_HEIGHT ?? 850),
});
const id = (testID) => page.locator(`[data-testid="${testID}"]`).last();
const label = (text) => page.getByLabel(text, { exact: true }).last();
const settle = (ms = 450) => page.waitForTimeout(ms);
let count = 0;
let failures = 0;

async function shot(name) {
  count += 1;
  await settle();
  await page.screenshot({ path: path.join(OUT, `${String(count).padStart(2, '0')}-${name}.png`) });
  report(name);
}

const seen = new Set();
/** Each distinct console message once, with the step that first caused it. */
function report(where) {
  for (const line of log.splice(0)) {
    const text = line.replace(/\s*Require cycles are allowed[^]*$/, '').slice(0, 1200);
    if (!seen.has(text)) console.log(`${where}: ${text}`);
    seen.add(text);
  }
}

/** One step. A failing step is reported and the run goes on. */
async function step(name, run) {
  if (filters.length && !name.startsWith('open') && !filters.some((f) => name.includes(f))) return;
  try {
    await run();
  } catch (error) {
    failures += 1;
    console.log(`FAILED ${name}: ${String(error.message).split('\n').slice(0, 3).join(' ')}`);
    await page.screenshot({ path: path.join(OUT, `failed-${name}.png`) }).catch(() => undefined);
    report(name);
    await recover().catch(() => undefined);
  }
}

/** Shows an interface without tapping the switch, for steps that aren't about it. */
async function use(mode) {
  const changed = await page.evaluate((m) => {
    if (globalThis.__mc.mode.getState().mode === m) return false;
    globalThis.__mc.mode.getState().setMode(m);
    return true;
  }, mode);
  if (changed) await settle(1200);
}
/** Closes whatever a failed step left open: a layout forgets its panels when it goes away. */
async function recover() {
  if (await label('Pause').isVisible()) await label('Pause').dispatchEvent('click', {}, { timeout: 20_000 });
  const mode = await page.evaluate(() => {
    const { editor, project, mode: modes } = globalThis.__mc;
    editor.getState().select(null);
    if (editor.getState().fullscreen) editor.getState().toggle('fullscreen');
    if (project.getState().project) project.getState().closeComp();
    return modes.getState().mode;
  });
  // Long enough for the fade to end, or the old layout would simply stay.
  await use(mode === 'capcut' ? 'alight_motion' : 'capcut');
  await settle(1800);
  await use(mode);
  await settle(1800);
}

const tap = (locator) => locator.click({ timeout: 20_000 });

/** Selects a layer of the open composition by name, the way a tap does. */
const select = (name) =>
  page.evaluate((wanted) => {
    const { project, activeCompId } = globalThis.__mc.project.getState();
    const layer = Object.values(project.comps[activeCompId].layers).find((l) => l.name === wanted);
    if (!layer) throw new Error(`No layer named ${wanted}`);
    globalThis.__mc.editor.getState().select(layer.id);
    return layer.id;
  }, name);
/** The tick of the open CapCut panel, whichever kind of header it has. */
const closePanel = async () => {
  const tick = id('panel-done');
  await tap((await tick.isVisible()) ? tick : page.getByRole('button', { name: /^(Done|Close)$/ }).last());
  await settle(400);
};
const deselect = () => page.evaluate(() => globalThis.__mc.editor.getState().select(null));
const firstLayer = (type) =>
  page.evaluate((t) => {
    const { project, activeCompId } = globalThis.__mc.project.getState();
    return Object.values(project.comps[activeCompId].layers).find((l) => l.type === t)?.name;
  }, type);
/** What a layout switch must not touch. */
const state = () =>
  page.evaluate(() => {
    const p = globalThis.__mc.project.getState();
    const e = globalThis.__mc.editor.getState();
    const h = globalThis.__mc.history.getState();
    return JSON.stringify({
      revision: p.revision,
      comp: p.activeCompId,
      selected: e.selectedLayerIds,
      zoom: e.pxPerSecond,
      undo: h.canUndo,
      redo: h.canRedo,
    });
  });
async function switchTo(mode) {
  const before = await state();
  const other = id('alight-switch');
  const target = (await other.isVisible()) ? other : id(`layout-switch-${mode}`);
  // Without a GPU, playback leaves the page too busy for a simulated finger, so the press is sent directly.
  await target.dispatchEvent('click', {}, { timeout: 20_000 });
  await page.waitForTimeout(60);
  count += 1;
  await page.screenshot({ path: path.join(OUT, `${String(count).padStart(2, '0')}-switching-to-${mode}.png`) });
  await settle(900);
  const after = await state();
  if (before !== after) {
    failures += 1;
    console.log(`FAILED switch to ${mode} changed state:\n  before ${before}\n  after  ${after}`);
  }
}
/** Drags the timeline by `dx` px, which scrubs. */
async function scrub(testID, dx, dy = 40) {
  const box = await id(testID).boundingBox();
  if (!box) throw new Error(`${testID} is not on screen`);
  const x = box.x + box.width * 0.6;
  const y = box.y + Math.min(dy, box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) await page.mouse.move(x + (dx * i) / 10, y, { steps: 1 });
  await page.waitForTimeout(80);
  await page.mouse.up();
  await settle(700);
}

// ───────────── Home ─────────────
try {
  await id('home').waitFor({ timeout: 30_000 });
} catch {
  await page.screenshot({ path: path.join(OUT, 'failed-to-open.png') });
  report('open app');
  console.log('The app did not reach the home screen.');
  await close();
  process.exit(1);
}
await step('home', () => shot('home-empty'));
await step('home new project', async () => {
  await tap(id('new-project'));
  await shot('new-project-sheet');
  await tap(id('resolution'));
  await shot('new-project-resolution');
  await tap(page.getByText('1440p (2K)').last());
  await tap(id('clear-name'));
  await tap(id('aspect-custom'));
  await tap(id('background-transparent'));
  await shot('new-project-custom');
  await tap(id('background-colour'));
  await shot('new-project-colour');
  await page.evaluate(() => globalThis.__mcBack());
  await settle();
  await tap(id('new-project-sheet').getByRole('button', { name: /^(Done|Close)$/ }).last());
  await settle();
});
await step('home settings', async () => {
  await tap(id('open-settings'));
  await shot('settings-sheet');
  await tap(id('settings-sheet').getByRole('button', { name: /^(Done|Close)$/ }).last());
  await settle();
});
await step('open demo', async () => {
  await tap(id('open-demo'));
  await id('layout-switch-capcut').waitFor({ timeout: 15_000 });
  await settle(2000);
});

// ───────────── CapCut mode ─────────────
await step('capcut idle', async () => {
  await use('capcut');
  await shot('capcut-idle');
  await scrub('capcut-timeline', -190);
  await shot('capcut-scrubbed');
});
await step('capcut select', async () => {
  await select('Evening sky');
  await shot('capcut-main-clip-selected');
  const text = await firstLayer('text');
  if (text) {
    await select(text);
    await shot('capcut-text-selected');
  }
});
const PANELS = [
  [
    'Evening sky',
    ['animation', 'effects', 'mask', 'opacity', 'motionBlur', 'graphs', 'transform', 'shapeStyle', 'link', 'markers'],
  ],
  ['text', ['textEdit', 'textStyle', 'textAnimation']],
  ['Camera', ['camera']],
  ['none', ['effects', 'filters', 'adjust', 'stickers', 'ratio', 'background']],
];
for (const [layer, tools] of PANELS) {
  for (const tool of tools) {
    await step(`capcut panel ${tool}`, async () => {
      await use('capcut');
      if (layer === 'none') await deselect();
      else await select(layer === 'text' ? await firstLayer('text') : layer);
      await settle(250);
      await tap(id(`tool-${tool}`));
      await settle(700);
      await shot(`capcut-${layer === 'none' ? 'root' : 'panel'}-${tool}`);
      await closePanel();
    });
  }
}
await step('capcut menus', async () => {
  await use('capcut');
  await deselect();
  await settle(300);
  for (const tool of ['audio', 'text', 'overlay']) {
    await tap(id(`tool-${tool}`));
    await shot(`capcut-menu-${tool}`);
    await tap(id('dock-back'));
    await settle(250);
  }
  await tap(id('format'));
  await shot('capcut-format-sheet');
  await tap(id('format-sheet').getByRole('button', { name: /^(Done|Close)$/ }).last());
  await settle(300);
});
await step('capcut fullscreen', async () => {
  await use('capcut');
  await tap(id('fullscreen'));
  await shot('capcut-fullscreen');
  await tap(id('fullscreen-exit'));
  await settle(300);
});

await step('capcut photos and sound', async () => {
  await use('capcut');
  await deselect();
  const before = await page.evaluate(() => globalThis.__mc.project.getState().project);
  await page.evaluate(() => {
    const store = globalThis.__mc.project.getState();
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const g = canvas.getContext('2d');
    const add = (name, sky, ground) => {
      const fill = g.createLinearGradient(0, 0, 0, 720);
      fill.addColorStop(0, sky);
      fill.addColorStop(1, ground);
      g.fillStyle = fill;
      g.fillRect(0, 0, 1280, 720);
      g.fillStyle = '#ffffff';
      g.font = '700 160px sans-serif';
      g.fillText(name, 80, 420);
      const uri = globalThis.__harnessFiles.write(`${name}.jpg`, canvas.toDataURL('image/jpeg').split(',')[1]);
      const asset = { id: `asset_${name}`, kind: 'image', name, uri, width: 1280, height: 720 };
      store.addAsset({ ...asset, duration: 0, hasAudio: false, rotation: 0, beats: null });
      return store.addMediaLayer(asset.id, { target: 'primary' });
    };
    add('Beach', '#4aa3ff', '#ffd28a');
    add('Forest', '#0b5d3b', '#a4d65e');
    // Three seconds of a beat, 16 bit mono WAV.
    const rate = 22050;
    const n = rate * 3;
    const wav = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (at, t) => [...t].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    wav.setUint32(4, 36 + n * 2, true);
    text(8, 'WAVEfmt ');
    wav.setUint32(16, 16, true);
    wav.setUint16(20, 1, true);
    wav.setUint16(22, 1, true);
    wav.setUint32(24, rate, true);
    wav.setUint32(28, rate * 2, true);
    wav.setUint16(32, 2, true);
    wav.setUint16(34, 16, true);
    text(36, 'data');
    wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i += 1) {
      const t = (i / rate) % 0.5;
      wav.setInt16(44 + i * 2, Math.sin(i * 0.06) * Math.exp(-t * 9) * 30000, true);
    }
    let bytes = '';
    for (let i = 0; i < wav.byteLength; i += 1) bytes += String.fromCharCode(wav.getUint8(i));
    const uri = globalThis.__harnessFiles.write('Beat.wav', btoa(bytes));
    store.addAsset({
      id: 'asset_beat', kind: 'audio', name: 'Beat', uri,
      width: 0, height: 0, duration: 3, hasAudio: true, rotation: 0, beats: null,
    });
    store.addMediaLayer('asset_beat', { start: 1 });
  });
  await deselect();
  await settle(3000);
  await shot('capcut-photos-and-sound');
  await select('Beach');
  await settle(1200);
  await shot('capcut-photo-selected');
  for (const tool of ['crop', 'chroma', 'filters']) {
    await tap(id(`tool-${tool}`));
    await settle(700);
    await shot(`capcut-photo-${tool}`);
    await closePanel();
  }
  await select('Beat');
  await settle(1200);
  await shot('capcut-sound-selected');
  for (const tool of ['volume', 'speed', 'beats']) {
    await tap(id(`tool-${tool}`));
    await settle(700);
    await shot(`capcut-sound-${tool}`);
    await closePanel();
  }
  await use('alight_motion');
  await shot('alight-sound-selected');
  await select('Beach');
  await shot('alight-photo-selected');
  await use('capcut');
  await page.evaluate((project) => globalThis.__mc.project.getState().loadProject(project), before);
  await settle(800);
});

// ───────────── The switch ─────────────
await step('switch with a selection', async () => {
  await use('capcut');
  await select('Evening sky');
  await switchTo('alight_motion');
  await shot('alight-after-switch-selected');
  await switchTo('capcut');
  await shot('capcut-after-switch-back');
  await deselect();
  await switchTo('alight_motion');
});

await step('switch keeps an edit and undo', async () => {
  await use('alight_motion');
  const snapshot = () => page.evaluate(() => JSON.stringify(globalThis.__mc.project.getState().project.comps));
  const before = await snapshot();
  await page.evaluate((layer) => {
    globalThis.__mc.project.getState().setProperty(layer, 'transform.opacity', 0.4, 0);
  }, await select('Sun'));
  if ((await snapshot()) === before) throw new Error('The edit did nothing');
  await switchTo('capcut');
  await page.evaluate(() => globalThis.__mc.history.getState().undo());
  if ((await snapshot()) !== before) throw new Error('Undo after the switch did not restore the project');
  await page.evaluate(() => globalThis.__mc.history.getState().clear());
  await deselect();
});
await step('switch inside a group', async () => {
  await use('capcut');
  await page.evaluate(() => {
    const { project, openComp } = globalThis.__mc.project.getState();
    openComp(Object.values(project.comps).find((c) => c.name === 'Stars').id);
  });
  await shot('capcut-in-group');
  await switchTo('alight_motion');
  await shot('alight-in-group');
  await page.evaluate(() => globalThis.__mc.project.getState().closeComp());
  await settle(500);
});
await step('switch while playing', async () => {
  await use('alight_motion');
  await deselect();
  await settle(400);
  // Seconds on the time chip, which is a text or a read-only field.
  const clock = () =>
    page.evaluate(() => {
      const texts = [...document.querySelectorAll('input, div, span')].map((e) => e.value ?? e.textContent ?? '');
      const chip = texts.map((t) => /^\d\d:(\d\d):\d\d$/.exec(t)).find(Boolean);
      if (!chip) throw new Error('No time chip');
      return Number(chip[1]);
    });
  await tap(id('alight-play'));
  await settle(1500);
  const before = await clock();
  await switchTo('capcut');
  if (!(await label('Pause').isVisible())) throw new Error('Playback stopped');
  await settle(600);
  await shot('capcut-playing');
  await label('Pause').dispatchEvent('click', {}, { timeout: 20_000 });
  await settle(1500);
  await switchTo('alight_motion');
  const after = await clock();
  if (!(after >= before)) throw new Error(`The playhead jumped back from ${before} s to ${after} s`);
  await deselect();
});
await step('back button', async () => {
  await use('alight_motion');
  const back = () => page.evaluate(() => globalThis.__mcBack());
  const editor = () => page.evaluate(() => globalThis.__mc.editor.getState());
  const expect = (what, ok) => {
    if (!ok) throw new Error(`Back button: ${what}`);
  };
  await tap(id('alight-settings'));
  await settle(400);
  await back();
  await settle(500);
  expect('closes a sheet', !(await id('alight-settings-sheet').isVisible()));
  await tap(id('alight-view-menu'));
  await settle(400);
  await back();
  await settle(400);
  expect('closes a menu', !(await id('alight-view-popover').isVisible()));
  await select('Sun');
  await settle(500);
  await tap(id('alight-tile-transform'));
  await settle(500);
  await back();
  await settle(400);
  expect('leaves a section', !(await id('alight-section-transform').isVisible()));
  expect('keeps the layer', (await editor()).selectedLayerIds.length === 1);
  await back();
  await settle(400);
  expect('leaves the layer', (await editor()).selectedLayerIds.length === 0);
  await page.evaluate(() => globalThis.__mc.editor.getState().toggle('fullscreen'));
  await settle(700);
  await back();
  await settle(500);
  expect('leaves full screen', !(await editor()).fullscreen);
  await tap(id('alight-export'));
  await settle(500);
  await back();
  await settle(500);
  expect('closes the export sheet', !(await id('export-sheet').isVisible()));
  await page.evaluate(() => {
    const { project, openComp } = globalThis.__mc.project.getState();
    openComp(Object.values(project.comps).find((c) => c.name === 'Stars').id);
  });
  await settle(500);
  await back();
  const comps = await page.evaluate(() => {
    const { project, activeCompId } = globalThis.__mc.project.getState();
    return activeCompId === project.rootCompId;
  });
  expect('leaves the group', comps);
  await deselect();
  await settle(500);
});

// ───────────── Alight mode ─────────────
await step('alight idle', async () => {
  await use('alight_motion');
  await deselect();
  await shot('alight-idle');
  await scrub('alight-stack', -120, 90);
  await shot('alight-scrubbed');
  for (const menu of ['copy', 'view']) {
    await tap(id(`alight-${menu}-menu`));
    await shot(`alight-menu-${menu}`);
    await page.evaluate(() => globalThis.__mcBack());
    await settle(300);
  }
});
await step('alight layer', async () => {
  await use('alight_motion');
  await select('Sun');
  await shot('alight-layer');
  await tap(id('alight-more'));
  await shot('alight-layer-menu');
  await page.evaluate(() => globalThis.__mcBack());
  await settle(300);
  await tap(id('alight-pick'));
  await shot('alight-pick');
  await tap(id('alight-pick-stop'));
  await settle(300);
});
const SECTIONS = [
  ['Sun', ['transform', 'fill', 'border', 'blending', 'editShape', 'presets', 'effects']],
  ['Sun', ['masks', 'parent', 'animations', 'layer'], 2],
  ['text', ['editText']],
  ['Camera', ['transform', 'camera']],
];
for (const [layer, sections, dockPage = 1] of SECTIONS) {
  for (const section of sections) {
    await step(`alight section ${layer} ${section}`, async () => {
      await use('alight_motion');
      await deselect();
      await settle(300);
      await select(layer === 'text' ? await firstLayer('text') : layer);
      await settle(600);
      if (dockPage > 1) {
        // Bring the button of the second page into view the way a swipe does.
        await id(`alight-tile-${section}`).scrollIntoViewIfNeeded({ timeout: 8000 });
        await settle(500);
        await shot('alight-layer-page-2');
      }
      await tap(id(`alight-tile-${section}`));
      await shot(`alight-section-${layer.toLowerCase()}-${section}`);
    });
  }
}
await step('alight transform modes', async () => {
  await use('alight_motion');
  await deselect();
  await settle(300);
  await select('Sun');
  await settle(500);
  await tap(id('alight-tile-transform'));
  await settle(400);
  for (const mode of ['rotate', 'scale', 'skew', 'pivot']) {
    await tap(id(`alight-pad-${mode}`));
    await shot(`alight-transform-${mode}`);
  }
});
await step('alight graph', async () => {
  await use('alight_motion');
  await deselect();
  await settle(300);
  await select('Sun');
  await settle(500);
  await tap(id('alight-tile-transform'));
  await settle(400);
  await tap(id('alight-rail-curve'));
  await shot('alight-graph');
  await page.evaluate(() => globalThis.__mcBack());
  await settle(400);
});
await step('alight effect browser', async () => {
  await use('alight_motion');
  await deselect();
  await settle(300);
  await select('Sun');
  await settle(500);
  await tap(id('alight-tile-effects'));
  await settle(400);
  await tap(id('alight-add-effect'));
  await settle(1500);
  await shot('alight-effect-browser');
  await tap(id('alight-browser-back'));
  await settle(400);
});
await step('alight add', async () => {
  await use('alight_motion');
  await deselect();
  await settle(600);
  await tap(id('alight-add'));
  await shot('alight-add-shapes');
  for (const tab of ['media', 'audio', 'object']) {
    await tap(id(`alight-add-${tab}`));
    await shot(`alight-add-${tab}`);
  }
  await tap(id('alight-add-close'));
  await settle(300);
});
await step('alight settings', async () => {
  await use('alight_motion');
  await tap(id('alight-settings'));
  await shot('alight-project-settings');
  await tap(id('alight-settings'));
  await settle(300);
});

// ───────────── Export ─────────────
const exporting = (script, full = false) =>
  page.evaluate(
    ([next, gallery]) => {
      globalThis.__mcExport = next;
      globalThis.__mcGalleryFull = gallery;
    },
    [script, full],
  );
await step('export', async () => {
  await use('capcut');
  await deselect();
  await exporting({ seconds: 8 });
  await tap(id('export'));
  await settle(1500);
  await shot('export-sheet');
  await tap(id('export-start'));
  await settle(3500);
  await shot('export-running');
  await page.evaluate(() => globalThis.__mcBack());
  await shot('export-stop');
  await tap(page.getByText('Keep going').last());
  await id('export-done').waitFor({ timeout: 60_000 });
  await shot('export-done');
  await tap(id('export-close'));
});
await step('export that the gallery refuses', async () => {
  await use('alight_motion');
  await deselect();
  await exporting(
    { seconds: 1, message: 'It could not be saved to your gallery. Use Share to save it somewhere else.' },
    true,
  );
  await tap(id('alight-export'));
  await settle(1200);
  await tap(id('export-start'));
  await id('export-done').waitFor({ timeout: 60_000 });
  await shot('export-not-saved');
  await tap(id('export-save-again'));
  await settle(500);
  if (!(await id('export-save-again').isVisible())) throw new Error('A second refusal was taken for success');
  await exporting({}, false);
  await tap(id('export-save-again'));
  await settle(600);
  await shot('export-saved-later');
  await tap(id('export-close'));
});
await step('export that fails', async () => {
  await exporting({ seconds: 1, error: "The phone's video encoder stopped. Pick a lower resolution and try again.\n\nMediaCodec error 0x80001001" });
  await tap(id('alight-export'));
  await settle(1200);
  await tap(id('export-start'));
  await id('export-failed').waitFor({ timeout: 60_000 });
  await shot('export-failed');
  await tap(id('export-retry'));
  await settle(600);
  await page.evaluate(() => globalThis.__mcBack());
  await exporting({});
});
await step('leave', async () => {
  await deselect();
  await page.evaluate(() => globalThis.__mcBack());
  await id('home').waitFor({ timeout: 8000 });
  await settle(2500);
  await shot('home-with-project');
});
await step('home menu', async () => {
  const menu = page.locator('[data-testid^="recent-menu-"]').first();
  await tap(menu);
  await shot('home-project-menu');
  await tap(page.getByText('Duplicate', { exact: true }).last());
  await settle(900);
  for (let i = 0; i < 4; i += 1) {
    await tap(menu);
    await settle(300);
    await tap(page.getByText('Duplicate', { exact: true }).last());
    await settle(900);
  }
  await shot('home-many-projects');
  await tap(page.locator('[data-testid^="project-menu-"]').first());
  await settle(300);
  await tap(page.getByText('Rename', { exact: true }).last());
  await shot('home-rename');
  await page.keyboard.type('Renamed');
  await tap(id('prompt-ok'));
  await settle(700);
  await tap(menu);
  await settle(300);
  await tap(page.getByText('Delete', { exact: true }).last());
  await shot('home-delete');
  await tap(id('confirm-ok'));
  await shot('home-after-rename-and-delete');
});
await step('reopen', async () => {
  await tap(page.locator('[data-testid^="recent-project"]').first());
  await id('layout-switch-capcut').waitFor({ timeout: 15_000 });
  await settle(2000);
  await shot('reopened-project');
});

await step('create a transparent project', async () => {
  await page.evaluate(() => globalThis.__mcBack());
  await id('home').waitFor({ timeout: 15_000 });
  await tap(id('new-project'));
  await settle();
  await id('project-name').fill('Overlay test');
  await tap(id('aspect-16:9'));
  await tap(id('background-transparent'));
  await tap(id('interface-capcut'));
  await tap(id('create-project'));
  await id('layout-switch-capcut').waitFor({ timeout: 15_000 });
  await settle(1200);
  await shot('new-project-empty-capcut');
  const made = await page.evaluate(() => {
    const { project } = globalThis.__mc.project.getState();
    const root = project.comps[project.rootCompId];
    return [project.name, root.width, root.height, root.background, globalThis.__mc.history.getState().canUndo].join();
  });
  if (made !== 'Overlay test,1920,1080,transparent,false') throw new Error(`Created with ${made}`);
  await switchTo('alight_motion');
  await shot('new-project-empty-alight');
  await page.evaluate(() => globalThis.__mc.project.getState().addShapeLayer('star'));
  await settle(900);
  await shot('alight-transparent-star');
  await deselect();
  await settle(300);
  await tap(id('alight-export'));
  await shot('export-sheet-transparent');
});

report('end');
console.log(`${count} screenshots in ${OUT}, ${failures} failed steps`);
await close();
