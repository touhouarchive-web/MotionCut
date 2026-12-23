import { describe, expect, it } from 'vitest';
import { memorySource } from '../audio/bytes';
import { readMp4 } from '../audio/mp4';
import { makeHeif, makeMp4 } from '../audio/testMedia';
import { isHeif, TILE_SECONDS, unpackHeif } from './heif';

const tiles = Array.from({ length: 6 }, (_, i) => Array.from({ length: 10 + i }, () => i + 1));
const grid = { config: [1, 2, 3, 4], tiles, columns: 3, rows: 2, tileWidth: 512, tileHeight: 512, width: 1500, height: 1000 };

describe('unpackHeif', () => {
  it('turns the tiles of a photo into the frames of a video', () => {
    const photo = unpackHeif(makeHeif(grid))!;
    expect(photo).toMatchObject({ tiles: 6, columns: 3, rows: 2, tileWidth: 512, width: 1500, height: 1000, rotation: 0, mirrored: false });
    const video = readMp4(memorySource(photo.mp4))!.video!;
    expect(video).toMatchObject({ codec: 'hvc1', codedWidth: 512, codedHeight: 512, frameCount: 6, rotation: 0, syncTimes: [] });
    expect(video.lastTime).toBeCloseTo(5 * TILE_SECONDS, 6);
    // The samples follow each other at the end of the file, untouched.
    expect([...photo.mp4.subarray(photo.mp4.length - tiles.flat().length)]).toEqual(tiles.flat());
  });

  it('reads a photo in one piece', () => {
    const photo = unpackHeif(makeHeif({ ...grid, tiles: [tiles[0]!], columns: 1, rows: 1, tileWidth: 800, tileHeight: 600, width: 800, height: 600, irot: 3 }))!;
    expect(photo).toMatchObject({ tiles: 1, width: 800, height: 600, rotation: 90 });
  });

  it('understands every combination of turning and mirroring', () => {
    // Follow a point near the top left corner through both descriptions.
    const w = 300;
    const h = 200;
    type P = [number, number, number, number];
    const turnLeft = ([x, y, pw, ph]: P): P => [y, pw - x, ph, pw];
    const flipX = ([x, y, pw, ph]: P): P => [pw - x, y, pw, ph];
    const flipY = ([x, y, pw, ph]: P): P => [x, ph - y, pw, ph];
    const turn = (p: P, n: number): P => (n > 0 ? turn(turnLeft(p), n - 1) : p);
    for (const irot of [0, 1, 2, 3]) {
      for (const imir of [undefined, 0, 1]) {
        for (const mirrorFirst of [true, false]) {
          const photo = unpackHeif(makeHeif({ ...grid, irot, ...(imir === undefined ? null : { imir }), mirrorFirst, width: w, height: h }))!;
          const start: P = [10, 20, w, h];
          const mirror = (p: P) => (imir === undefined ? p : imir === 1 ? flipX(p) : flipY(p));
          const expected = mirrorFirst ? turn(mirror(start), irot) : mirror(turn(start, irot));
          const got = turn(photo.mirrored ? flipX(start) : start, (4 - photo.rotation / 90) % 4);
          expect(got, `irot ${irot} imir ${imir} mirrorFirst ${mirrorFirst}`).toEqual(expected);
        }
      }
    }
  });

  it('refuses other files', () => {
    expect(isHeif(makeMp4({ audio: { packets: 4 } }).bytes)).toBe(false);
    expect(unpackHeif(new Uint8Array(100))).toBeNull();
    expect(unpackHeif(makeHeif({ ...grid, rows: 3 }))).toBeNull();
    const cut = makeHeif(grid);
    expect(unpackHeif(cut.subarray(0, 60))).toBeNull();
  });
});
