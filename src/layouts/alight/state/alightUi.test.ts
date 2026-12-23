import { beforeEach, describe, expect, it } from 'vitest';

import { useAlightUi } from './alightUi';

const ui = () => useAlightUi.getState();

describe('alight view state', () => {
  beforeEach(() => ui().closeAll());

  it('shows one lower panel at a time', () => {
    ui().openAdd('audio');
    ui().openSection('masks');
    expect(ui()).toMatchObject({ addOpen: false, section: 'masks' });
    ui().openAdd();
    expect(ui()).toMatchObject({ addOpen: true, addTab: 'audio', section: null });
    ui().setPicking(true);
    expect(ui()).toMatchObject({ addOpen: false, picking: true });
    ui().openSection('effects');
    expect(ui()).toMatchObject({ picking: false, section: 'effects' });
  });

  it('goes back from the curve to its section, and takes both down together', () => {
    ui().openSection('transform');
    ui().setRail({ paths: ['transform.x'], title: 'Position', reset: null });
    ui().setCurve(true);
    ui().setCurve(false);
    expect(ui()).toMatchObject({ section: 'transform', rail: { title: 'Position' } });
    ui().setCurve(true);
    ui().closeSection();
    expect(ui()).toMatchObject({ section: null, curve: false, rail: null });
  });

  it('remembers the drawer tab when everything closes', () => {
    ui().openAdd('object');
    ui().closeAll();
    expect(ui()).toMatchObject({ addOpen: false, addTab: 'object' });
  });
});
