import { File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import { mediaLogText } from '@/media/playback/log';

/**
 * A crash inside a video decoder kills the app without any JavaScript error, and
 * the media log goes with it. So the log is copied to disk while the app runs,
 * together with whether the app was on screen: a session that never reached the
 * background ended in a crash.
 */
export type Session = { startedAt: number; savedAt: number; onScreen: boolean; log: string };

const SAVE_EVERY_MS = 4000;
const KEEP = 12_000;

let previous: Session | null = null;
let startedAt = 0;
let saved: { log: string; onScreen: boolean } | null = null;

const store = () => new File(Paths.document, 'session-log.json');

function save(onScreen: boolean): void {
  const log = mediaLogText().slice(-KEEP);
  if (saved && saved.log === log && saved.onScreen === onScreen) return;
  const session: Session = { startedAt, savedAt: Date.now(), onScreen, log };
  try {
    store().write(JSON.stringify(session));
    saved = { log, onScreen };
  } catch {
    // Diagnostics must never get in the way. The next save may work.
  }
}

export function startSessionLog(): void {
  if (startedAt !== 0) return;
  startedAt = Date.now();
  try {
    const file = store();
    if (file.exists) previous = JSON.parse(file.textSync()) as Session;
  } catch {
    previous = null;
  }
  let onScreen = AppState.currentState !== 'background';
  save(onScreen);
  AppState.addEventListener('change', (state) => {
    onScreen = state !== 'background';
    save(onScreen);
  });
  setInterval(() => {
    if (onScreen) save(true);
  }, SAVE_EVERY_MS);
}

/** The last session, if it stopped while the app was on screen. */
export function crashedSession(): Session | null {
  return previous?.onScreen ? previous : null;
}
