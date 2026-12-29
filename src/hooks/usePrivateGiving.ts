/**
 * State and actions of the private giving records page.
 * @module hooks/usePrivateGiving
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import {
  PrivateGivingError,
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  forgetVaultKey,
  type StoredVaultKey,
} from "@/lib/privateGiving/keyStore";
import { openInboxEmail } from "@/lib/privateGiving/vaultCrypto";
import {
  clearReceiptInboxItems,
  disableEmailImport,
} from "@/lib/privateGiving/emailInboxRepository";
import {
  createVault as createVaultOp,
  deleteAllPrivateGiving,
  deleteRecord,
  getDeviceKey,
  loadRecords,
  resetVault as resetVaultOp,
  restoreRecords,
  saveRecord,
  unlockVault,
  type RestoreResult,
} from "@/lib/privateGiving/privateGivingService";
import type {
  GiftRecordV1,
  StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import {
  DEV_PREVIEW_USER_ID,
  IS_PRIVATE_GIVING_DEV_PREVIEW,
  setPrivateRecordsActiveInMemory,
} from "@/lib/privateGiving/constants";
import { localPreviewRepository } from "@/lib/privateGiving/localPreviewRepository";
import {
  supabaseRepository,
  type PrivateGivingRepository,
  type VaultRow,
} from "@/lib/privateGiving/vaultRepository";

export type VaultStatus =
  "loading" | "no-vault" | "locked" | "unlocked" | "error";

/** What the page reads and does */
export interface PrivateGivingState {
  status: VaultStatus;
  vault: VaultRow | null;
  records: StoredGiftRecord[];
  unreadable: number;
  errorCode: PrivateGivingErrorCode | null;
  createVault: (recoveryCode: string) => Promise<void>;
  unlock: (recoveryCode: string) => Promise<void>;
  lock: () => Promise<void>;
  resetVault: (recoveryCode: string) => Promise<void>;
  save: (
    data: GiftRecordV1,
    existing?: StoredGiftRecord,
  ) => Promise<StoredGiftRecord>;
  remove: (id: string) => Promise<void>;
  restore: (records: StoredGiftRecord[]) => Promise<RestoreResult>;
  markBackedUp: () => Promise<void>;
  deleteEverything: () => Promise<void>;
  decryptInboxEmail: (
    messageId: string,
    encrypted: Uint8Array,
  ) => Promise<Uint8Array>;
  reload: () => Promise<void>;
}

/**
 * Supported reminder-email locales: two letters, or two plus a region
 * @param language - Current UI language
 * @returns The locale to store, or null
 */
function reminderLocale(language: string | undefined): string | null {
  return language && /^[a-z]{2}(-[A-Z]{2})?$/.test(language) ? language : null;
}

const DEFAULT_REPOSITORY = IS_PRIVATE_GIVING_DEV_PREVIEW
  ? localPreviewRepository
  : supabaseRepository;

/**
 * Private giving records of the signed-in donor
 * @param repo - Storage; replaced in tests
 * @param enabled - Whether to load the vault and records (default true)
 * @returns State and actions
 */
export function usePrivateGiving(
  repo: PrivateGivingRepository = DEFAULT_REPOSITORY,
  enabled = true,
): PrivateGivingState {
  const { user } = useAuth();
  const { language } = useTranslation();
  const userId =
    user?.id ?? (IS_PRIVATE_GIVING_DEV_PREVIEW ? DEV_PREVIEW_USER_ID : null);
  const [status, setStatus] = useState<VaultStatus>(
    enabled ? "loading" : "no-vault",
  );
  const [vault, setVault] = useState<VaultRow | null>(null);
  const [records, setRecords] = useState<StoredGiftRecord[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [errorCode, setErrorCode] = useState<PrivateGivingErrorCode | null>(
    null,
  );
  const keyRef = useRef<StoredVaultKey | null>(null);

  const requireKey = useCallback((): StoredVaultKey => {
    if (!keyRef.current) throw new PrivateGivingError("vault_locked");
    return keyRef.current;
  }, []);

  const openWithKey = useCallback(
    async (key: StoredVaultKey) => {
      keyRef.current = key;
      const loaded = await loadRecords(repo, key);
      setRecords(loaded.records);
      setUnreadable(loaded.unreadable);
      setStatus("unlocked");
    },
    [repo],
  );

  const reload = useCallback(async () => {
    if (!enabled || !userId) return;
    setErrorCode(null);
    try {
      const row = await repo.getVault(userId);
      setVault(row);
      if (!row) {
        keyRef.current = null;
        setRecords([]);
        setStatus("no-vault");
        return;
      }
      const key = await getDeviceKey(row);
      if (!key) {
        keyRef.current = null;
        setRecords([]);
        setStatus("locked");
        return;
      }
      await openWithKey(key);
    } catch (error) {
      setErrorCode(toPrivateGivingError(error, "storage_failed").code);
      setStatus("error");
    }
  }, [enabled, repo, userId, openWithKey]);

  useEffect(() => {
    if (!enabled) {
      keyRef.current = null;
      setRecords([]);
      setStatus("no-vault");
      return;
    }
    setStatus("loading");
    reload().catch(() => {
      // Errors are handled inside reload
    });
  }, [enabled, reload]);

  useEffect(() => {
    setPrivateRecordsActiveInMemory(enabled && status === "unlocked");
    return () => {
      setPrivateRecordsActiveInMemory(false);
    };
  }, [enabled, status]);

  // Keep the reminder email in the donor's language
  useEffect(() => {
    const locale = reminderLocale(language);
    if (status !== "unlocked" || !vault || !locale || vault.locale === locale)
      return;
    repo
      .setLocale(vault.user_id, locale)
      .then(() => setVault((v) => (v ? { ...v, locale } : v)))
      .catch(() => {
        // Not important enough to interrupt the donor
      });
  }, [language, repo, status, vault]);

  const createVault = useCallback(
    async (recoveryCode: string) => {
      if (!userId) throw new PrivateGivingError("vault_missing");
      const { vault: row, key } = await createVaultOp(
        repo,
        userId,
        recoveryCode,
        reminderLocale(language),
      );
      setVault(row);
      await openWithKey(key);
    },
    [repo, userId, language, openWithKey],
  );

  const unlock = useCallback(
    async (recoveryCode: string) => {
      if (!vault) throw new PrivateGivingError("vault_missing");
      const key = await unlockVault(vault, recoveryCode);
      await openWithKey(key);
    },
    [vault, openWithKey],
  );

  const lock = useCallback(async () => {
    if (userId) await forgetVaultKey(userId);
    keyRef.current = null;
    setRecords([]);
    setStatus(vault ? "locked" : "no-vault");
  }, [userId, vault]);

  const resetVault = useCallback(
    async (recoveryCode: string) => {
      if (!vault) throw new PrivateGivingError("vault_missing");
      if (!IS_PRIVATE_GIVING_DEV_PREVIEW) {
        await clearReceiptInboxItems(vault.user_id).catch(() => {
          // Database reset RPC clears any remaining inbox metadata rows
        });
      }
      const key = await resetVaultOp(repo, vault, recoveryCode);
      const row = await repo.getVault(vault.user_id);
      setVault(row);
      await openWithKey(key);
    },
    [repo, vault, openWithKey],
  );

  const save = useCallback(
    async (data: GiftRecordV1, existing?: StoredGiftRecord) => {
      const saved = await saveRecord(repo, requireKey(), data, existing);
      setRecords((list) =>
        existing
          ? list.map((r) => (r.id === saved.id ? saved : r))
          : [...list, saved],
      );
      return saved;
    },
    [repo, requireKey],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteRecord(repo, requireKey(), id);
      setRecords((list) => list.filter((r) => r.id !== id));
    },
    [repo, requireKey],
  );

  const restore = useCallback(
    async (backupRecords: StoredGiftRecord[]) => {
      const key = requireKey();
      const result = await restoreRecords(
        repo,
        key,
        backupRecords,
        new Set(records.map((r) => r.id)),
      );
      const loaded = await loadRecords(repo, key);
      setRecords(loaded.records);
      setUnreadable(loaded.unreadable);
      return result;
    },
    [repo, requireKey, records],
  );

  const markBackedUp = useCallback(async () => {
    if (!vault) return;
    const at = new Date().toISOString();
    await repo.markBackedUp(vault.user_id, at);
    setVault((v) => (v ? { ...v, last_backup_at: at } : v));
  }, [repo, vault]);

  const deleteEverything = useCallback(async () => {
    if (!userId) return;
    if (!IS_PRIVATE_GIVING_DEV_PREVIEW) {
      await disableEmailImport(userId).catch(() => {
        // Database deletion RPC removes alias and inbox rows as well
      });
    }
    await deleteAllPrivateGiving(repo, userId);
    keyRef.current = null;
    setVault(null);
    setRecords([]);
    setUnreadable(0);
    setStatus("no-vault");
  }, [repo, userId]);

  const decryptInboxEmail = useCallback(
    async (messageId: string, encrypted: Uint8Array): Promise<Uint8Array> => {
      const key = requireKey();
      const decrypted = await openInboxEmail(key.keyPair, encrypted, {
        userId: key.userId,
        messageId,
        keyVersion: key.keyVersion,
      });
      return decrypted;
    },
    [requireKey],
  );

  return {
    status,
    vault,
    records,
    unreadable,
    errorCode,
    createVault,
    unlock,
    lock,
    resetVault,
    save,
    remove,
    restore,
    markBackedUp,
    deleteEverything,
    decryptInboxEmail,
    reload,
  };
}
