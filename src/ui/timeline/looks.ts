import { type Theme, useTheme } from '@/ui/theme';

/** How the two skins draw the same timeline. Every entry has a prop that overrides it. */
export type TimelineLook = {
  ruler: 'dots' | 'ticks';
  /** Ruler row, with whatever stands under the ticks. */
  headerHeight: number;
  playheadBelowRuler: boolean;
  playheadWidth: number;
  timeChip: boolean;
  /** 'solid': a block with a short mark. 'tab': a grey tab with an arrow, a little apart from the bar. */
  handles: 'solid' | 'tab';
  handleWidth: number;
  handleColor: string;
  handleMark: string;
  /** Outline of a selected bar: always, or only when it has no handles to show the selection. */
  outline: 'always' | 'withoutHandles';
  outlineColor: string | null;
  labelAlign: 'start' | 'center';
  /** Length of the selected clip: always, or only while an edge is dragged. */
  durationBadge: 'selected' | 'trimming';
  diamonds: 'bottom' | 'center';
  /** null = the shape of the picture itself. */
  tileAspect: number | null;
};

const LOOKS: Record<Theme['mode'], TimelineLook> = {
  capcut: {
    ruler: 'dots',
    headerHeight: 26,
    playheadBelowRuler: true,
    playheadWidth: 2,
    timeChip: false,
    handles: 'solid',
    handleWidth: 19,
    handleColor: '#FFFFFF',
    handleMark: '#B4B4B4',
    outline: 'always',
    outlineColor: '#FFFFFF',
    labelAlign: 'start',
    durationBadge: 'selected',
    diamonds: 'bottom',
    tileAspect: 1,
  },
  alight_motion: {
    ruler: 'ticks',
    headerHeight: 44,
    playheadBelowRuler: false,
    playheadWidth: 1.5,
    timeChip: true,
    handles: 'tab',
    handleWidth: 25,
    handleColor: '#464952',
    handleMark: '#141720',
    outline: 'withoutHandles',
    outlineColor: null,
    labelAlign: 'center',
    durationBadge: 'trimming',
    diamonds: 'center',
    tileAspect: null,
  },
};

export function useLook(): TimelineLook {
  return LOOKS[useTheme().mode];
}
