/**
 * Database access for private giving records. Holds no keys and reads no
 * plaintext: everything that leaves here is already encrypted.
 * @module lib/privateGiving/vaultRepository
 */

import { supabase } from "@/lib/supabase";
import { PrivateGivingError } from "./errors";
import type { WrappedPrivateKeyV1 } from "./vaultCrypto";

/** A vault row */
export interface VaultRow {
  user_id: string;
  public_key: string;
  key_version: number;
  wrapped_private_key: WrappedPrivateKeyV1;
  consent_version: string;
  consented_at: string;
  locale: string | null;
  last_backup_at: string | null;
  created_at: string;
  updated_at: string;
}

/** An encrypted record row */
export interface EncryptedRecordRow {
  id: string;
  user_id: string;
  schema_version: number;
  key_version: number;
  encrypted_payload: string;
  created_at: string;
  updated_at: string;
}

/** A row to insert or update */
export interface EncryptedRecordWrite {
  id: string;
  user_id: string;
  schema_version: number;
  key_version: number;
  encrypted_payload: string;
  created_at?: string;
}

/** What the service needs from storage; replaced by a fake in tests */
export interface PrivateGivingRepository {
  getVault(userId: string): Promise<VaultRow | null>;
  createVault(
    row: Omit<VaultRow, "created_at" | "updated_at" | "last_backup_at">,
  ): Promise<VaultRow>;
  setLocale(userId: string, locale: string): Promise<void>;
  markBackedUp(userId: string, at: string): Promise<void>;
  resetVault(
    publicKey: string,
    wrapped: WrappedPrivateKeyV1,
    expectedKeyVersion: number,
  ): Promise<number>;
  deleteAll(): Promise<void>;
  listRecords(userId: string): Promise<EncryptedRecordRow[]>;
  insertRecords(rows: EncryptedRecordWrite[]): Promise<void>;
  updateRecord(row: EncryptedRecordWrite): Promise<EncryptedRecordRow>;
  deleteRecord(userId: string, id: string): Promise<void>;
}

const VAULT_COLUMNS =
  "user_id, public_key, key_version, wrapped_private_key, consent_version, consented_at, locale, last_backup_at, created_at, updated_at";
const RECORD_COLUMNS =
  "id, user_id, schema_version, key_version, encrypted_payload, created_at, updated_at";

/**
 * Throw a code-only error when the database reports one
 * @param error - Error from supabase-js, if any
 * @param code - Code to throw; the database message is dropped
 */
function check(
  error: { code?: string } | null,
  code: "storage_failed" | "vault_changed" = "storage_failed",
): void {
  if (!error) return;
  // 40001: the key changed on another device; 42501: a policy refused the
  // write, which for records means the key version is stale
  if (error.code === "40001" || error.code === "42501") {
    throw new PrivateGivingError("vault_changed");
  }
  throw new PrivateGivingError(code);
}

/** Repository backed by the signed-in Supabase client */
export const supabaseRepository: PrivateGivingRepository = {
  async getVault(userId) {
    const { data, error } = await supabase
      .from("donor_vaults")
      .select(VAULT_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle();
    check(error);
    return (data as VaultRow | null) ?? null;
  },

  async createVault(row) {
    const { data, error } = await supabase
      .from("donor_vaults")
      .insert(row)
      .select(VAULT_COLUMNS)
      .single();
    check(error);
    return data as VaultRow;
  },

  async setLocale(userId, locale) {
    const { error } = await supabase
      .from("donor_vaults")
      .update({ locale })
      .eq("user_id", userId);
    check(error);
  },

  async markBackedUp(userId, at) {
    const { error } = await supabase
      .from("donor_vaults")
      .update({ last_backup_at: at })
      .eq("user_id", userId);
    check(error);
  },

  async resetVault(publicKey, wrapped, expectedKeyVersion) {
    const { data, error } = await supabase.rpc("reset_private_giving_vault", {
      p_public_key: publicKey,
      p_wrapped_private_key: wrapped,
      p_expected_key_version: expectedKeyVersion,
    });
    check(error);
    return data as number;
  },

  async deleteAll() {
    const { error } = await supabase.rpc("delete_private_giving_data");
    check(error);
  },

  async listRecords(userId) {
    const { data, error } = await supabase
      .from("external_giving_records")
      .select(RECORD_COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: true });
    check(error);
    return (data as EncryptedRecordRow[] | null) ?? [];
  },

  async insertRecords(rows) {
    if (rows.length === 0) return;
    // ignoreDuplicates: a row whose id already exists is left as it is
    const { error } = await supabase
      .from("external_giving_records")
      .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    check(error);
  },

  async updateRecord(row) {
    const { data, error } = await supabase
      .from("external_giving_records")
      .update({
        schema_version: row.schema_version,
        key_version: row.key_version,
        encrypted_payload: row.encrypted_payload,
      })
      .eq("id", row.id)
      .eq("user_id", row.user_id)
      .select(RECORD_COLUMNS)
      .single();
    check(error);
    return data as EncryptedRecordRow;
  },

  async deleteRecord(userId, id) {
    const { error } = await supabase
      .from("external_giving_records")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);
    check(error);
  },
};
