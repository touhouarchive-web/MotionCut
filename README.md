# MotionCut

A video and motion-graphics editor for Android phones. One editing engine sits under two
interchangeable layouts, so you can switch between them without losing your project.

## What it does

- **Two layouts, one project.** A clip-based layout for fast cutting and a layer-based layout for
  animation. Switch at any time from the top bar.
- **Editing.** Magnetic main track, overlays, split, trim, speed ramps, reverse, freeze, crop,
  copy between projects, groups, and undo that takes back one gesture at a time.
- **Animation.** Keyframes on position, scale, rotation, opacity, masks, colours, text and every
  effect setting, with a curve editor. Parenting, a 3D camera, vector shapes and a drawing pen.
- **Effects.** About 250 in twelve categories, from light leaks, VHS and speed lines to shakes and
  neon outlines, plus 49 one-tap looks. 75 colour filters, 66 transitions, and in, out and loop animations.
- **Compositing.** Blend modes, masks, mattes, chroma key and adjustment layers.
- **Sound.** Volume keyframes, fades, waveforms and beat marks.
- **Export.** MP4 up to 4K at 60 frames a second on phones whose encoder can do it. The export is
  drawn by the same code as the preview.

Everything runs on the phone. Projects and videos stay there.

## Get the app on your phone

GitHub builds the app every time the code on `main` changes.

1. Open the repository on GitHub and sign in. Downloads need an account.
2. Open the **Actions** tab and choose **Build Android APK** on the left.
3. Open the newest run with a green tick. A yellow dot means it is still building.
4. Scroll down to **Artifacts** and download **MotionCut-Android-APK-build-…**.
5. Unzip the file. Inside is `app-release.apk`.
6. Copy it to the phone and open it. Android asks once for permission to install apps from that
   source: allow it.

A newer build installs over the older one and keeps your projects.

To start a build yourself: **Actions → Build Android APK → Run workflow**.

If a run has a red cross, open it. The errors are listed at the end of the log, under
**What went wrong**.

The APK is for 64-bit ARM phones with Android 9 or later.

## Sign with your own key (optional)

Without this, the app is signed with a public test key. That is fine for trying it out. For an app
you give to other people, use your own key, because anyone can sign with the test key.

1. Create the key. This needs Java on a computer; it asks for a password and a few details.

   ```
   keytool -genkeypair -v -keystore motioncut.keystore -alias motioncut -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Turn the file into text. In Windows PowerShell this puts the text on the clipboard:

   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\motioncut.keystore")) | Set-Clipboard
   ```

3. On GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add
   these four:

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | the text from step 2 |
   | `ANDROID_KEYSTORE_PASSWORD` | the password you chose |
   | `ANDROID_KEY_ALIAS` | `motioncut` |
   | `ANDROID_KEY_PASSWORD` | the same password, unless you gave the key its own |

The next build uses your key. If a secret is wrong, the build falls back to the test key and shows a
warning on the run's page.

Keep `motioncut.keystore` and its password somewhere safe, and never add the file to this
repository. Android updates an app only when the new version has the same key. When you change keys,
you have to uninstall the old app first, and that deletes the projects in it.

## For developers

Node.js 20.19 or newer. The app uses native modules, so it doesn't run in Expo Go.

| | |
|---|---|
| Install packages | `npm ci` |
| Type check | `npm run typecheck` |
| Unit tests | `npm test` |
| Generate the Android project | `npm run prebuild:android` |
| Run on a connected phone (needs the Android SDK) | `npm run android` |
| Start the dev server for an installed development build | `npm start` |
| Redraw the app icons | `npm run icons` |

`android/` and `ios/` are generated and not committed. Change native settings in `app.json`.
[CLAUDE.md](CLAUDE.md) describes the architecture and the build rules.
