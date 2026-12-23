import { memo, useMemo } from 'react';
import { Image, StyleSheet } from 'react-native';

import { timelineToSource } from '@/engine/timeMap';
import type { ID, ImageLayer, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { useThumbnails } from '@/media/thumbnails';

import { useHost } from '../context';
import { clamp, closestKnown, filmTiles, thumbTime } from '../layout';
import { useLook } from '../looks';
import type { FilmStripProps } from '../types';
import { useClipWindow } from '../windowStore';
import { useClipContext } from './context';
import { ZoomLayer } from './ZoomLayer';

/** Low bars would otherwise need dozens of tiny pictures each, dp. */
const MIN_TILE = 28;

/** Frames of a video clip at the times they are really shown (speed, reverse, trim), or a photo repeated. */
export const FilmStrip = memo(function FilmStrip({ layer, height, tileAspect }: FilmStripProps) {
  if (layer.type !== 'video' && layer.type !== 'image') return null;
  return <Strip layer={layer} height={height} tileAspect={tileAspect} />;
});

type FilmLayer = VideoLayer | ImageLayer;

function Strip({ layer, height, tileAspect }: { layer: FilmLayer; height: number; tileAspect: number | undefined }) {
  const { window } = useHost();
  const look = useLook();
  const clip = useClipContext();
  const asset = useProjectStore((s) => s.project?.assets[layer.assetId]);
  const { from, to } = useClipWindow(window, layer.id, layer.start, layer.duration, {
    spare: clip?.selected ? clip.spare : 0,
    tight: true,
  });
  if (!asset) return null;
  const aspect = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
  // Portrait video gets wider tiles than its shape, cropped: fewer pictures to load and easier to read.
  const shape = tileAspect ?? look.tileAspect ?? clamp(aspect, 0.75, 1.8);
  const tileWidth = Math.max(MIN_TILE, Math.round(height * shape));
  const area = { from, to, height, tileWidth };
  return (
    <ZoomLayer>
      {(pps) =>
        layer.type === 'video' ? (
          <VideoTiles layer={layer} assetDuration={asset.duration} pps={pps} {...area} />
        ) : (
          <PhotoTiles uri={asset.uri} pps={pps} {...area} />
        )
      }
    </ZoomLayer>
  );
}

type Area = { from: number; to: number; height: number; tileWidth: number; pps: number };

function PhotoTiles({ uri, from, to, height, tileWidth, pps }: Area & { uri: string }) {
  return filmTiles(from, to, pps, tileWidth).map((tile) => (
    <Tile key={tile.key} uri={uri} x={tile.x} width={tileWidth} height={height} />
  ));
}

function VideoTiles({
  layer,
  assetDuration,
  from,
  to,
  height,
  tileWidth,
  pps,
}: Area & { layer: VideoLayer; assetDuration: number }) {
  const { sourceIn, sourceOut, speed, reversed, duration } = layer;
  const { tiles, times } = useMemo(() => {
    const source = { sourceIn, sourceOut, speed, reversed, duration };
    const list = filmTiles(from, to, pps, tileWidth);
    const half = tileWidth / 2 / pps;
    return {
      tiles: list,
      times: list.map(({ localTime }) => {
        // The last tile sticks out of the clip; show the clip's end there, not what comes after it.
        const local = to <= duration ? clamp(localTime, 0, duration) : localTime;
        const span = Math.abs(timelineToSource(source, local + half) - timelineToSource(source, local - half));
        return thumbTime(timelineToSource(source, local), span, assetDuration);
      }),
    };
  }, [sourceIn, sourceOut, speed, reversed, duration, from, to, pps, tileWidth, assetDuration]);
  const uris = useThumbnails(layer.assetId, times, height);
  return tiles.map((tile, i) => {
    const time = times[i] ?? 0;
    const uri = uris[i] ?? null;
    if (uri) remember(layer.assetId, time, uri);
    return (
      <Tile
        key={tile.key}
        uri={uri ?? nearest(layer.assetId, time)}
        x={tile.x}
        width={tileWidth}
        height={height}
      />
    );
  });
}

const Tile = memo(function Tile({
  uri,
  x,
  width,
  height,
}: {
  uri: string | null;
  x: number;
  width: number;
  height: number;
}) {
  if (!uri) return null;
  return (
    <Image
      source={{ uri }}
      style={[styles.tile, { left: x, width, height }]}
      resizeMode="cover"
      resizeMethod="resize"
      fadeDuration={0}
      accessible={false}
    />
  );
});

/**
 * Thumbnails seen so far, so that a tile shows its nearest neighbour until its
 * own picture is ready, for example right after zooming in.
 */
const KNOWN_PER_ASSET = 400;
const known = new Map<ID, { times: number[]; uris: Map<number, string> }>();

function remember(assetId: ID, time: number, uri: string): void {
  let entry = known.get(assetId);
  if (!entry) known.set(assetId, (entry = { times: [], uris: new Map() }));
  const isNew = !entry.uris.has(time);
  if (isNew && entry.times.length >= KNOWN_PER_ASSET) return;
  entry.uris.set(time, uri);
  if (isNew) {
    const at = entry.times.findIndex((t) => t > time);
    entry.times.splice(at < 0 ? entry.times.length : at, 0, time);
  }
}

function nearest(assetId: ID, time: number): string | null {
  const entry = known.get(assetId);
  const t = entry ? closestKnown(entry.times, time) : null;
  return entry && t !== null ? (entry.uris.get(t) ?? null) : null;
}

const styles = StyleSheet.create({ tile: { position: 'absolute', top: 0 } });
