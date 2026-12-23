# MotionCut: architecture and build rules

Mobile video and motion-graphics editor. Expo SDK 57 (prebuild), React Native 0.86,
TypeScript strict, new architecture only. Android APK built by GitHub Actions.

**Chameleon Engine:** one headless editing engine, two interchangeable UI skins (CapCut mode,
Alight Motion mode). Switching skins mid-project loses nothing, because the skins own no project
state. If a layout needs to remember something about the project, it belongs in `src/engine`.

## Commands

| | |
|---|---|
| Type check | `npm run typecheck` |
| Unit tests (vitest, pure TS) | `npm test` |
| JS bundle check | `npx expo export --platform android --output-dir /tmp/mc-export` |
| Native project | `npx expo prebuild --platform android --clean` (output is gitignored) |
| APK | push to `main`, then GitHub → Actions → Build Android APK |

## File tree and responsibilities

```
App.tsx                      Providers + screen switch
src/engine/                  HEADLESS. No React components, no react-native / skia imports.
  types.ts                   The universal project schema. Read this first.
  storeTypes.ts              Interfaces of the stores below
  effectRegistry.ts          Effects, params, ranges, defaults
  propertyPath.ts            Read/write/list animatable properties by dotted path
  factories.ts               Default layers, tracks, projects, ids
  timelineOps.ts             Pure project edits: ripple, magnetic, split, trim, reorder, group
  selectors.ts               Read helpers
  useProjectStore.ts         zustand + immer store implementing ProjectStore
  historyStore.ts            zundo-based undo/redo + gesture grouping
  useEditorStore.ts          Selection, zoom, toggles (not undoable)
  snapping.ts                Snap targets and snapping
  bezierMath.ts              Cubic-bezier solve/split, easing evaluation, EASING_PRESETS
  interpolation.ts           Keyframe sampling, colour interpolation
  timeMap.ts                 Speed ramps: source time <-> timeline time
  matrix.ts                  4x4 maths, parenting, camera
  animationPresets.ts        In / out / combo clip animations
  compileScene.ts            Project -> Scene (JS thread)
  evaluate.ts                Scene + time -> DrawLayer[] (worklet)
  layoutModeStore.ts         useLayoutModeStore: 'capcut' | 'alight_motion'
src/canvas/                  Skia compositor
  drawScene.ts               THE draw function (worklet). Preview and export both call it.
  shaders/, effects/, masks.ts, shapes.ts, text.ts, fonts.ts, blend.ts, colorMatrix.ts
  SkiaViewport.tsx           Preview canvas + overlays
  overlay/                   Transform gizmo, mask handles, path pen, grid, safe margins
src/media/                   Playback, decoding, audio, export, files
  types.ts                   Public interfaces
  PlaybackProvider.tsx       usePlayback(): the one clock
  native/                    The ONLY imports of react-native-skia-video and react-native-audio-api
  bakeStore.ts               Retimed / reversed clip copies
  exporter.ts                Offline render
  assets.ts, persistence.ts, waveform.ts, beats.ts, thumbnails.ts
src/ui/                      Skin-neutral component kit (theme, controls, curve editors)
src/ui/timeline/             Shared timeline surface, clip gestures, ruler, film strip, waveform
src/layouts/capcut/          CapCutLayout.tsx + panels
src/layouts/alight/          AlightMotionLayout.tsx + panels
src/app/                     Home, editor screen, export screen, layout switcher
```

## Data flow

```
useProjectStore (JS) --compileScene()--> Scene --shared value--> UI runtime
playback.time (shared value) ─┐
frames / images / overrides ──┴─> evaluateScene() -> DrawLayer[] -> drawScene(canvas)
```

- Export runs the same `drawScene` on another worklet runtime with a synchronous decoder, so what
  you see is what you export. Never add a preview-only or export-only visual.
- During a drag, write to `playback.overrides` (UI thread) for instant feedback and commit to the
  store between `beginGesture()` and `endGesture()`. One drag is one undo step.

## Rules

1. **Pure JSON project.** Everything in `Project` survives `JSON.parse(JSON.stringify(x))`.
2. **Worklets.** `bezierMath`, `interpolation`, `timeMap`, `matrix`, `evaluate`, `animationPresets`
   and everything `drawScene` reaches carry a `'worklet'` directive in every function, use no
   closures over mutable module state, no classes, no JS-only APIs, and work on the JS thread and
   under vitest as well. Module-level constants that worklets read are plain data. Lazily built
   Skia objects (RuntimeEffects, paints) are cached per runtime on `globalThis`.
3. **Time** is in seconds; layer keyframes are layer-local. The store snaps edits to frames.
4. **Selectors.** Components subscribe to narrow slices of the store (`useShallow` for objects).
   Never select the whole project in a component that renders during playback.
5. **Playback never re-renders React.** The playhead moves by shared value only.
6. **Decoders are scarce.** react-native-skia-video opens one hardware decoder for EVERY item of a
   composition as soon as it is prepared. Phones allow only a few. Playback and export therefore
   build compositions for a small window of the timeline, never for the whole project.
7. **Native modules** are imported only inside `src/media/native/`, each with a `.web.ts` twin that
   does something harmless, so the UI can be run in a browser for screenshots.
8. **No placeholders.** A button that is visible works. If something can't work yet, leave it out.
9. Gestures use the gesture-handler v2 API (`Gesture.Pan()` ...) and Reanimated 4. Worklet helpers
   (`scheduleOnRN`, `scheduleOnUI`, `createWorkletRuntime`) come from `react-native-worklets`.
10. Icons: `Icon` from `@/ui` (MaterialCommunityIcons). Draw no brand logos and copy no artwork
    from other editors.

## Shared function signatures

```ts
// engine/bezierMath.ts
cubicBezier(p: BezierTuple, x: number): number
applyEasing(e: Easing, t: number): number            // t 0..1 -> eased, may overshoot
splitBezier(p: BezierTuple, x: number): [BezierTuple, BezierTuple]
EASING_PRESETS: { id: string; label: string; easing: Easing }[]
easingLabel(e: Easing): string

// engine/interpolation.ts
sampleNumber(a: Animatable, localTime: number): number
sampleColor(a: Animatable<string>, localTime: number): string
lerpColor(a: string, b: string, t: number): string
sampleAny(a, localTime): number | string

// engine/propertyPath.ts
getAnimatable(layer: Layer, path: PropertyPath): Animatable<any> | null
listAnimatable(layer: Layer): { path: PropertyPath; label: string; group: string }[]
layerKeyframeTimes(layer: Layer): number[]           // distinct, sorted, layer-local
valueAt(layer: Layer, path: PropertyPath, compTime: number): number | string
hasKeyframeAt(layer: Layer, paths: PropertyPath[], compTime: number, fps: number): boolean
segmentAt(layer, path, compTime): { from: Keyframe<any>; to: Keyframe<any> } | null
TRANSFORM_PATHS, effectPath(effectId, key), maskPath(maskId, key)

// engine/timeMap.ts
retimedDuration(sourceSpan: number, speed: Speed): number
timelineToSource(layer: TimedSource & {duration:number}, localTime: number): number   // honours reversed
sourceToTimeline(layer, sourceTime): number
needsBake(layer): boolean                            // speed != 1x or reversed
SPEED_CURVE_PRESETS: { id; label; points: SpeedPoint[] }[]

// engine/compileScene.ts      engine/evaluate.ts
compileScene(project: Project): Scene
evaluateScene(scene: Scene, compId: ID, time: number, overrides: LiveOverrides | null): DrawLayer[]
layerMatrix(scene, compId, layerId, time, overrides): Matrix4   // for gizmos
hitTest(scene, compId, time, pointCompPx: Vec2, sizeOf: (id) => {width,height} | null): ID | null

// engine/animationPresets.ts
ANIMATION_PRESETS: { id; label; slot: ClipAnimationSlot; icon: string }[]
clipAnimationDelta(layer, localTime): { x; y; scaleX; scaleY; rotation; opacity; blur; wipe }

// engine/layoutModeStore.ts
useLayoutModeStore: { mode: 'capcut' | 'alight_motion'; setMode(m); toggle() }   // persisted by app shell

// canvas/drawScene.ts   (worklet)
type DrawSceneArgs = { canvas: SkCanvas; scene: Scene; compId: ID; time: number;
  width: number; height: number;                      // output size in px
  frames: FrameMap; images: ImageMap; fonts: FontMap; overrides: LiveOverrides | null }
drawScene(args: DrawSceneArgs): void
// canvas/fonts.ts
type FontMap                                         // whatever drawScene needs; shareable to runtimes
useFontMap(): FontMap | null; loadFontMap(): Promise<FontMap>; FONT_FAMILIES: {id,label}[]
measureText(style: ResolvedTextStyle, fonts): { width; height }
// canvas/SkiaViewport.tsx
<SkiaViewport interactive?: boolean />               // fills its parent; reads usePlayback() and stores

// media
usePlayback(): Playback            <PlaybackProvider>{children}</PlaybackProvider>
startExport: StartExport           // exporter.ts
pickMedia, pickAudio, grabFrame    // assets.ts
useWaveform(assetId): Waveform | null; detectBeats(assetId): Promise<number[]>
useThumbnails(assetId, times: number[], height: number): (string | null)[]   // file URIs
useBakeStatus(layerId): BakeStatus; bakeLayer / resolvePlayable(layer) -> { uri, sourceIn, ... }
persistence: listProjects(), loadProjectFile(id), saveProjectFile(project), deleteProjectFile(id),
  duplicateProjectFile(id), useAutosave()

// ui (index.ts re-exports all)
type Theme = { mode; bg; surface; surface2; raised; line; text; textDim; accent; accentText; danger;
  playhead; radius; clip: { video; audio; text; shape; overlay; effect } }
useTheme(): Theme; capcutTheme; alightTheme; font sizes and spacing tokens in `tokens`
<Icon name size color/>
<IconButton icon label? onPress active? disabled? size? testID accessibilityLabel/>
<Slider value min max step onChange onBegin? onEnd? defaultValue? bipolar? format? width?/>
<PropertySlider layerId path label min max step unit defaultValue displayScale?/>  // value at playhead, live preview, keyframe button
<ColorProperty layerId path label/>                // swatch -> picker, keyframable
<ColorPicker value onChange onBegin? onEnd? alpha?/>
<KeyframeButton layerId paths/>
<Sheet visible onClose title? height? headerRight?>{children}</Sheet>
<Segmented options value onChange/>  <Chip/>  <Toggle/>  <NumberField/>  <TextPrompt/>  confirm()  toast(msg)
<CurveEditor easing onChange onBegin onEnd/>       // interactive 4-point bezier graph
<EasingPanel layerId paths onClose?/>              // graph + presets + copy/paste for the segment at the playhead
<SpeedCurveEditor speed onChange onBegin onEnd/>

// ui/timeline (index.ts re-exports all)
<TimelineSurface contentDuration header? footer? onBackgroundTap?>{children}</TimelineSurface>
   // centre-fixed playhead; pan scrubs, fling, pinch zooms around the playhead; owns horizontal scroll
useTimeline(): { pps: SharedValue<number>; ppsState: number; timeToX; xToTime; viewportWidth }
<TimeRuler/>  <PlayheadLine color/>
<ClipBar layer height color selected onPress onLongPress? trimmable draggable onDragEnd?.../>
   // trim handles, long-press drag, snapping + haptics, commits through the store
<FilmStrip layer height/>  <WaveformStrip layer height color/>  <KeyframeDiamonds layer height/>  <MarkerDots layer/>
```

If you need to change a signature here, keep the change additive, edit this file, and say so in
your report.

## Native build rules

- `android/` is generated. Change native config through `app.json` or a config plugin in `plugins/`.
- Release APKs are arm64-v8a only and signed with the debug keystore unless the signing secrets
  are set. An APK signed with a different key can't update an installed one.
- `ffmpeg-kit-react-native` is retired and its binaries are gone: do not add it. Encoding goes
  through MediaCodec via `@azzapp/react-native-skia-video`. `expo-av` is gone too.
- Reference device: Dimensity 6020, Android 15. Preview may render below project resolution to hold
  frame rate; export never does.
