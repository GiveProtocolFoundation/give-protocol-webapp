#!/usr/bin/env bash
# Print the SHA-256 fingerprint of an Android signing certificate, in the
# colon-separated form /.well-known/assetlinks.json expects.
#
# Usage:
#   scripts/android-cert-fingerprint.sh                      # debug keystore
#   scripts/android-cert-fingerprint.sh path/to/release.jks  # release keystore
#   KEY_ALIAS=upload scripts/android-cert-fingerprint.sh path/to/release.jks
#
# Debug keystore: ~/.android/debug.keystore (alias androiddebugkey, password
# "android"). A release keystore prompts for its password unless
# KEYSTORE_PASSWORD is set. Apps installed from Google Play are re-signed by
# Play App Signing: use the "App signing key certificate" SHA-256 from the Play
# Console for production, not the upload key. Never commit a keystore.
set -euo pipefail

if ! command -v keytool >/dev/null 2>&1; then
  echo "keytool not found: install a JDK (21) and put it on PATH." >&2
  exit 1
fi

if [ "$#" -ge 1 ]; then
  keystore="$1"
  alias_name="${KEY_ALIAS:-}"
  password_args=()
  if [ -n "${KEYSTORE_PASSWORD:-}" ]; then
    password_args=(-storepass "$KEYSTORE_PASSWORD")
  fi
else
  keystore="${ANDROID_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
  alias_name="androiddebugkey"
  password_args=(-storepass android)
fi

if [ ! -f "$keystore" ]; then
  echo "Keystore not found: $keystore" >&2
  echo "The debug keystore is created by the first debug build (./gradlew assembleDebug)." >&2
  exit 1
fi

alias_args=()
if [ -n "$alias_name" ]; then
  alias_args=(-alias "$alias_name")
fi

keytool -list -v -keystore "$keystore" "${alias_args[@]}" "${password_args[@]}" \
  | awk -F': ' '/SHA256:/ { print $2 }'
