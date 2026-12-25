/**
 * Deleting saved payment methods at PayPal.
 * @module _shared/vault-cleanup
 */

import type { FunctionContext } from "./function-context.ts";
import type { PayPalClient } from "./paypal-client.ts";

/**
 * Delete the saved payment methods of cancelled monthly gifts. One that PayPal
 * does not delete stays queued and is tried again later.
 * @param context - Database and settings
 * @param getPayPal - Returns the PayPal client, only called when needed
 * @returns How many were deleted, and how many have to wait
 */
export async function deleteQueuedTokens(
  context: FunctionContext,
  getPayPal: () => PayPalClient,
): Promise<{ deleted: number; waiting: number }> {
  const { supabase } = context;
  const { data, error } = await supabase.rpc("claim_vault_deletions", {
    p_limit: 20,
  });
  if (error) throw error;

  const counts = { deleted: 0, waiting: 0 };
  for (const tokenId of (data ?? []) as string[]) {
    try {
      await getPayPal().deletePaymentToken(tokenId);
      const { error: deleteError } = await supabase
        .from("paypal_vault_deletions")
        .delete()
        .eq("vault_id", tokenId);
      if (deleteError) throw deleteError;
      counts.deleted += 1;
    } catch (cause) {
      console.error("Saved payment method not deleted yet:", cause);
      counts.waiting += 1;
    }
  }
  return counts;
}
