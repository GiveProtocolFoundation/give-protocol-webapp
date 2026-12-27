/**
 * Dev-only localStorage repository for testing private giving records without
 * applying the database migration or signing into a live account.
 *
 * Enforces the same key_version and ignoreDuplicates rules as the database
 * policies, and stores only the real HPKE ciphertexts and wrapped private key.
 * @module lib/privateGiving/localPreviewRepository
 */

import { PrivateGivingError } from "./errors";
import type {
  EncryptedRecordRow,
  EncryptedRecordWrite,
  PrivateGivingRepository,
  VaultRow,
} from "./vaultRepository";

const VAULT_STORAGE_KEY = "gp-private-giving-dev-vault";
const RECORDS_STORAGE_KEY = "gp-private-giving-dev-records";

/** Read a JSON value from localStorage, returning null if missing or invalid */
function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Write a JSON value to localStorage */
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new PrivateGivingError("storage_failed");
  }
}

/** Read all encrypted rows stored locally */
function readRecords(): EncryptedRecordRow[] {
  const rows = readJson<EncryptedRecordRow[]>(RECORDS_STORAGE_KEY);
  return Array.isArray(rows) ? rows : [];
}

/** Repository backed by localStorage (dev preview only) */
export const localPreviewRepository: PrivateGivingRepository = {
  async getVault(userId) {
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    return vault && vault.user_id === userId ? vault : null;
  },

  async createVault(row) {
    const now = new Date().toISOString();
    const vault: VaultRow = {
      ...row,
      last_backup_at: null,
      created_at: now,
      updated_at: now,
    };
    writeJson(VAULT_STORAGE_KEY, vault);
    return vault;
  },

  async setLocale(userId, locale) {
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    if (!vault || vault.user_id !== userId) return;
    writeJson(VAULT_STORAGE_KEY, {
      ...vault,
      locale,
      updated_at: new Date().toISOString(),
    });
  },

  async markBackedUp(userId, at) {
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    if (!vault || vault.user_id !== userId) return;
    writeJson(VAULT_STORAGE_KEY, {
      ...vault,
      last_backup_at: at,
      updated_at: new Date().toISOString(),
    });
  },

  async resetVault(publicKey, wrapped, expectedKeyVersion) {
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    if (!vault || vault.key_version !== expectedKeyVersion) {
      throw new PrivateGivingError("vault_changed");
    }
    const nextVersion = vault.key_version + 1;
    writeJson(VAULT_STORAGE_KEY, {
      ...vault,
      public_key: publicKey,
      wrapped_private_key: wrapped,
      key_version: nextVersion,
      updated_at: new Date().toISOString(),
    });
    // Mirror reset_private_giving_vault: purge records sealed to the old key
    writeJson(
      RECORDS_STORAGE_KEY,
      readRecords().filter((r) => r.user_id !== vault.user_id),
    );
    return nextVersion;
  },

  async deleteAll() {
    localStorage.removeItem(VAULT_STORAGE_KEY);
    localStorage.removeItem(RECORDS_STORAGE_KEY);
  },

  async listRecords(userId) {
    return readRecords()
      .filter((r) => r.user_id === userId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  },

  async insertRecords(rows: EncryptedRecordWrite[]) {
    if (rows.length === 0) return;
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    const existing = readRecords();
    const byId = new Set(existing.map((r) => r.id));
    const now = new Date().toISOString();
    const next = [...existing];
    for (const row of rows) {
      if (
        !vault ||
        row.user_id !== vault.user_id ||
        vault.key_version !== row.key_version
      ) {
        throw new PrivateGivingError("vault_changed");
      }
      if (byId.has(row.id)) continue; // ignoreDuplicates
      byId.add(row.id);
      next.push({
        id: row.id,
        user_id: row.user_id,
        schema_version: row.schema_version,
        key_version: row.key_version,
        encrypted_payload: row.encrypted_payload,
        created_at: row.created_at ?? now,
        updated_at: now,
      });
    }
    writeJson(RECORDS_STORAGE_KEY, next);
  },

  async updateRecord(row) {
    const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
    if (
      !vault ||
      row.user_id !== vault.user_id ||
      vault.key_version !== row.key_version
    ) {
      throw new PrivateGivingError("vault_changed");
    }
    const existing = readRecords();
    const index = existing.findIndex(
      (r) => r.id === row.id && r.user_id === row.user_id,
    );
    if (index < 0) throw new PrivateGivingError("storage_failed");
    const updated: EncryptedRecordRow = {
      ...existing[index],
      schema_version: row.schema_version,
      key_version: row.key_version,
      encrypted_payload: row.encrypted_payload,
      updated_at: new Date().toISOString(),
    };
    existing[index] = updated;
    writeJson(RECORDS_STORAGE_KEY, existing);
    return updated;
  },

  async deleteRecord(userId, id) {
    writeJson(
      RECORDS_STORAGE_KEY,
      readRecords().filter((r) => !(r.id === id && r.user_id === userId)),
    );
  },
};
