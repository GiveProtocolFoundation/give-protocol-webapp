/**
 * Private giving records: the operations the page uses.
 *
 * Records are encrypted here, in the browser, before they are saved, and
 * decrypted here after they are read. The server only ever sees ciphertext.
 * @module lib/privateGiving/privateGivingService
 */

import { PrivateGivingError, toPrivateGivingError } from "./errors";
import {
  forgetVaultKey,
  loadVaultKey,
  saveVaultKey,
  type StoredVaultKey,
} from "./keyStore";
import {
  parseGiftRecord,
  RECORD_SCHEMA_VERSION,
  requireGiftRecord,
  serializeRecord,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "./recordSchema";
import {
  createVaultKeys,
  DEFAULT_KDF_ITERATIONS,
  isWrappedPrivateKeyV1,
  openRecord,
  sealRecord,
  unwrapVaultKey,
} from "./vaultCrypto";
import type {
  EncryptedRecordRow,
  EncryptedRecordWrite,
  PrivateGivingRepository,
  VaultRow,
} from "./vaultRepository";

/** Version of the consent text shown before first use */
export const PRIVATE_GIVING_CONSENT_VERSION = "2027-01-v1";

/** Records read from the server */
export interface LoadedRecords {
  records: StoredGiftRecord[];
  /** Rows this key cannot open, for example sealed to an older key */
  unreadable: number;
}

/**
 * Create the donor's vault after they consented and confirmed their code
 * @param repo - Storage
 * @param userId - Signed-in account
 * @param recoveryCode - Code the donor confirmed
 * @param locale - Language for reminder emails
 * @param iterations - PBKDF2 iterations; lower only in tests
 * @returns The new vault and the unlocked key
 */
export async function createVault(
  repo: PrivateGivingRepository,
  userId: string,
  recoveryCode: string,
  locale: string | null,
  iterations: number = DEFAULT_KDF_ITERATIONS,
): Promise<{ vault: VaultRow; key: StoredVaultKey }> {
  const keys = await createVaultKeys(recoveryCode, userId, iterations);
  const vault = await repo.createVault({
    user_id: userId,
    public_key: keys.publicKey,
    key_version: 1,
    wrapped_private_key: keys.wrappedPrivateKey,
    consent_version: PRIVATE_GIVING_CONSENT_VERSION,
    consented_at: new Date().toISOString(),
    locale,
  });
  const key: StoredVaultKey = {
    userId,
    keyVersion: vault.key_version,
    publicKey: vault.public_key,
    keyPair: keys.keyPair,
  };
  await saveVaultKey(key);
  return { vault, key };
}

/**
 * The key this device already holds for the vault, if it still matches
 * @param vault - Vault read from the server
 * @returns The key, or null when the donor must enter the recovery code
 */
export async function getDeviceKey(
  vault: VaultRow,
): Promise<StoredVaultKey | null> {
  const key = await loadVaultKey(vault.user_id);
  if (!key) return null;
  if (
    key.keyVersion !== vault.key_version ||
    key.publicKey !== vault.public_key
  ) {
    // The key was replaced on another device
    await forgetVaultKey(vault.user_id);
    return null;
  }
  return key;
}

/**
 * Unlock the vault on this device with the recovery code
 * @param vault - Vault read from the server
 * @param recoveryCode - Code as typed
 * @returns The unlocked key, also kept on this device
 * @throws PrivateGivingError wrong_recovery_code, invalid_recovery_code
 */
export async function unlockVault(
  vault: VaultRow,
  recoveryCode: string,
): Promise<StoredVaultKey> {
  if (!isWrappedPrivateKeyV1(vault.wrapped_private_key)) {
    throw new PrivateGivingError("vault_missing");
  }
  const keyPair = await unwrapVaultKey(
    recoveryCode,
    vault.wrapped_private_key,
    vault.public_key,
    vault.user_id,
  );
  const key: StoredVaultKey = {
    userId: vault.user_id,
    keyVersion: vault.key_version,
    publicKey: vault.public_key,
    keyPair,
  };
  await saveVaultKey(key);
  return key;
}

/**
 * Decrypt one row
 * @param key - Unlocked key
 * @param row - Encrypted row
 * @returns The record, or null when it cannot be opened or read
 */
async function decryptRow(
  key: StoredVaultKey,
  row: EncryptedRecordRow,
): Promise<StoredGiftRecord | null> {
  if (row.key_version !== key.keyVersion) return null;
  try {
    const json = await openRecord(key.keyPair, row.encrypted_payload, {
      userId: key.userId,
      recordId: row.id,
      keyVersion: row.key_version,
      schemaVersion: row.schema_version,
    });
    const { record } = parseGiftRecord(JSON.parse(json));
    if (!record) return null;
    return {
      id: row.id,
      created_at: row.created_at,
      updated_at: row.updated_at,
      data: record,
    };
  } catch {
    return null;
  }
}

/**
 * Read and decrypt every record
 * @param repo - Storage
 * @param key - Unlocked key
 * @returns Records, newest gift first, and how many could not be opened
 */
export async function loadRecords(
  repo: PrivateGivingRepository,
  key: StoredVaultKey,
): Promise<LoadedRecords> {
  const rows = await repo.listRecords(key.userId);
  const decrypted = await Promise.all(rows.map((row) => decryptRow(key, row)));
  const records = decrypted.filter(
    (record): record is StoredGiftRecord => record !== null,
  );
  return { records, unreadable: rows.length - records.length };
}

/**
 * Encrypt a record for a row
 * @param key - Unlocked key
 * @param id - Row id
 * @param data - Record fields
 * @returns The row to write
 */
async function encryptRow(
  key: StoredVaultKey,
  id: string,
  data: GiftRecordV1,
): Promise<EncryptedRecordWrite> {
  const record = requireGiftRecord(data);
  const encrypted_payload = await sealRecord(
    key.publicKey,
    serializeRecord(record),
    {
      userId: key.userId,
      recordId: id,
      keyVersion: key.keyVersion,
      schemaVersion: RECORD_SCHEMA_VERSION,
    },
  );
  return {
    id,
    user_id: key.userId,
    schema_version: RECORD_SCHEMA_VERSION,
    key_version: key.keyVersion,
    encrypted_payload,
  };
}

/**
 * Save a new record, or the donor's changes to one
 * @param repo - Storage
 * @param key - Unlocked key
 * @param data - Record fields; all optional
 * @param existing - The record being edited, if any
 * @returns The saved record
 */
export async function saveRecord(
  repo: PrivateGivingRepository,
  key: StoredVaultKey,
  data: GiftRecordV1,
  existing?: StoredGiftRecord,
): Promise<StoredGiftRecord> {
  const record = requireGiftRecord(data);
  if (existing) {
    const row = await encryptRow(key, existing.id, record);
    const saved = await repo.updateRecord(row);
    return {
      id: saved.id,
      created_at: saved.created_at,
      updated_at: saved.updated_at,
      data: record,
    };
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const row = await encryptRow(key, id, record);
  await repo.insertRecords([{ ...row, created_at: now }]);
  return { id, created_at: now, updated_at: now, data: record };
}

/**
 * Delete one record
 * @param repo - Storage
 * @param key - Unlocked key
 * @param id - Record id
 */
export async function deleteRecord(
  repo: PrivateGivingRepository,
  key: StoredVaultKey,
  id: string,
): Promise<void> {
  await repo.deleteRecord(key.userId, id);
}

/** Outcome of restoring a backup */
export interface RestoreResult {
  added: number;
  /** Already in the account, matched on record id */
  alreadyPresent: number;
}

/**
 * Add the records of a backup that the account does not have yet.
 * Records are matched on id, so restoring the same file twice adds nothing.
 * @param repo - Storage
 * @param key - Unlocked key
 * @param backupRecords - Records from a validated backup file
 * @param existingIds - Ids already in the account
 * @returns How many were added and how many were already there
 */
export async function restoreRecords(
  repo: PrivateGivingRepository,
  key: StoredVaultKey,
  backupRecords: StoredGiftRecord[],
  existingIds: ReadonlySet<string>,
): Promise<RestoreResult> {
  const seen = new Set<string>(existingIds);
  const toAdd: StoredGiftRecord[] = [];
  let alreadyPresent = 0;
  for (const record of backupRecords) {
    if (seen.has(record.id)) {
      alreadyPresent += 1;
      continue;
    }
    seen.add(record.id);
    toAdd.push(record);
  }
  const rows: EncryptedRecordWrite[] = [];
  for (const record of toAdd) {
    const row = await encryptRow(key, record.id, record.data);
    rows.push({ ...row, created_at: record.created_at });
  }
  for (let i = 0; i < rows.length; i += 100) {
    await repo.insertRecords(rows.slice(i, i + 100));
  }
  return { added: rows.length, alreadyPresent };
}

/**
 * Replace a lost key: create a new key pair and recovery code, and delete the
 * records sealed to the old key, which nobody can open any more.
 * @param repo - Storage
 * @param vault - Current vault
 * @param newRecoveryCode - New code the donor confirmed
 * @param iterations - PBKDF2 iterations; lower only in tests
 * @returns The new unlocked key
 */
export async function resetVault(
  repo: PrivateGivingRepository,
  vault: VaultRow,
  newRecoveryCode: string,
  iterations: number = DEFAULT_KDF_ITERATIONS,
): Promise<StoredVaultKey> {
  const keys = await createVaultKeys(
    newRecoveryCode,
    vault.user_id,
    iterations,
  );
  const keyVersion = await repo.resetVault(
    keys.publicKey,
    keys.wrappedPrivateKey,
    vault.key_version,
  );
  const key: StoredVaultKey = {
    userId: vault.user_id,
    keyVersion,
    publicKey: keys.publicKey,
    keyPair: keys.keyPair,
  };
  await saveVaultKey(key);
  return key;
}

/**
 * Delete every record and the vault, and forget the key on this device
 * @param repo - Storage
 * @param userId - Signed-in account
 */
export async function deleteAllPrivateGiving(
  repo: PrivateGivingRepository,
  userId: string,
): Promise<void> {
  await repo.deleteAll();
  await forgetVaultKey(userId);
}

/**
 * Run an operation and report failures as code-only errors
 * @param action - Operation to run
 * @param fallback - Code for unexpected failures
 * @returns The operation's result
 */
export async function safely<T>(
  action: () => Promise<T>,
  fallback: Parameters<typeof toPrivateGivingError>[1] = "storage_failed",
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw toPrivateGivingError(error, fallback);
  }
}
