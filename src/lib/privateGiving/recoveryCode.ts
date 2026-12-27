/**
 * Recovery codes: 160 random bits written as 32 Crockford base32 characters
 * in eight groups of four, for example `7KQ2-M9XD-...`.
 * @module lib/privateGiving/recoveryCode
 */

import { PrivateGivingError } from "./errors";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_BYTES = 20;
const CODE_CHARS = 32;
const GROUP = 4;

/**
 * Create a new recovery code
 * @returns The code, grouped for reading
 */
export function generateRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_BYTES));
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return formatRecoveryCode(out);
}

/**
 * Group a code in blocks of four
 * @param code - Normalized code
 * @returns The code with dashes
 */
export function formatRecoveryCode(code: string): string {
  return (code.match(new RegExp(`.{1,${GROUP}}`, "g")) ?? []).join("-");
}

/**
 * Normalize what a donor typed: case, spaces, dashes and look-alike letters
 * @param input - Typed or pasted code
 * @returns The 32 characters of the code
 * @throws PrivateGivingError invalid_recovery_code when it cannot be a code
 */
export function normalizeRecoveryCode(input: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (cleaned.length !== CODE_CHARS || /[^0-9A-HJKMNP-TV-Z]/.test(cleaned)) {
    throw new PrivateGivingError("invalid_recovery_code");
  }
  return cleaned;
}

/**
 * Whether two typed codes are the same code
 * @param a - First code
 * @param b - Second code
 * @returns True when both normalize to the same code
 */
export function sameRecoveryCode(a: string, b: string): boolean {
  try {
    return normalizeRecoveryCode(a) === normalizeRecoveryCode(b);
  } catch {
    return false;
  }
}
