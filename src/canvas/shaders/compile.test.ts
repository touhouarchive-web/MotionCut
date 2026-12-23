/// <reference types="node" />
import { createRequire } from 'node:module';
import path from 'node:path';

import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit';
import { beforeAll, describe, expect, it } from 'vitest';

import { PACK_EFFECTS, PACKS } from '@/engine/effects';
import { EFFECTS } from '@/engine/effectRegistry';
import { programSource, SHADERS, type ShaderKey } from './sksl';

type Compiler = { RuntimeEffect: { Make: (sksl: string, onError: (error: string) => void) => { delete: () => void } | null } };
let kit: Compiler;

beforeAll(async () => {
  const folder = path.dirname(createRequire(import.meta.url).resolve('canvaskit-wasm/bin/full/canvaskit.js'));
  kit = (await (CanvasKitInit as unknown as (o: object) => Promise<unknown>)({ locateFile: (file: string) => path.join(folder, file) })) as Compiler;
});

/** What Skia says about a program; empty when it compiles. */
function problems(keys: ShaderKey[]): string {
  let error = '';
  const made = kit.RuntimeEffect.Make(programSource(keys), (e) => {
    error = e;
  });
  made?.delete();
  return made ? '' : error || 'does not compile';
}

describe('SkSL', () => {
  it.each(Object.keys(SHADERS) as ShaderKey[])('%s compiles', (key) => {
    expect(problems([key])).toBe('');
    // A step that reads its own pixel must also work as a later step of a program.
    if (SHADERS[key].own) expect(problems(['chromaticAberration', key, 'grain'])).toBe('');
  });

  it('leave by one way when a loop decides something', () => {
    // An early `return`, then a loop with an `if` or `continue` inside: Mesa's OpenGL driver dropped everything the loop
    // drew (no confetti, no snow). Write `half4 done = c; if (...) { ... done = ...; } return done;` instead.
    const bad = Object.entries(SHADERS).filter(([, { body }]) => {
      const main = body.slice(body.indexOf('half4 main('));
      const loop = main.indexOf('for (');
      return loop >= 0 && main.slice(0, main.lastIndexOf('return')).includes('return') && /^ {4,}if |\bcontinue\b/m.test(main.slice(loop));
    });
    expect(bad.map(([key]) => key)).toEqual([]);
  });

  it('own-pixel steps read nothing but their own pixel', () => {
    for (const [key, { own, body }] of Object.entries(SHADERS)) {
      if (own) expect(body.split('image.eval(p)').join(''), key).not.toMatch(/\b(image|aux|mask)\.eval/);
    }
  });
});

describe('effect packs', () => {
  it('use each effect name once', () => {
    const names = Object.values(PACKS).flatMap((pack) => Object.keys(pack));
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(EFFECTS)).toHaveLength(names.length + 16);
  });

  it('have sensible definitions', () => {
    for (const [type, def] of Object.entries(PACK_EFFECTS)) {
      expect(def.label.length, type).toBeLessThanOrEqual(20);
      expect(def.params.length, type).toBeLessThanOrEqual(8);
      const keys = def.params.map((p) => p.key);
      expect(new Set(keys).size, type).toBe(keys.length);
      for (const p of def.params) {
        if (p.kind === 'color') expect(p.default, type).toMatch(/^#[0-9A-F]{6}$/);
        else expect(p.default >= p.min && p.default <= p.max && p.min < p.max && p.step > 0, `${type}.${p.key}`).toBe(true);
      }
      for (const key of Object.keys(def.sample?.params ?? {})) expect(keys, type).toContain(key);
    }
  });
});
