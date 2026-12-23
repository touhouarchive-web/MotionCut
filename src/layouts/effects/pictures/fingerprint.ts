/**
 * Stands for everything that decides how a picture is drawn, so that pictures
 * kept from an older version of the app are not taken for current ones.
 */

const PRIME = 0x01000193;

function mix(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), PRIME);
  return h;
}

/**
 * Follows a value into its parts. The compiler gives each worklet a hash of its
 * code and a list of what it uses, so the drawing function leads to all of the
 * compositor, shaders included. `skip`: native things that say nothing about it.
 */
export function fingerprint(roots: readonly unknown[], skip: readonly unknown[] = []): string {
  let hash = 0x811c9dc5;
  const seen = new Set<unknown>(skip);
  const visit = (value: unknown): void => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      hash = mix(hash, String(value));
      return;
    }
    if (seen.has(value)) return;
    seen.add(value);
    if (typeof value === 'function') {
      const { __workletHash: code, __closure: uses } = value as { __workletHash?: number; __closure?: object };
      hash = mix(hash, `f${code ?? value.name}`);
      if (uses) visit(uses);
      return;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    // Native objects and class instances say nothing about the code.
    if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return;
    for (const [key, part] of Object.entries(value)) {
      // Ids are new every time.
      if (typeof part === 'string' && /^[a-z]+_[a-z0-9]{12,}$/.test(part)) continue;
      hash = mix(hash, /^[a-z]+_[a-z0-9]{12,}$/.test(key) ? 'id' : key);
      visit(part);
    }
  };
  roots.forEach(visit);
  return (hash >>> 0).toString(36);
}
