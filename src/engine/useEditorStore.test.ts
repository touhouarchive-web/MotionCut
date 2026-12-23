import { beforeEach, expect, it } from 'vitest';

import { useEditorStore } from './useEditorStore';
import { useProjectStore } from './useProjectStore';

const editor = () => useEditorStore.getState();
let shape = '';
beforeEach(() => {
  useProjectStore.getState().newProject();
  shape = useProjectStore.getState().addShapeLayer('star');
});

it.each(['maskPath', 'editPath'] as const)('ends %s with the selection it works on', (mode) => {
  editor().setDrawMode(mode);
  editor().select(null);
  expect(editor().drawMode).toBeNull();

  editor().select(shape);
  editor().setDrawMode(mode);
  useProjectStore.getState().removeLayers([shape]);
  expect(editor().drawMode).toBeNull();
});

it('keeps drawing while every stroke selects a new layer', () => {
  editor().setDrawMode('freehand');
  useProjectStore.getState().addShapeLayer('path', { nodes: [], closed: false });
  expect(editor().drawMode).toBe('freehand');
});
