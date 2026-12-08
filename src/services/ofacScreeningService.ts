/**
 * Client-side service for the shared OFAC / sanctions screening service.
 *
 * Wraps the `ofac-screen` edge function. Onboarding and wallet-attribution
 * server flows call the shared `_shared/ofac-screening.ts` helper directly;
 * this is the client path for owner-initiated and admin re-screens.
 */

import { supabase } from "@/lib/supabase";
import { Logger } from "@/utils/logger";

export type ScreeningStatus = "passed" | "flagged" | "unavailable";

export interface NameMatch {
  queried: string;
  matched: boolean;
  matchedName: string | null;
  matchedEntityNumber: string | null;
  matchedPrograms: string[];
}

export interface AddressMatch {
  queried: string;
  matched: boolean;
  matchedCurrency: string | null;
  matchedName: string | null;
  matchedEntityNumber: string | null;
}

export interface ScreeningResult {
  orgName: NameMatch;
  officers: NameMatch[];
  wallets: AddressMatch[];
  flagged: boolean;
}

export interface ScreenCharityInput {
  charityProfileId: string;
  orgName: string;
  officers?: string[];
  walletAddresses?: string[];
  flow?: "charity_onboarding" | "wallet_attribution" | "admin_review";
}

export interface ScreenCharityResult {
  status: ScreeningStatus;
  flagged: boolean;
  result: ScreeningResult | null;
  snapshotAt: string | null;
}

/** Discriminated outcome — the success/error split callers care about. */
type ServiceOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

/** A stored screening audit row (get_charity_sanctions_screen RPC). */
export interface CharitySanctionsScreen {
  id: string;
  charityProfileId: string;
  flow: ScreenCharityInput["flow"] | string;
  orgName: string | null;
  officerNames: string[];
  walletAddresses: string[];
  status: ScreeningStatus;
  result: ScreeningResult | null;
  snapshotAt: string | null;
  createdAt: string;
}

/** Raw snake_case row returned by get_charity_sanctions_screen. */
interface CharitySanctionsScreenRow {
  id: string;
  charity_profile_id: string;
  flow: string;
  org_name: string | null;
  officer_names: string[];
  wallet_addresses: string[];
  status: ScreeningStatus;
  result: ScreeningResult | null;
  snapshot_at: string | null;
  created_at: string;
}

/**
 * Fetches the most recent OFAC sanctions screen for a charity profile.
 * Read-only; the RPC permits admins or the charity's claiming user.
 * @param charityProfileId - charity_profiles.id to look up.
 * @returns The latest screen row, or null when the charity has none.
 */
export async function getCharitySanctionsScreen(
  charityProfileId: string,
): Promise<CharitySanctionsScreen | null> {
  const { data, error } = await supabase.rpc("get_charity_sanctions_screen", {
    p_charity_profile_id: charityProfileId,
  });

  if (error) {
    Logger.error("Error fetching charity sanctions screen", {
      error,
      charityProfileId,
    });
    throw new Error(
      `get_charity_sanctions_screen RPC failed: ${error.message} (code: ${error.code})`,
    );
  }

  const rows = (data || []) as CharitySanctionsScreenRow[];
  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    id: row.id,
    charityProfileId: row.charity_profile_id,
    flow: row.flow,
    orgName: row.org_name,
    officerNames: row.officer_names ?? [],
    walletAddresses: row.wallet_addresses ?? [],
    status: row.status,
    result: row.result,
    snapshotAt: row.snapshot_at,
    createdAt: row.created_at,
  };
}

/**
 * Screen a charity's organization name, officers, and payout wallets against
 * the OFAC SDN list.
 *
 * @param input - Screening request (profile id + fields to screen).
 * @returns passed / flagged / unavailable screening outcome.
 */
export async function screenCharity(
  input: ScreenCharityInput,
): Promise<ServiceOutcome<ScreenCharityResult>> {
  try {
    const { data, error } = await supabase.functions.invoke("ofac-screen", {
      body: {
        charity_profile_id: input.charityProfileId,
        org_name: input.orgName,
        flow: input.flow ?? "charity_onboarding",
        officers: input.officers ?? [],
        wallet_addresses: input.walletAddresses ?? [],
      },
    });
    if (error) {
      Logger.error("ofac-screen failed", { error });
      return { ok: false, error: error.message ?? "Screening failed" };
    }
    const resp = data as {
      success?: boolean;
      error?: string;
      status?: ScreeningStatus;
      flagged?: boolean;
      result?: ScreeningResult | null;
      snapshotAt?: string | null;
    };
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Screening failed" };
    }
    return {
      ok: true,
      data: {
        status: resp.status ?? "passed",
        flagged: resp.flagged ?? false,
        result: resp.result ?? null,
        snapshotAt: resp.snapshotAt ?? null,
      },
    };
  } catch (err) {
    Logger.error("screenCharity threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Screening failed",
    };
  }
}
