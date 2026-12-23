/**
 * A small in-memory log of what playback, decoders and bakes did. The app's
 * "Copy diagnostics" exports it with `mediaLogText()`.
 */
export type LogLevel = 'i' | 'w' | 'e';
type Entry = { at: number; level: LogLevel; tag: string; text: string; repeats: number };

const CAPACITY = 300;
const MAX_TEXT = 400;
const entries: Entry[] = [];
let next = 0;

/** JS thread. From a worklet: `scheduleOnRN(mediaLog, level, tag, text)`. */
export function mediaLog(level: LogLevel, tag: string, text: string): void {
  const clean = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
  const last = entries.length > 0 ? entries[(next + entries.length - 1) % entries.length] : undefined;
  if (last && last.tag === tag && last.text === clean && last.level === level) {
    last.repeats++;
    last.at = Date.now();
    return;
  }
  const entry: Entry = { at: Date.now(), level, tag, text: clean, repeats: 1 };
  if (entries.length < CAPACITY) {
    entries.push(entry);
    return;
  }
  entries[next] = entry;
  next = (next + 1) % CAPACITY;
}

function clock(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

/** Oldest first, one entry per line. */
export function mediaLogText(): string {
  const lines: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[(next + i) % entries.length]!;
    lines.push(`${clock(e.at)} ${e.level} [${e.tag}] ${e.text}${e.repeats > 1 ? ` (x${e.repeats})` : ''}`);
  }
  return lines.join('\n');
}

export function clearMediaLog(): void {
  entries.length = 0;
  next = 0;
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  if (typeof e === 'object' && e !== null && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}
