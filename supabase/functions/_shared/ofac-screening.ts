/**
 * Shared OFAC screening helper for Deno Edge Functions.
 *
 * Loads the cached SDN list from `ofac_sdn_entries`, runs the pure engine
 * (`_shared/ofac.ts`), and returns a normalized outcome. Both `ofac-screen`
 * and the wallet-designation / onboarding flows call this so screening stays
 * a single, consistent service (GIV-1048).
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  screen,
  type ScreeningResult,
  type SdnEntry,
} from "./ofac.ts";

/** The collection of fields screened for one organization record. */
export interface ScreeningSubject {
  orgName: string;
  officers: string[];
  wallets: string[];
}

/** Normalized screening outcome returned to every caller. */
export interface ScreeningOutcome {
  status: "passed" | "flagged" | "unavailable";
  flagged: boolean;
  result: ScreeningResult | null;
  snapshotAt: string | null;
}

interface SdnRow {
  entity_number: string;
  name: string;
  entry_type: string | null;
  programs: string[] | null;
  remark: string | null;
  alt_names: string[] | null;
  digital_currency_addresses: Array<{
    currency: string;
    address: string;
    key: string;
  }> | null;
  snapshot_at: string | null;
}

const PAGE_SIZE = 1000;

function rowToEntry(row: SdnRow): SdnEntry {
  return {
    entityNumber: row.entity_number,
    name: row.name,
    entryType: row.entry_type ?? "",
    programs: row.programs ?? [],
    remark: row.remark ?? "",
    altNames: row.alt_names ?? [],
    digitalCurrencyAddresses: (row.digital_currency_addresses ?? []).map(
      (dca) => ({
        currency: dca.currency,
        address: dca.address,
        key: dca.key,
      }),
    ),
  };
}

/**
 * Load all cached SDN entries, paginating through PostgREST's 1000-row cap.
 */
async function loadSdnEntries(
  client: SupabaseClient,
): Promise<SdnEntry[]> {
  const entries: SdnEntry[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await client
      .from("ofac_sdn_entries")
      .select(
        "entity_number, name, entry_type, programs, remark, alt_names, digital_currency_addresses, snapshot_at",
      )
      .order("entity_number", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    entries.push(...(data as SdnRow[]).map(rowToEntry));
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return entries;
}

/**
 * Screen an organization record (name, officers, wallets) against the cached
 * SDN list.
 *
 * @param client - Service-role Supabase client.
 * @param subject - The fields to screen.
 * @returns passed / flagged / unavailable outcome.
 */
export async function screenSubjectAgainstDb(
  client: SupabaseClient,
  subject: ScreeningSubject,
): Promise<ScreeningOutcome> {
  let entries: SdnEntry[];
  try {
    entries = await loadSdnEntries(client);
  } catch (error) {
    console.error("Failed to load OFAC SDN entries:", error);
    return { status: "unavailable", flagged: false, result: null, snapshotAt: null };
  }

  if (entries.length === 0) {
    return { status: "unavailable", flagged: false, result: null, snapshotAt: null };
  }

  const result = screen(
    subject.orgName,
    subject.officers,
    subject.wallets,
    entries,
  );

  const snapshotAt = await latestSnapshotAt(client);

  return {
    status: result.flagged ? "flagged" : "passed",
    flagged: result.flagged,
    result,
    snapshotAt,
  };
}

async function latestSnapshotAt(client: SupabaseClient): Promise<string | null> {
  const { data } = await client
    .from("ofac_sdn_entries")
    .select("snapshot_at")
    .not("snapshot_at", "is", null)
    .order("snapshot_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? (data as { snapshot_at: string }).snapshot_at : null;
}