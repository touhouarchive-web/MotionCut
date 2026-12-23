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
| Worklet traps | `npm run check:worklets` |
| JS bundle check | `npx expo export --platform android --output-dir /tmp/mc-export` |
| Native project | `npx expo prebuild --platform android --clean` (output is gitignored) |
| APK | push to `main`, then GitHub → Actions → Build Android APK |

## File tree and responsibilities

```
App.tsx                      Providers + screen switch
src/engine/                  HEADLESS. No React components, no react-native / skia imports.
  types.ts                   The universal project schema. Read this first.
  storeTypes.ts              Interfaces of the stores below
  effectRegistry.ts          Core effects, filter presets, menu categories; merges the packs
  effects/<pack>.ts          Effect packs: labels, params, menu samples. define.ts has the types, looks.ts the one-tap looks
  transitionList.ts          Transitions: labels, icons, groups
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
  shaders/packs/<pack>.ts    SkSL of a pack; shaders/transitions.ts for transitions
  effects/packs/<pack>.ts    Builds a pack's effects into filter steps, and says which are heavy, moving...
  shaders/, effects/, masks.ts, shapes.ts, text.ts, fonts.ts, blend.ts, colorMatrix.ts (filter looks)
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
src/layouts/effects/         Effect menus shared by both skins: catalogue, search words, tile pictures
src/layouts/capcut/          CapCutLayout.tsx + panels
src/layouts/alight/          AlightMotionLayout.tsx + panels
src/app/                     Home, editor screen, export screen, layout switcher
patches/                     Our fixes to react-native-skia-video (applied by postinstall)
dev/web, dev/render          Browser and render harnesses, not part of the app
scripts/                     Icons, licences, CI helpers, worklet check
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

## Where the interfaces are

Read the types, not a copy of them: each of these files is the contract for its area.

| Area | Contract | Notes |
|---|---|---|
| Project schema | `src/engine/types.ts` | Everything both skins edit |
| Store | `src/engine/storeTypes.ts` | All project edits; one gesture is one undo step |
| Effects | `src/engine/effectRegistry.ts` | Params, ranges, defaults; the panels are built from it |
| Property paths | `src/engine/propertyPath.ts` | `transform.x`, `effects.<id>.radius`, ... |
| Drawing | `DrawSceneArgs` in `src/canvas/drawScene.ts` | `quality`, `moving`, `keepPixels` are for the preview; export never passes them |
| Canvas | `src/canvas/SkiaViewport.tsx` | `interactive`, `gizmo`, `onEditText` |
| Media | `src/media/types.ts` | `usePlayback()`, export, assets |
| UI kit | `src/ui/props.ts`, `src/ui/index.ts` | Theme-neutral; colours come from `useTheme()` |
| Timeline kit | `src/ui/timeline/types.ts` | Per-skin defaults in `looks.ts`, gesture precedence in `useSurfaceGestures.ts` |

Conventions that are easy to get wrong:

- `transform.x/y` is where the ANCHOR lands. `positionForAnchor` moves the anchor without moving the picture.
- The neutral camera distance is `focalLengthFor(width, height)`; it grows with the canvas.
- `timelineToSource` extrapolates past a clip's edges. Ask decoders only for `clampedSourceTime`.
- `evaluateScene` returns shared objects. Never write to them.
- An effect's speed is used as `time * speed`, nothing else, and its key is listed in `RATES` (interpolation.ts). With
  keyframes the effect gets the average speed so far, so `time * speed` stays the way covered and never jumps.
- `Scene` carries no mutes: audio code applies `track.muted` and `primaryMuted` itself.
- Save a style preset with `presetFrom(project, layer)`; `pasteStyle` expects its 1080p-based sizes.
- `setCanvasSize` at the same ratio scales every px value in the whole project.
- `saveLayer` bounds must be `Skia.XYWHRect(...)`. A plain object leaves a dangling pointer in Skia 2.6.2.

## Adding an effect

One pack = three files with the same name (`light`, `color`, `focus`, `distort`, `retro`, `art`, `particles`, `motion`,
`reveal`): the definition in `src/engine/effects/`, the shader in `src/canvas/shaders/packs/`, the builder in
`src/canvas/effects/packs/`. The menus, search, tests and render sheets find it by themselves. Colours are premultiplied,
px values are multiplied by `env.k`, anything over time is a pure function of `env.time`. A shader whose
loop holds an `if` has one `return` only, at its end: with an early one, an OpenGL driver dropped all the loop drew
(compile.test.ts checks). Then run
`npx vitest run src/canvas` and `node dev/render/run.mjs pack-<name> --worklets`, and once with `--native --gl`.

## Worklet traps

Neither the type checker, vitest nor a browser shows these; a phone crashes. `npm run check:worklets` finds them.

- ORDER: a module-level worklet captures its closure when it is DEFINED, so helpers must be declared above it.
- PLAIN: it calls a function of the same file that has no `'worklet'` directive.
- DEFAULT: a parameter default that uses a module constant or import. Read it in the body with `??`.
- SELF: `const loop = () => { 'worklet'; ... loop ... }` captures itself before it exists.

Import cycles between worklet files cause the ORDER failure too.

## Native values can lie about their type

react-native-skia-video passes Java booleans to JS as the NUMBERS 0 and 1, whatever its types say. That once made
every export fail with "no encoder". Convert at the boundary (`src/media/native/`), never compare with `=== true`
beyond it, and write such tests with the values a phone really sends.

## Seeing and testing the app without a phone

- `bash dev/web/build.sh && node dev/web/shoot.mjs [step name]` runs the real app in Chromium and saves screenshots
  to /tmp/mc-shots. Video, audio and export are stand-ins there.
- `dev/render` renders `drawScene` to PNG sheets, on CanvasKit and on native Skia. See its README.
- On a phone: home → gear → Copy diagnostics gives the media log (encoders, decoder times, late frames, errors).

## Native build rules

- `android/` is generated. Change native config through `app.json` or a config plugin in `plugins/`.
- Release APKs are arm64-v8a only and signed with the debug keystore unless the signing secrets
  are set. An APK signed with a different key can't update an installed one.
- `ffmpeg-kit-react-native` is retired and its binaries are gone: do not add it. Encoding goes
  through MediaCodec via `@azzapp/react-native-skia-video`. `expo-av` is gone too.
- Reference device: Dimensity 6020, Android 15. Preview may render below project resolution to hold
  frame rate; export never does.
