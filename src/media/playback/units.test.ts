import { afterEach, describe, expect, it } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { createAudioLayer, createGroupLayer, createProject, createTrack, createVideoLayer } from '@/engine/factories';
import type { Composition, Layer, Project } from '@/engine/types';

import { toPath, toUri } from '../native/paths';
import { collectAudioClips, joinAudio, shownTime, type AudioClip } from './clips';
import { advanceClock } from './clock';
import { timeInComp } from './compTime';
import { asset } from './fakes';
import { clearMediaLog, mediaLog, mediaLogText } from './log';
import { buildWindows, planVoices, windowIndexAt, type VoiceInfo } from './windowPlanner';

describe('advanceClock', () => {
  it('runs by itself, and drifts gently towards a leader', () => {
    expect(advanceClock(1, 0.016, null)).toBeCloseTo(1.016);
    let t = 1;
    let leader = 0.95;
    for (let i = 0; i < 60; i++) {
      leader += 1 / 60;
      const next = advanceClock(t, 1 / 60, leader);
      expect(next).toBeGreaterThan(t);
      t = next;
    }
    expect(Math.abs(t - leader)).toBeLessThan(0.002);
  });
  it('ignores a leader that is far off, except after a stall', () => {
    expect(advanceClock(1, 0.016, 3)).toBeCloseTo(1.016);
    expect(advanceClock(1, 0.7, 1.7)).toBeCloseTo(1.7);
  });
});

const run = (id: string, from: number, to: number, z = 0) => ({ id, from, to, z });

describe('windows', () => {
  it('splits where the set of clips changes, and ranks by height', () => {
    const windows = buildWindows([run('a', 0, 10), run('b', 2, 6, 1), run('c', 4, 5, 2)], 2);
    expect(windows).toEqual([
      { start: 0, end: 2, live: ['a'], held: [] },
      { start: 2, end: 4, live: ['b', 'a'], held: [] },
      { start: 4, end: 5, live: ['c', 'b'], held: ['a'] },
      { start: 5, end: 6, live: ['b', 'a'], held: [] },
      { start: 6, end: 10, live: ['a'], held: [] },
    ]);
    expect(windowIndexAt(windows, 5)).toBe(3);
    expect(windowIndexAt(windows, 99)).toBe(5);
  });
  it('skips empty stretches', () => {
    expect(buildWindows([run('a', 0, 1), run('b', 3, 4)], 4).map((w) => [w.start, w.end])).toEqual([[0, 1], [3, 4]]);
  });
});

describe('planVoices', () => {
  const windows = buildWindows([run('a', 0, 2), run('b', 2, 4), run('c', 4, 6), run('d', 20, 22)], 4);
  const signature: Record<string, string> = { a: 'x', b: 'y', c: 'x', d: 'z' };
  const plan = (time: number, voices: VoiceInfo[], maxVoices = 3) =>
    planVoices({ windows, signatureOf: (id) => signature[id] ?? null, time, horizon: 2.5, voices, maxVoices });
  const voice = (id: number, runId: string | null, sig: string, lastUsed = id): VoiceInfo => ({ id, runId, signature: sig, lastUsed });

  it('opens what is on screen and what comes next', () => {
    expect(plan(0, []).create.map((c) => c.runId)).toEqual(['a', 'b']);
    expect(plan(7, []).create).toEqual([]);
  });
  it('keeps a clip on its voice and hands free ones to clips of the same file', () => {
    const result = plan(2.1, [voice(1, 'a', 'x'), voice(2, 'b', 'y')]);
    expect(result.create).toEqual([]);
    expect(result.assign).toEqual([{ voiceId: 1, runId: 'c' }, { voiceId: 2, runId: 'b' }]);
  });
  it('replaces the longest-unused voice when all are taken', () => {
    const result = plan(18, [voice(1, null, 'x', 5), voice(2, null, 'y', 3)], 2);
    expect(result).toMatchObject({ dispose: [2], create: [{ runId: 'd', signature: 'z' }] });
  });
  it('reports runs that find no decoder instead of going over the limit', () => {
    const many = buildWindows([run('a', 0, 1), run('b', 0, 1, 1), run('c', 0, 1, 2)], 3);
    const result = planVoices({ windows: many, signatureOf: (id) => id, time: 0, horizon: 1, voices: [], maxVoices: 2 });
    expect(result.create.map((c) => c.runId)).toEqual(['c', 'b']);
    expect(result.starved).toEqual(['a']);
  });
  it('closes extra voices when the limit goes down', () => {
    const result = plan(7, [voice(1, null, 'x'), voice(2, null, 'y'), voice(3, null, 'z')], 1);
    expect(result.dispose).toEqual([1, 2]);
  });
});

function audioProject(edit: (comp: Composition, project: Project) => void): Project {
  const project = createProject({ fps: 30 });
  const comp = project.comps[project.rootCompId]!;
  const media = asset('m');
  project.assets.m = media;
  const music = createTrack('audio');
  comp.tracks.push(music);
  comp.layers.v = { ...createVideoLayer(media, 30), id: 'v', trackId: comp.tracks[0]!.id, start: 0, duration: 5, sourceIn: 0, sourceOut: 5 };
  comp.layers.m = { ...createAudioLayer(media, 30), id: 'm', trackId: music.id, start: 1, duration: 4, sourceIn: 10, sourceOut: 14 };
  edit(comp, project);
  return project;
}
const heard = (project: Project, compId = project.rootCompId) =>
  collectAudioClips(project, compId, (layer, a) => ({ uri: a.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: layer.volume.value }))
    .map((c) => c.layerIds.join('+'));

describe('sound', () => {
  it('honours every kind of mute', () => {
    expect(heard(audioProject(() => undefined))).toEqual(['v', 'm']);
    expect(heard(audioProject((_, p) => void (p.primaryMuted = true)))).toEqual(['m']);
    expect(heard(audioProject((c) => void (c.tracks[1]!.muted = true)))).toEqual(['v']);
    expect(heard(audioProject((c) => void (c.tracks[0]!.hidden = true)))).toEqual(['m']);
    expect(heard(audioProject((c) => void ((c.layers.m as Extract<Layer, { type: 'audio' }>).muted = true)))).toEqual(['v']);
    expect(heard(audioProject((c) => void (c.layers.v!.visible = false)))).toEqual(['m']);
    expect(heard(audioProject((_, p) => void (p.assets.m = { ...p.assets.m!, hasAudio: false })))).toEqual(['m']);
  });

  it('silences a group on a muted track, and clips the sound to the group', () => {
    const wrap = (edit: (outer: Composition, p: Project) => void) =>
      audioProject((comp, p) => {
        const outer: Composition = { ...comp, id: 'outer', tracks: [createTrack('primary'), createTrack('visual')], layers: {} };
        outer.layers.g = { ...createGroupLayer(comp.id, 2), id: 'g', trackId: outer.tracks[1]!.id, start: 10, compOffset: 1.5 };
        p.comps.outer = outer;
        p.rootCompId = 'outer';
        edit(outer, p);
      });
    const open = wrap(() => undefined);
    expect(heard(open)).toEqual(['v', 'm']);
    const clips = collectAudioClips(open, 'outer', (layer, a) => ({ uri: a.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: 1 }));
    expect(clips.find((c) => c.layerIds[0] === 'm')).toMatchObject({ start: 10, end: 12, srcIn: 10.5, srcOut: 12.5 });
    expect(heard(wrap((outer) => void (outer.tracks[1]!.muted = true)))).toEqual([]);
    // "Mute clip audio" is about the main storyline, not about what is inside a group elsewhere.
    expect(heard(wrap((_, p) => void (p.primaryMuted = true)))).toEqual(['v', 'm']);
  });

  it('joins only pieces that continue each other', () => {
    const a: AudioClip = { uri: 'u', volume: 1, srcIn: 0, srcOut: 2, start: 5, end: 7, layerIds: ['a'] };
    const b: AudioClip = { ...a, srcIn: 2, srcOut: 4, start: 7, end: 9, layerIds: ['b'] };
    expect(joinAudio([b, a])).toEqual([{ ...a, srcOut: 4, end: 9, layerIds: ['a', 'b'] }]);
    expect(joinAudio([a, { ...b, volume: 0.5 }])).toHaveLength(2);
    expect(joinAudio([a, { ...b, srcIn: 2.2 }])).toHaveLength(2);
  });
});

describe('timeInComp', () => {
  it('stays on the same moment when a group is opened and closed', () => {
    const project = audioProject((comp, p) => {
      const outer: Composition = { ...comp, id: 'outer', tracks: [createTrack('primary')], layers: {} };
      outer.layers.g = { ...createGroupLayer(comp.id, 3), id: 'g', trackId: outer.tracks[0]!.id, start: 10, compOffset: 1 };
      p.comps.outer = outer;
      p.rootCompId = 'outer';
    });
    const inner = Object.keys(project.comps).find((id) => id !== 'outer')!;
    const scene = compileScene(project);
    const opened = timeInComp(scene, 'outer', inner, 11.5, null);
    expect(opened).toEqual({ time: 2.5, group: 'g' });
    expect(timeInComp(scene, inner, 'outer', 2, opened.group)).toEqual({ time: 11, group: null });
    expect(timeInComp(scene, 'outer', inner, 0, null).time).toBe(1);
  });
  it('shows the last frame at the end', () => {
    expect(shownTime(5, 5, 30)).toBeCloseTo(5 - 1 / 60);
    expect(shownTime(4.9, 5, 30)).toBe(4.9);
  });
});

describe('media log', () => {
  afterEach(clearMediaLog);
  it('counts repeats and keeps the newest entries', () => {
    mediaLog('w', 'a', 'same');
    mediaLog('w', 'a', 'same');
    expect(mediaLogText()).toMatch(/w \[a\] same \(x2\)$/);
    for (let i = 0; i < 400; i++) mediaLog('i', 'n', `line ${i}`);
    const lines = mediaLogText().split('\n');
    expect(lines).toHaveLength(300);
    expect(lines[0]).toContain('line 100');
    expect(lines[299]).toContain('line 399');
  });
});

describe('paths', () => {
  it('converts both ways, also with spaces and non-Latin names', () => {
    const uri = 'file:///data/my%20clips/%E8%A7%86%E9%A2%91.mp4';
    expect(toPath(uri)).toBe('/data/my clips/视频.mp4');
    expect(toUri(toPath(uri))).toBe(uri);
    expect(toPath('/plain/a%b.mp4')).toBe('/plain/a%b.mp4');
    expect(toPath('file:///a%b.mp4')).toBe('/a%b.mp4');
  });
});
