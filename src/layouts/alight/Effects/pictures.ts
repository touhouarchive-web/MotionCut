import { PixelRatio } from 'react-native';

import type { Painting } from '../../effects/pictures/paint';
import type { PictureRequest } from '../../effects/pictures/pictures';
import type { Shot } from '../Pictures/scene';

const px = (dp: number) => Math.round(dp * PixelRatio.get());

export const paintingOf = (shot: Shot, width: number, height: number): Painting => ({
  scene: shot.scene, compId: shot.compId, time: shot.time, width: px(width), height: px(height), background: '#2B2E3D', images: {},
});

/** Sizes are dp. Our samples never change, so their pictures are kept between sessions. */
export const shotRequest = (name: string, shot: () => Shot, width: number, height: number): PictureRequest => ({
  key: `${name}@${px(width)}x${px(height)}`,
  keep: true,
  build: () => paintingOf(shot(), width, height),
});
