/**
 * Removes sanctions entries that are no longer on the official list.
 * @module ofac-refresh/prune
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Largest share of the downloaded list that one run may remove. A download
 * that was cut short looks like many removals at once, and removing those
 * would let sanctioned names pass the screening.
 */
export const MAX_PRUNE_SHARE = 0.05;

export type PruneResult =
  | { pruned: number; error?: undefined }
  | { pruned: 0; error: string };

/**
 * Whether the number of outdated entries is small enough to remove them
 * @param staleCount - Entries the current download did not contain
 * @param currentCount - Entries in the current download
 * @returns True when removing them is safe
 */
export function isSafeToPrune(
  staleCount: number,
  currentCount: number,
): boolean {
  return staleCount <= currentCount * MAX_PRUNE_SHARE;
}

/**
 * Deletes the entries the current run did not write. Every entry in the
 * download has just been saved with this run's time, so an older time means
 * the entry has left the list.
 * @param client - Service-role Supabase client
 * @param snapshotAt - ISO time this run saved its entries with
 * @param currentCount - Entries in the current download
 * @returns How many entries were removed, or why none were
 */
export async function pruneStaleEntries(
  client: SupabaseClient,
  snapshotAt: string,
  currentCount: number,
): Promise<PruneResult> {
  const isStale = `snapshot_at.is.null,snapshot_at.lt."${snapshotAt}"`;

  const { count: staleCount, error: countError } = await client
    .from("ofac_sdn_entries")
    .select("entity_number", { count: "exact", head: true })
    .or(isStale);
  if (countError || staleCount === null) {
    return { pruned: 0, error: countError?.message || "Count failed" };
  }
  if (staleCount === 0) return { pruned: 0 };
  if (!isSafeToPrune(staleCount, currentCount)) {
    return {
      pruned: 0,
      error: `${staleCount} of ${currentCount} entries would be removed; kept them in case the download was incomplete`,
    };
  }

  const { count: pruned, error: deleteError } = await client
    .from("ofac_sdn_entries")
    .delete({ count: "exact" })
    .or(isStale);
  if (deleteError) return { pruned: 0, error: deleteError.message };
  return { pruned: pruned ?? staleCount };
}
