import { beforeEach, expect, it, vi } from 'vitest';

import { useProjectStore } from '@/engine/useProjectStore';

import { useOverlayStore } from './overlayStore';
import { toast } from './toast';

const shown = () => useOverlayStore.getState().toast?.message;
beforeEach(() => useProjectStore.getState().newProject());

it('takes "Undo" away with the next edit, which it would undo instead', () => {
  toast('Clip deleted', { action: { label: 'Undo', onPress: vi.fn() } });
  expect(shown()).toBe('Clip deleted');
  useProjectStore.getState().addTextLayer();
  expect(shown()).toBeUndefined();
});

it('leaves other messages alone', () => {
  toast('Clip deleted', { action: { label: 'Undo', onPress: vi.fn() } });
  toast('Saved');
  useProjectStore.getState().addTextLayer();
  expect(shown()).toBe('Saved');
});
