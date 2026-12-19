#!/usr/bin/env bash
# Print the WebAuthn origin Android reports for passkeys made in the app:
#   android:apk-key-hash:<base64url SHA-256 of the signing certificate>
# Add it to PASSKEY_ALLOWED_ORIGINS for passkey-register-verify and
# passkey-login-verify (comma-separated, beside https://giveprotocol.io).
#
# Usage: same arguments as scripts/android-cert-fingerprint.sh
#   scripts/android-apk-key-hash.sh                      # debug keystore
#   scripts/android-apk-key-hash.sh path/to/release.jks  # release keystore
#
# For an app installed from Google Play, use the Play App Signing certificate
# fingerprint instead: FINGERPRINT=AA:BB:... scripts/android-apk-key-hash.sh
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -n "${FINGERPRINT:-}" ]; then
  fingerprint="$FINGERPRINT"
else
  fingerprint="$("$script_dir/android-cert-fingerprint.sh" "$@" | head -n 1)"
fi

hex="$(printf '%s' "$fingerprint" | tr -d ':[:space:]')"
if ! printf '%s' "$hex" | grep -Eq '^[0-9A-Fa-f]{64}$'; then
  echo "Not a SHA-256 fingerprint: $fingerprint" >&2
  exit 1
fi

# Hex to bytes with bash's printf (no xxd needed), then base64url without padding.
escaped="$(printf '%s' "$hex" | sed 's/../\\x&/g')"
hash="$(printf '%b' "$escaped" | base64 | tr '+/' '-_' | tr -d '=\n')"
printf 'android:apk-key-hash:%s\n' "$hash"
