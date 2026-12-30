/**
 * Encryption for private giving records.
 *
 * Uses maintained primitives only:
 * - HPKE (RFC 9180) through `@hpke/core`: DHKEM(P-256, HKDF-SHA256),
 *   HKDF-SHA256, AES-256-GCM, base mode. Records are sealed to the donor's
 *   public key; only the donor's private key opens them.
 * - WebCrypto PBKDF2-SHA256 and AES-256-GCM key wrapping, to keep a copy of
 *   the private key on the server that only the recovery code opens.
 *
 * The unlocked private key is imported as a non-extractable CryptoKey, so page
 * code cannot read its bytes once it is unlocked.
 * @module lib/privateGiving/vaultCrypto
 */

import {
  Aes256Gcm,
  CipherSuite,
  DhkemP256HkdfSha256,
  HkdfSha256,
} from "@hpke/core";
import {
  concatBytes,
  fromBase64Url,
  fromUtf8,
  toArrayBuffer,
  toBase64Url,
  utf8,
} from "./encoding";
import { PrivateGivingError } from "./errors";
import { normalizeRecoveryCode } from "./recoveryCode";

/** PBKDF2 iterations for new vaults (OWASP 2023 figure for PBKDF2-SHA256) */
export const DEFAULT_KDF_ITERATIONS = 600_000;

const PAYLOAD_VERSION = 1;
const ENC_LENGTH = 65; // Uncompressed P-256 point
const PAD_BLOCK = 512; // Records are padded so their size says less
const RECORD_INFO = utf8("give-protocol/private-giving/record/v1");
const INBOX_INFO = utf8("give-protocol/private-giving/inbox/v1");
const ECDH_PARAMS = { name: "ECDH", namedCurve: "P-256" } as const;

/** A public and private key used together */
export interface VaultKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

/** The private key as stored on the server, wrapped with the recovery code */
export interface WrappedPrivateKeyV1 {
  v: 1;
  alg: "AES-256-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  key_format: "pkcs8";
  ct: string;
}

/** A newly created key pair */
export interface NewVaultKeys {
  /** base64url of the raw public key, for the server */
  publicKey: string;
  /** For the server; only the recovery code opens it */
  wrappedPrivateKey: WrappedPrivateKeyV1;
  /** The unlocked keys; the private key is not extractable */
  keyPair: VaultKeyPair;
}

/** What a sealed record is bound to, so it cannot be moved to another row */
export interface RecordBinding {
  userId: string;
  recordId: string;
  keyVersion: number;
  schemaVersion: number;
}

let suiteInstance: CipherSuite | null = null;

/**
 * The HPKE suite, created on first use
 * @returns The cipher suite
 * @throws PrivateGivingError crypto_unavailable without WebCrypto
 */
function suite(): CipherSuite {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new PrivateGivingError("crypto_unavailable");
  }
  suiteInstance ??= new CipherSuite({
    kem: new DhkemP256HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });
  return suiteInstance;
}

/**
 * Additional data for wrapping, so a wrapped key belongs to one account
 * @param userId - Account the key belongs to
 * @returns Bytes bound into the AES-GCM tag
 */
function wrapAad(userId: string): ArrayBuffer {
  return toArrayBuffer(utf8(`give-protocol/private-giving/wrap/v1|${userId}`));
}

/**
 * Additional data for a record
 * @param binding - Row the record belongs to
 * @returns Bytes bound into the HPKE tag
 */
function recordAad(binding: RecordBinding): Uint8Array {
  return utf8(
    [
      binding.userId,
      binding.recordId,
      binding.keyVersion,
      binding.schemaVersion,
    ].join("|"),
  );
}

/**
 * Derive the AES key that wraps the private key
 * @param recoveryCode - Code as typed; normalized here
 * @param salt - Random salt
 * @param iterations - PBKDF2 iterations
 * @returns An AES-GCM key usable only for wrapping
 */
async function deriveWrappingKey(
  recoveryCode: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(utf8(normalizeRecoveryCode(recoveryCode))),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: toArrayBuffer(salt), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/**
 * Import the raw public key
 * @param publicKey - base64url of the raw key
 * @returns The public CryptoKey
 */
function importPublicKey(publicKey: string): Promise<CryptoKey> {
  return suite().kem.deserializePublicKey(
    toArrayBuffer(fromBase64Url(publicKey)),
  );
}

/**
 * Create a key pair, and a copy of the private key wrapped with the code
 * @param recoveryCode - The donor's new recovery code
 * @param userId - Account the vault belongs to
 * @param iterations - PBKDF2 iterations; lower only in tests
 * @returns The keys for the server and for this device
 */
export async function createVaultKeys(
  recoveryCode: string,
  userId: string,
  iterations: number = DEFAULT_KDF_ITERATIONS,
): Promise<NewVaultKeys> {
  const hpke = suite();
  // Extractable only for this moment, so it can be wrapped once
  const generated = await hpke.kem.generateKeyPair();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await deriveWrappingKey(recoveryCode, salt, iterations);
  const ct = await crypto.subtle.wrapKey(
    "pkcs8",
    generated.privateKey,
    wrappingKey,
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: wrapAad(userId) },
  );
  const wrappedPrivateKey: WrappedPrivateKeyV1 = {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations,
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
    key_format: "pkcs8",
    ct: toBase64Url(ct),
  };
  const publicKey = toBase64Url(
    await hpke.kem.serializePublicKey(generated.publicKey),
  );
  // Keep a non-extractable copy for this device
  const keyPair = await unwrapVaultKey(
    recoveryCode,
    wrappedPrivateKey,
    publicKey,
    userId,
  );
  return { publicKey, wrappedPrivateKey, keyPair };
}

/**
 * Whether a stored value is a wrapped key this version understands
 * @param value - Value read from the server
 * @returns True for a WrappedPrivateKeyV1
 */
export function isWrappedPrivateKeyV1(
  value: unknown,
): value is WrappedPrivateKeyV1 {
  if (!value || typeof value !== "object") return false;
  const wrapped = value as Record<string, unknown>;
  return (
    wrapped.v === 1 &&
    wrapped.alg === "AES-256-GCM" &&
    wrapped.kdf === "PBKDF2-SHA256" &&
    wrapped.key_format === "pkcs8" &&
    typeof wrapped.iterations === "number" &&
    Number.isInteger(wrapped.iterations) &&
    wrapped.iterations >= 1000 &&
    wrapped.iterations <= 10_000_000 &&
    typeof wrapped.salt === "string" &&
    typeof wrapped.iv === "string" &&
    typeof wrapped.ct === "string"
  );
}

/**
 * Open the wrapped private key with the recovery code
 * @param recoveryCode - Code as typed
 * @param wrapped - Wrapped key from the server
 * @param publicKey - base64url public key from the server
 * @param userId - Account the vault belongs to
 * @returns Key pair whose private key is not extractable
 * @throws PrivateGivingError wrong_recovery_code or invalid_recovery_code
 */
export async function unwrapVaultKey(
  recoveryCode: string,
  wrapped: WrappedPrivateKeyV1,
  publicKey: string,
  userId: string,
): Promise<VaultKeyPair> {
  if (!isWrappedPrivateKeyV1(wrapped)) {
    throw new PrivateGivingError("vault_missing");
  }
  const wrappingKey = await deriveWrappingKey(
    recoveryCode,
    fromBase64Url(wrapped.salt),
    wrapped.iterations,
  );
  let privateKey: CryptoKey;
  try {
    privateKey = await crypto.subtle.unwrapKey(
      "pkcs8",
      toArrayBuffer(fromBase64Url(wrapped.ct)),
      wrappingKey,
      {
        name: "AES-GCM",
        iv: toArrayBuffer(fromBase64Url(wrapped.iv)),
        additionalData: wrapAad(userId),
      },
      ECDH_PARAMS,
      false,
      ["deriveBits"],
    );
  } catch {
    throw new PrivateGivingError("wrong_recovery_code");
  }
  return { privateKey, publicKey: await importPublicKey(publicKey) };
}

/**
 * Seal a record to the vault's public key
 * @param publicKey - base64url public key of the vault
 * @param plaintext - Record JSON
 * @param binding - Row the record belongs to
 * @returns base64url text for encrypted_payload
 */
export async function sealRecord(
  publicKey: string,
  plaintext: string,
  binding: RecordBinding,
): Promise<string> {
  const padLength = PAD_BLOCK - (utf8(plaintext).length % PAD_BLOCK);
  // JSON allows trailing whitespace, so padding needs no length field
  const padded = utf8(plaintext + " ".repeat(padLength));
  const { enc, ct } = await suite().seal(
    { recipientPublicKey: await importPublicKey(publicKey), info: RECORD_INFO },
    padded,
    recordAad(binding),
  );
  return toBase64Url(
    concatBytes(
      new Uint8Array([PAYLOAD_VERSION]),
      new Uint8Array(enc),
      new Uint8Array(ct),
    ),
  );
}

/**
 * Open a sealed record
 * @param keyPair - Unlocked key pair of the vault
 * @param payload - encrypted_payload from the server
 * @param binding - Row the record was read from
 * @returns The record JSON
 * @throws PrivateGivingError record_unreadable when it cannot be opened
 */
export async function openRecord(
  keyPair: VaultKeyPair,
  payload: string,
  binding: RecordBinding,
): Promise<string> {
  try {
    const bytes = fromBase64Url(payload);
    if (bytes[0] !== PAYLOAD_VERSION || bytes.length <= 1 + ENC_LENGTH) {
      throw new Error("format");
    }
    const enc = bytes.slice(1, 1 + ENC_LENGTH);
    const ciphertext = bytes.slice(1 + ENC_LENGTH);
    const plaintext = await suite().open(
      { recipientKey: keyPair, enc: toArrayBuffer(enc), info: RECORD_INFO },
      ciphertext,
      recordAad(binding),
    );
    return fromUtf8(plaintext).trimEnd();
  } catch {
    throw new PrivateGivingError("record_unreadable");
  }
}

/** What an encrypted inbox email is bound to, so it cannot be moved */
export interface InboxBinding {
  userId: string;
  messageId: string;
  keyVersion: number;
}

/**
 * Authenticated data binding an encrypted inbox email to its row
 * @param binding - Account, inbox row id and key version
 * @returns UTF-8 AAD bytes
 */
function inboxAad(binding: InboxBinding): ArrayBuffer {
  return toArrayBuffer(
    utf8(
      `give-protocol/inbox/v1\0${binding.userId}\0${binding.messageId}\0${binding.keyVersion}`,
    ),
  );
}

/**
 * Open a raw emailed receipt encrypted by the Cloudflare Email Worker
 * @param keyPair - Unlocked key pair of the donor's vault
 * @param encrypted - Binary blob from receipt-inbox storage
 * @param binding - Row the email belongs to
 * @returns Raw RFC 5322 email bytes
 * @throws PrivateGivingError record_unreadable when decryption fails
 */
export async function openInboxEmail(
  keyPair: VaultKeyPair,
  encrypted: Uint8Array,
  binding: InboxBinding,
): Promise<Uint8Array> {
  try {
    if (
      encrypted[0] !== PAYLOAD_VERSION ||
      encrypted.byteLength <= 1 + ENC_LENGTH
    ) {
      throw new Error("format");
    }
    const enc = encrypted.slice(1, 1 + ENC_LENGTH);
    const ciphertext = encrypted.slice(1 + ENC_LENGTH);
    const plaintext = await suite().open(
      { recipientKey: keyPair, enc: toArrayBuffer(enc), info: INBOX_INFO },
      toArrayBuffer(ciphertext),
      inboxAad(binding),
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new PrivateGivingError("record_unreadable");
  }
}
