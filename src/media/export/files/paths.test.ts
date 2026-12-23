import { describe, expect, it } from 'vitest';
import { createDemoProject, createProject } from '@/engine/factories';
import type { MediaAsset, Project } from '@/engine/types';
import { validateProject } from '@/engine/validateProject';
import {
  baseName,
  copyName,
  displayName,
  exportFileName,
  fromStoredUri,
  mediaExtension,
  parseProject,
  serialiseProject,
  toStoredUri,
  unusedFiles,
} from './paths';

const FOLDER = 'file:///data/user/0/com.app/files/projects/p1/';

const asset = (id: string, uri: string): MediaAsset => ({
  id, kind: 'video', name: id, uri, width: 1920, height: 1080, duration: 5, hasAudio: true, rotation: 90, beats: [0.5, 1],
});

function withAssets(...assets: MediaAsset[]): Project {
  const project = createProject({ name: 'Trip' });
  for (const a of assets) project.assets[a.id] = a;
  return project;
}

describe('names', () => {
  it('reads names out of URIs', () => {
    expect(baseName('file:///a/b/My%20clip%20%231.mp4')).toBe('My clip #1.mp4');
    expect(baseName('content://media/external/video/1000012345')).toBe('1000012345');
    expect(baseName('/plain/100%.mov')).toBe('100%.mov');
  });

  it('trusts the MIME type over the name', () => {
    expect(mediaExtension('video', '1000012345', 'video/mp4')).toBe('mp4');
    expect(mediaExtension('image', 'photo.jpg', 'image/heic')).toBe('heic');
    expect(mediaExtension('audio', 'song.FLAC', null)).toBe('flac');
    expect(mediaExtension('audio', 'no extension', 'application/octet-stream')).toBe('m4a');
    expect(mediaExtension('audio', 'x.ogg', 'audio/ogg; codecs=opus')).toBe('ogg');
  });

  it('makes readable display names', () => {
    expect(displayName('../../etc/VID_20260101.mp4', 'Video')).toBe('VID_20260101');
    expect(displayName('旅行 🎬 day 1.mov', 'Video')).toBe('旅行 🎬 day 1');
    expect(displayName('evil\u202egpj.mp4', 'Video')).toBe('evilgpj');
    expect(displayName(null, 'Video')).toBe('Video');
    expect(displayName('.mp4', 'Video')).toBe('Video');
    expect(Array.from(displayName('🎬'.repeat(100), 'Video'))).toHaveLength(60);
  });

  it('makes export file names without special characters', () => {
    const at = new Date(2026, 11, 3, 9, 5, 7);
    expect(exportFileName('My: trip / "2026"?', at)).toBe('My_trip_2026_20261203_090507.mp4');
    expect(exportFileName('///', at)).toBe('MotionCut_20261203_090507.mp4');
    expect(exportFileName('旅行', at)).toBe('旅行_20261203_090507.mp4');
  });

  it('finds a free copy name', () => {
    expect(copyName('Trip', ['Trip'])).toBe('Trip copy');
    expect(copyName('Trip copy', ['Trip', 'Trip copy'])).toBe('Trip copy 2');
    expect(copyName('Trip copy 2', ['Trip copy', 'Trip copy 2'])).toBe('Trip copy 3');
  });
});

describe('stored paths', () => {
  it('stores media relative to the project and resolves it again', () => {
    for (const name of ['a1.mp4', 'my%20clip.mp4', 'caf%C3%A9%20%231.mov']) {
      const uri = `${FOLDER}media/${name}`;
      const stored = toStoredUri(uri, FOLDER);
      expect(stored.startsWith('media/')).toBe(true);
      expect(fromStoredUri(stored, FOLDER)).toBe(uri);
    }
  });

  it('follows the app folder when it moves', () => {
    const elsewhere = 'file:///data/user/10/com.app/files/projects/p1/';
    expect(fromStoredUri('media/a1.mp4', elsewhere)).toBe(`${elsewhere}media/a1.mp4`);
    expect(fromStoredUri(`${FOLDER}media/a1.mp4`, elsewhere)).toBe(`${elsewhere}media/a1.mp4`);
  });

  it('leaves other URIs alone', () => {
    for (const uri of ['blob:http://localhost/123', 'content://media/1', 'file:///sdcard/Movies/x.mp4']) {
      expect(toStoredUri(uri, FOLDER)).toBe(uri);
      expect(fromStoredUri(uri, FOLDER)).toBe(uri);
    }
  });
});

describe('project files', () => {
  it('survives saving and loading unchanged', () => {
    for (const project of [withAssets(asset('v1', `${FOLDER}media/v1.mp4`)), createDemoProject()]) {
      const text = serialiseProject(project, FOLDER);
      expect(text).not.toContain(FOLDER);
      expect(parseProject(text, FOLDER, validateProject)).toEqual(project);
    }
  });

  it('does not change the project it saves', () => {
    const project = withAssets(asset('v1', `${FOLDER}media/v1.mp4`));
    const before = JSON.stringify(project);
    serialiseProject(project, FOLDER);
    expect(JSON.stringify(project)).toBe(before);
  });

  it('returns null for damaged files', () => {
    const text = serialiseProject(createDemoProject(), FOLDER);
    expect(parseProject(text.slice(0, text.length / 2), FOLDER, validateProject)).toBeNull();
    expect(parseProject('{}', FOLDER, validateProject)).toBeNull();
    expect(parseProject('', FOLDER, validateProject)).toBeNull();
  });

  it('knows which media files are no longer used', () => {
    const project = withAssets(asset('v1', `${FOLDER}media/v%201.mp4`));
    expect(unusedFiles(['v 1.mp4', 'old.mp4'], project)).toEqual(['old.mp4']);
  });
});
