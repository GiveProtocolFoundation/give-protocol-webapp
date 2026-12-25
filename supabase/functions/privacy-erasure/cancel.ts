/**
 * Cancels an account deletion that has not started.
 * @module privacy-erasure/cancel
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface Refusal {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Explain why a request could not be cancelled
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @param requestId - Their deletion request
 * @returns Status and body of the response
 */
async function explainRefusal(
  supabase: SupabaseClient,
  userId: string,
  requestId: string,
): Promise<Refusal> {
  const { data: request } = await supabase
    .from("erasure_requests")
    .select("status")
    .eq("id", requestId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!request) {
    return { status: 404, body: { error: "Erasure request not found" } };
  }
  if (request.status === "pending") {
    return {
      status: 409,
      body: {
        error:
          "The cooling-off period has passed. This erasure request can no longer be cancelled.",
      },
    };
  }
  return {
    status: 409,
    body: {
      error: `Cannot cancel an erasure request with status '${request.status}'.`,
      status: request.status,
    },
  };
}

/**
 * Cancel a request in one step, so that a deletion that starts at the same
 * moment is never reported as cancelled.
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @param requestId - Their deletion request
 * @returns Null when cancelled, otherwise the response that says why not
 */
export async function cancelRequest(
  supabase: SupabaseClient,
  userId: string,
  requestId: string,
): Promise<Refusal | null> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("erasure_requests")
    .update({ status: "cancelled", cancelled_at: now })
    .eq("id", requestId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .gt("scheduled_deletion_date", now)
    .select("id");
  if (error) {
    return {
      status: 500,
      body: { error: "Failed to cancel erasure request" },
    };
  }
  if ((data ?? []).length > 0) return null;
  return explainRefusal(supabase, userId, requestId);
}
