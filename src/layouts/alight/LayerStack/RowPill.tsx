import { memo } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { LAYER_COLORS } from '@/engine/factories';
import type { Layer, Track } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useThumbnails } from '@/media/thumbnails';
import { Icon, useTheme } from '@/ui';
import { useTimeline } from '@/ui/timeline';
import { isInitialRun } from '@/ui/timeline/refs';

import { toggleVisible } from '../common/actions';
import { layerIcon, layerTitle } from '../common/layerInfo';
import { useAsset } from '../common/project';
import { ROW_HEIGHT } from '../screen';
import { useAlightUi } from '../state/alightUi';
import { useIsDragging, usePillGesture, useStackRowStyle } from './reorder';

export const PILL_WIDTH = 60;
/** Width of the "<" and ">" tabs at the ends of a selected bar. */
export const TRIM_TAB = 27;
const COLOR = '#2B313F';
const EDGE = '#3E4557';

type Props = {
  layer: Layer;
  track: Track | null;
  top: number;
  selected: boolean;
  /** Name of the layer that this one cuts out as its matte; such a layer hides itself. */
  cutsOut: string | null;
  parentName: string | null;
};

/** Left end of a row, fixed at the screen's edge: the eye and a small picture. Hold it to drag the row. */
export const RowPill = memo(function RowPill({ layer, track, top, selected, cutsOut, parentName }: Props) {
  const theme = useTheme();
  const { time } = usePlayback();
  const { pps, viewportWidth } = useTimeline();
  const place = useStackRowStyle(layer.id, top);
  const { start } = layer;
  // The pill makes way while it would lie on the tab that trims the start of its own bar.
  const aside = useAnimatedStyle(() => {
    if (isInitialRun() || !selected) return { transform: [{ translateX: 0 }] };
    const edge = viewportWidth / 2 + (start - time.value) * pps.value;
    const covered = edge > 0 && edge - TRIM_TAB < PILL_WIDTH;
    return { transform: [{ translateX: withTiming(covered ? -PILL_WIDTH - 2 : 0, { duration: 140 }) }] };
  });
  const locked = layer.locked || (track?.locked ?? false);
  const visible = layer.visible && !(track?.hidden ?? false);
  const gesture = usePillGesture(layer.id, locked);
  const isDragging = useIsDragging();
  const title = layerTitle(layer);
  const tagged = layer.colorTag.toUpperCase() !== LAYER_COLORS[layer.type].toUpperCase();
  const matte = !visible && cutsOut !== null;
  const notes = [locked && 'locked', parentName && `follows ${parentName}`].filter(Boolean).join(', ');
  return (
    <Animated.View style={[styles.row, place]} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.pill, { borderColor: selected ? theme.textFaint : EDGE }, aside]} collapsable={false}>
          {tagged ? <View style={[styles.tag, { backgroundColor: layer.colorTag }]} /> : null}
          <Pressable
            style={styles.eye}
            hitSlop={HIT}
            onPress={() => isDragging() || toggleVisible(layer.id)}
            accessibilityRole="button"
            accessibilityLabel={matte ? `${title} is hidden and cuts out ${cutsOut}. Show it` : `${visible ? 'Hide' : 'Show'} ${title}`}
            testID={`alight-eye-${layer.id}`}
          >
            <Icon
              name={matte ? 'lucide:venetian-mask' : visible ? 'lucide:eye' : 'lucide:eye-off'}
              size={18}
              color={matte ? theme.accent : visible ? theme.text : theme.textFaint}
            />
          </Pressable>
          <Pressable
            style={styles.picture}
            hitSlop={HIT}
            onPress={() => isDragging() || useEditorStore.getState().select(layer.id, useAlightUi.getState().picking)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={notes ? `${title}, ${notes}` : title}
            accessibilityHint="Hold and drag to change the order"
            testID={`alight-pill-${layer.id}`}
          >
            <View style={!visible && styles.faded}>
              <Picture layer={layer} />
            </View>
            {locked ? <Badge icon="lucide:lock" style={styles.lock} /> : null}
            {parentName ? <Badge icon="lucide:link-2" style={styles.link} /> : null}
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
});

const HIT = { top: 4, bottom: 4 };

function Badge({ icon, style }: { icon: string; style: object }) {
  return (
    <View style={[styles.badge, style]} pointerEvents="none">
      <Icon name={icon} size={8} color="#FFFFFF" />
    </View>
  );
}

function Picture({ layer }: { layer: Layer }) {
  if (layer.type === 'image') return <Still assetId={layer.assetId} layer={layer} />;
  if (layer.type === 'video') return <Frame assetId={layer.assetId} at={layer.sourceIn} layer={layer} />;
  return <TypeIcon layer={layer} />;
}

function TypeIcon({ layer }: { layer: Layer }) {
  return <Icon name={layerIcon(layer)} size={17} color="#D5D8E2" />;
}

function Still({ assetId, layer }: { assetId: string; layer: Layer }) {
  const asset = useAsset(assetId);
  return asset ? <Image source={{ uri: asset.uri }} style={styles.thumb} /> : <TypeIcon layer={layer} />;
}

function Frame({ assetId, at, layer }: { assetId: string; at: number; layer: Layer }) {
  const [uri] = useThumbnails(assetId, [Math.max(0.05, at)], 40);
  return uri ? <Image source={{ uri }} style={styles.thumb} /> : <TypeIcon layer={layer} />;
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, top: 0, width: PILL_WIDTH, height: ROW_HEIGHT },
  pill: {
    width: PILL_WIDTH,
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLOR,
    borderTopRightRadius: ROW_HEIGHT / 2,
    borderBottomRightRadius: ROW_HEIGHT / 2,
    borderWidth: 1,
    borderLeftWidth: 0,
    overflow: 'hidden',
  },
  tag: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  eye: { width: 33, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  picture: { flex: 1, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', paddingRight: 5 },
  thumb: { width: 14, height: 19, borderRadius: 1 },
  faded: { opacity: 0.45 },
  badge: { position: 'absolute', width: 11, height: 11, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#11141D' },
  lock: { right: 3, bottom: 2 },
  link: { right: 3, top: 2 },
});
