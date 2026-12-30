/**
 * Deletes the accounts whose 30-day wait is over, and expired privacy records.
 * @module gdpr-erasure-cron/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EXPORT_BUCKET, EXPORT_TIMEOUT_MS } from "../_shared/export-files.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RECEIPT_INBOX_BUCKET = "receipt-inbox";

interface DueRequest {
  id: string;
  user_id: string;
}

export interface ErasureFailure {
  requestId: string;
  error: string;
}

export interface ErasureRun {
  processed: number;
  succeeded: number;
  failed: number;
  failures: ErasureFailure[];
  cleanup: {
    expiredPasskeyChallenges: number;
    expiredExports: number;
    staleExportRequests: number;
    expiredReceiptInbox: number;
  };
}

/**
 * Find the requests whose wait is over. A request still marked `processing`
 * belongs to a run that was cut off, so it is due again.
 * @param supabase - Service-role client
 * @returns Requests to carry out
 * @throws Error when the requests cannot be read
 */
async function findDueRequests(
  supabase: SupabaseClient,
): Promise<DueRequest[]> {
  const { data, error } = await supabase
    .from("erasure_requests")
    .select("id, user_id")
    .in("status", ["pending", "processing"])
    .lte("scheduled_deletion_date", new Date().toISOString());
  if (error) throw new Error(`Could not read requests: ${error.message}`);
  return data ?? [];
}

/**
 * Delete files from the export bucket
 * @param supabase - Service-role client
 * @param rows - Export requests; those without a file are skipped
 * @throws Error when a file may be left behind
 */
async function deleteFiles(
  supabase: SupabaseClient,
  rows: Array<{ storage_path: string | null }>,
): Promise<void> {
  const paths = rows.flatMap((row) => row.storage_path ?? []);
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(EXPORT_BUCKET).remove(paths);
  if (error) throw new Error(`Could not delete exports: ${error.message}`);
}

/**
 * Delete the data exports a person asked for
 * @param supabase - Service-role client
 * @param userId - Person to erase
 * @throws Error when a file may be left behind
 */
async function deleteExportFiles(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("export_requests")
    .select("storage_path")
    .eq("user_id", userId);
  if (error) throw new Error(`Could not read exports: ${error.message}`);
  await deleteFiles(supabase, data ?? []);
}

/**
 * Delete the files whose download link has expired
 * @param supabase - Service-role client
 * @returns How many exports were closed
 * @throws Error when a file may be left behind
 */
async function deleteExpiredExports(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase
    .from("export_requests")
    .select("id, storage_path")
    .in("status", ["processing", "ready", "failed"])
    .lt("expires_at", new Date().toISOString());
  if (error) throw new Error(`Could not read exports: ${error.message}`);
  const rows = data ?? [];
  if (rows.length === 0) return 0;

  await deleteFiles(supabase, rows);
  const { error: updateError } = await supabase
    .from("export_requests")
    .update({ status: "expired", storage_path: null })
    .in(
      "id",
      rows.map((row) => row.id),
    );
  if (updateError) {
    throw new Error(`Could not close exports: ${updateError.message}`);
  }
  return rows.length;
}

/**
 * Close the exports that were cut off, so that they are cleaned up later
 * @param supabase - Service-role client
 */
async function closeCutOffExports(supabase: SupabaseClient): Promise<void> {
  const { error } = await supabase
    .from("export_requests")
    .update({ status: "failed", error_message: "Cut off" })
    .in("status", ["pending", "processing"])
    .lt("requested_at", new Date(Date.now() - EXPORT_TIMEOUT_MS).toISOString());
  if (error) console.error(`Could not close exports: ${error.message}`);
}

/**
 * Mark a request as being carried out, unless it was cancelled meanwhile
 * @param supabase - Service-role client
 * @param requestId - Request that is due
 * @returns False when the request may no longer be carried out
 * @throws Error when the request cannot be updated
 */
async function claimRequest(
  supabase: SupabaseClient,
  requestId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("erasure_requests")
    .update({ status: "processing" })
    .eq("id", requestId)
    .in("status", ["pending", "processing"])
    .select("id");
  if (error) throw new Error(`Could not start: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * Delete unopened encrypted receipt inbox files for a person being erased
 * @param supabase - Service-role client
 * @param userId - Person to erase
 * @throws Error when a file may be left behind
 */
async function deleteReceiptInboxFiles(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("receipt_inbox")
    .select("storage_path")
    .eq("user_id", userId);
  if (error) {
    throw new Error(`Could not read receipt inbox: ${error.message}`);
  }
  const paths = (data ?? []).flatMap((row) => row.storage_path ?? []);
  if (paths.length === 0) return;
  const { error: removeError } = await supabase.storage
    .from(RECEIPT_INBOX_BUCKET)
    .remove(paths);
  if (removeError) {
    throw new Error(`Could not delete receipt inbox: ${removeError.message}`);
  }
}

/**
 * Delete unopened encrypted receipt inbox emails whose 90-day timer passed
 * @param supabase - Service-role client
 * @returns How many inbox items were deleted
 * @throws Error when an expired inbox file may be left behind
 */
async function deleteExpiredReceiptInbox(
  supabase: SupabaseClient,
): Promise<number> {
  const { data, error } = await supabase
    .from("receipt_inbox")
    .select("id, storage_path")
    .lt("expires_at", new Date().toISOString());
  if (error) {
    throw new Error(`Could not read expired receipt inbox: ${error.message}`);
  }
  const rows = data ?? [];
  if (rows.length === 0) return 0;

  const paths = rows.flatMap((row) => row.storage_path ?? []);
  if (paths.length > 0) {
    const { error: removeError } = await supabase.storage
      .from(RECEIPT_INBOX_BUCKET)
      .remove(paths);
    if (removeError) {
      throw new Error(
        `Could not delete expired receipt inbox: ${removeError.message}`,
      );
    }
  }
  const { error: deleteError } = await supabase
    .from("receipt_inbox")
    .delete()
    .in(
      "id",
      rows.map((row) => row.id),
    );
  if (deleteError) {
    throw new Error(
      `Could not delete expired receipt inbox rows: ${deleteError.message}`,
    );
  }
  return rows.length;
}

/**
 * Erase one person. Monthly gifts stop first, so that a later failure never
 * leaves a gift charging someone who asked to be forgotten. The account itself
 * is deleted in one transaction, last.
 * @param supabase - Service-role client
 * @param request - Request that is due
 * @throws Error when a step fails
 */
async function eraseAccount(
  supabase: SupabaseClient,
  request: DueRequest,
): Promise<void> {
  const { error: givingError } = await supabase.rpc("erase_card_giving", {
    p_user_id: request.user_id,
  });
  if (givingError) {
    throw new Error(`Could not erase card giving: ${givingError.message}`);
  }

  await deleteExportFiles(supabase, request.user_id);
  await deleteReceiptInboxFiles(supabase, request.user_id);

  const { error } = await supabase.rpc("erase_account", {
    p_request_id: request.id,
  });
  if (error) throw new Error(`Could not delete account: ${error.message}`);
}

/**
 * Put a request back so that the next run tries again
 * @param supabase - Service-role client
 * @param requestId - Request that failed
 * @param message - Why it failed
 */
async function requeue(
  supabase: SupabaseClient,
  requestId: string,
  message: string,
): Promise<void> {
  const { error } = await supabase
    .from("erasure_requests")
    .update({ status: "pending", error_message: message })
    .eq("id", requestId)
    .eq("status", "processing");
  if (error) {
    console.error(`Could not requeue ${requestId}: ${error.message}`);
  }
}

/**
 * Delete privacy records that are no longer needed
 * @param supabase - Service-role client
 * @returns How many of each kind were cleaned up
 * @throws Error when an expired export file may be left behind
 */
async function deleteExpiredRecords(
  supabase: SupabaseClient,
): Promise<ErasureRun["cleanup"]> {
  const challenges = await supabase
    .from("passkey_challenges")
    .delete()
    .lt("expires_at", new Date(Date.now() - HOUR_MS).toISOString())
    .select("id");
  if (challenges.error) {
    console.error(`Challenge cleanup failed: ${challenges.error.message}`);
  }

  await closeCutOffExports(supabase);
  const expiredExports = await deleteExpiredExports(supabase);
  const exports = await supabase
    .from("export_requests")
    .delete()
    .in("status", ["expired", "failed"])
    .lt("requested_at", new Date(Date.now() - 30 * DAY_MS).toISOString())
    .select("id");
  if (exports.error) {
    console.error(`Export cleanup failed: ${exports.error.message}`);
  }

  const expiredReceiptInbox = await deleteExpiredReceiptInbox(supabase);

  return {
    expiredPasskeyChallenges: challenges.data?.length ?? 0,
    expiredExports,
    staleExportRequests: exports.data?.length ?? 0,
    expiredReceiptInbox,
  };
}

/**
 * Do the nightly work
 * @param supabase - Service-role client
 * @returns What was done. Failures carry request ids, never personal data.
 * @throws Error when the requests cannot be read
 */
export async function runErasure(
  supabase: SupabaseClient,
): Promise<ErasureRun> {
  const due = await findDueRequests(supabase);
  const failures: ErasureFailure[] = [];
  let succeeded = 0;

  for (const request of due) {
    try {
      if (!(await claimRequest(supabase, request.id))) continue;
      await eraseAccount(supabase, request);
      succeeded += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Erasure ${request.id} failed: ${message}`);
      failures.push({ requestId: request.id, error: message });
      await requeue(supabase, request.id, message);
    }
  }

  return {
    processed: succeeded + failures.length,
    succeeded,
    failed: failures.length,
    failures,
    cleanup: await deleteExpiredRecords(supabase),
  };
}
