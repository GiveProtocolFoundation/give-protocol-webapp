/**
 * Keeps the unlocked vault key on this device, in IndexedDB.
 *
 * The private key is a non-extractable CryptoKey: the browser can use it but
 * page code cannot read its bytes. Everything is cleared on sign-out.
 * Without IndexedDB (some private windows) the key is kept in memory only,
 * and the donor enters the recovery code again after a reload.
 * @module lib/privateGiving/keyStore
 */

import type { VaultKeyPair } from "./vaultCrypto";

const DB_NAME = "gp-private-giving";
const STORE = "vault-keys";

/** The unlocked key of one account on this device */
export interface StoredVaultKey {
  userId: string;
  keyVersion: number;
  publicKey: string;
  keyPair: VaultKeyPair;
}

const memory = new Map<string, StoredVaultKey>();

/**
 * Whether IndexedDB can be used
 * @returns True in a browser that offers it
 */
function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

/**
 * Open the database
 * @returns The database
 */
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "userId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Run one request in a transaction
 * @param mode - Transaction mode
 * @param action - Builds the request
 * @returns The request's result
 */
async function withStore<T>(
  mode: "readonly" | "readwrite",
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Remember the unlocked key
 * @param key - Key to keep
 */
export async function saveVaultKey(key: StoredVaultKey): Promise<void> {
  memory.set(key.userId, key);
  if (!hasIndexedDb()) return;
  try {
    await withStore("readwrite", (store) => store.put(key));
  } catch {
    // Memory only; the donor unlocks again after a reload
  }
}

/**
 * Read the unlocked key of an account
 * @param userId - Account
 * @returns The key, or null when this device has none
 */
export async function loadVaultKey(
  userId: string,
): Promise<StoredVaultKey | null> {
  const cached = memory.get(userId);
  if (cached) return cached;
  if (!hasIndexedDb()) return null;
  try {
    const stored = await withStore<StoredVaultKey | undefined>(
      "readonly",
      (store) => store.get(userId) as IDBRequest<StoredVaultKey | undefined>,
    );
    if (!stored?.keyPair?.privateKey) return null;
    memory.set(userId, stored);
    return stored;
  } catch {
    return null;
  }
}

/**
 * Forget the key of one account on this device
 * @param userId - Account
 */
export async function forgetVaultKey(userId: string): Promise<void> {
  memory.delete(userId);
  if (!hasIndexedDb()) return;
  try {
    await withStore("readwrite", (store) => store.delete(userId));
  } catch {
    // Nothing stored
  }
}

/**
 * Forget every vault key on this device. Called on sign-out.
 */
export async function clearAllVaultKeys(): Promise<void> {
  memory.clear();
  if (!hasIndexedDb()) return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    // Another tab holds it open; it is deleted when that tab lets go
    request.onblocked = () => resolve();
  });
}
