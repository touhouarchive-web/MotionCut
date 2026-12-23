import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests cover plain TypeScript only (engine, store logic, helpers).
// A test that imports react-native, Skia, Reanimated or an expo-* module will not run here.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // The randomised engine tests are slow on small CI machines.
    testTimeout: 60_000,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    passWithNoTests: true,
  },
});
