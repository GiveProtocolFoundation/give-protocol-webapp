import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export type DonationType = "one-time" | "subscription";
export type GivingType = "direct" | "cef" | "cif";

export interface DonationContext {
  charityId?: string;
  causeId?: string;
  fundId?: string;
  amountUsd: number;
  donationType: DonationType;
  givingType?: GivingType;
}

export interface ResolvedNames {
  charityName: string | null;
  causeName: string | null;
  fundName: string | null;
}

// Looks up human-readable names from database
// Never throws — returns nulls if lookups fail
// so payment is never blocked by a name lookup failure
export async function resolveNames(
  supabase: SupabaseClient,
  context: DonationContext
): Promise<ResolvedNames> {
  let charityName: string | null = null;
  let causeName: string | null = null;
  let fundName: string | null = null;

  try {
    if (context.charityId) {
      // Card gifts carry the public page id; older callers send the account id.
      const { data: page } = await supabase
        .from("charity_profiles")
        .select("name")
        .eq("id", context.charityId)
        .maybeSingle();
      charityName = page?.name ?? null;
      if (!charityName) {
        const { data } = await supabase
          .from("charity_details")
          .select("name")
          .eq("profile_id", context.charityId)
          .maybeSingle();
        charityName = data?.name ?? null;
      }
    }
  } catch (_) { /* non-blocking */ }

  try {
    if (context.causeId) {
      const { data } = await supabase
        .from("causes")
        .select("name")
        .eq("id", context.causeId)
        .single();
      causeName = data?.name ?? null;
    }
  } catch (_) { /* non-blocking */ }

  try {
    if (context.fundId) {
      const { data } = await supabase
        .from("portfolio_funds")
        .select("name")
        .eq("id", context.fundId)
        .maybeSingle();
      fundName = data?.name ?? null;
    }
  } catch (_) { /* non-blocking */ }

  return { charityName, causeName, fundName };
}
