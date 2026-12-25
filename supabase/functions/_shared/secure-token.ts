/**
 * Random tokens and hashes. Only hashes of tokens are stored.
 * @module _shared/secure-token
 */

/**
 * Hex-encode bytes
 * @param bytes - Raw bytes
 * @returns Lower-case hex string
 */
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Create a 256-bit random token
 * @returns 64 hex characters
 */
export function createToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Whether a value has the shape of a token from createToken
 * @param value - Value from a request
 * @returns True for 64 hex characters
 */
export function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * SHA-256 of a string
 * @param text - Input
 * @returns Hex digest
 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return toHex(new Uint8Array(digest));
}

/**
 * HMAC-SHA-256 of a string
 * @param secret - Key
 * @param text - Input
 * @returns Hex digest
 */
export async function hmacHex(secret: string, text: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(text));
  return toHex(new Uint8Array(signature));
}

/**
 * Compare two strings without revealing where they differ
 * @param left - First string
 * @param right - Second string
 * @returns True when equal
 */
export function isSameSecret(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}
