import { registerRootComponent } from 'expo';
import { createElement, useEffect, useState, type ComponentType } from 'react';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

/** Skia reads CanvasKit when its module is evaluated, so the app is required only after it loads. */
function Harness() {
  const [App, setApp] = useState<ComponentType | null>(null);
  useEffect(() => {
    LoadSkiaWeb({ locateFile: (file: string) => `/${file}` })
      .then(() => {
        const mod = require('../../App') as { default: ComponentType };
        // For the scripts: they pick layers by name and compare state across a layout switch.
        Object.assign(globalThis, {
          __mc: {
            project: (require('@/engine/useProjectStore') as object as { useProjectStore: unknown }).useProjectStore,
            editor: (require('@/engine/useEditorStore') as object as { useEditorStore: unknown }).useEditorStore,
            history: (require('@/engine/historyStore') as object as { useHistoryStore: unknown }).useHistoryStore,
            mode: (require('@/engine/layoutModeStore') as object as { useLayoutModeStore: unknown }).useLayoutModeStore,
          },
        });
        setApp(() => mod.default);
      })
      .catch((e: unknown) => console.error('Harness failed to start', e));
  }, []);
  return App ? createElement(App) : null;
}

registerRootComponent(Harness);
