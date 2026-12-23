import type { WorkletRuntime } from 'react-native-worklets';

export type MediaRuntimeName = 'bake' | 'grab' | 'audio';

export function mediaRuntime(_name: MediaRuntimeName): WorkletRuntime {
  throw new Error('Background media work is not available in the browser.');
}
