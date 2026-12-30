/**
 * Supabase Edge Function: wallet-designation-promote-cooldown
 *
 * Cron-driven (hourly, invoke_payout_hold_jobs). Three jobs per run:
 *
 *  1. Promotion: any profile in 'pending_change_cooldown' or
 *     'pending_initial_cooldown' whose
 *     pending_wallet_effective_at <= now is promoted to 'active' with
 *     wallet_address := pending_wallet_address. Sends a "change completed"
 *     email and writes a 'change_promoted' audit row.
 *
 *  2. Reminders: profiles still on hold receive a reminder email 48 hours and
 *     24 hours before pending_wallet_effective_at, once each. Tracked via pending_wallet_reminder_24h_at /
 *     pending_wallet_reminder_48h_at columns to prevent duplicate sends.
 *
 *  3. Contacts: changes to a charity's authorized representative or second
 *     contact whose 72-hour hold has ended are applied.
 *
 * Auth: requires x-cron-secret header matching CRON_SHARED_SECRET. No user
 * auth path — purely service-driven.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import {
  sendChangeCompletedEmail,
  sendCooldownReminderEmail,
} from "../_shared/wallet-designation-cooldown-emails.ts";
import {
  collectOfficerNames,
  screenAndRecordSanctions,
} from "../_shared/ofac-screening.ts";
import { applyDueContactChanges } from "../_shared/charity-contact-change.ts";

// The two reminders, by how long before the hold ends they go out. Each is
// recorded in the column named for the hours it announces as remaining.
const FIRST_REMINDER_BEFORE_MS = 48 * 60 * 60 * 1000;
const LAST_REMINDER_BEFORE_MS = 24 * 60 * 60 * 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface CooldownProfileRow {
  id: string;
  name: string;
  wallet_designation_status: string;
  wallet_address: string | null;
  authorized_signer_name: string | null;
  authorized_signer_email: string | null;
  second_contact_name: string | null;
  second_contact_email: string | null;
  pending_wallet_address: string | null;
  pending_wallet_kind: string | null;
  pending_wallet_designation_signature: string | null;
  pending_wallet_designation_message: string | null;
  pending_wallet_designation_chain_id: number | null;
  pending_wallet_started_at: string | null;
  pending_wallet_effective_at: string | null;
  pending_wallet_reminder_24h_at: string | null;
  pending_wallet_reminder_48h_at: string | null;
}

/**
 * Whether the wallet on hold is the charity's first.
 * @param profile - Profile in a wallet hold
 * @returns True for a first wallet, false for a change
 */
function isFirstWallet(profile: CooldownProfileRow): boolean {
  return profile.wallet_designation_status === "pending_initial_cooldown";
}

interface RunResult {
  profileId: string;
  outcome: "promoted" | "reminded_24h" | "reminded_48h" | "skipped";
  reason?: string;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface CommonEnv {
  supabaseUrl: string;
  supabaseServiceKey: string;
  resendApiKey: string;
  resendFromEmail?: string;
  publicAppUrl: string;
}

/** Promote a profile whose cooldown has fully elapsed. */
async function promoteOne(
  serviceClient: SupabaseClient,
  profile: CooldownProfileRow,
  env: CommonEnv,
): Promise<RunResult> {
  if (!profile.pending_wallet_address) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "pending_address_missing",
    };
  }

  // Re-screen the pending wallet before promotion (MVP-CHR-07 / Policy §7).
  // Fail-closed: if the wallet was added to OFAC during the hold or
  // screening is unavailable, skip promotion so the existing verified wallet
  // stays active and the admin alert queue is notified.
  const sanctionsCheck = await screenAndRecordSanctions(serviceClient, {
    charityProfileId: profile.id,
    flow: "wallet_attribution",
    orgName: profile.name,
    officers: collectOfficerNames(
      profile.authorized_signer_name,
      profile.second_contact_name,
    ),
    wallets: [profile.pending_wallet_address],
  });
  if (
    sanctionsCheck.outcome.status === "flagged" ||
    sanctionsCheck.outcome.flagged
  ) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "sanctions_flagged",
    };
  }
  if (
    sanctionsCheck.outcome.status === "unavailable" ||
    !sanctionsCheck.recorded
  ) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "sanctions_unavailable",
    };
  }

  const nowIso = new Date().toISOString();
  // Conditional on the exact pending change we screened: a concurrent cancel,
  // a second promotion, or a replacement change (even to the same address)
  // changes this snapshot, so the update must match exactly one row before we
  // emit audit rows or email.
  const pendingChangeQuery = serviceClient
    .from("charity_profiles")
    .update({
      wallet_address: profile.pending_wallet_address,
      // Carry the new wallet's kind and attestation over, so a change from an
      // EOA to a Safe (or back) is recorded as the wallet now in use.
      wallet_kind: profile.pending_wallet_kind,
      wallet_designation_signature:
        profile.pending_wallet_designation_signature,
      wallet_designation_message: profile.pending_wallet_designation_message,
      wallet_designation_chain_id: profile.pending_wallet_designation_chain_id,
      wallet_designation_status: "active",
      wallet_designated_at: nowIso,
      pending_wallet_address: null,
      pending_wallet_kind: null,
      pending_wallet_started_at: null,
      pending_wallet_effective_at: null,
      pending_wallet_designation_signature: null,
      pending_wallet_designation_message: null,
      pending_wallet_designation_chain_id: null,
      pending_wallet_reminder_24h_at: null,
      pending_wallet_reminder_48h_at: null,
    })
    .eq("id", profile.id)
    .eq("wallet_designation_status", profile.wallet_designation_status)
    .eq("pending_wallet_address", profile.pending_wallet_address);
  const exactPendingChangeQuery = profile.pending_wallet_started_at
    ? pendingChangeQuery.eq(
        "pending_wallet_started_at",
        profile.pending_wallet_started_at,
      )
    : pendingChangeQuery.is("pending_wallet_started_at", null);
  const { data: promotedRows, error: updateError } =
    await exactPendingChangeQuery.select("id");
  if (updateError) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: `update_failed: ${updateError.message}`,
    };
  }
  if (!promotedRows || promotedRows.length !== 1) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "state_changed",
    };
  }

  await serviceClient
    .from("wallet_designation_cancel_tokens")
    .delete()
    .eq("charity_profile_id", profile.id);

  await serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: profile.id,
    previous_address: profile.wallet_address,
    new_address: profile.pending_wallet_address,
    action: "change_promoted",
  });

  if (profile.authorized_signer_email) {
    try {
      await sendChangeCompletedEmail({
        supabaseUrl: env.supabaseUrl,
        supabaseServiceKey: env.supabaseServiceKey,
        resendApiKey: env.resendApiKey,
        resendFromEmail: env.resendFromEmail,
        publicAppUrl: env.publicAppUrl,
        charityProfileId: profile.id,
        charityName: profile.name,
        toEmail: profile.authorized_signer_email,
        secondContactEmail: profile.second_contact_email,
        newWalletAddress: profile.pending_wallet_address,
        isFirstWallet: isFirstWallet(profile),
      });
    } catch (err) {
      console.error("Change-completed email failed:", err);
    }
  }
  return { profileId: profile.id, outcome: "promoted" };
}

/**
 * Send a reminder email if the cooldown has crossed the given milestone and
 * no reminder has been sent yet at that milestone. Returns the run outcome.
 */
async function maybeSendReminder(
  serviceClient: SupabaseClient,
  profile: CooldownProfileRow,
  env: CommonEnv,
  milestone: "first" | "last",
): Promise<RunResult | null> {
  if (!profile.pending_wallet_started_at) return null;
  if (!profile.pending_wallet_effective_at) return null;
  if (!profile.pending_wallet_address) return null;
  if (!profile.authorized_signer_email) return null;

  const remainingMs =
    new Date(profile.pending_wallet_effective_at).getTime() - Date.now();
  const thresholdMs =
    milestone === "first" ? FIRST_REMINDER_BEFORE_MS : LAST_REMINDER_BEFORE_MS;
  const alreadySentField =
    milestone === "first"
      ? "pending_wallet_reminder_48h_at"
      : "pending_wallet_reminder_24h_at";
  const alreadySent =
    milestone === "first"
      ? profile.pending_wallet_reminder_48h_at
      : profile.pending_wallet_reminder_24h_at;

  if (remainingMs > thresholdMs || alreadySent) return null;

  const hoursRemaining = thresholdMs / (60 * 60 * 1000);
  // Reconstruct the cancel URL — we don't have the token here, but the user
  // has the original from the cooldown-started email. The reminder reuses
  // the existing cancel token (still valid until effective_at).
  const { data: tokenData } = await serviceClient
    .from("wallet_designation_cancel_tokens")
    .select("token")
    .eq("charity_profile_id", profile.id)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1)
    .maybeSingle();
  const cancelToken = (tokenData as { token: string } | null)?.token;
  if (!cancelToken) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "no_active_cancel_token",
    };
  }
  const cancelUrl = `${env.publicAppUrl.replace(/\/$/, "")}/charity-portal/cancel-wallet-change?token=${cancelToken}`;

  // Claim this reminder before sending. Overlapping cron invocations can both
  // pass the snapshot checks above; only the run whose conditional update
  // matches exactly one row may send the email and record the history row.
  // The update pins the exact pending change (started_at) as well as status
  // and address so a replacement change cannot inherit a stale claim.
  const claimedAt = new Date().toISOString();
  const { data: claimedRows, error: claimError } = await serviceClient
    .from("charity_profiles")
    .update({ [alreadySentField]: claimedAt })
    .eq("id", profile.id)
    .eq("wallet_designation_status", profile.wallet_designation_status)
    .eq("pending_wallet_address", profile.pending_wallet_address)
    .eq("pending_wallet_started_at", profile.pending_wallet_started_at)
    .is(alreadySentField, null)
    .select("id");
  if (claimError) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: `reminder_claim_failed: ${claimError.message}`,
    };
  }
  if (!claimedRows || claimedRows.length !== 1) {
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: "reminder_already_sent",
    };
  }

  try {
    await sendCooldownReminderEmail({
      supabaseUrl: env.supabaseUrl,
      supabaseServiceKey: env.supabaseServiceKey,
      resendApiKey: env.resendApiKey,
      resendFromEmail: env.resendFromEmail,
      publicAppUrl: env.publicAppUrl,
      charityProfileId: profile.id,
      charityName: profile.name,
      toEmail: profile.authorized_signer_email,
      secondContactEmail: profile.second_contact_email,
      cancelUrl,
      hoursRemaining,
      currentWalletAddress: profile.wallet_address ?? "(unknown)",
      newWalletAddress: profile.pending_wallet_address,
      isFirstWallet: isFirstWallet(profile),
    });
  } catch (err) {
    console.error(`Reminder ${hoursRemaining}h email failed:`, err);
    // Release the claim so a later run can retry, but only if the marker is
    // still the one we wrote on the same pending change.
    await serviceClient
      .from("charity_profiles")
      .update({ [alreadySentField]: null })
      .eq("id", profile.id)
      .eq("wallet_designation_status", profile.wallet_designation_status)
      .eq("pending_wallet_address", profile.pending_wallet_address)
      .eq("pending_wallet_started_at", profile.pending_wallet_started_at)
      .eq(alreadySentField, claimedAt);
    return {
      profileId: profile.id,
      outcome: "skipped",
      reason: `email_failed: ${hoursRemaining}h`,
    };
  }

  await serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: profile.id,
    action: "change_reminder_sent",
  });

  return {
    profileId: profile.id,
    outcome: milestone === "first" ? "reminded_48h" : "reminded_24h",
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const resendFromEmail = Deno.env.get("RESEND_FROM_EMAIL") ?? undefined;
  const cronSecret = Deno.env.get("CRON_SHARED_SECRET");
  const publicAppUrl =
    Deno.env.get("PUBLIC_APP_URL") ?? "https://giveprotocol.io";

  if (!supabaseUrl || !supabaseServiceKey || !resendApiKey || !cronSecret) {
    return jsonResponse(
      { success: false, error: "Server configuration error" },
      503,
    );
  }

  const xCron = req.headers.get("x-cron-secret");
  if (xCron !== cronSecret) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const env: CommonEnv = {
    supabaseUrl,
    supabaseServiceKey,
    resendApiKey,
    resendFromEmail,
    publicAppUrl,
  };

  // Load every profile currently in cooldown. Small table — designations are
  // rare events; no pagination needed for v1.
  const { data: profilesData, error: loadError } = await serviceClient
    .from("charity_profiles")
    .select(
      "id, name, wallet_designation_status, wallet_address, authorized_signer_name, authorized_signer_email, second_contact_name, second_contact_email, pending_wallet_address, pending_wallet_kind, pending_wallet_designation_signature, pending_wallet_designation_message, pending_wallet_designation_chain_id, pending_wallet_started_at, pending_wallet_effective_at, pending_wallet_reminder_24h_at, pending_wallet_reminder_48h_at",
    )
    .in("wallet_designation_status", [
      "pending_change_cooldown",
      "pending_initial_cooldown",
    ]);
  if (loadError) {
    return jsonResponse(
      { success: false, error: "Could not load profiles" },
      500,
    );
  }
  const profiles = (profilesData ?? []) as CooldownProfileRow[];

  const results: RunResult[] = [];
  const nowMs = Date.now();

  for (const profile of profiles) {
    if (
      profile.pending_wallet_effective_at &&
      new Date(profile.pending_wallet_effective_at).getTime() <= nowMs
    ) {
      results.push(await promoteOne(serviceClient, profile, env));
      continue;
    }

    const first = await maybeSendReminder(serviceClient, profile, env, "first");
    if (first) results.push(first);

    const last = await maybeSendReminder(serviceClient, profile, env, "last");
    if (last) results.push(last);
  }

  const contactChanges = await applyDueContactChanges(serviceClient, env);

  return jsonResponse({ success: true, results, contactChanges }, 200);
});
