import { File, Paths } from 'expo-file-system';

export type AppError = {
  at: number;
  fatal: boolean;
  /** Which part of the app reported it. */
  where: string;
  message: string;
  stack: string | null;
};

let latest: AppError | null = null;
let loaded = false;

const store = () => new File(Paths.document, 'last-error.json');

/**
 * Kept on disk as well: after a crash the app starts fresh, and that is exactly
 * when "Copy diagnostics" is wanted. The write is synchronous for the same reason.
 */
export function recordError(error: unknown, where: string, fatal = false): void {
  const e = error instanceof Error ? error : null;
  latest = {
    at: Date.now(),
    fatal,
    where,
    message: e ? `${e.name}: ${e.message}` : String(error),
    stack: e?.stack ?? null,
  };
  loaded = true;
  try {
    store().write(JSON.stringify(latest));
  } catch {
    // The copy in memory still serves this session.
  }
}

export function lastError(): AppError | null {
  if (!loaded) {
    loaded = true;
    try {
      const file = store();
      if (file.exists) latest = JSON.parse(file.textSync()) as AppError;
    } catch {
      latest = null;
    }
  }
  return latest;
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type Runtime = {
  ErrorUtils?: { getGlobalHandler: () => GlobalHandler; setGlobalHandler: (h: GlobalHandler) => void };
  HermesInternal?: {
    enablePromiseRejectionTracker?: (options: {
      allRejections: boolean;
      onUnhandled: (id: number, reason: unknown) => void;
    }) => void;
  };
};

let installed = false;

/** Remembers uncaught errors, then lets React Native handle them as usual. */
export function installErrorLog(): void {
  if (installed) return;
  installed = true;
  const runtime = globalThis as Runtime;
  const previous = runtime.ErrorUtils?.getGlobalHandler();
  runtime.ErrorUtils?.setGlobalHandler((error, isFatal) => {
    recordError(error, 'uncaught', isFatal ?? false);
    previous?.(error, isFatal);
  });
  // React Native tracks rejections itself in development; in a release build nobody does.
  if (!__DEV__) {
    runtime.HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, reason) => recordError(reason, 'promise'),
    });
  }
}
