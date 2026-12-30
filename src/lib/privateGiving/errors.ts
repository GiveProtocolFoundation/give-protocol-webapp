/**
 * Errors of the private giving records feature.
 *
 * Messages are fixed codes. They never carry a file name, receipt text, field
 * value or decrypted data, so they are safe to reach Sentry or a log.
 * @module lib/privateGiving/errors
 */

export type PrivateGivingErrorCode =
  | "crypto_unavailable"
  | "wrong_recovery_code"
  | "invalid_recovery_code"
  | "vault_missing"
  | "vault_locked"
  | "vault_changed"
  | "record_unreadable"
  | "record_invalid"
  | "backup_invalid"
  | "file_too_large"
  | "file_unreadable"
  | "lookup_failed"
  | "storage_failed"
  | "jev_unavailable"
  | "jev_rate_limited";

/** An error whose message is a fixed code, never user data */
export class PrivateGivingError extends Error {
  readonly code: PrivateGivingErrorCode;

  /**
   * @param code - What went wrong
   */
  constructor(code: PrivateGivingErrorCode) {
    super(`private_giving:${code}`);
    this.name = "PrivateGivingError";
    this.code = code;
  }
}

/**
 * Turn any thrown value into a PrivateGivingError, dropping its message
 * @param error - Thrown value
 * @param fallback - Code to use when the value is not a PrivateGivingError
 * @returns An error that is safe to report
 */
export function toPrivateGivingError(
  error: unknown,
  fallback: PrivateGivingErrorCode,
): PrivateGivingError {
  return error instanceof PrivateGivingError
    ? error
    : new PrivateGivingError(fallback);
}
