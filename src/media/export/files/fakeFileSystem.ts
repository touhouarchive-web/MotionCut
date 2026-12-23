/** The parts of expo-file-system that this app uses, in memory. For tests only. */
const files = new Map<string, Uint8Array>();
const folders = new Set<string>();
const state = { free: 10e9, failWrites: false };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const strip = (uri: string): string => uri.replace(/\/+$/, '');
const parent = (uri: string): string => uri.slice(0, uri.lastIndexOf('/'));

type Part = string | File | Directory;
const join = (parts: Part[]): string =>
  parts
    .map((p) => (typeof p === 'string' ? p : p.uri))
    .map((p, i) => (i === 0 ? strip(p) : p.replace(/^\/+|\/+$/g, '')))
    .filter((p) => p !== '')
    .join('/');

export class File {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  get name(): string {
    return decodeURIComponent(this.uri.slice(this.uri.lastIndexOf('/') + 1));
  }
  get exists(): boolean {
    return files.has(this.uri);
  }
  get size(): number {
    return files.get(this.uri)?.length ?? 0;
  }
  private data(): Uint8Array {
    const data = files.get(this.uri);
    if (!data) throw new Error(`No such file: ${this.uri}`);
    return data;
  }
  async text(): Promise<string> {
    return decoder.decode(this.data());
  }
  async bytes(): Promise<Uint8Array> {
    return this.data();
  }
  create(): void {
    this.write('');
  }
  write(content: string | Uint8Array): void {
    if (state.failWrites) throw new Error('ENOSPC (No space left on device)');
    if (!folders.has(parent(this.uri))) throw new Error(`No such folder: ${parent(this.uri)}`);
    files.set(this.uri, typeof content === 'string' ? encoder.encode(content) : content.slice());
  }
  delete(): void {
    this.data();
    files.delete(this.uri);
  }
  open(mode?: string) {
    const uri = this.uri;
    this.data();
    const now = () => files.get(uri) ?? new Uint8Array(0);
    return {
      offset: 0,
      get size() {
        return now().length;
      },
      readBytes(length: number): Uint8Array {
        const out = now().slice(this.offset, this.offset + length);
        this.offset += out.length;
        return out;
      },
      writeBytes(bytes: Uint8Array): void {
        if (mode === 'r') throw new Error('Cannot write. File opened in read-only mode.');
        const data = new Uint8Array(Math.max(now().length, this.offset + bytes.length));
        data.set(now());
        data.set(bytes, this.offset);
        files.set(uri, data);
        this.offset += bytes.length;
      },
      close() {},
    };
  }
  moveSync(to: File, options?: { overwrite?: boolean }): void {
    const data = this.data();
    if (to.exists && !options?.overwrite) throw new Error('Destination already exists');
    files.set(to.uri, data);
    files.delete(this.uri);
    this.uri = to.uri;
  }
  async move(to: File, options?: { overwrite?: boolean }): Promise<void> {
    this.moveSync(to, options);
  }
  async copy(to: File): Promise<void> {
    if (to.exists) throw new Error('Destination already exists');
    files.set(to.uri, this.data());
  }
}

export class Directory {
  private readonly path: string;
  constructor(...parts: Part[]) {
    this.path = join(parts);
  }
  get uri(): string {
    return `${this.path}/`;
  }
  get name(): string {
    return decodeURIComponent(this.path.slice(this.path.lastIndexOf('/') + 1));
  }
  get exists(): boolean {
    return folders.has(this.path);
  }
  get size(): number {
    let sum = 0;
    for (const [uri, data] of files) if (uri.startsWith(this.uri)) sum += data.length;
    return sum;
  }
  create(): void {
    for (let p = this.path; p.length > 'file://'.length; p = parent(p)) folders.add(p);
  }
  delete(): void {
    if (!this.exists) throw new Error('No such folder');
    for (const uri of [...files.keys()]) if (uri.startsWith(this.uri)) files.delete(uri);
    for (const uri of [...folders]) if (uri === this.path || uri.startsWith(this.uri)) folders.delete(uri);
  }
  list(): (File | Directory)[] {
    if (!this.exists) throw new Error('No such folder');
    const own = (uri: string) => parent(uri) === this.path;
    return [...[...folders].filter(own).map((u) => new Directory(u)), ...[...files.keys()].filter(own).map((u) => new File(u))];
  }
}

export const FileMode = { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw' };

export const Paths = {
  document: new Directory('file:///data/files'),
  cache: new Directory('file:///data/cache'),
  get availableDiskSpace(): number {
    return state.free;
  },
};

export const fake = {
  state,
  files,
  reset(): void {
    files.clear();
    folders.clear();
    state.free = 10e9;
    state.failWrites = false;
    Paths.document.create();
    Paths.cache.create();
  },
};
