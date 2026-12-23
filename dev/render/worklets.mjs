// --worklets: runs drawScene the way the UI and export runtimes get it. Each
// worklet is rebuilt from the code string and the captured closure the Babel
// plugin made; nothing else of the modules is visible to it. Finds functions
// without the directive, helpers declared too late and hidden module state.
export function toRemote(fn, name) {
  if (!fn.__workletHash) throw new Error(`${name} is not a worklet`);
  const skia = new Proxy({}, { get: (_, key) => globalThis.SkiaApi[key] });
  const seen = new Map();
  let count = 0;
  const copy = (value, path) => {
    if (typeof value === 'function') {
      if (seen.has(value)) return seen.get(value);
      if (!value.__workletHash) throw new Error(`${path}: a plain function is captured`);
      count++;
      const self = { __closure: {} };
      // Indirect eval sees globals only, not this bundle's modules.
      const code = (0, eval)(`(${value.__initData.code}\n)`);
      const bound = code.bind(self);
      self._recur = bound;
      seen.set(value, bound);
      for (const key of Object.keys(value.__closure)) {
        const captured = value.__closure[key];
        if (captured === undefined) throw new Error(`${path} > ${key} is undefined: declared after the worklet that uses it`);
        self.__closure[key] = key === 'Skia' ? skia : copy(captured, `${path} > ${key}`);
      }
      return bound;
    }
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);
    const out = Array.isArray(value) ? [] : {};
    seen.set(value, out);
    for (const key of Object.keys(value)) out[key] = copy(value[key], `${path}.${key}`);
    return Object.freeze(out);
  };
  const remote = copy(fn, name);
  return { remote, count };
}
