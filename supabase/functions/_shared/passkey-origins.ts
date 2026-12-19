/**
 * Expected WebAuthn origins for the passkey verify functions.
 * @module _shared/passkey-origins
 * @description The website reports its page origin (https://giveprotocol.io).
 * Passkeys made through the Android app's credential manager report
 * `android:apk-key-hash:<base64url SHA-256 of the signing cert>` instead.
 *
 * Configuration:
 *   - `PASSKEY_ALLOWED_ORIGINS`: comma-separated list of accepted origins, e.g.
 *     "https://giveprotocol.io,android:apk-key-hash:AbC...". When set, it
 *     replaces `PASSKEY_ORIGIN`.
 *   - When unset or blank, the functions accept exactly `PASSKEY_ORIGIN`
 *     (default https://giveprotocol.io), as before this module existed.
 *
 * Free of Deno-specific imports so it can be tested with `deno test` and read
 * by any runtime.
 */

/** Origin accepted when neither variable is set. */
export const DEFAULT_PASSKEY_ORIGIN = "https://giveprotocol.io";

/** The two variables this module reads. */
export interface PasskeyOriginEnv {
  allowedOrigins?: string | null;
  origin?: string | null;
}

/**
 * Resolve the expected origin(s) handed to @simplewebauthn/server.
 * @param env - Values of PASSKEY_ALLOWED_ORIGINS and PASSKEY_ORIGIN
 * @returns The list from PASSKEY_ALLOWED_ORIGINS when it names any origin;
 *   otherwise the single PASSKEY_ORIGIN string (or the default), unchanged
 */
export function resolveExpectedOrigins(
  env: PasskeyOriginEnv,
): string | string[] {
  const listed = (env.allowedOrigins ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  if (listed.length > 0) {
    return Array.from(new Set(listed));
  }
  return env.origin ?? DEFAULT_PASSKEY_ORIGIN;
}
