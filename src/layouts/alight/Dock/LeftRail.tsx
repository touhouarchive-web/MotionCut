import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Easing, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { EasingThumb, haptics, Icon, toast, usePlayheadValue, useSegmentEasing, useTheme } from '@/ui';

import { isLocked } from '../common/actions';
import { goToSegment, keyedAt, pathsToKey, visibleSegments } from '../common/keyframes';
import { useFps } from '../common/project';
import { RAIL_WIDTH } from '../screen';
import { type RailTarget, useAlightUi } from '../state/alightUi';

/** Left edge of an open section: back, keyframe, curve, more. Four even places. */
export const LeftRail = memo(function LeftRail({ layer }: { layer: Layer }) {
  const rail = useAlightUi((s) => s.rail);
  const curve = useAlightUi((s) => s.curve);
  const setCurve = useAlightUi((s) => s.setCurve);
  const closeSection = useAlightUi((s) => s.closeSection);
  const menu = useAlightUi((s) => s.menu);
  const setMenu = useAlightUi((s) => s.setMenu);
  const more = (
    <Place label="More" onPress={() => setMenu(menu === 'rail' ? null : 'rail')} dim={!rail} disabled={!rail} testID="alight-rail-more">
      {(color) => <Icon name="lucide:ellipsis" size={26} color={color} />}
    </Place>
  );
  if (curve) {
    return (
      <Rail color="#333750">
        <Place label="Back from the curve" onPress={() => setCurve(false)} testID="alight-rail-back">
          {(color) => <Icon name="lucide:arrow-left" size={24} color={color} />}
        </Place>
        <View style={styles.place} />
        {rail ? <SwapButton layer={layer} rail={rail} /> : <View style={styles.place} />}
        {more}
      </Rail>
    );
  }
  return (
    <Rail>
      <Place label="Back to the layer" onPress={closeSection} testID="alight-rail-back">
        {(color) => <Icon name="lucide:arrow-left" size={24} color={color} />}
      </Place>
      <KeyframePlace layer={layer} rail={rail} />
      <CurvePlace layer={layer} rail={rail} onOpen={() => setCurve(true)} />
      {more}
    </Rail>
  );
});

function Rail({ children, color }: { children: ReactNode; color?: string }) {
  const theme = useTheme();
  return <View style={[styles.rail, { backgroundColor: color ?? theme.surface2, borderRightColor: color ?? '#171923' }]}>{children}</View>;
}

type PlaceProps = {
  label: string;
  hint?: string;
  onPress: () => void;
  dim?: boolean;
  disabled?: boolean;
  testID: string;
  children: (color: string) => ReactNode;
};

function Place({ label, hint, onPress, dim = false, disabled = false, testID, children }: PlaceProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.place, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: dim }}
      testID={testID}
    >
      {children(dim ? '#3B4056' : theme.text)}
    </Pressable>
  );
}

/** A filled diamond with a plus, or with a minus on a keyframe. */
function KeyframePlace({ layer, rail }: { layer: Layer; rail: RailTarget | null }) {
  const { getTime } = usePlayback();
  const fps = useFps();
  const paths = rail?.paths ?? [];
  const state = usePlayheadValue((t) => {
    if (paths.length === 0) return 'off';
    if (keyedAt(layer, paths, t, fps).length > 0) return 'on';
    const local = t - layer.start;
    return local < -0.5 / fps || local > layer.duration + 0.5 / fps ? 'outside' : 'free';
  }, 12);
  const usable = state === 'on' || state === 'free';
  const press = () => {
    if (paths.length === 0) return;
    if (isLocked(layer)) toast('Unlock the layer first');
    else if (state === 'outside') toast('Move the playhead onto the layer to add a keyframe');
    else {
      haptics.impact();
      const here = keyedAt(layer, paths, getTime(), fps);
      useProjectStore.getState().toggleKeyframe(layer.id, here.length > 0 ? here : pathsToKey(layer, paths), getTime());
    }
  };
  return (
    <Place label={state === 'on' ? 'Remove the keyframe here' : 'Add a keyframe here'} hint={rail?.title} onPress={press} dim={!usable} disabled={paths.length === 0} testID="alight-rail-keyframe">
      {(color) => (
        <View style={styles.diamondBox}>
          <View style={[styles.diamond, { backgroundColor: color }]} />
          <View style={styles.diamondMark}>
            <Icon name={state === 'on' ? 'lucide:minus' : 'lucide:plus'} size={12} color="#202332" />
          </View>
        </View>
      )}
    </Place>
  );
}

function CurvePlace({ layer, rail, onOpen }: { layer: Layer; rail: RailTarget | null; onOpen: () => void }) {
  const { getTime, seek } = usePlayback();
  const segments = (rail?.paths ?? []).some((p) => visibleSegments(layer, p).length > 0);
  const press = () => {
    if (goToSegment(layer, rail?.paths ?? [], getTime(), seek)) onOpen();
    else toast('Add two keyframes first, then shape the motion between them');
  };
  return (
    <Place label="Curve editor" hint={rail?.title} onPress={press} dim={!segments} disabled={!rail} testID="alight-rail-curve">
      {(color) => <CurveMark color={color} />}
    </Place>
  );
}

const S_CURVE: Easing = { type: 'bezier', p: [0.7, 0, 0.3, 1] };
/** An S curve in a dotted box. */
function CurveMark({ color }: { color: string }) {
  return (
    <View style={[styles.curveBox, { borderColor: color }]}>
      <EasingThumb easing={S_CURVE} width={19} height={19} color={color} strokeWidth={1.8} />
    </View>
  );
}

function SwapButton({ layer, rail }: { layer: Layer; rail: RailTarget }) {
  const curve = useSegmentEasing(layer.id, rail.paths);
  return (
    <Place label="Swap ease in and ease out" onPress={curve.swapDirection} dim={!curve.canSwap} disabled={!curve.canSwap} testID="alight-rail-swap">
      {(color) => <Icon name="lucide:refresh-ccw" size={23} color={color} />}
    </Place>
  );
}

const styles = StyleSheet.create({
  rail: { width: RAIL_WIDTH, borderRightWidth: 1 },
  place: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
  diamondBox: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  diamond: { width: 15, height: 15, borderRadius: 2, transform: [{ scaleX: 0.78 }, { rotate: '45deg' }] },
  diamondMark: { position: 'absolute' },
  curveBox: { width: 25, height: 25, borderWidth: 1.2, borderStyle: 'dotted', alignItems: 'center', justifyContent: 'center', borderRadius: 2 },
});
