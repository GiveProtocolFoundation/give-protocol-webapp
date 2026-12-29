/**
 * Repository for the donor's private rotatable receipt forwarding alias and
 * temporary encrypted email inbox.
 * @module lib/privateGiving/emailInboxRepository
 */

import { supabase } from "@/lib/supabase";
import { PrivateGivingError } from "./errors";

export const RECEIPT_EMAIL_DOMAIN = "in.giveprotocol.net";
export const RECEIPT_INBOX_BUCKET = "receipt-inbox";
const ALIAS_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ALIAS_LENGTH = 20;

/** Row in public.donor_receipt_aliases */
export interface ReceiptAliasRow {
  user_id: string;
  alias: string;
  enabled: boolean;
  daily_limit: number;
  created_at: string;
  updated_at: string;
}

/** Row in public.receipt_inbox */
export interface ReceiptInboxRow {
  id: string;
  user_id: string;
  storage_path: string;
  size_bytes: number;
  received_at: string;
  expires_at: string;
}

/**
 * Generate a cryptographically random lowercase alphanumeric alias
 * @returns 20-character alias safe for email local-parts
 */
export function generateReceiptAlias(): string {
  const bytes = new Uint8Array(ALIAS_LENGTH);
  crypto.getRandomValues(bytes);
  let alias = "";
  for (const byte of bytes) {
    alias += ALIAS_ALPHABET[byte % ALIAS_ALPHABET.length];
  }
  return alias;
}

/**
 * Format the full forwarding address for display and copying
 * @param alias - Lowercase alias local-part
 * @returns Full email address
 */
export function formatReceiptAddress(alias: string): string {
  return `${alias}@${RECEIPT_EMAIL_DOMAIN}`;
}

/**
 * Read the signed-in donor's receipt forwarding alias, if created
 * @param userId - Donor account id
 * @returns Alias row or null
 */
export async function getReceiptAlias(
  userId: string,
): Promise<ReceiptAliasRow | null> {
  const { data, error } = await supabase
    .from("donor_receipt_aliases")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new PrivateGivingError("storage_failed");
  return (data as ReceiptAliasRow | null) ?? null;
}

/**
 * Create a new alias or rotate the existing one to a fresh random address
 * @param userId - Donor account id
 * @returns Saved alias row
 */
export async function createOrRotateReceiptAlias(
  userId: string,
): Promise<ReceiptAliasRow> {
  const alias = generateReceiptAlias();
  const { data, error } = await supabase
    .from("donor_receipt_aliases")
    .upsert(
      { user_id: userId, alias, enabled: true },
      { onConflict: "user_id" },
    )
    .select("*")
    .single();
  if (error || !data) throw new PrivateGivingError("storage_failed");
  return data as ReceiptAliasRow;
}

/**
 * List metadata for the donor's unopened encrypted inbox emails
 * @param userId - Donor account id
 * @returns Inbox metadata rows, newest first
 */
export async function listReceiptInbox(
  userId: string,
): Promise<ReceiptInboxRow[]> {
  const { data, error } = await supabase
    .from("receipt_inbox")
    .select("*")
    .eq("user_id", userId)
    .order("received_at", { ascending: false });
  if (error) throw new PrivateGivingError("storage_failed");
  return (data as ReceiptInboxRow[] | null) ?? [];
}

/**
 * Download an encrypted raw email blob from private storage
 * @param storagePath - Path stored on the receipt_inbox row
 * @returns Raw ciphertext bytes
 */
export async function downloadInboxCiphertext(
  storagePath: string,
): Promise<Uint8Array> {
  const { data, error } = await supabase.storage
    .from(RECEIPT_INBOX_BUCKET)
    .download(storagePath);
  if (error || !data) throw new PrivateGivingError("storage_failed");
  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Permanently delete one inbox item from storage and the database
 * @param row - Inbox row to remove
 */
export async function deleteInboxItem(row: ReceiptInboxRow): Promise<void> {
  const { error: storageError } = await supabase.storage
    .from(RECEIPT_INBOX_BUCKET)
    .remove([row.storage_path]);
  if (storageError) throw new PrivateGivingError("storage_failed");
  const { error: dbError } = await supabase
    .from("receipt_inbox")
    .delete()
    .eq("id", row.id)
    .eq("user_id", row.user_id);
  if (dbError) throw new PrivateGivingError("storage_failed");
}

/**
 * Delete all unopened inbox files and rows for the donor while keeping the
 * forwarding alias intact (used before vault key reset).
 * @param userId - Donor account id
 */
export async function clearReceiptInboxItems(userId: string): Promise<void> {
  const items = await listReceiptInbox(userId);
  if (items.length === 0) return;
  const paths = items.map((item) => item.storage_path);
  const { error: storageError } = await supabase.storage
    .from(RECEIPT_INBOX_BUCKET)
    .remove(paths);
  if (storageError) throw new PrivateGivingError("storage_failed");
  const { error: inboxError } = await supabase
    .from("receipt_inbox")
    .delete()
    .eq("user_id", userId);
  if (inboxError) throw new PrivateGivingError("storage_failed");
}

/**
 * Turn off email import: delete all unopened inbox files, inbox rows, and the
 * alias. Confirmed giving records in external_giving_records are kept.
 * @param userId - Donor account id
 */
export async function disableEmailImport(userId: string): Promise<void> {
  await clearReceiptInboxItems(userId);
  const { error: aliasError } = await supabase
    .from("donor_receipt_aliases")
    .delete()
    .eq("user_id", userId);
  if (aliasError) throw new PrivateGivingError("storage_failed");
}
