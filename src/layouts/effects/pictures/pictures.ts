/**
 * The little pictures on the tiles of the effect menus.
 *
 * With hundreds of tiles they can't all be live, so each is drawn once, by the
 * app's own compositor, and kept as a small file that a plain <Image> shows.
 * They are made one after the other on a thread of their own, those on screen
 * first: neither a scroll nor the preview waits for them.
 */
import { ImageFormat, Skia } from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { createWorkletRuntime, runOnRuntimeAsync, type WorkletRuntime } from 'react-native-worklets';

import { drawScene } from '@/canvas/drawScene';
import { loadFontMap } from '@/canvas/fonts';
import { EFFECT_LIST } from '@/engine/effectRegistry';
import { LOOKS } from '@/engine/effects/looks';
import { isExporting, whenNotExporting } from '@/media/export/exportState';
import { errorText, mediaLog } from '@/media/playback/log';

import { fingerprint } from './fingerprint';
import { clearStudio, paint, type Painting } from './paint';

export type PictureRequest = {
  /** Same key, same picture. */
  key: string;
  /** Survives a restart of the app; for pictures of our own samples. Others are gone with the session. */
  keep: boolean;
  /** Called right before it is drawn, so that a picture nobody waits for costs nothing. null: it can't be made yet. */
  build: () => Painting | null;
};

const ROOT = 'effect-pictures';
const SESSION = 'session';
const QUALITY = 88;
/** A pause after each one, ms: for the taps and scrolls that came in meanwhile, longer while the preview plays. */
const PAUSE = 12;
const PAUSE_IN_PLAY = 70;
/** Shaders are compiled on first use, which can take a while, but not this long. */
const TIMEOUT_MS = 12000;
const MAX_HANGS = 3;
/** The thread's graphics memory is given back when nothing was wanted for this long. */
const IDLE_MS = 20000;

type Wish = { request: PictureRequest; urgencies: Set<() => number> };
const wishes = new Map<string, Wish>();
/** Finished ones; null for those that can't be made. */
const known = new Map<string, string | null>();
const listeners = new Map<string, Set<() => void>>();

let folders: { kept: Directory; session: Directory; files: Set<string> } | null = null;
const fileName = (key: string) => `${key.replace(/[^\w.@-]/g, '_')}.jpg`;
/** Names of the session's files say nothing, and never come back. */
const launch = Date.now().toString(36);
let counter = 0;

/** Opened once: pictures of older versions and of the last session go. */
function openFolders(): NonNullable<typeof folders> {
  if (folders) return folders;
  const root = new Directory(Paths.cache, ROOT);
  const kept = new Directory(root, fingerprint([drawScene, EFFECT_LIST, LOOKS, VERSION], [Skia]));
  const session = new Directory(root, SESSION);
  const files = new Set<string>();
  try {
    if (root.exists) for (const item of root.list()) if (item.name !== kept.name) item.delete();
    kept.create({ intermediates: true, idempotent: true });
    session.create({ intermediates: true, idempotent: true });
    for (const item of kept.list()) if (item instanceof File && item.size > 0) files.add(item.name);
  } catch (e) {
    mediaLog('w', 'menu pictures', errorText(e));
  }
  folders = { kept, session, files };
  return folders;
}

/** Raise it when a subject that effects are shown on changes. */
const VERSION = 1;

/** Where a finished picture is, null if it can't be made, undefined if it isn't there yet. */
function find({ key, keep }: Pick<PictureRequest, 'key' | 'keep'>): string | null | undefined {
  const uri = known.get(key);
  if (uri !== undefined || !keep) return uri;
  const { kept, files } = openFolders();
  if (!files.has(fileName(key))) return undefined;
  const found = new File(kept, fileName(key)).uri;
  known.set(key, found);
  return found;
}

function tell(key: string): void {
  listeners.get(key)?.forEach((listener) => listener());
}

const lost = new Set<string>();
/** The system may empty the cache folder at any time: makes the picture again, once. */
export function forgetPicture(request: PictureRequest): void {
  if (!known.get(request.key) || lost.has(request.key)) return;
  lost.add(request.key);
  known.delete(request.key);
  folders?.files.delete(fileName(request.key));
  tell(request.key);
}

// ───────────────────────────── Making them ─────────────────────────────

let thread: WorkletRuntime | null = null;
let hangs = 0;
let running = false;
let idle: ReturnType<typeof setTimeout> | null = null;
let inPlay = false;

/** Tells whether the preview is playing, which comes first. */
export function setPreviewPlaying(playing: boolean): void {
  inPlay = playing;
}

let heldUntil = 0;
/** Starts no picture for so many ms: the list is flying past. */
export function holdPictures(ms: number): void {
  heldUntil = Math.max(heldUntil, Date.now() + ms);
}

async function draw(painting: Painting): Promise<Uint8Array> {
  const fonts = await loadFontMap();
  // The browser has one thread; there this is for screenshots only.
  if (Platform.OS === 'web') return paint(painting, fonts, ImageFormat.JPEG, QUALITY);
  thread ??= createWorkletRuntime({ name: 'motioncut-pictures' });
  const on = thread;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // That thread is lost. The others get a new one.
      if (thread === on) thread = null;
      hangs++;
      reject(new Error('It took too long.'));
    }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([runOnRuntimeAsync(on, paint, painting, fonts, ImageFormat.JPEG, QUALITY), late]);
  } finally {
    clearTimeout(timer);
  }
}

function mostUrgent(): Wish | null {
  let best: Wish | null = null;
  let least = Infinity;
  for (const wish of wishes.values()) {
    for (const urgency of wish.urgencies) {
      const u = urgency();
      if (u < least || best === null) {
        least = u;
        best = wish;
      }
    }
  }
  return best;
}

const stats = { made: 0, total: 0, slowest: 0, name: '' };

async function serve({ request }: Wish): Promise<void> {
  const { key, keep } = request;
  wishes.delete(key);
  const began = Date.now();
  try {
    const painting = request.build();
    if (!painting) return;
    const bytes = await draw(painting);
    const { kept, session, files } = openFolders();
    const file = keep ? new File(kept, fileName(key)) : new File(session, `${launch}-${++counter}.jpg`);
    file.write(bytes);
    if (keep) files.add(file.name);
    known.set(key, file.uri);
    const took = Date.now() - began;
    stats.made++;
    stats.total += took;
    if (took > stats.slowest) Object.assign(stats, { slowest: took, name: key });
  } catch (e) {
    mediaLog('w', 'menu pictures', `${key}: ${errorText(e)}`);
    known.set(key, null);
  }
  tell(key);
}

let busy: Promise<void> = Promise.resolve();
/** Runs `then` when no picture is being drawn any more that may use something about to be released. */
export function afterPainting(then: () => void): void {
  void busy.then(() => setTimeout(then, 400));
}

async function work(): Promise<void> {
  if (running) return;
  running = true;
  if (idle) clearTimeout(idle);
  try {
    while (wishes.size > 0 && hangs < MAX_HANGS) {
      await new Promise((resolve) => setTimeout(resolve, inPlay ? PAUSE_IN_PLAY : PAUSE));
      if (isExporting()) await whenNotExporting();
      const held = heldUntil - Date.now();
      if (held > 0) {
        await new Promise((resolve) => setTimeout(resolve, held));
        continue;
      }
      const next = mostUrgent();
      if (!next) continue;
      busy = serve(next);
      await busy;
    }
  } finally {
    running = false;
  }
  if (stats.made > 0) {
    mediaLog('i', 'menu pictures', `${stats.made} made, ${Math.round(stats.total / stats.made)} ms each, longest ${stats.slowest} ms (${stats.name})`);
    Object.assign(stats, { made: 0, total: 0, slowest: 0, name: '' });
  }
  idle = setTimeout(rest, IDLE_MS);
}

function rest(): void {
  if (running) return;
  if (Platform.OS === 'web') clearStudio();
  else if (thread) runOnRuntimeAsync(thread, clearStudio).catch((e: unknown) => mediaLog('w', 'menu pictures', errorText(e)));
}

let starting = false;
/** After this commit, so that all tiles on screen have said what they want. */
function start(): void {
  if (starting) return;
  starting = true;
  setTimeout(() => {
    starting = false;
    void work();
  }, 0);
}

function want(request: PictureRequest, urgency: () => number): () => void {
  const { key } = request;
  if (find(request) !== undefined) return () => undefined;
  let wish = wishes.get(key);
  if (!wish) {
    wish = { request, urgencies: new Set() };
    wishes.set(key, wish);
  }
  const mine = wish;
  mine.urgencies.add(urgency);
  start();
  return () => {
    mine.urgencies.delete(urgency);
    if (mine.urgencies.size === 0 && wishes.get(key) === mine) wishes.delete(key);
  };
}

const NOW = () => 0;

/**
 * The file of a picture, null until it is there. `urgency`: the lowest number
 * goes first; it is asked again before each picture, so it may follow a scroll.
 */
export function usePicture(request: PictureRequest | null, urgency: () => number = NOW): string | null {
  const key = request?.key ?? '';
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === '') return () => undefined;
      const all = listeners.get(key) ?? new Set();
      listeners.set(key, all.add(listener));
      return () => {
        all.delete(listener);
        if (all.size === 0) listeners.delete(key);
      };
    },
    [key],
  );
  const uri = useSyncExternalStore(subscribe, () => (request ? (find(request) ?? null) : null));
  const missing = request !== null && uri === null;
  useEffect(() => {
    if (missing && request) return want(request, urgency);
    // The key says all there is to know about a request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, missing, urgency]);
  return uri;
}
