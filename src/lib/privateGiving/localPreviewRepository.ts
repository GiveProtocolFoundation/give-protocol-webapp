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

/**
 * Run a synchronous localStorage operation and wrap its outcome in a Promise
 * @param operation - Synchronous function to execute
 * @returns Resolved or rejected Promise matching async semantics
 */
function asPromise<T>(operation: () => T): Promise<T> {
  try {
    return Promise.resolve(operation());
  } catch (err) {
    return Promise.reject(err);
  }
}

/** Repository backed by localStorage (dev preview only) */
export const localPreviewRepository: PrivateGivingRepository = {
  getVault(userId) {
    return asPromise(() => {
      const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
      return vault?.user_id === userId ? vault : null;
    });
  },

  createVault(row) {
    return asPromise(() => {
      const now = new Date().toISOString();
      const vault: VaultRow = {
        ...row,
        last_backup_at: null,
        created_at: now,
        updated_at: now,
      };
      writeJson(VAULT_STORAGE_KEY, vault);
      return vault;
    });
  },

  setLocale(userId, locale) {
    return asPromise(() => {
      const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
      if (!vault || vault.user_id !== userId) return;
      writeJson(VAULT_STORAGE_KEY, {
        ...vault,
        locale,
        updated_at: new Date().toISOString(),
      });
    });
  },

  markBackedUp(userId, at) {
    return asPromise(() => {
      const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
      if (!vault || vault.user_id !== userId) return;
      writeJson(VAULT_STORAGE_KEY, {
        ...vault,
        last_backup_at: at,
        updated_at: new Date().toISOString(),
      });
    });
  },

  resetVault(publicKey, wrapped, expectedKeyVersion) {
    return asPromise(() => {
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
        readRecords().filter((row) => row.user_id !== vault.user_id),
      );
      return nextVersion;
    });
  },

  deleteAll() {
    return asPromise(() => {
      localStorage.removeItem(VAULT_STORAGE_KEY);
      localStorage.removeItem(RECORDS_STORAGE_KEY);
    });
  },

  listRecords(userId) {
    return asPromise(() =>
      readRecords()
        .filter((row) => row.user_id === userId)
        .sort((first, second) =>
          first.created_at.localeCompare(second.created_at),
        ),
    );
  },

  insertRecords(rows: EncryptedRecordWrite[]) {
    return asPromise(() => {
      if (rows.length === 0) return;
      const vault = readJson<VaultRow>(VAULT_STORAGE_KEY);
      const existing = readRecords();
      const byId = new Set(existing.map((row) => row.id));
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
    });
  },

  updateRecord(row) {
    return asPromise(() => {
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
        (item) => item.id === row.id && item.user_id === row.user_id,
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
    });
  },

  deleteRecord(userId, id) {
    return asPromise(() => {
      writeJson(
        RECORDS_STORAGE_KEY,
        readRecords().filter(
          (row) => !(row.id === id && row.user_id === userId),
        ),
      );
    });
  },
};
