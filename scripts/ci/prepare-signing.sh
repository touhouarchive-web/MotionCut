#!/usr/bin/env bash
# Decodes the release keystore from the repository secrets and checks that the passwords and the
# alias open it. Writes ANDROID_KEYSTORE_FILE to $GITHUB_ENV when the key can be used.
#
# With no secrets, or with secrets that don't work, the build goes on with the debug key: the APK
# still installs, but Android won't accept it as an update of an app signed with the release key.
set -euo pipefail

if [ -z "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  echo "No signing secrets: the APK will be signed with the debug key."
  exit 0
fi

give_up() {
  echo "::warning title=Signing secrets don't work::$1 This APK is signed with the debug key instead, so it can't update an app that was signed with your own key."
  rm -f "${keystore:-}"
  exit 0
}

for name in ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  [ -n "${!name:-}" ] || give_up "The secret $name is missing."
done

keystore="$RUNNER_TEMP/release.keystore"
(umask 077 && printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode --ignore-garbage > "$keystore") ||
  give_up "ANDROID_KEYSTORE_BASE64 is not valid base64."

keytool -list -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD > /dev/null 2>&1 ||
  give_up "ANDROID_KEYSTORE_PASSWORD doesn't open the keystore, or the keystore is damaged."
keytool -list -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD \
  -alias "$ANDROID_KEY_ALIAS" > /dev/null 2>&1 ||
  give_up "The keystore has no key named by ANDROID_KEY_ALIAS."
# A certificate request needs the private key, so this is what checks the key password.
keytool -certreq -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD \
  -alias "$ANDROID_KEY_ALIAS" -keypass:env ANDROID_KEY_PASSWORD > /dev/null 2>&1 ||
  give_up "ANDROID_KEY_PASSWORD is wrong."

echo "ANDROID_KEYSTORE_FILE=$keystore" >> "$GITHUB_ENV"
echo "The APK will be signed with your release key."
