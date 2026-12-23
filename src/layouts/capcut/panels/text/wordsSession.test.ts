import { beforeEach, expect, it } from 'vitest';

import { useHistoryStore } from '@/engine/historyStore';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { getComp, getLayer } from '../../state/hooks';
import { openWords } from './wordsSession';

const store = () => useProjectStore.getState();
const steps = () => useProjectStore.temporal.getState().pastStates.length;
const snapshot = () => JSON.stringify({ ...store().project, updatedAt: 0 });
/** Typing in a field: one step from the first letter until the field lets go. */
const type = (id: ID, ...drafts: string[]) => {
  store().beginGesture();
  for (const content of drafts) store().updateTextStyle(id, { content });
  store().endGesture();
};

beforeEach(() => {
  store().newProject();
  store().addShapeLayer('star');
});

it('leaves no trace of a new text without words', () => {
  const before = snapshot();
  const id = store().addTextLayer({ content: 'Your text' });
  const close = openWords(id);
  type(id, 'a', 'ab', '');
  close();
  expect(snapshot()).toBe(before);
  expect(steps()).toBe(1);
  useHistoryStore.getState().undo();
  expect(Object.keys(getComp()!.layers)).toHaveLength(0);
});

it('also while the field still holds the keyboard, and after a preset was tried', () => {
  const id = store().addTextLayer({ content: 'Your text' });
  const close = openWords(id);
  store().updateTextStyle(id, { bold: true });
  store().beginGesture();
  store().updateTextStyle(id, { content: ' ' });
  close();
  store().endGesture();
  expect(getLayer(id)).toBeNull();
  expect(steps()).toBe(1);
});

it('keeps a text with words, and its steps', () => {
  const id = store().addTextLayer({ content: 'Your text' });
  const close = openWords(id);
  type(id, 'Hello');
  close();
  expect(getLayer(id)).not.toBeNull();
  expect(steps()).toBe(3);
});

it('brings an old text back with one undo', () => {
  const id = store().addTextLayer({ content: 'Your text' });
  type(id, 'Hello');
  const before = snapshot();
  const close = openWords(id);
  type(id, 'Hell', '');
  close();
  expect(getLayer(id)).toBeNull();
  expect(steps()).toBe(4);
  useHistoryStore.getState().undo();
  expect(snapshot()).toBe(before);
});

it('does nothing to a text that was deleted meanwhile', () => {
  const id = store().addTextLayer({ content: 'Your text' });
  const close = openWords(id);
  store().removeLayers([id]);
  close();
  expect(steps()).toBe(3);
});
