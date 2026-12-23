// react-native-worklets can't make background threads in a browser. Here their jobs run on the
// page's own thread, one after the other, so covers and stills are drawn by the app's real code.
import { RuntimeKind } from 'react-native-worklets/lib/module/runtimeKind.js';

export const UIRuntimeId = RuntimeKind.UI;

export function createWorkletRuntime(config) {
  return { name: typeof config === 'string' ? config : (config?.name ?? 'runtime') };
}
export function runOnRuntimeSync(_runtime, job, ...args) {
  return job(...args);
}
export async function runOnRuntimeAsync(_runtime, job, ...args) {
  await new Promise((done) => setTimeout(done, 0));
  return job(...args);
}
export function scheduleOnRuntime(_runtime, job, ...args) {
  setTimeout(() => job(...args), 0);
}
export function runOnRuntime(runtime, job) {
  return (...args) => scheduleOnRuntime(runtime, job, ...args);
}

const missing = (name) => () => {
  throw new Error(`${name} is not available in the web harness`);
};
export const scheduleOnRuntimeWithId = missing('scheduleOnRuntimeWithId');
export const runOnRuntimeSyncWithId = missing('runOnRuntimeSyncWithId');
export const runOnRuntimeAsyncWithId = missing('runOnRuntimeAsyncWithId');
export const getUIRuntimeHolder = missing('getUIRuntimeHolder');
export const getUISchedulerHolder = missing('getUISchedulerHolder');
