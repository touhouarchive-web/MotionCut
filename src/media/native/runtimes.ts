import { createWorkletRuntime, type WorkletRuntime } from 'react-native-worklets';

/**
 * Background JS threads. Each has its own Skia GPU context, in the same share
 * group as the UI thread's, so textures can cross but surfaces cannot.
 *
 * - `bake`: long video renders (retimed copies).
 * - `grab`: short single-frame jobs, kept apart so they don't wait for a bake.
 * - `audio`: sample crunching.
 */
export type MediaRuntimeName = 'bake' | 'grab' | 'audio';

const runtimes: Partial<Record<MediaRuntimeName, WorkletRuntime>> = {};

/** Gives up a thread that hangs in native code; the next user of that name gets a new one. */
export function abandonRuntime(name: MediaRuntimeName, runtime: WorkletRuntime): void {
  if (runtimes[name] === runtime) delete runtimes[name];
}

export function mediaRuntime(name: MediaRuntimeName): WorkletRuntime {
  const existing = runtimes[name];
  if (existing) return existing;
  const created = createWorkletRuntime({ name: `motioncut-${name}` });
  runtimes[name] = created;
  return created;
}
