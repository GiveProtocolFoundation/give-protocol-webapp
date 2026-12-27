/**
 * @jest-environment node
 */
import { describe, it, expect, beforeEach } from "@jest/globals";
import { webcrypto } from "node:crypto";
import { clearAllVaultKeys } from "../keyStore";
import {
  createVault,
  deleteAllPrivateGiving,
  getDeviceKey,
  loadRecords,
  resetVault,
  restoreRecords,
  saveRecord,
  unlockVault,
} from "../privateGivingService";
import { buildBackupJson, parseBackupJson } from "../backup";
import { PrivateGivingError } from "../errors";
import { generateRecoveryCode } from "../recoveryCode";
import { RECORD_SCHEMA_VERSION, type GiftRecordV1 } from "../recordSchema";
import type {
  EncryptedRecordRow,
  EncryptedRecordWrite,
  PrivateGivingRepository,
  VaultRow,
} from "../vaultRepository";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

const ITERATIONS = 1000; // Fast in tests; production uses 600,000
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";

/**
 * Run a synchronous operation and wrap its result or error in a Promise
 * @param operation - Function to run
 * @returns Resolved or rejected Promise
 */
function asPromise<T>(operation: () => T): Promise<T> {
  try {
    return Promise.resolve(operation());
  } catch (err) {
    return Promise.reject(err);
  }
}

/**
 * In-memory database that applies the same rules as the migration's
 * policies: own rows only, and records must use the vault's key version.
 */
function fakeDatabase() {
  const vaults = new Map<string, VaultRow>();
  const records = new Map<string, EncryptedRecordRow>();

  /** Current ISO timestamp */
  function now(): string {
    return new Date().toISOString();
  }

  /** Build a repository scoped to one donor */
  function repoFor(userId: string): PrivateGivingRepository {
    return {
      getVault(id) {
        return asPromise(() => {
          if (id !== userId) return null;
          return vaults.get(id) ?? null;
        });
      },
      createVault(row) {
        return asPromise(() => {
          if (row.user_id !== userId || vaults.has(row.user_id)) {
            throw new PrivateGivingError("storage_failed");
          }
          const vault: VaultRow = {
            ...row,
            last_backup_at: null,
            created_at: now(),
            updated_at: now(),
          };
          vaults.set(row.user_id, vault);
          return vault;
        });
      },
      setLocale(id, locale) {
        return asPromise(() => {
          const vault = vaults.get(id);
          if (vault && id === userId) vault.locale = locale;
        });
      },
      markBackedUp(id, at) {
        return asPromise(() => {
          const vault = vaults.get(id);
          if (vault && id === userId) vault.last_backup_at = at;
        });
      },
      resetVault(publicKey, wrapped, expected) {
        return asPromise(() => {
          const vault = vaults.get(userId);
          if (!vault || vault.key_version !== expected) {
            throw new PrivateGivingError("vault_changed");
          }
          vault.public_key = publicKey;
          vault.wrapped_private_key = wrapped;
          vault.key_version += 1;
          for (const [id, row] of records) {
            if (row.user_id === userId) records.delete(id);
          }
          return vault.key_version;
        });
      },
      deleteAll() {
        return asPromise(() => {
          for (const [id, row] of records) {
            if (row.user_id === userId) records.delete(id);
          }
          vaults.delete(userId);
        });
      },
      listRecords(id) {
        return asPromise(() =>
          [...records.values()].filter(
            (row) => row.user_id === id && id === userId,
          ),
        );
      },
      insertRecords(rows: EncryptedRecordWrite[]) {
        return asPromise(() => {
          for (const row of rows) {
            const vault = vaults.get(userId);
            if (
              row.user_id !== userId ||
              !vault ||
              vault.key_version !== row.key_version
            ) {
              throw new PrivateGivingError("vault_changed");
            }
            if (records.has(row.id)) continue; // ignoreDuplicates
            records.set(row.id, {
              ...row,
              created_at: row.created_at ?? now(),
              updated_at: now(),
            });
          }
        });
      },
      updateRecord(row) {
        return asPromise(() => {
          const existing = records.get(row.id);
          if (!existing || existing.user_id !== userId) {
            throw new PrivateGivingError("storage_failed");
          }
          const updated = { ...existing, ...row, updated_at: now() };
          records.set(row.id, updated);
          return updated;
        });
      },
      deleteRecord(id, recordId) {
        return asPromise(() => {
          const existing = records.get(recordId);
          if (existing && existing.user_id === id && id === userId) {
            records.delete(recordId);
          }
        });
      },
    };
  }
  return { vaults, records, repoFor };
}

const GIFT: GiftRecordV1 = {
  schema_version: RECORD_SCHEMA_VERSION,
  charity_name: "Hope Kitchen of Springfield",
  charity_country: "US",
  charity_tax_id: "123456789",
  amount_minor: 12345,
  deductible_amount_minor: 12345,
  currency: "USD",
  donated_at: "2026-12-15",
  goods_or_services_provided: false,
  notes: "Year-end gift for the shelter",
};

describe("private giving records", () => {
  beforeEach(async () => {
    await clearAllVaultKeys();
  });

  it("keeps a confirmed gift after the device forgets its key, and opens it again with the recovery code only", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const code = generateRecoveryCode();
    const { key } = await createVault(repo, USER, code, "en", ITERATIONS);
    const saved = await saveRecord(repo, key, GIFT);

    // Sign-out clears the device key. A password reset touches nothing here:
    // the only inputs to unlocking are the recovery code and the vault row.
    await clearAllVaultKeys();
    const vault = (await repo.getVault(USER)) as VaultRow;
    expect(await getDeviceKey(vault)).toBeNull();

    const reopened = await unlockVault(vault, code);
    const { records, unreadable } = await loadRecords(repo, reopened);
    expect(unreadable).toBe(0);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(saved.id);
    expect(records[0].data).toMatchObject({ ...GIFT });
  });

  it("opens records on a new device with the recovery code, accepting dashes, spaces and lower case", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const code = generateRecoveryCode();
    const { key } = await createVault(repo, USER, code, null, ITERATIONS);
    await saveRecord(repo, key, GIFT);
    await clearAllVaultKeys();

    const vault = (await repo.getVault(USER)) as VaultRow;
    const typed = code.toLowerCase().replace(/-/g, " ");
    const newDeviceKey = await unlockVault(vault, typed);
    expect((await loadRecords(repo, newDeviceKey)).records).toHaveLength(1);
  });

  it("fails cleanly with a wrong recovery code and leaves everything as it was", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    await saveRecord(repo, key, GIFT);
    await clearAllVaultKeys();
    const vault = (await repo.getVault(USER)) as VaultRow;
    const before = JSON.stringify([...db.records.values()]);

    const wrong = generateRecoveryCode();
    await expect(unlockVault(vault, wrong)).rejects.toMatchObject({
      code: "wrong_recovery_code",
    });
    await expect(unlockVault(vault, "not a code")).rejects.toMatchObject({
      code: "invalid_recovery_code",
    });
    expect(JSON.stringify([...db.records.values()])).toBe(before);
    expect(await getDeviceKey(vault)).toBeNull();
  });

  it("keeps the unlocked private key non-extractable", async () => {
    const db = fakeDatabase();
    const { key } = await createVault(
      db.repoFor(USER),
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    expect(key.keyPair.privateKey.extractable).toBe(false);
    await expect(
      crypto.subtle.exportKey("pkcs8", key.keyPair.privateKey),
    ).rejects.toBeTruthy();
  });

  it("stores no readable record content", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    await saveRecord(repo, key, GIFT);
    const stored = JSON.stringify({
      vaults: [...db.vaults.values()],
      records: [...db.records.values()],
    });
    // Long enough that random ciphertext cannot contain them by chance
    for (const secret of [
      "Hope Kitchen",
      "123456789",
      "123.45",
      "2026-12-15",
      "shelter",
      "charity_name",
    ]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("cannot open a payload moved to another row or account", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    const first = await saveRecord(repo, key, GIFT);
    const second = await saveRecord(repo, key, {
      schema_version: 1,
      notes: "second",
    });
    const rowFirst = db.records.get(first.id) as EncryptedRecordRow;
    db.records.set(second.id, {
      ...(db.records.get(second.id) as EncryptedRecordRow),
      encrypted_payload: rowFirst.encrypted_payload,
    });
    const { records, unreadable } = await loadRecords(repo, key);
    expect(unreadable).toBe(1);
    expect(records.map((entry) => entry.id)).toEqual([first.id]);
  });

  it("saves a gift with every field blank, as from a scanned receipt", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    await saveRecord(repo, key, { schema_version: RECORD_SCHEMA_VERSION });
    const { records } = await loadRecords(repo, key);
    expect(records).toHaveLength(1);
    expect(records[0].data.charity_name).toBeNull();
    expect(records[0].data.amount_minor).toBeNull();
    expect(records[0].data.donated_at).toBeNull();
  });

  it("lets the donor edit any field of a record", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    const saved = await saveRecord(repo, key, GIFT);
    await saveRecord(
      repo,
      key,
      { ...GIFT, charity_name: "Renamed", amount_minor: 999, currency: "EUR" },
      saved,
    );
    const { records } = await loadRecords(repo, key);
    expect(records).toHaveLength(1);
    expect(records[0].data).toMatchObject({
      charity_name: "Renamed",
      amount_minor: 999,
      currency: "EUR",
    });
  });

  it("restores every record from a backup after losing both device and code, and adds nothing on a second restore", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    await saveRecord(repo, key, GIFT);
    await saveRecord(repo, key, {
      ...GIFT,
      donated_at: "2026-11-02",
      amount_minor: 5000,
    });
    await saveRecord(repo, key, { schema_version: 1, notes: "incomplete" });
    const backupText = buildBackupJson((await loadRecords(repo, key)).records);

    // Device and code are gone
    await clearAllVaultKeys();
    const vault = (await repo.getVault(USER)) as VaultRow;
    const newKey = await resetVault(
      repo,
      vault,
      generateRecoveryCode(),
      ITERATIONS,
    );
    expect(newKey.keyVersion).toBe(2);
    expect((await loadRecords(repo, newKey)).records).toHaveLength(0);

    const parsed = parseBackupJson(backupText);
    const first = await restoreRecords(repo, newKey, parsed.records, new Set());
    expect(first).toEqual({ added: 3, alreadyPresent: 0 });
    const afterFirst = (await loadRecords(repo, newKey)).records;
    expect(afterFirst).toHaveLength(3);

    const second = await restoreRecords(
      repo,
      newKey,
      parsed.records,
      new Set(afterFirst.map((r) => r.id)),
    );
    expect(second).toEqual({ added: 0, alreadyPresent: 3 });
    // Even without knowing existing ids, the database ignores repeated ids
    await restoreRecords(repo, newKey, parsed.records, new Set());
    expect((await loadRecords(repo, newKey)).records).toHaveLength(3);
  });

  it("refuses records sealed to an old key after a reset on another device", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key: oldKey } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    const vault = (await repo.getVault(USER)) as VaultRow;
    await resetVault(repo, { ...vault }, generateRecoveryCode(), ITERATIONS);
    await expect(saveRecord(repo, oldKey, GIFT)).rejects.toMatchObject({
      code: "vault_changed",
    });
  });

  it("does not let one donor read or change another donor's records", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    const saved = await saveRecord(repo, key, GIFT);

    const otherRepo = db.repoFor(OTHER_USER);
    expect(await otherRepo.getVault(USER)).toBeNull();
    expect(await otherRepo.listRecords(USER)).toEqual([]);
    await otherRepo.deleteRecord(OTHER_USER, saved.id);
    expect(db.records.has(saved.id)).toBe(true);
  });

  it("deletes every record and the vault when the donor stops using the feature", async () => {
    const db = fakeDatabase();
    const repo = db.repoFor(USER);
    const { key } = await createVault(
      repo,
      USER,
      generateRecoveryCode(),
      null,
      ITERATIONS,
    );
    await saveRecord(repo, key, GIFT);
    await deleteAllPrivateGiving(repo, USER);
    expect(db.records.size).toBe(0);
    expect(db.vaults.size).toBe(0);
  });
});
