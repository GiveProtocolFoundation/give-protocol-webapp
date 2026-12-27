/**
 * Byte and text helpers for private giving records.
 * @module lib/privateGiving/encoding
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Encode text as UTF-8 bytes
 * @param text - Text to encode
 * @returns UTF-8 bytes
 */
export function utf8(text: string): Uint8Array {
  return textEncoder.encode(text);
}

/**
 * Decode UTF-8 bytes
 * @param bytes - UTF-8 bytes
 * @returns The text
 * @throws TypeError when the bytes are not valid UTF-8
 */
export function fromUtf8(bytes: ArrayBuffer | Uint8Array): string {
  return textDecoder.decode(bytes);
}

/**
 * Encode bytes as unpadded base64url
 * @param input - Bytes to encode
 * @returns base64url text without padding
 */
export function toBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/[=]+$/, "");
}

/**
 * Decode unpadded or padded base64url
 * @param text - base64url text
 * @returns The bytes
 * @throws Error when the text is not base64url
 */
export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) {
    throw new Error("Not base64url");
  }
  const base64 = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/[=]+$/, "");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Join byte arrays
 * @param parts - Arrays to join, in order
 * @returns One array holding all bytes
 */
export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Copy bytes into a fresh ArrayBuffer, as WebCrypto expects
 * @param bytes - Bytes to copy
 * @returns A standalone ArrayBuffer
 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}
