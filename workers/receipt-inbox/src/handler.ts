/**
 * Core handler for the Cloudflare Email Worker that receives emailed tax
 * receipts for Private Giving Records.
 *
 * Strictly performs four steps:
 *   1. Resolve the alias (<alias>@in.giveprotocol.net) and donor public key.
 *   2. Reject unknown/disabled aliases (identically), >10 MB, or over quota.
 *   3. HPKE-encrypt the raw email bytes in memory to the donor's public key.
 *   4. Store the ciphertext in private storage and insert inbox metadata.
 *
 * Never parses the email body and never logs sender, subject, or content.
 * @module workers/receipt-inbox/handler
 */

import {
  Aes256Gcm,
  CipherSuite,
  DhkemP256HkdfSha256,
  HkdfSha256,
} from "@hpke/core";

export const DEFAULT_MAX_EMAIL_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_ACCOUNT_BYTES = 100 * 1024 * 1024;
export const INBOX_BUCKET = "receipt-inbox";
const PAYLOAD_VERSION = 1;
const INBOX_INFO = new TextEncoder().encode(
  "give-protocol/private-giving/inbox/v1",
);
const REJECT_UNAVAILABLE = "Recipient unavailable";
const REJECT_TOO_LARGE = "Message exceeds maximum size";
const REJECT_QUOTA = "Recipient temporarily unavailable";

/** Resolved alias row from public.resolve_receipt_alias */
export interface ResolvedAlias {
  user_id: string;
  public_key: string;
  key_version: number;
  daily_limit: number;
  today_count: number;
  total_bytes: number;
}

/** Minimal Cloudflare EmailMessage interface */
export interface IncomingEmailMessage {
  to: string;
  rawSize: number;
  raw: ReadableStream<Uint8Array>;
  setReject: (reason: string) => void;
}

/** Atomic server-side inbox row commit outcome */
export type CommitInboxOutcome = "inserted" | "quota" | "unavailable";

/** Dependencies injected into the handler for testability */
export interface InboxWorkerDeps {
  receiptDomain: string;
  maxEmailBytes?: number;
  maxAccountBytes?: number;
  resolveAlias: (alias: string) => Promise<ResolvedAlias | null>;
  uploadEncrypted: (
    storagePath: string,
    ciphertext: Uint8Array,
  ) => Promise<void>;
  deleteEncrypted?: (storagePath: string) => Promise<void>;
  commitInboxItem: (item: {
    alias: string;
    id: string;
    key_version: number;
    storage_path: string;
    size_bytes: number;
    max_account_bytes: number;
  }) => Promise<CommitInboxOutcome>;
  generateId?: () => string;
}

/**
 * Decode unpadded or padded base64url into bytes
 * @param text - base64url encoded public key
 * @returns Raw key bytes
 */
function fromBase64Url(text: string): Uint8Array {
  const base64 = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/[=]+$/, "");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Extract the normalized alias local-part for the configured receipt domain
 * @param recipient - Envelope recipient address (message.to)
 * @param domain - Expected domain (e.g. in.giveprotocol.net)
 * @returns Lowercase alias string, or null if malformed or wrong domain
 */
export function extractAlias(recipient: string, domain: string): string | null {
  const trimmed = recipient.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0) return null;
  const local = trimmed.slice(0, atIndex);
  const host = trimmed.slice(atIndex + 1);
  if (host !== domain.trim().toLowerCase()) return null;
  if (!/^[a-z0-9]{16,32}$/.test(local)) return null;
  return local;
}

/**
 * Read a ReadableStream into a single byte array while enforcing a hard cap
 * @param stream - Raw email stream
 * @param maxBytes - Maximum bytes permitted
 * @returns Concatenated raw email bytes, or null if over cap
 */
async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (
      let result = await reader.read();
      !result.done;
      result = await reader.read()
    ) {
      if (!result.value) continue;
      total += result.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Build the authenticated data binding an encrypted inbox email to its row
 * @param userId - Donor account ID
 * @param messageId - Inbox row UUID
 * @param keyVersion - Vault key version
 * @returns UTF-8 AAD bytes
 */
function inboxAad(
  userId: string,
  messageId: string,
  keyVersion: number,
): ArrayBuffer {
  const bytes = new TextEncoder().encode(
    `give-protocol/inbox/v1\0${userId}\0${messageId}\0${keyVersion}`,
  );
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

/**
 * HPKE-encrypt raw email bytes to the donor's public key
 * @param publicKeyBase64Url - Raw P-256 public key in base64url
 * @param plaintext - Raw RFC 5322 email bytes
 * @param userId - Donor account ID
 * @param messageId - Inbox row UUID
 * @param keyVersion - Vault key version
 * @returns Binary blob: [version(1)] [enc(65)] [ciphertext]
 */
async function encryptRawEmail(
  publicKeyBase64Url: string,
  plaintext: Uint8Array,
  userId: string,
  messageId: string,
  keyVersion: number,
): Promise<Uint8Array> {
  const suite = new CipherSuite({
    kem: new DhkemP256HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });
  const rawKey = fromBase64Url(publicKeyBase64Url);
  const recipientPublicKey = await suite.kem.deserializePublicKey(
    rawKey.buffer.slice(
      rawKey.byteOffset,
      rawKey.byteOffset + rawKey.byteLength,
    ) as ArrayBuffer,
  );
  const plaintextBuffer = plaintext.buffer.slice(
    plaintext.byteOffset,
    plaintext.byteOffset + plaintext.byteLength,
  ) as ArrayBuffer;
  const { enc, ct } = await suite.seal(
    { recipientPublicKey, info: INBOX_INFO },
    plaintextBuffer,
    inboxAad(userId, messageId, keyVersion),
  );
  const encBytes = new Uint8Array(enc);
  const ctBytes = new Uint8Array(ct);
  const out = new Uint8Array(1 + encBytes.byteLength + ctBytes.byteLength);
  out[0] = PAYLOAD_VERSION;
  out.set(encBytes, 1);
  out.set(ctBytes, 1 + encBytes.byteLength);
  return out;
}

/**
 * Validate recipient alias and quota limits before reading the message stream
 * @param message - Cloudflare EmailMessage
 * @param deps - Configured domain, limits, and resolver
 * @returns Resolved alias and normalized local-part, or null after setReject
 */
async function resolveValidTarget(
  message: IncomingEmailMessage,
  deps: InboxWorkerDeps,
): Promise<{ alias: string; resolved: ResolvedAlias } | null> {
  const maxEmailBytes = deps.maxEmailBytes ?? DEFAULT_MAX_EMAIL_BYTES;
  const maxAccountBytes = deps.maxAccountBytes ?? DEFAULT_MAX_ACCOUNT_BYTES;

  if (message.rawSize > maxEmailBytes) {
    message.setReject(REJECT_TOO_LARGE);
    return null;
  }

  const alias = extractAlias(message.to, deps.receiptDomain);
  if (!alias) {
    message.setReject(REJECT_UNAVAILABLE);
    return null;
  }

  const resolved = await deps.resolveAlias(alias);
  // Unknown and disabled aliases receive the exact same rejection
  if (!resolved) {
    message.setReject(REJECT_UNAVAILABLE);
    return null;
  }

  if (
    resolved.today_count >= resolved.daily_limit ||
    resolved.total_bytes + message.rawSize > maxAccountBytes
  ) {
    message.setReject(REJECT_QUOTA);
    return null;
  }

  return { alias, resolved };
}

/**
 * Atomically commit inbox metadata under row lock, cleaning up storage if
 * concurrent deliveries exhausted quota or invalidated the alias/key.
 * @param message - Cloudflare EmailMessage
 * @param deps - Worker dependencies
 * @param item - Inbox item parameters
 */
async function finalizeUploadedEmail(
  message: IncomingEmailMessage,
  deps: InboxWorkerDeps,
  item: {
    alias: string;
    id: string;
    key_version: number;
    storage_path: string;
    size_bytes: number;
    max_account_bytes: number;
  },
): Promise<void> {
  let outcome: CommitInboxOutcome;
  try {
    outcome = await deps.commitInboxItem(item);
  } catch (error) {
    await deps.deleteEncrypted?.(item.storage_path).catch(() => {
      // Best-effort orphan cleanup before propagating for SMTP retry
    });
    throw error;
  }

  if (outcome === "inserted") return;

  await deps.deleteEncrypted?.(item.storage_path).catch(() => {
    // Best-effort cleanup when a concurrent delivery won the quota race
  });
  message.setReject(
    outcome === "quota" ? REJECT_QUOTA : REJECT_UNAVAILABLE,
  );
}

/**
 * Process one incoming email message
 * @param message - Cloudflare EmailMessage
 * @param deps - Configured domain, limits, and Supabase writers
 */
export async function handleIncomingEmail(
  message: IncomingEmailMessage,
  deps: InboxWorkerDeps,
): Promise<void> {
  const maxEmailBytes = deps.maxEmailBytes ?? DEFAULT_MAX_EMAIL_BYTES;
  const maxAccountBytes = deps.maxAccountBytes ?? DEFAULT_MAX_ACCOUNT_BYTES;
  const target = await resolveValidTarget(message, deps);
  if (!target) return;

  const rawBytes = await readStreamWithLimit(message.raw, maxEmailBytes);
  if (!rawBytes || rawBytes.byteLength === 0) {
    message.setReject(REJECT_TOO_LARGE);
    return;
  }

  const { alias, resolved } = target;
  const messageId = (deps.generateId ?? (() => crypto.randomUUID()))();
  const storagePath = `${resolved.user_id}/${messageId}.bin`;
  const encrypted = await encryptRawEmail(
    resolved.public_key,
    rawBytes,
    resolved.user_id,
    messageId,
    resolved.key_version,
  );

  // If storage or DB commit fails transiently, let the error propagate so SMTP retries
  await deps.uploadEncrypted(storagePath, encrypted);
  await finalizeUploadedEmail(message, deps, {
    alias,
    id: messageId,
    key_version: resolved.key_version,
    storage_path: storagePath,
    size_bytes: rawBytes.byteLength,
    max_account_bytes: maxAccountBytes,
  });
}
