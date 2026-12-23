/**
 * Public contract of the shared timeline. Both skins build their timelines from
 * these parts; row order, heights and headers are the skin's business.
 *
 * Coordinates
 * - Content space: x = time * pps, y = distance from the top of the first row.
 *   The content slides under a playhead that never moves.
 * - `pps` (pixels per second) is a shared value and is right at every moment,
 *   also mid-pinch. `ppsState` is the React copy that the current layout was
 *   built for; it follows in steps. Position things with `pps` on the UI
 *   thread, choose WHAT to render with `ppsState`.
 */
import type { ReactNode } from 'react';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import type { ID, Layer, LayerType, PropertyPath } from '@/engine/types';

// ───────────────────────────── Surface ─────────────────────────────

export type TimelineRowSpec = {
  /** Stable key: a track id in CapCut mode, a layer id in Alight mode. */
  id: string;
  height: number;
  /** Empty space above this row. */
  gap?: number;
  /** Lane colour, across the whole width. */
  background?: string;
  /** Where a clip goes when it is dropped here and `onDrop` doesn't handle it. */
  trackId?: ID;
  /** Layer types that may be dropped here. Default: every type. `[]` = no drops (e.g. an "Add audio" row). */
  accepts?: readonly LayerType[];
  /** The magnetic main track: its clips make room for a lifted one and a drop inserts between them. */
  magnetic?: boolean;
};

export type TimelineSurfaceProps = {
  /** Seconds. The playhead can't leave 0..contentDuration. */
  contentDuration: number;
  /** Rows from top to bottom. Heights drive vertical scrolling and drops between rows. */
  rows: readonly TimelineRowSpec[];
  /** Content space. Use <TimelineRow> per row, or position things yourself. */
  children?: ReactNode;
  /** Content space horizontally, fixed vertically: the ruler. */
  stickyHeader?: ReactNode;
  /** Default with a stickyHeader: 26 in CapCut mode; 44 in Alight mode, where the time chip stands under the ticks. */
  stickyHeaderHeight?: number;
  /**
   * Fixed at the left end of the ruler row, e.g. the timecode. It is as wide as its content and has
   * the timeline's background, so labels disappear behind it. Scrubbing works on it too.
   */
  stickyHeaderLeft?: ReactNode;
  /** Scrolls vertically with the rows, never horizontally. */
  leftColumn?: ReactNode;
  /** Takes this much from the timeline's width; the playhead is centred in the rest. */
  leftColumnWidth?: number;
  /**
   * `id` of a row to show alone, for a surface that shrinks to one row. Its top glides to the top of the
   * rows area (180 ms) and vertical scrolling stops; null glides back to where the rows were. Keep passing
   * all rows and just change the surface's height: nothing remounts and nothing moves sideways.
   */
  focusRow?: string | null;
  /** Fills the corner above the left column, beside the ruler. */
  leftColumnHeader?: ReactNode;
  leftColumnColor?: string;
  /**
   * Floats over the rows: scrolls vertically with them, fixed horizontally ("+", a pill per row; place
   * them with `rows[i].top` from useTimeline). Its children take taps and long presses while the bars
   * pass underneath; touches between them reach the bars. Give a button a background colour, or
   * touches on its empty parts go through to the clip below.
   */
  pinned?: ReactNode;
  /** Floats over everything and never scrolls. */
  overlay?: ReactNode;
  /** Fixed blocks above the ruler / below the rows. */
  header?: ReactNode;
  footer?: ReactNode;
  /** Default <PlayheadLine />, in Alight mode with a <TimeChip /> on it. null hides it. */
  playhead?: ReactNode;
  /** Empty space above the first and below the last row. */
  paddingTop?: number;
  paddingBottom?: number;
  /** A tap on empty timeline. It always clears the selection first. */
  onBackgroundTap?: (at: { time: number; rowIndex: number }) => void;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export type RowLayout = TimelineRowSpec & { index: number; top: number };

export type TimelineRowProps = {
  /** `id` of an entry in the surface's `rows`. */
  id: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** Things in front of time 0 (Mute, Cover, a row's icon). They scroll with the content; put it in a TimelineRow. */
export type BeforeStartProps = {
  children?: ReactNode;
  /** Space between them and time 0. Default 24, which leaves room for a trim handle. */
  gap?: number;
  style?: StyleProp<ViewStyle>;
};

/** What `useTimeline()` returns. Never capture the whole object in a worklet: destructure first. */
export type TimelineContextValue = {
  pps: SharedValue<number>;
  ppsState: number;
  /** Vertical scroll offset of the rows, px. */
  scrollY: SharedValue<number>;
  /** Width of the timeline area, right of the left column. */
  viewportWidth: number;
  /** Height of the scrolling rows area. */
  viewportHeight: number;
  leftColumnWidth: number;
  /** Height of the ruler row. */
  stickyHeaderHeight: number;
  contentDuration: number;
  fps: number;
  rows: readonly RowLayout[];
  /** Content-space px at `ppsState`, for JS code. */
  timeToX: (time: number) => number;
  xToTime: (x: number) => number;
  /** Scrolls the least needed to show a row completely. */
  scrollToRow: (id: string) => void;
  drag: TimelineDrag;
};

// ───────────────────────────── Shared drag state ─────────────────────────────

export type DragMode = 'none' | 'move' | 'trimStart' | 'trimEnd' | 'keyframe';

/** One drag at a time. Written on the UI thread. */
export type TimelineDrag = {
  mode: SharedValue<DragMode>;
  layerId: SharedValue<ID | null>;
  /** Live composition time of the dragged clip. */
  start: SharedValue<number>;
  duration: SharedValue<number>;
  /** Row the clip came from, and the row it would land on. -1 above the first, rows.length below the last. */
  sourceRow: SharedValue<number>;
  targetRow: SharedValue<number>;
  /** Vertical distance the lifted clip has moved, px. */
  offsetY: SharedValue<number>;
  /** Slot on a magnetic track among the other clips, or -1. */
  insertIndex: SharedValue<number>;
  /** Time of the visible snap line, or -1. */
  snapTime: SharedValue<number>;
};

export type ClipDragInfo = {
  layerId: ID;
  /** Snapped composition time the clip would start at. */
  start: number;
  duration: number;
  sourceRowIndex: number;
  /**
   * Row under the clip. Unlike the default drop this ignores `accepts`, so a skin can offer
   * "new track": -1 = above the first row, rows.length = below the last one.
   */
  rowIndex: number;
  /** Where in that row the finger is, 0 (top) .. 1 (bottom). < 0.5 means "insert above". */
  rowFraction: number;
  /** Row the default drop would use (the nearest one that accepts this layer type). */
  acceptedRowIndex: number;
  /** Slot among the other clips when the clip hovers over a magnetic track, else -1. */
  insertIndex: number;
};

// ───────────────────────────── Clips ─────────────────────────────

export type ClipBarProps = {
  layer: Layer;
  /** Bar height, px. */
  height: number;
  /** Default: the theme's colour for the layer type. */
  color?: string;
  selected?: boolean;
  onPress?: (layer: Layer) => void;
  /** Called when a long press lifts the clip (or, if not draggable, instead of lifting it). */
  onLongPress?: (layer: Layer) => void;
  /** Trim handles while selected. Default true. Locked layers never trim or move. */
  trimmable?: boolean;
  /** Long press lifts the clip. Default true. */
  draggable?: boolean;
  /** The clip sits on the magnetic main track. Default: what its row spec says. */
  magnetic?: boolean;
  /** Let it change rows. Default true. */
  verticalDrag?: boolean;
  /** Shown at the left edge of the visible part, above the diamonds if there are any. Default: the layer's name. null = no label. */
  label?: string | null;
  /** MaterialCommunityIcons name. Default by layer type. null = no icon. */
  icon?: string | null;
  /** false = neither icon nor name, whatever `icon` and `label` say. Default true. */
  showLabel?: boolean;
  /** Inside the bar and clipped to it: FilmStrip, WaveformStrip, MarkerDots. */
  children?: ReactNode;
  /** On the bar, not clipped: KeyframeDiamonds. */
  overlay?: ReactNode;
  /** Small badges after the label: SpeedBadge, BakeBadge. */
  badges?: ReactNode;
  radius?: number;
  /** Outline while selected. Default: white in CapCut mode, accent in Alight mode (there only without handles). */
  selectedColor?: string;
  /**
   * Trim handles stand outside the bar. 'solid' (CapCut): blocks in `selectedColor` with a short mark.
   * 'tab' (Alight): grey tabs with "<" and ">", round on the outside.
   */
  handleStyle?: 'solid' | 'tab';
  /** Default 19 solid, 25 tab. */
  handleWidth?: number;
  handleColor?: string;
  /** The mark or arrow on a handle. */
  gripColor?: string;
  /** Icon, name and badges at the left edge or in the middle of the visible part. Default by theme: start / center. */
  labelAlign?: 'start' | 'center';
  /** Marks a stretch of the clip (clip-local seconds) and the keyframes at its ends, for the curve editor. */
  highlightSegment?: { from: number; to: number } | null;
  /** Distance of the bar from the top of its row. Default 0. */
  top?: number;
  onDragStart?: (info: ClipDragInfo) => void;
  /** Throttled: only when the snapped start, row or slot changes. */
  onDragMove?: (info: ClipDragInfo) => void;
  /**
   * Return true if you committed the drop yourself (inside the already open gesture). Anything
   * else runs the default: moveLayer(id, start, trackId of the accepted row).
   */
  onDrop?: (info: ClipDragInfo) => boolean | void;
  /**
   * Commits a trim instead of `trimLayer`, inside the already open gesture. The neighbours on the
   * track are no limit then: this makes room for the clip where it meets one.
   */
  onTrim?: (layerId: ID, edge: 'start' | 'end', time: number) => void;
  /** After every drag or trim, committed or cancelled. */
  onDragEnd?: (layerId: ID) => void;
  testID?: string;
};

type StripProps<L extends Layer = Layer> = {
  layer: L;
  height: number;
};
/** Video frames, or the picture repeated for image layers. Renders nothing for other types. */
export type FilmStripProps = StripProps & {
  /** Width / height of one picture; the frame is cropped to it. Default 1 in CapCut mode, else the clip's own shape. */
  tileAspect?: number;
};
/** Audio of video and audio layers. */
export type WaveformStripProps = StripProps & {
  color?: string;
  /** Mirror around the middle (true) or stand on the bottom edge (false, default). */
  mirrored?: boolean;
};
export type KeyframeDiamondsProps = StripProps & {
  /** Only these properties. Default: every keyframe of the layer. */
  paths?: readonly PropertyPath[];
  size?: number;
  /** On a bar: along the bottom edge or in the middle. Default by theme: bottom / center. Lanes: always the middle. */
  align?: 'bottom' | 'center';
  color?: string;
  /** Under the playhead. */
  activeColor?: string;
  /** Tapping and dragging. Default true. */
  interactive?: boolean;
  /** Default: seeks to the keyframe. */
  onSelect?: (localTime: number) => void;
};
export type MarkerDotsProps = {
  layer: Layer;
  color?: string;
  size?: number;
  /** Default 'bottom'. */
  align?: 'top' | 'bottom';
};
export type TransitionButtonProps = {
  /** The outgoing clip; the button sits on its end. */
  layer: Layer;
  /** Height of the row, to centre the button. */
  height: number;
  onPress: (layer: Layer) => void;
  size?: number;
  top?: number;
};
export type BadgeProps = { layer: Layer; color?: string };

// ───────────────────────────── Ruler & time ─────────────────────────────

export type TimeRulerProps = {
  height?: number;
  color?: string;
  textColor?: string;
  /**
   * 'dots' (CapCut): labels with one dot between them. 'ticks' (Alight): short, medium and long lines
   * without numbers, from 0 to the end of the content. Both adapt to the zoom.
   */
  variant?: 'ticks' | 'dots';
  /** 'ticks' only: the marks at 0 and at the end. Default: accent. */
  endColor?: string;
};
export type PlayheadLineProps = {
  color?: string;
  width?: number;
  /** Small knob at the top. */
  knob?: boolean;
  /** Start under the ruler row instead of at the very top. Default true in CapCut mode, else false. */
  belowRuler?: boolean;
};
/** The current time on a chip in the middle of the playhead line. Goes into the surface's `playhead`. */
export type TimeChipProps = {
  /** Distance from the top of the surface. Default 18, right under the ticks. */
  top?: number;
  color?: string;
  background?: string;
  size?: number;
};
export type TimecodeProps = {
  color?: string;
  size?: number;
  /** 'frames' = mm:ss:ff (default), 'seconds' = mm:ss. */
  format?: 'frames' | 'seconds';
  /** Shown instead of the playhead time, e.g. the duration. */
  value?: number;
  /** Adds " / total" after the running time. */
  total?: number;
  align?: 'left' | 'center' | 'right';
  style?: StyleProp<TextStyle>;
};
export type TimeLabelProps = { seconds: number; color?: string; size?: number; style?: StyleProp<TextStyle> };
