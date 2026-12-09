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

/** Flow identifier stored on `charity_sanctions_screens.flow`. */
export type ScreenFlow =
  | "charity_onboarding"
  | "wallet_attribution"
  | "admin_review";

/** Parameters for screening a subject and recording the immutable audit row. */
export interface ScreenAndRecordParams {
  charityProfileId: string;
  flow: ScreenFlow;
  orgName: string;
  officers?: string[];
  wallets?: string[];
}

/** Result of screening and persisting an audit row in `charity_sanctions_screens`. */
export interface ScreenAndRecordResult {
  outcome: ScreeningOutcome;
  recorded: boolean;
  recordError: string | null;
}

/**
 * Collect non-empty trimmed officer names, dropping nulls and case-insensitive duplicates.
 *
 * @param names - Candidate officer/contact names.
 * @returns Deduplicated non-empty names in original order.
 */
export function collectOfficerNames(
  ...names: Array<string | null | undefined>
): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];
  for (const raw of names) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    collected.push(trimmed);
  }
  return collected;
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

/**
 * Screen a charity subject against the cached SDN list and persist an
 * immutable audit row in `charity_sanctions_screens`.
 *
 * @param client - Service-role Supabase client.
 * @param params - Charity profile, flow, and subject fields to screen.
 * @returns The screening outcome plus whether the audit row insert succeeded.
 */
export async function screenAndRecordSanctions(
  client: SupabaseClient,
  params: ScreenAndRecordParams,
): Promise<ScreenAndRecordResult> {
  const officers = collectOfficerNames(...(params.officers ?? []));
  const wallets = (params.wallets ?? [])
    .map((w) => w.trim())
    .filter((w) => w.length > 0);

  const outcome = await screenSubjectAgainstDb(client, {
    orgName: params.orgName,
    officers,
    wallets,
  });

  const { error: insertError } = await client
    .from("charity_sanctions_screens")
    .insert({
      charity_profile_id: params.charityProfileId,
      flow: params.flow,
      org_name: params.orgName,
      officer_names: officers,
      wallet_addresses: wallets,
      status: outcome.status,
      result: outcome.result ?? {},
      snapshot_at: outcome.snapshotAt,
    });

  if (insertError) {
    console.error("Failed to record OFAC screen:", insertError);
    return {
      outcome,
      recorded: false,
      recordError: insertError.message,
    };
  }

  return {
    outcome,
    recorded: true,
    recordError: null,
  };
}