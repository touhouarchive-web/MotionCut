/**
 * Public API of playback, export and asset services.
 */
import type { SharedValue } from 'react-native-reanimated';
import type { SkImage } from '@shopify/react-native-skia';
import type { ID, LiveOverrides, MediaAsset, Project, Scene } from '@/engine/types';

/**
 * Decoded video frames for one instant, keyed by LAYER id (for a video layer in
 * a nested composition: `${groupLayerId}/${layerId}`). `width`/`height` are the
 * texture's size BEFORE `rotation` (degrees) is applied for display.
 */
export type FrameEntry = { image: SkImage; width: number; height: number; rotation: number };
export type FrameMap = Record<string, FrameEntry>;
/** Still images keyed by ASSET id, decoded once and kept. */
export type ImageMap = Record<ID, SkImage>;

/**
 * From `usePlayback()` in '@/media/PlaybackProvider'. One clock for the whole
 * editor. The provider sits ABOVE the layouts, so a layout switch does not
 * touch playback.
 */
export type Playback = {
  /** Composition time of the ACTIVE composition, seconds. Written on the UI thread. */
  time: SharedValue<number>;
  isPlaying: SharedValue<boolean>;
  /** React copy of isPlaying, for icons. */
  playing: boolean;
  duration: number;
  /** Set on the UI thread while a scrub gesture runs; throttles decoder seeks. */
  isScrubbing: SharedValue<boolean>;
  scene: SharedValue<Scene | null>;
  /** The composition being edited and drawn. */
  activeCompId: SharedValue<ID | null>;
  frames: SharedValue<FrameMap>;
  images: SharedValue<ImageMap>;
  /** Uncommitted values while a gizmo or slider is dragged. */
  overrides: SharedValue<LiveOverrides>;
  /** Bumped (UI thread) whenever something other than `time` needs a redraw. */
  drawTick: SharedValue<number>;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** JS-thread seek; clamps and snaps to a frame. Worklets write `time.value` directly. */
  seek: (time: number) => void;
  stepFrames: (n: number) => void;
  /** Reads time on the JS thread, for actions such as split. */
  getTime: () => number;
};

export type ExportSettings = {
  /** Short side in px: 480, 720, 1080, 1440, 2160. */
  resolution: number;
  fps: number;
  quality: 'low' | 'medium' | 'high';
};
export type ExportProgress = {
  phase: 'preparing' | 'rendering' | 'saving' | 'done' | 'error' | 'cancelled';
  /** 0..1 */
  progress: number;
  message?: string;
  uri?: string;
};
export type ExportJob = { cancel: () => void; done: Promise<string> };
export type StartExport = (
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
) => ExportJob;

/** '@/media/assets' */
export type AssetService = {
  /** System picker. Copies files into the project folder; [] if cancelled. */
  pickMedia: (kinds: ('video' | 'image')[], multiple: boolean) => Promise<MediaAsset[]>;
  pickAudio: () => Promise<MediaAsset | null>;
  /** Grabs a frame of a video asset as a new image asset (freeze frame, cover). */
  grabFrame: (asset: MediaAsset, sourceTime: number) => Promise<MediaAsset>;
};

/** '@/media/waveform' */
export type Waveform = {
  /** Peak amplitude 0..1 per bucket. */
  peaks: number[];
  bucketsPerSecond: number;
};

/** '@/media/bakeStore': retimed copies of speed-changed and reversed clips. */
export type BakeStatus =
  | { state: 'none' }
  | { state: 'pending'; progress: number }
  | { state: 'ready'; uri: string }
  | { state: 'error'; message: string };
