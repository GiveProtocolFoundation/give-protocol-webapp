/**
 * Deletes the accounts whose 30-day wait is over, and expired privacy records.
 * @module gdpr-erasure-cron/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const EXPORT_BUCKET = "gdpr-exports";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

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
  cleanup: { expiredPasskeyChallenges: number; staleExportRequests: number };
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

  const paths = (data ?? []).map((row) => row.storage_path).filter(Boolean);
  if (paths.length === 0) return;
  const { error: removeError } = await supabase.storage
    .from(EXPORT_BUCKET)
    .remove(paths);
  if (removeError) {
    throw new Error(`Could not delete exports: ${removeError.message}`);
  }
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
  const { error: startError } = await supabase
    .from("erasure_requests")
    .update({ status: "processing" })
    .eq("id", request.id);
  if (startError) throw new Error(`Could not start: ${startError.message}`);

  const { error: givingError } = await supabase.rpc("erase_card_giving", {
    p_user_id: request.user_id,
  });
  if (givingError) {
    throw new Error(`Could not erase card giving: ${givingError.message}`);
  }

  await deleteExportFiles(supabase, request.user_id);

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
    .eq("id", requestId);
  if (error) {
    console.error(`Could not requeue ${requestId}: ${error.message}`);
  }
}

/**
 * Delete rows older than a cutoff
 * @param supabase - Service-role client
 * @returns How many rows of each kind were deleted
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

  const exports = await supabase
    .from("export_requests")
    .delete()
    .in("status", ["expired", "failed"])
    .lt("requested_at", new Date(Date.now() - 30 * DAY_MS).toISOString())
    .select("id");
  if (exports.error) {
    console.error(`Export cleanup failed: ${exports.error.message}`);
  }

  return {
    expiredPasskeyChallenges: challenges.data?.length ?? 0,
    staleExportRequests: exports.data?.length ?? 0,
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

  for (const request of due) {
    try {
      await eraseAccount(supabase, request);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Erasure ${request.id} failed: ${message}`);
      failures.push({ requestId: request.id, error: message });
      await requeue(supabase, request.id, message);
    }
  }

  return {
    processed: due.length,
    succeeded: due.length - failures.length,
    failed: failures.length,
    failures,
    cleanup: await deleteExpiredRecords(supabase),
  };
}
