/** Bookkeeping of baked files: lookup, reuse of longer bakes, clean-up. Pure. */
export type CacheEntry = {
  key: string;
  file: string;
  bytes: number;
  /** ms since the epoch. */
  used: number;
  kind: 'video' | 'audio';
  family: string | null;
  /** Source range it covers, seconds. */
  from: number;
  to: number;
  /** Length of the baked file, seconds. */
  duration: number;
  rate: number;
  reversed: boolean;
};

export type CacheIndex = { version: 2; entries: CacheEntry[] };

export const EMPTY_INDEX: CacheIndex = { version: 2, entries: [] };

type Wanted = {
  key: string;
  family: string | null;
  sourceIn: number;
  sourceOut: number;
  duration: number;
};

export type CacheHit = {
  entry: CacheEntry;
  /** Where the wanted range starts in the baked file, seconds. */
  offset: number;
};

const EPS = 0.002;

/**
 * The bake for a spec, or a longer one that contains it: after a split or trim
 * both parts go on using the original bake.
 */
export function findBake(index: CacheIndex, wanted: Wanted): CacheHit | null {
  let best: CacheHit | null = null;
  for (const entry of index.entries) {
    if (entry.key === wanted.key) return { entry, offset: 0 };
    if (wanted.family === null || entry.family !== wanted.family) continue;
    if (entry.from > wanted.sourceIn + EPS || entry.to < wanted.sourceOut - EPS) continue;
    const skipped = entry.reversed ? entry.to - wanted.sourceOut : wanted.sourceIn - entry.from;
    const offset = Math.max(0, skipped / entry.rate);
    if (offset + wanted.duration > entry.duration + 0.05) continue;
    if (!best || entry.duration < best.entry.duration) best = { entry, offset };
  }
  return best;
}

export function putEntry(index: CacheIndex, entry: CacheEntry): CacheIndex {
  return { version: 2, entries: [...index.entries.filter((e) => e.key !== entry.key), entry] };
}

export function touchEntry(index: CacheIndex, key: string, now: number): CacheIndex {
  return { version: 2, entries: index.entries.map((e) => (e.key === key ? { ...e, used: now } : e)) };
}

/** Drops the longest-unused entries until the rest fits, never one that is `needed`. */
export function evict(
  index: CacheIndex,
  maxBytes: number,
  needed: ReadonlySet<string>,
): { index: CacheIndex; removed: CacheEntry[] } {
  let total = index.entries.reduce((sum, e) => sum + e.bytes, 0);
  const removed: CacheEntry[] = [];
  for (const entry of index.entries.slice().sort((a, b) => a.used - b.used)) {
    if (total <= maxBytes) break;
    if (needed.has(entry.key)) continue;
    removed.push(entry);
    total -= entry.bytes;
  }
  if (removed.length === 0) return { index, removed };
  const gone = new Set(removed.map((e) => e.key));
  return { index: { version: 2, entries: index.entries.filter((e) => !gone.has(e.key)) }, removed };
}

/** Reads a saved index, dropping entries whose file is gone. Anything unreadable gives an empty one. */
export function parseIndex(text: string, hasFile: (name: string) => boolean): CacheIndex {
  try {
    const data = JSON.parse(text) as Partial<CacheIndex>;
    if (data.version !== 2 || !Array.isArray(data.entries)) return EMPTY_INDEX;
    return {
      version: 2,
      entries: data.entries.filter(
        (e) => typeof e?.key === 'string' && typeof e.file === 'string' && typeof e.bytes === 'number' && hasFile(e.file),
      ),
    };
  } catch {
    return EMPTY_INDEX;
  }
}
