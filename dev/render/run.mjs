// Renders the compositor's test sheets to PNG in Node. See README.md.
//   node dev/render/run.mjs [name part ...] [--native [--gl]] [--worklets] [--scales]
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = process.env.MC_RENDER_OUT ?? '/tmp/mc-render';
mkdirSync(out, { recursive: true });

const require = createRequire(path.join(root, 'package.json'));
const esbuild = require('esbuild');
const bundle = path.join(out, 'bundle.cjs');
await esbuild.build({
  entryPoints: [path.join(here, 'main.mjs')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'warning',
  external: ['canvaskit-wasm', 'canvaskit-wasm/*'],
  plugins: [
    ...(process.argv.includes('--worklets') ? [{
      name: 'worklets',
      setup(build) {
        const babel = require('@babel/core');
        build.onLoad({ filter: /src\/(canvas|engine)\/.*\.ts$/ }, async (a) => {
          const made = await babel.transformFileAsync(a.path, {
            babelrc: false,
            configFile: false,
            presets: [require.resolve('@babel/preset-typescript')],
            plugins: [require.resolve('react-native-worklets/plugin')],
          });
          return { contents: made.code, loader: 'js', resolveDir: path.dirname(a.path) };
        });
      },
    }] : []),
    {
      name: 'aliases',
      setup(build) {
        build.onResolve({ filter: /^@shopify\/react-native-skia$/ }, () => ({ path: path.join(here, 'skia.mjs') }));
        build.onResolve({ filter: /^@\// }, (a) =>
          build.resolve('./' + a.path.slice(2), { resolveDir: path.join(root, 'src'), kind: a.kind }));
      },
    },
  ],
});
const run = spawnSync(process.execPath, [bundle, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, MC_ROOT: root, MC_RENDER_OUT: out, NODE_PATH: path.join(root, 'node_modules') },
});
process.exit(run.status ?? 1);
