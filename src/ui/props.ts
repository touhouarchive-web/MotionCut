/**
 * Props of every component in the kit. Layouts code against this file; the
 * implementations sit next to it, one per component.
 */
import type { ReactElement, ReactNode } from 'react';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import type { Easing, ID, PropertyPath, Speed } from '@/engine/types';

// ───────────────────────────── Basics ─────────────────────────────

export type TxtProps = {
  children?: ReactNode;
  /** Key of `tokens.font`. Default 'md'. */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  color?: string;
  /** Secondary text colour. */
  dim?: boolean;
  /** Tabular digits, for timecodes and values. */
  tabular?: boolean;
  align?: 'left' | 'center' | 'right';
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  testID?: string;
};

export type IconProps = {
  /** MaterialCommunityIcons name. `icons.test.ts` checks every literal in src. */
  name: string;
  /** Default 22. */
  size?: number;
  /** Default theme.text. */
  color?: string;
  style?: StyleProp<TextStyle>;
};

export type IconButtonProps = {
  icon: string;
  /** Small caption under the icon. */
  label?: string;
  onPress: () => void;
  onLongPress?: () => void;
  /** Accent colour; also reported as "selected" to screen readers. */
  active?: boolean;
  disabled?: boolean;
  /** Icon size. Default 22. The touch target never gets smaller than 40x40. */
  size?: number;
  color?: string;
  /** 'solid' = filled accent circle, 'soft' = raised surface behind the icon. Default 'plain'. */
  variant?: 'plain' | 'soft' | 'solid';
  /** Fixed width, for even dock columns. */
  width?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Required when there is no `label`. */
  accessibilityLabel?: string;
};

export type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: string;
  /** Default 'secondary'. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  /** Default 'md' (44 high); 'sm' is 32 high with an extended touch area. */
  size?: 'sm' | 'md';
  disabled?: boolean;
  /** Shows a spinner and blocks presses. */
  loading?: boolean;
  /** Stretch to the parent's width. */
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
};

export type ToggleProps = {
  value: boolean;
  onChange: (value: boolean) => void;
  /** With a label the whole row is the touch target. */
  label?: string;
  /** Second line under the label. */
  hint?: string;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
};

export type SegmentedOption<T extends string = string> = {
  value: T;
  label?: string;
  icon?: string;
  accessibilityLabel?: string;
};
export type SegmentedProps<T extends string = string> = {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** Scroll sideways instead of sharing the width (for many options). */
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export type ChipProps = {
  label: string;
  onPress: () => void;
  selected?: boolean;
  icon?: string;
  disabled?: boolean;
  onLongPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
};

export type NumberFieldProps = {
  value: number;
  /** Called with the clamped value when editing ends. */
  onChange: (value: number) => void;
  label?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Shown value = value * displayScale. min / max / step are in value units. */
  displayScale?: number;
  /** Decimal places. Default: from `step`. */
  decimals?: number;
  /** Adds minus and plus buttons. */
  stepper?: boolean;
  width?: number;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
};

// ───────────────────────────── Panels: search, tabs, tiles ─────────────────────────────

/** One-line field for a panel's top row, with the panel's tick beside it. */
export type SearchFieldProps = {
  value: string;
  onChange: (text: string) => void;
  /** Default 'Search'. */
  placeholder?: string;
  /** Default 'lucide:search'; null for a plain text field. */
  icon?: string | null;
  /** Shows a tick on the right that closes the panel. */
  onDone?: () => void;
  /** The keyboard's enter key. */
  onSubmit?: () => void;
  autoFocus?: boolean;
  maxLength?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
};

/** Category tabs that scroll sideways, with an accent line under the current one. */
export type UnderlineTabsProps<T extends string = string> = {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Side padding. Default 14. */
  inset?: number;
  /** Hairline along the bottom. Default true. */
  divider?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export type TileGridItem = {
  id: string;
  label: string;
  /** Shown when there is no `renderTile`, or while it returns null. */
  icon?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
};
/**
 * Square tiles with a small name, windowed. It scrolls by itself: give it a
 * parent with a height, and don't put it in a ScrollView.
 */
export type TileGridProps<T extends TileGridItem = TileGridItem> = {
  items: readonly T[];
  /** White outline. null = the "None" tile. */
  selectedId?: string | null;
  /** null = "None" was tapped. */
  onSelect: (item: T | null) => void;
  onLongPress?: (item: T) => void;
  /** Adds a first tile with this name that selects nothing, e.g. 'None'. */
  noneLabel?: string;
  /** Picture filling the square of `size` dp. Called only for tiles near the screen. */
  renderTile?: (item: T, size: number) => ReactNode;
  /** Default 4. */
  columns?: number;
  /** Side padding. Default 14. */
  inset?: number;
  /** Extra space at the end, e.g. the navigation bar. */
  bottomInset?: number;
  /** Scrolls with the tiles, above them. */
  header?: ReactElement | null;
  /** Shown when `items` is empty. */
  emptyText?: string;
  testID?: string;
};

// ───────────────────────────── Sliders & properties ─────────────────────────────

export type SliderProps = {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Fires at most once per frame while dragging. */
  onChange: (value: number) => void;
  /** Around one drag / tap / reset. Pair them with beginGesture / endGesture. */
  onBegin?: () => void;
  onEnd?: (value: number) => void;
  /** Double-tap target, and the tick you feel when passing it. */
  defaultValue?: number;
  /** Fill from `defaultValue` (or 0) instead of from `min`. */
  bipolar?: boolean;
  /** Shows the value on the right. Leave out for a bare track. */
  format?: (value: number) => string;
  /** Default: fills the parent. */
  width?: number;
  disabled?: boolean;
  /** Vibrate at `defaultValue`. Default true. */
  haptics?: boolean;
  /** Log scale, for zoom-like values (min must be > 0). */
  logarithmic?: boolean;
  /** Worklet, called on the UI thread for every movement, before `onChange`. */
  onChangeUI?: (value: number) => void;
  /** Unfilled part, for sliders on an unusual background. Default theme.track. */
  trackColor?: string;
  /** Drives the thumb from the UI thread while it is not being dragged. */
  liveValue?: SharedValue<number>;
  testID?: string;
  accessibilityLabel?: string;
};

/**
 * One animatable number at the playhead. min / max / step / defaultValue are in
 * PROPERTY units; the label shows value * displayScale + unit.
 * Opacity: min=0 max=1 step=0.01 displayScale=100 unit="%".
 */
export type PropertySliderProps = {
  layerId: ID;
  path: PropertyPath;
  label: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue?: number;
  displayScale?: number;
  bipolar?: boolean;
  /**
   * Written together with `path`, keeping their proportion. A uniform scale is
   * path="transform.scaleX" linkedPaths={['transform.scaleY']}.
   */
  linkedPaths?: PropertyPath[];
  /** Hide the keyframe button, for values that aren't Animatable. Default true. */
  keyframes?: boolean;
  /** Typed values may go past min / max. Default false. */
  allowBeyondRange?: boolean;
  /** The name stands over the slider instead of before it, for narrow panels. Default false. */
  stacked?: boolean;
  /** Adds "Edit curve" to the keyframe button's long-press menu. */
  onEditCurve?: () => void;
  disabled?: boolean;
  testID?: string;
};

/** Diamond for the keyframe at the playhead. Tap toggles, long-press opens a menu. */
export type KeyframeButtonProps = {
  layerId: ID;
  paths: PropertyPath[];
  size?: number;
  disabled?: boolean;
  /** Adds "Edit curve" to the long-press menu. */
  onEditCurve?: () => void;
  testID?: string;
};

// ───────────────────────────── Colour ─────────────────────────────

/** Colours are '#RRGGBB', or '#RRGGBBAA' when alpha is below 1. */
export type ColorPickerProps = {
  value: string;
  onChange: (hex: string) => void;
  onBegin?: () => void;
  onEnd?: (hex: string) => void;
  alpha?: boolean;
  /** Replaces the built-in swatches. */
  swatches?: readonly string[];
  /** Shows an eyedropper; resolve with the picked colour, or null if cancelled. */
  onPickFromCanvas?: () => Promise<string | null>;
};

/** A label with a swatch that opens the picker in a bottom sheet. For plain values. */
export type ColorFieldProps = {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  onBegin?: () => void;
  onEnd?: (hex: string) => void;
  alpha?: boolean;
  disabled?: boolean;
  testID?: string;
};

/** The same row for an animatable colour, with a keyframe button. */
export type ColorPropertyProps = {
  layerId: ID;
  path: PropertyPath;
  label: string;
  alpha?: boolean;
  keyframes?: boolean;
  onPickFromCanvas?: () => Promise<string | null>;
  onEditCurve?: () => void;
  disabled?: boolean;
  testID?: string;
};

// ───────────────────────────── Surfaces ─────────────────────────────

/**
 * Bottom sheet inside its nearest positioned parent: render it as a direct
 * child of the full-screen layout root. No dimming by default, so the canvas
 * stays visible and touchable above it.
 */
export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** dp, or a fraction of the window when <= 1. Default 0.42 (clear of the canvas). */
  height?: number;
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  /** Dim everything behind and close on an outside tap; the tick becomes an X. Default false. */
  dim?: boolean;
  /** Wrap children in a vertical ScrollView. Default true. */
  scroll?: boolean;
  /** Inner padding. Default true. */
  padded?: boolean;
  children?: ReactNode;
  testID?: string;
};

/** Card anchored to the bottom-right of its parent, with a grip that collapses it. */
export type FloatingCardProps = {
  visible: boolean;
  onClose?: () => void;
  title?: string;
  icon?: string;
  /** Default: min(340, parent width - 24). */
  width?: number;
  /** Largest height of the body, dp. Default 300. */
  maxHeight?: number;
  /** Distance from the parent's bottom edge. Default 12. */
  bottom?: number;
  right?: number;
  headerRight?: ReactNode;
  /** Row between header and body that does not scroll, e.g. tabs. */
  toolbar?: ReactNode;
  scroll?: boolean;
  /** Controlled collapse; leave out to let the card manage it. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  children?: ReactNode;
  testID?: string;
};

export type ActionMenuItem = {
  id: string;
  label: string;
  icon?: string;
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
  /** Tick on the right. */
  selected?: boolean;
  onPress: () => void;
};
export type ActionMenuProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  items: readonly ActionMenuItem[];
};

export type TextPromptOptions = {
  title: string;
  message?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  multiline?: boolean;
  maxLength?: number;
  /** Allow an empty answer. Default false. */
  allowEmpty?: boolean;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'numbers-and-punctuation';
  selectAll?: boolean;
  /** Return a short message to refuse the text, or null to accept it. */
  validate?: (text: string) => string | null;
};
export type NumberPromptOptions = {
  title: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  /** Shown value = value * displayScale. value / min / max are in value units. */
  displayScale?: number;
  decimals?: number;
};
export type TextPromptProps = TextPromptOptions & {
  visible: boolean;
  onSubmit: (text: string) => void;
  onCancel: () => void;
};

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export type ToastOptions = {
  kind?: 'info' | 'success' | 'error';
  /** ms. Default 2600, or 5000 with an action. */
  duration?: number;
  action?: { label: string; onPress: () => void };
};

export type ErrorBoundaryProps = {
  children?: ReactNode;
  /** Names the part that failed, e.g. "Timeline". */
  name?: string;
  /** Called by "Try again", before the children mount again. */
  onReset?: () => void;
  /** Extra button, e.g. back to the home screen. */
  secondary?: { label: string; onPress: () => void };
  /** Changing this clears the error. */
  resetKey?: string | number | null;
};

// ───────────────────────────── Curves ─────────────────────────────

export type CurveEditorProps = {
  easing: Easing;
  /** At most once per frame while dragging. */
  onChange: (easing: Easing) => void;
  onBegin?: () => void;
  onEnd?: (easing: Easing) => void;
  /** Graph height. Default 200. */
  height?: number;
  /** Ball that runs along the curve. Default true. */
  preview?: boolean;
  /** Sliders for elastic / bounce under the graph. Default true. */
  parameters?: boolean;
};

export type EasingThumbProps = {
  easing: Easing;
  width?: number;
  height?: number;
  color?: string;
  strokeWidth?: number;
};

/** Easing of the segment around the playhead, for all `paths` together. */
export type EasingPanelProps = {
  layerId: ID;
  /** The first path that has keyframes is the one shown. */
  paths: PropertyPath[];
  onClose?: () => void;
  /** Graph height. Default 200. */
  graphHeight?: number;
  /** Wrap in a ScrollView; set false inside a scrolling Sheet or card. Default true. */
  scroll?: boolean;
  /**
   * 'sheet' (default): graph, preset strip, number fields and buttons, stacked.
   * 'docked': graph | preset column | type column, edge to edge, filling its
   * parent (from about 280 x 170 dp). The rail on the left belongs to the layout;
   * its buttons get everything from useSegmentEasing(). onClose, graphHeight and
   * scroll don't apply.
   */
  variant?: 'sheet' | 'docked';
};

/** Why there is no segment at the playhead. */
export type SegmentGap = 'noKeyframes' | 'oneKeyframe' | 'before' | 'after';

/**
 * From useSegmentEasing(layerId, paths): the segment around the playhead, and
 * every edit of its curve. Each function below is one undo step, except
 * begin / write / end, which are for drags.
 */
export type SegmentEasing = {
  /** Null when there is no segment at the playhead: see `gap`. */
  easing: Easing | null;
  gap: SegmentGap | null;
  /** Preset name, or 'Custom'. Empty without a segment. */
  name: string;
  /** The path that is shown: the first one with a segment. */
  path: PropertyPath | null;
  /** Label of that property, e.g. 'Position X'. */
  label: string;
  /** Position of the segment, 0-based (-1 without one), and how many there are. */
  index: number;
  count: number;
  /** The two keyframes, COMPOSITION time, seconds. 0 without a segment. */
  startTime: number;
  endTime: number;
  /** The layer is locked: every edit is ignored. */
  locked: boolean;

  setEasing: (easing: Easing) => void;
  /** Ease in <-> ease out. False when the curve is the same both ways. */
  canSwap: boolean;
  swapDirection: () => void;
  copy: () => void;
  canPaste: boolean;
  paste: () => void;
  /** Every segment of all the paths. */
  canApplyToAll: boolean;
  applyToAll: () => void;
  /** Asks for "x1, y1, x2, y2" and applies it. */
  typeValues: () => void;
  /** Moves the playhead into a segment. */
  goTo: (index: number) => void;

  begin: () => void;
  write: (easing: Easing) => void;
  end: () => void;
};

export type SpeedCurveEditorProps = {
  speed: Speed;
  onChange: (speed: Speed) => void;
  onBegin?: () => void;
  onEnd?: (speed: Speed) => void;
  /** Draws the playhead, and enables "Add point" there and the resulting duration. */
  layerId?: ID;
  /** Used source range in seconds. Default: from the layer. */
  sourceSpan?: number;
  height?: number;
  /** The line of text lies over the top of the graph instead of taking room above it. Default false. */
  compact?: boolean;
};
