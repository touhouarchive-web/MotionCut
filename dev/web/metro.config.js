// Metro config for the browser harness only. The production config is /metro.config.js.
const fs = require('node:fs');
const path = require('node:path');

const { getDefaultConfig } = require('expo/metro-config');

const repo = path.resolve(__dirname, '../..');
const shims = path.join(__dirname, 'shims');
const config = getDefaultConfig(__dirname);

config.watchFolders = [repo];
config.resolver.nodeModulesPaths = [path.join(repo, 'node_modules')];
config.resolver.disableHierarchicalLookup = false;
config.cacheVersion = 'motioncut-web-harness';

// Native-only packages: importing one here is a mistake, so the shim says which rule it breaks.
// Modules in src/ with a .web twin never reach these.
const SHIMS = {
  '@azzapp/react-native-skia-video': 'native-only.ts',
  'react-native-audio-api': 'native-only.ts',
};

const NATIVE_HALVES = {
  './ExpoFileSystem': { of: 'expo-file-system/src', shim: 'expo-file-system-native.ts' },
  './ExpoMediaLibraryNext': { of: 'expo-media-library/src', shim: 'expo-media-library-native.ts' },
  '../ExpoMediaLibraryNext': { of: 'expo-media-library/src', shim: 'expo-media-library-native.ts' },
  './runtimes': { of: 'react-native-worklets/lib/module', shim: 'worklets-runtimes.js' },
};

// Files that the harness swaps after normal resolution.
const INSTEAD = {
  // The in-memory disk is good enough for the real project files code, so that is what gets checked.
  [path.join(repo, 'src/media/persistence.web.ts')]: path.join(repo, 'src/media/persistence.ts'),
  // Covers are drawn by the real compositor, on the page's own thread.
  [path.join(repo, 'src/media/export/render/cover.web.ts')]: path.join(repo, 'src/media/export/render/cover.ts'),
  // Plays through the export screens; the app's own browser twin only says that export needs a phone.
  [path.join(repo, 'src/media/exporter.web.ts')]: path.join(shims, 'exporter.ts'),
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const found = resolve(context, moduleName, platform);
  const other = found.type === 'sourceFile' ? INSTEAD[found.filePath] : undefined;
  return other ? { type: 'sourceFile', filePath: other } : found;
};

function resolve(context, moduleName, platform) {
  const shim = SHIMS[moduleName];
  if (shim) return { type: 'sourceFile', filePath: path.join(shims, shim) };
  if (/(^|\/)exports\/BackHandler$/.test(moduleName)) {
    return { type: 'sourceFile', filePath: path.join(shims, 'back-handler.js') };
  }
  // These packages' own classes run unchanged on top of a stand-in for their native half.
  const half = NATIVE_HALVES[moduleName];
  if (half && context.originModulePath.includes(`/${half.of}/`)) {
    return { type: 'sourceFile', filePath: path.join(shims, half.shim) };
  }
  if (moduleName.startsWith('@/')) {
    const target = path.join(repo, 'src', moduleName.slice(2));
    return context.resolveRequest(context, target, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
}

if (!fs.existsSync(path.join(repo, 'node_modules'))) {
  throw new Error('Run npm install in the repo root first.');
}

module.exports = config;
