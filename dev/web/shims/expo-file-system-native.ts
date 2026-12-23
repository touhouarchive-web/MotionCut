/**
 * The native half of expo-file-system, kept in memory, so that the app's real
 * persistence code runs in the harness. It throws where Android throws: missing
 * parent folders, deleting what isn't there, creating over an existing file.
 *
 * Files have http URIs on the page's own origin. The Playwright scripts answer
 * them from `__harnessFiles`, so <Image> and fetch can read covers.
 */
type Node = { dir: boolean; bytes: Uint8Array; created: number; modified: number };
type Ref = { uri: string };
type Relocate = { overwrite?: boolean };

const nodes = new Map<string, Node>();
const root = `${globalThis.location.origin}/__fs/`;
const key = (uri: string) => decodeURIComponent(uri).replace(/\/+$/, '');
const parentOf = (k: string) => k.slice(0, k.lastIndexOf('/'));
const baseOf = (k: string) => k.slice(k.lastIndexOf('/') + 1);
const EMPTY = new Uint8Array(0);

function put(k: string, node: Partial<Node> & { dir: boolean }) {
  const now = Date.now();
  nodes.set(k, { bytes: EMPTY, created: nodes.get(k)?.created ?? now, modified: now, ...node });
}
for (const name of ['', 'document', 'cache', 'bundle']) put(key(root + name), { dir: true });

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function requireParent(k: string) {
  if (!nodes.get(parentOf(k))?.dir) throw new Error(`Parent folder does not exist: ${k}`);
}

abstract class Entry {
  uri: string;
  constructor(uri: string) {
    this.uri = uri;
  }
  validatePath() {}
  protected get node(): Node | undefined {
    return nodes.get(key(this.uri));
  }
  delete() {
    const k = key(this.uri);
    if (!nodes.has(k)) throw new Error(`Unable to delete: '${k}' does not exist`);
    for (const other of [...nodes.keys()]) if (other === k || other.startsWith(`${k}/`)) nodes.delete(other);
  }
  copySync(to: Ref, options?: Relocate) {
    this.relocate(to, options, false);
  }
  async copy(to: Ref, options?: Relocate) {
    this.relocate(to, options, false);
  }
  moveSync(to: Ref, options?: Relocate) {
    this.relocate(to, options, true);
  }
  async move(to: Ref, options?: Relocate) {
    this.relocate(to, options, true);
  }
  rename(name: string) {
    this.relocate({ uri: `${parentOf(this.uri.replace(/\/+$/, ''))}/${encodeURIComponent(name)}` }, {}, true);
  }
  private relocate(to: Ref, options: Relocate | undefined, move: boolean) {
    const from = key(this.uri);
    if (!nodes.has(from)) throw new Error(`Source does not exist: ${from}`);
    let target = key(to.uri);
    if (nodes.get(target)?.dir) target = `${target}/${baseOf(from)}`;
    if (nodes.has(target) && !options?.overwrite) throw new Error(`Destination already exists: ${target}`);
    requireParent(target);
    for (const [k, node] of [...nodes]) {
      if (k !== from && !k.startsWith(`${from}/`)) continue;
      nodes.set(target + k.slice(from.length), { ...node });
      if (move) nodes.delete(k);
    }
    if (move) this.uri = target;
  }
}

class FileSystemFile extends Entry {
  get exists() {
    return this.node?.dir === false;
  }
  get size() {
    return this.node?.bytes.length ?? 0;
  }
  get modificationTime() {
    return this.node?.modified ?? null;
  }
  get lastModified() {
    return this.modificationTime;
  }
  get creationTime() {
    return this.node?.created ?? null;
  }
  get md5() {
    return null;
  }
  get type() {
    return '';
  }
  get contentUri() {
    return this.uri;
  }
  create(options?: { intermediates?: boolean; overwrite?: boolean }) {
    const k = key(this.uri);
    if (nodes.has(k) && !options?.overwrite) throw new Error(`File already exists: ${k}`);
    if (options?.intermediates) new FileSystemDirectory(parentOf(k)).create({ intermediates: true, idempotent: true });
    requireParent(k);
    put(k, { dir: false });
  }
  bytesSync(): Uint8Array {
    if (!this.exists) throw new Error(`File does not exist: ${this.uri}`);
    return this.node?.bytes ?? EMPTY;
  }
  async bytes() {
    return this.bytesSync();
  }
  textSync() {
    return new TextDecoder().decode(this.bytesSync());
  }
  async text() {
    return this.textSync();
  }
  base64Sync() {
    return toBase64(this.bytesSync());
  }
  async base64() {
    return this.base64Sync();
  }
  write(content: string | Uint8Array, options?: { encoding?: string; append?: boolean }) {
    const k = key(this.uri);
    requireParent(k);
    const added =
      typeof content !== 'string'
        ? content.slice()
        : options?.encoding === 'base64'
          ? fromBase64(content)
          : new TextEncoder().encode(content);
    const before = options?.append ? (nodes.get(k)?.bytes ?? EMPTY) : EMPTY;
    const bytes = new Uint8Array(before.length + added.length);
    bytes.set(before);
    bytes.set(added, before.length);
    put(k, { dir: false, bytes });
  }
  info() {
    if (!this.exists) return { exists: false };
    return { exists: true, uri: this.uri, size: this.size, modificationTime: this.node?.modified, creationTime: this.node?.created };
  }
  open() {
    const k = key(this.uri);
    let offset = 0;
    return {
      get offset() {
        return offset;
      },
      set offset(v: number) {
        offset = v;
      },
      get size() {
        return nodes.get(k)?.bytes.length ?? 0;
      },
      readBytes: (length: number) => {
        const out = (nodes.get(k)?.bytes ?? EMPTY).slice(offset, offset + length);
        offset += out.length;
        return out;
      },
      writeBytes: (bytes: Uint8Array) => {
        const old = nodes.get(k)?.bytes ?? EMPTY;
        const next = new Uint8Array(Math.max(old.length, offset + bytes.length));
        next.set(old);
        next.set(bytes, offset);
        offset += bytes.length;
        put(k, { dir: false, bytes: next });
      },
      close: () => undefined,
    };
  }
}

class FileSystemDirectory extends Entry {
  get exists() {
    return this.node?.dir === true;
  }
  get size() {
    const k = `${key(this.uri)}/`;
    let total = 0;
    for (const [other, node] of nodes) if (other.startsWith(k)) total += node.bytes.length;
    return total;
  }
  create(options?: { intermediates?: boolean; idempotent?: boolean; overwrite?: boolean }) {
    const k = key(this.uri);
    if (nodes.has(k)) {
      if (options?.idempotent && this.exists) return;
      if (!options?.overwrite) throw new Error(`Folder already exists: ${k}`);
      this.delete();
    }
    if (!nodes.has(parentOf(k)) && options?.intermediates && k.length > root.length) {
      new FileSystemDirectory(parentOf(k)).create({ intermediates: true, idempotent: true });
    }
    requireParent(k);
    put(k, { dir: true });
  }
  createFile(name: string) {
    const file = new FileSystemFile(`${key(this.uri)}/${name}`);
    file.create();
    return file;
  }
  createDirectory(name: string) {
    const dir = new FileSystemDirectory(`${key(this.uri)}/${name}`);
    dir.create();
    return dir;
  }
  listAsRecords() {
    if (!this.exists) throw new Error(`Folder does not exist: ${this.uri}`);
    const k = key(this.uri);
    return [...nodes].filter(([other]) => parentOf(other) === k).map(([uri, n]) => ({ isDirectory: n.dir, uri }));
  }
  info() {
    if (!this.exists) return { exists: false };
    return { exists: true, uri: this.uri, size: this.size, files: this.listAsRecords().map((r) => baseOf(r.uri)) };
  }
}

const unsupported = () => Promise.reject(new Error('Not available in the web harness'));
class Unsupported {
  start = unsupported;
  addListener = () => ({ remove: () => undefined });
  release() {}
  cancel() {}
  stop() {}
}

Object.assign(globalThis, {
  __harnessFiles: {
    read: (uri: string) => {
      const node = nodes.get(key(uri));
      return node && !node.dir ? toBase64(node.bytes) : null;
    },
    /** Puts a base64 file into the cache folder and returns its URI. */
    write: (name: string, base64: string) => {
      const uri = `${root}cache/${name}`;
      put(key(uri), { dir: false, bytes: fromBase64(base64) });
      return uri;
    },
    list: () => [...nodes].filter(([, n]) => !n.dir).map(([uri, n]) => `${uri} (${n.bytes.length})`),
  },
});

export default {
  FileSystemFile,
  FileSystemDirectory,
  FileSystemUploadTask: Unsupported,
  FileSystemDownloadTask: Unsupported,
  FileSystemWatcher: Unsupported,
  downloadFileAsync: async (url: string, to: Ref) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const target = new FileSystemFile(nodes.get(key(to.uri))?.dir ? `${key(to.uri)}/${baseOf(key(url))}` : to.uri);
    target.write(bytes);
    return target;
  },
  pickDirectoryAsync: unsupported,
  pickFileAsync: unsupported,
  info: (uri: string) => {
    const node = nodes.get(key(uri));
    return { exists: node !== undefined, isDirectory: node ? node.dir : null };
  },
  totalDiskSpace: 128e9,
  availableDiskSpace: 32e9,
  documentDirectory: `${root}document/`,
  cacheDirectory: `${root}cache/`,
  bundleDirectory: `${root}bundle/`,
  appleSharedContainers: {},
};
