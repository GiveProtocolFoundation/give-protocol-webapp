/**
 * Shared OFAC screening helper for Deno Edge Functions.
 *
 * Looks up possible matches in `ofac_sdn_entries`, runs the pure engine
 * (`_shared/ofac.ts`) on them, and returns a normalized outcome. Both `ofac-screen`
 * and the wallet-designation / onboarding flows call this so screening stays
 * a single, consistent service (GIV-1048).
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  lookupTokens,
  normalizeAddressKey,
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
  "charity_onboarding" | "wallet_attribution" | "admin_review";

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
}

/** What `find_ofac_candidates` returns. */
interface CandidateLookup {
  list_size: number;
  snapshot_at: string | null;
  entries: SdnRow[];
}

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
 * Ask the database for the entries that could match the subject. It returns
 * more than the real matches; `screen` decides which ones count.
 *
 * @param client - Service-role Supabase client.
 * @param subject - The fields to screen.
 * @returns Possible matches, with the size and date of the whole list.
 * @throws The database error when the lookup fails.
 */
async function findCandidates(
  client: SupabaseClient,
  subject: ScreeningSubject,
): Promise<CandidateLookup> {
  const { data, error } = await client.rpc("find_ofac_candidates", {
    p_names: [subject.orgName, ...subject.officers]
      .map(lookupTokens)
      .filter((tokens) => tokens.length > 0),
    p_address_keys: subject.wallets.map((wallet) =>
      normalizeAddressKey(wallet),
    ),
  });
  if (error) throw error;
  return data as CandidateLookup;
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
  let lookup: CandidateLookup;
  try {
    lookup = await findCandidates(client, subject);
  } catch (error) {
    console.error("Failed to look up OFAC SDN entries:", error);
    return {
      status: "unavailable",
      flagged: false,
      result: null,
      snapshotAt: null,
    };
  }

  // No candidates is a pass, but only against a list that has entries.
  if (!(lookup?.list_size > 0)) {
    return {
      status: "unavailable",
      flagged: false,
      result: null,
      snapshotAt: null,
    };
  }

  const result = screen(
    subject.orgName,
    subject.officers,
    subject.wallets,
    lookup.entries.map(rowToEntry),
  );

  return {
    status: result.flagged ? "flagged" : "passed",
    flagged: result.flagged,
    result,
    snapshotAt: lookup.snapshot_at,
  };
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
