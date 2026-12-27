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

/** Rows the API returns at most for one request */
const PAGE_SIZE = 1000;

/** Entity numbers per delete request, so that the URL stays short */
const DELETE_BATCH_SIZE = 100;

export interface PruneResult {
  pruned: number;
  error?: string;
}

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
 * Lists the entries the current run did not save last
 * @param client - Service-role Supabase client
 * @param isStale - Filter for entries with an older time
 * @returns Their entity numbers
 * @throws The database error when a page can't be read
 */
async function listStaleNumbers(
  client: SupabaseClient,
  isStale: string,
): Promise<string[]> {
  const numbers: string[] = [];
  for (;;) {
    const { data, error } = await client
      .from("ofac_sdn_entries")
      .select("entity_number")
      .or(isStale)
      .order("entity_number", { ascending: true })
      .range(numbers.length, numbers.length + PAGE_SIZE - 1);
    if (error) throw error;
    const page = data as { entity_number: string }[];
    numbers.push(...page.map((row) => row.entity_number));
    if (page.length < PAGE_SIZE) return numbers;
  }
}

/**
 * Deletes the entries that are not in the current download. Every entry in it
 * has just been saved with this run's time, so only entries with an older
 * time can have left the list. The time alone is not enough: another run at
 * the same moment can put its own, older time on an entry that is still
 * listed, so the download decides.
 * @param client - Service-role Supabase client
 * @param snapshotAt - ISO time this run saved its entries with
 * @param currentNumbers - Entity numbers in the current download
 * @returns How many entries were removed, and why if some could not be
 */
export async function pruneStaleEntries(
  client: SupabaseClient,
  snapshotAt: string,
  currentNumbers: string[],
): Promise<PruneResult> {
  const isStale = `snapshot_at.is.null,snapshot_at.lt."${snapshotAt}"`;
  let pruned = 0;
  try {
    const listed = new Set(currentNumbers);
    const removed = (await listStaleNumbers(client, isStale)).filter(
      (entityNumber) => !listed.has(entityNumber),
    );
    if (!isSafeToPrune(removed.length, listed.size)) {
      return {
        pruned,
        error: `${removed.length} of ${listed.size} entries would be removed; kept them in case the download was incomplete`,
      };
    }

    for (let start = 0; start < removed.length; start += DELETE_BATCH_SIZE) {
      const { count, error } = await client
        .from("ofac_sdn_entries")
        .delete({ count: "exact" })
        .in("entity_number", removed.slice(start, start + DELETE_BATCH_SIZE))
        .or(isStale);
      if (error) throw error;
      pruned += count ?? 0;
    }
    return { pruned };
  } catch (error) {
    return {
      pruned,
      error: (error as { message?: string } | null)?.message || String(error),
    };
  }
}
