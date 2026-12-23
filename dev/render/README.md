# Render harness

Draws test sheets with the real `drawScene` in Node, so shaders, masks, blends, text and transitions
can be looked at without a phone. No images are stored in the repo; test pictures are drawn by
`pictures.mjs` and everything goes to `/tmp/mc-render` (`MC_RENDER_OUT` changes that).

```
node dev/render/run.mjs                       all sheets on CanvasKit
node dev/render/run.mjs text masks            sheets whose name contains one of these
node dev/render/run.mjs effects --native      also on native Skia (CPU), compared with CanvasKit
node dev/render/run.mjs effects --native --gl also on native Skia's GPU backend (Mesa, OpenGL ES)
node dev/render/run.mjs masks --worklets      drawScene rebuilt from its worklet strings and closures
node dev/render/run.mjs masks --scales        small and large renders must match (preview = export)
node dev/render/run.mjs looks-film            the filter looks of one group on skin, sky, food...; grid-looks: all as tiles
```

Transitions and clip animations have sheets of their own (`transitions-<group>`, `transitions-odd`,
`animations-in` ...), listed at the top of `transitions.mjs`.

Run it after any change to `src/canvas`, look at the PNGs, and do at least one `--native --gl` run:
the phone uses that path, CanvasKit does not. Software rendering is slow: a minute or two per big
sheet at most, so name the sheets you need.

`--native` needs `cargo` (first run downloads a prebuilt Skia 148; react-native-skia 2.6.2 has 147).
`record.mjs` stands in for the native Skia API. It accepts only what the C++ of react-native-skia
accepts, throws when a released object is used or released twice, and writes the calls to a file that
`native/` replays.

Adding a case: `scenes.mjs`. A case is `{ name, lab, check? }`; `lab.mjs` builds the project with the
app's own factories.

## CanvasKit is not the phone

| | CanvasKit (browser, this harness) | Native (phone) |
|---|---|---|
| Runtime-shader image filters | not available; `effects/backends.ts` runs each step on a raster surface | `saveLayer` with `MakeRuntimeShaderWithChildren` |
| `MakeCrop`, `MakePicture`, `MakeArithmetic`, crop rects | missing or ignored | work |
| Raster surfaces | unpremultiplied: filter an image through a layer, or black bleeds in | premultiplied |
| Mipmaps with shader-computed coordinates | not used | chosen from neighbouring pixels: breaks in the coordinates show as thin lines (`EffectGraph.jumps`) |
| Sample radius | not needed | must be right, or effects lose what is just outside the screen |
| Precision | 32-bit everywhere | `half` is 16-bit on phones; keep coordinates and hashes in `float` |
| `saveLayer` bounds | any rect | must be `Skia.XYWHRect(...)`: a plain object leaves a dangling pointer |
| System fonts (emoji, Chinese...) | none | fall back automatically |
| Uniforms | flat array | set by name; float types only, exact length. The compositor uses only `float4` |
