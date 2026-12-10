/**
 * Helcim webhook signature verification (Standard Webhooks).
 * @module helcim-webhook/verify
 * @description Helcim signs `${webhook-id}.${webhook-timestamp}.${rawBody}`
 * with HMAC-SHA256, keyed by the base64-decoded verifierToken from the
 * webhook settings, and sends one or more space-separated `v1,<base64>`
 * signatures in the `webhook-signature` header.
 * @see https://devdocs.helcim.com/docs/webhooks
 */

/**
 * Helcim retries a failed delivery for about 33 hours, and retries carry the
 * original timestamp, so the window covers the whole retry schedule. Replays
 * inside it are harmless because the handler is idempotent.
 */
export const MAX_WEBHOOK_AGE_SECONDS = 48 * 60 * 60;

export interface WebhookHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

/**
 * Decode standard base64 to bytes.
 * @param b64 - Base64 string
 * @returns Decoded bytes
 */
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Encode bytes as standard base64.
 * @param bytes - Bytes to encode
 * @returns Base64 string
 */
function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Compare two strings in time independent of where they differ.
 * @param a - First string
 * @param b - Second string
 * @returns Whether they are equal
 */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Compute the expected base64 signature.
 * @param verifierToken - Token from Helcim webhook settings (base64; a whsec_ prefix is accepted)
 * @param id - webhook-id header
 * @param timestamp - webhook-timestamp header
 * @param rawBody - Exact request body
 * @returns Base64 HMAC-SHA256
 */
export async function computeSignature(
  verifierToken: string,
  id: string,
  timestamp: string,
  rawBody: string,
): Promise<string> {
  const keyBytes = base64ToBytes(verifierToken.replace(/^whsec_/, ""));
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`),
  );
  return bytesToBase64(new Uint8Array(sig));
}

/**
 * Verify a Helcim webhook delivery.
 * @param verifierToken - Token from Helcim webhook settings
 * @param headers - webhook-id, webhook-timestamp, webhook-signature
 * @param rawBody - Exact request body
 * @param nowSeconds - Current Unix time, injectable for tests
 * @returns ok, or the reason verification failed
 */
export async function verifyHelcimWebhook(
  verifierToken: string,
  headers: WebhookHeaders,
  rawBody: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) {
    return { ok: false, reason: "missing webhook headers" };
  }

  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || String(ts) !== timestamp.trim()) {
    return { ok: false, reason: "invalid webhook-timestamp" };
  }
  if (Math.abs(nowSeconds - ts) > MAX_WEBHOOK_AGE_SECONDS) {
    return { ok: false, reason: "webhook-timestamp outside tolerance" };
  }

  let expected: string;
  try {
    expected = await computeSignature(verifierToken, id, timestamp, rawBody);
  } catch {
    return { ok: false, reason: "verifier token is not valid base64" };
  }

  const matches = signature
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,"))
    .some((part) => constantTimeEqual(part.slice(3), expected));

  return matches ? { ok: true } : { ok: false, reason: "signature mismatch" };
}
