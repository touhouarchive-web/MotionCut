import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';

import { sampleNumber } from '@/engine/interpolation';
import { timelineToSource } from '@/engine/timeMap';
import type { AudioLayer, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import type { Waveform } from '@/media/types';
import { useWaveform } from '@/media/waveform';

import { useHost } from '../context';
import { barLevel, clamp, peakBetween, WAVE_BAR, WAVE_STEP, WAVE_TILE } from '../layout';
import type { WaveformStripProps } from '../types';
import { useClipWindow } from '../windowStore';
import { useClipContext } from './context';
import { ZoomLayer } from './ZoomLayer';

/** Loudness along a clip, as it will be heard: trim, speed, reverse, volume and fades included. */
export const WaveformStrip = memo(function WaveformStrip({
  layer,
  height,
  color = 'rgba(255, 255, 255, 0.55)',
  mirrored = false,
}: WaveformStripProps) {
  if (layer.type !== 'video' && layer.type !== 'audio') return null;
  return <Wave layer={layer} height={height} color={color} mirrored={mirrored} />;
});

type WaveProps = { layer: VideoLayer | AudioLayer; height: number; color: string; mirrored: boolean };
type TileProps = WaveProps & { index: number; width: number; wave: Waveform; pps: number };

function Wave({ layer, height, color, mirrored }: WaveProps) {
  const { window } = useHost();
  const clip = useClipContext();
  const silent = useProjectStore((s) => s.project?.assets[layer.assetId]?.hasAudio === false);
  const wave = useWaveform(layer.assetId);
  const spare = clip?.selected ? clip.spare : 0;
  const { from, to } = useClipWindow(window, layer.id, layer.start, layer.duration, { spare, tight: true });
  if (silent || !wave || wave.peaks.length === 0) return null;
  return (
    <ZoomLayer>
      {(pps) => {
        const tiles = [];
        const end = to * pps;
        for (let i = Math.floor((from * pps) / WAVE_TILE); i * WAVE_TILE < end; i++) {
          // Short clips get a small canvas instead of a whole tile.
          const width = Math.ceil(Math.min(WAVE_TILE, (layer.duration + spare) * pps - i * WAVE_TILE));
          if (width < 1) break;
          tiles.push(
            <WaveTile
              key={i}
              index={i}
              width={width}
              layer={layer}
              wave={wave}
              pps={pps}
              height={height}
              color={color}
              mirrored={mirrored}
            />,
          );
        }
        return tiles;
      }}
    </ZoomLayer>
  );
}

function tileKey(p: TileProps): unknown[] {
  const l = p.layer;
  return [
    p.index, p.width, p.wave, p.pps, p.height, p.color, p.mirrored,
    l.sourceIn, l.sourceOut, l.speed, l.reversed, l.duration, l.volume, l.fadeIn, l.fadeOut, l.muted,
  ];
}

/** An edit to anything else in the layer (position, colour, name...) must not rebuild the wave. */
function sameTile(a: TileProps, b: TileProps): boolean {
  const y = tileKey(b);
  return tileKey(a).every((v, i) => v === y[i]);
}

const WaveTile = memo(function WaveTile({ index, width, layer, wave, pps, height, color, mirrored }: TileProps) {
  const { sourceIn, sourceOut, speed, reversed, duration, volume, fadeIn, fadeOut } = layer;
  const path = useMemo(() => {
    const source = { sourceIn, sourceOut, speed, reversed, duration };
    const builder = Skia.PathBuilder.Make();
    const left = index * WAVE_TILE;
    let a = timelineToSource(source, left / pps);
    for (let x = 0; x < width; x += WAVE_STEP) {
      const t = (left + x) / pps;
      const b = timelineToSource(source, t + WAVE_STEP / pps);
      const loud = peakBetween(wave.peaks, wave.bucketsPerSecond, a, b);
      a = b;
      const local = clamp(t, 0, duration);
      const level = barLevel(loud, sampleNumber(volume, local), local, duration, fadeIn, fadeOut);
      const h = Math.max(1, level * (height - 2));
      builder.addRect(Skia.XYWHRect(x, mirrored ? (height - h) / 2 : height - h, WAVE_BAR, h));
    }
    return builder.build();
  }, [
    sourceIn, sourceOut, speed, reversed, duration, volume, fadeIn, fadeOut,
    wave, pps, index, width, height, mirrored,
  ]);
  return (
    <Canvas style={{ position: 'absolute', left: index * WAVE_TILE, top: 0, width, height }} pointerEvents="none">
      <Path path={path} color={color} opacity={layer.muted ? 0.4 : 1} />
    </Canvas>
  );
}, sameTile);
