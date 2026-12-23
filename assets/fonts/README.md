# Bundled fonts

| Files | Family | Licence | Changed? |
|---|---|---|---|
| Inter-* | Inter | OFL 1.1 | subset: Latin, Latin Extended, Greek, Cyrillic |
| Montserrat-* | Montserrat | OFL 1.1 | subset: Latin, Latin Extended |
| Anton, BebasNeue, Fredoka-*, Pacifico, Caveat-*, Bangers, JetBrainsMono-* | same names | OFL 1.1 | subset: Latin, Latin Extended |
| PlayfairDisplay-* | Playfair Display | OFL 1.1, reserved font name | no |
| PressStart2P | Press Start 2P | OFL 1.1, reserved font name | no |
| PermanentMarker | Permanent Marker | Apache 2.0 | no |

Source: the `@expo-google-fonts/*` npm packages; licence texts from `@fontsource/*`, in `licenses/`.
Subsets were made with fonttools (`pyftsubset`), hinting removed. A font whose licence reserves its
name may not be modified under that name, so those two are shipped as they came.

To add a font: put the .ttf here and its licence in `licenses/`, then add it to `FONT_FILES` and
`FONT_FAMILIES` in `src/canvas/fonts.ts`.
