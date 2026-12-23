import type { SkImage } from '@shopify/react-native-skia';
import { describe, expect, it } from 'vitest';

import { createImageLayer, createProject } from '@/engine/factories';
import type { Project } from '@/engine/types';

import type { ImageMap } from '../types';
import { asset } from './fakes';
import { createImageLibrary, stillSide } from './imageLibrary';

function projectWith(count: number, uri = (i: number) => `file:///${i}.jpg`): Project {
  const project = createProject({ fps: 30 });
  const comp = project.comps[project.rootCompId]!;
  for (let i = 0; i < count; i++) {
    const a = asset(`p${i}`, { kind: 'image', uri: uri(i) });
    project.assets[a.id] = a;
    comp.layers[`l${i}`] = { ...createImageLayer(a), id: `l${i}`, trackId: comp.tracks[0]!.id, start: i * 3 };
  }
  return project;
}

function bench(fail: (uri: string) => boolean = () => false) {
  const loads: string[] = [];
  const released: string[] = [];
  const errors: string[] = [];
  let shown: ImageMap = {};
  const library = createImageLibrary({
    load: async (uri, side) => {
      loads.push(`${uri}@${side}`);
      if (fail(uri)) throw new Error('bad');
      return { tag: `${uri}@${side}` } as unknown as SkImage;
    },
    publish: (map) => void (shown = map),
    release: (image) => void released.push((image as unknown as { tag: string }).tag),
    onError: (id) => void errors.push(id),
  });
  return { library, loads, released, errors, tags: () => Object.values(shown).map((i) => (i as unknown as { tag: string }).tag) };
}
const turn = () => new Promise((r) => setTimeout(r, 0));

describe('image library', () => {
  it('keeps many images small enough to fit in memory', () => {
    expect(stillSide(1)).toBe(2160);
    expect(stillSide(18)).toBe(2160);
    expect(stillSide(60)).toBe(1080);
    for (const n of [5, 30, 60, 150, 300]) expect(n * stillSide(n) ** 2 * 3).toBeLessThan(270e6);
  });

  it('loads each image once and frees the ones that are gone', async () => {
    const b = bench();
    b.library.sync(projectWith(3));
    await turn();
    b.library.sync(projectWith(3));
    await turn();
    expect(b.loads).toHaveLength(3);
    expect(b.tags()).toHaveLength(3);
    b.library.sync(projectWith(1));
    expect(b.tags()).toEqual(['file:///0.jpg@2160']);
    expect(b.released).toHaveLength(2);
    b.library.sync(projectWith(1, () => 'file:///new.jpg'));
    await turn();
    expect(b.tags()).toEqual(['file:///new.jpg@2160']);
  });

  it('shrinks loaded images when many are added, without a gap', async () => {
    const b = bench();
    b.library.sync(projectWith(2));
    await turn();
    b.library.sync(projectWith(40));
    expect(b.tags()).toHaveLength(2);
    await turn();
    expect(b.tags()).toHaveLength(40);
    expect(b.tags().every((t) => t.endsWith('@1440'))).toBe(true);
    expect(b.released).toHaveLength(2);
  });

  it('reports a bad file once', async () => {
    const b = bench((uri) => uri.includes('1.jpg'));
    b.library.sync(projectWith(2));
    await turn();
    b.library.sync(projectWith(2));
    await turn();
    expect(b.errors).toEqual(['p1']);
    expect(b.tags()).toHaveLength(1);
  });

  it('throws away an image that arrives after its layer was deleted', async () => {
    const b = bench();
    b.library.sync(projectWith(1));
    b.library.sync(null);
    await turn();
    expect(b.released).toEqual(['file:///0.jpg@2160']);
    expect(b.tags()).toEqual([]);
  });
});
