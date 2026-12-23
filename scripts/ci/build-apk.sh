#!/usr/bin/env bash
# Builds the Android APK in android/ and copies it to <output dir>.
#
#   scripts/ci/build-apk.sh <output dir> <log dir>
#
# With ANDROID_KEYSTORE_FILE set (see prepare-signing.sh) the release is signed with that key.
# Otherwise Expo's generated project signs it with the template's debug keystore, which still
# gives an installable APK.
#
# Only a signing error leads to a second attempt: first a release with the debug key, then
# assembleDebug. Any other failure fails the build.
set -euo pipefail

out_dir=$(mkdir -p "$1" && cd "$1" && pwd)
log_dir=$(mkdir -p "$2" && cd "$2" && pwd)
cd "$(dirname "$0")/../../android"

chmod +x gradlew

# build <task> <log name> [extra gradle arguments]
build() {
  local task=$1 log=$2
  shift 2
  ./gradlew "$task" --no-daemon --console=plain \
    "-PreactNativeArchitectures=${ANDROID_ABIS:-arm64-v8a}" "$@" 2>&1 | tee "$log_dir/$log.log"
}

is_signing_error() {
  grep -qE "Execution failed for task ':app:validateSigning|KeytoolException|Failed to read key .* from store|Keystore file .* not found" "$log_dir/$1.log"
}

if [ -n "${ANDROID_KEYSTORE_FILE:-}" ]; then
  if build assembleRelease gradle-release-own-key \
    "-Pandroid.injected.signing.store.file=$ANDROID_KEYSTORE_FILE" \
    "-Pandroid.injected.signing.store.password=$ANDROID_KEYSTORE_PASSWORD" \
    "-Pandroid.injected.signing.key.alias=$ANDROID_KEY_ALIAS" \
    "-Pandroid.injected.signing.key.password=$ANDROID_KEY_PASSWORD"; then
    cp app/build/outputs/apk/release/app-release.apk "$out_dir/"
    exit 0
  fi
  is_signing_error gradle-release-own-key || exit 1
  echo "::warning title=Your signing key didn't work::This APK is signed with the debug key instead, so it can't update an app that was signed with your own key."
fi

if build assembleRelease gradle-release; then
  cp app/build/outputs/apk/release/app-release.apk "$out_dir/"
  exit 0
fi
is_signing_error gradle-release || exit 1

echo "::warning title=Release signing failed::This is a debug APK. It only runs with a computer on the same network running 'npm start'."
build assembleDebug gradle-debug
cp app/build/outputs/apk/debug/app-debug.apk "$out_dir/"
