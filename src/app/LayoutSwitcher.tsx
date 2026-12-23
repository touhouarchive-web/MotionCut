import { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  makeMutable,
  type SharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';

import { type LayoutMode, useLayoutModeStore } from '@/engine/layoutModeStore';
import { alightTheme, capcutTheme, haptics } from '@/ui';

const OPTIONS: { mode: LayoutMode; full: string; short: string; hint: string }[] = [
  { mode: 'capcut', full: 'CapCut UI', short: 'CapCut', hint: 'Track timeline layout' },
  { mode: 'alight_motion', full: 'Alight UI', short: 'Alight', hint: 'Layer stack layout' },
];

const IDLE_TEXT = '#B4B4BC';
const ACCENTS = [capcutTheme.accent, alightTheme.accent];
const SLIDE = { duration: 190, easing: Easing.bezier(0.2, 0, 0, 1) };
const PAD = 3;

/**
 * 0 = CapCut, 1 = Alight. Shared by every instance, because the layout that
 * holds the tapped pill is replaced by the other layout and its own pill: with
 * one value the highlight keeps sliding across the swap.
 */
let progress: SharedValue<number> | null = null;
function sharedProgress(): SharedValue<number> {
  progress ??= makeMutable(useLayoutModeStore.getState().mode === 'capcut' ? 0 : 1);
  return progress;
}

function slideTo(mode: LayoutMode): void {
  sharedProgress().value = withTiming(mode === 'capcut' ? 0 : 1, SLIDE);
}

function useSwitch() {
  const mode = useLayoutModeStore((s) => s.mode);
  // Covers changes that didn't come from a tap here (settings, a loaded preference).
  useEffect(() => {
    slideTo(mode);
  }, [mode]);
  const pick = useCallback((next: LayoutMode) => {
    const { mode: now, setMode } = useLayoutModeStore.getState();
    if (next === now) return;
    haptics.impact();
    // The highlight runs on the UI thread, so it moves while React swaps the layouts.
    slideTo(next);
    setMode(next);
  }, []);
  return { mode, pick, position: sharedProgress() };
}

export type LayoutSwitcherSize = 'regular' | 'compact' | 'icon';
export type LayoutSwitcherProps = {
  /** 'compact' is 102 dp wide; 'icon' is a 40 dp button that flips to the other interface. */
  size?: LayoutSwitcherSize;
  /** Same as size="compact". */
  compact?: boolean;
};

/** Swaps the editing interface. It can be used at any moment while editing. */
export function LayoutSwitcher({ compact = false, size = compact ? 'compact' : 'regular' }: LayoutSwitcherProps) {
  return size === 'icon' ? <IconSwitch /> : <Pill compact={size === 'compact'} />;
}

function Pill({ compact }: { compact: boolean }) {
  const { mode, pick, position } = useSwitch();
  // Compact shares the row with a close button, a resolution pill and Export on a 360 dp phone.
  const segment = compact ? 48 : 74;
  const highlight = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * segment }],
    backgroundColor: interpolateColor(position.value, [0, 1], ACCENTS),
  }));

  return (
    <View
      style={[styles.touchArea, compact && styles.compactArea, { width: segment * 2 + PAD * 2 }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Editing interface"
    >
      <View pointerEvents="none" style={[styles.track, compact && styles.compactTrack]}>
        <Animated.View
          style={[styles.highlight, compact && styles.compactHighlight, { width: segment }, highlight]}
        />
      </View>
      {OPTIONS.map((option, index) => (
        <Pressable
          key={option.mode}
          testID={`layout-switch-${option.mode}`}
          accessibilityRole="radio"
          accessibilityState={{ checked: mode === option.mode }}
          accessibilityLabel={option.full}
          accessibilityHint={option.hint}
          onPress={() => pick(option.mode)}
          style={[styles.segment, { width: segment }]}
        >
          <Label
            text={compact ? option.short : option.full}
            compact={compact}
            index={index}
            position={position}
          />
        </Pressable>
      ))}
    </View>
  );
}

function Label({
  text,
  compact,
  index,
  position,
}: {
  text: string;
  compact: boolean;
  index: number;
  position: SharedValue<number>;
}) {
  const colors = [index === 0 ? capcutTheme.accentText : alightTheme.accentText, IDLE_TEXT];
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(Math.abs(position.value - index), [0, 1], colors),
  }));
  return (
    <Animated.Text
      style={[styles.label, compact && styles.compactLabel, style]}
      numberOfLines={1}
      maxFontSizeMultiplier={1.1}
    >
      {text}
    </Animated.Text>
  );
}

/** The same switch without words, for a top bar that has no room for them. */
function IconSwitch() {
  const { mode, pick, position } = useSwitch();
  const other: LayoutMode = mode === 'capcut' ? 'alight_motion' : 'capcut';
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * MINI_TRAVEL }],
    backgroundColor: interpolateColor(position.value, [0, 1], ACCENTS),
  }));
  return (
    <Pressable
      testID={`layout-switch-${other}`}
      accessibilityRole="button"
      accessibilityLabel={other === 'capcut' ? 'Switch to CapCut UI' : 'Switch to Alight UI'}
      onPress={() => pick(other)}
      style={({ pressed }) => [styles.iconArea, pressed && styles.pressed]}
    >
      <View style={styles.miniTrack}>
        <View style={[styles.miniDot, { left: MINI_PAD + MINI_KNOB / 2 - 2 }]} />
        <View style={[styles.miniDot, { right: MINI_PAD + MINI_KNOB / 2 - 2 }]} />
        <Animated.View style={[styles.miniKnob, knob]} />
      </View>
    </Pressable>
  );
}

const MINI_WIDTH = 34;
const MINI_KNOB = 14;
const MINI_PAD = 3;
const MINI_TRAVEL = MINI_WIDTH - MINI_KNOB - MINI_PAD * 2;

const styles = StyleSheet.create({
  // Taller than the pill it draws, so each half is a full-size touch target.
  touchArea: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: PAD,
  },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 7,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#26262B',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3A3A41',
  },
  highlight: {
    position: 'absolute',
    left: PAD - StyleSheet.hairlineWidth,
    top: PAD - StyleSheet.hairlineWidth,
    height: 24,
    borderRadius: 12,
  },
  compactArea: { height: 40 },
  compactTrack: { top: 6, height: 28, borderRadius: 14 },
  compactHighlight: { height: 22, borderRadius: 11 },
  segment: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, fontWeight: '700', letterSpacing: 0.1, includeFontPadding: false },
  compactLabel: { fontSize: 11, letterSpacing: 0 },
  iconArea: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  miniTrack: {
    width: MINI_WIDTH,
    height: MINI_KNOB + MINI_PAD * 2,
    borderRadius: 10,
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  miniDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.45)' },
  miniKnob: {
    position: 'absolute',
    left: MINI_PAD,
    width: MINI_KNOB,
    height: MINI_KNOB,
    borderRadius: MINI_KNOB / 2,
  },
});
