/**
 * Supabase Edge Function: wallet-designation-confirm
 *
 * Consumes the single-use confirmation token from the email magic link.
 * Confirming starts the hold (72 hours for a first wallet, 10 days for a
 * change); the new wallet waits on pending_wallet_* and is applied by wallet-designation-promote-cooldown when the hold ends.
 *
 *  - purpose = 'initial': the charity's first wallet. The profile moves from
 *    'pending_email_confirmation' to 'pending_initial_cooldown'.
 *  - purpose = 'change': the profile moves from 'active' to
 *    'pending_change_cooldown', and wallet_address stays in use.
 *
 * Both send the "hold started" email with the cancel magic link. A change is
 * also announced by a letter to the Address of Record.
 *
 * Unauthenticated: the token itself is the proof. Public CORS so the
 * link works from any browser / email client.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { textCurrentContacts } from "../_shared/security-texts.ts";
import { mailWalletChangeLetter } from "../_shared/wallet-change-letter.ts";
import { sendCooldownStartedEmail } from "../_shared/wallet-designation-cooldown-emails.ts";
import {
  FIRST_WALLET_HOLD_MS,
  WALLET_CHANGE_HOLD_MS,
} from "../_shared/wallet-hold.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestBody {
  token: string;
}

interface ConfirmationRow {
  token: string;
  charity_profile_id: string;
  candidate_address: string;
  sent_to_email: string;
  expires_at: string;
  used_at: string | null;
  purpose: "initial" | "change";
}

interface ProfileRow {
  id: string;
  name: string;
  wallet_designation_status: string;
  wallet_address: string | null;
  authorized_signer_email: string | null;
  second_contact_email: string | null;
  pending_wallet_address: string | null;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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
  const publicAppUrl =
    Deno.env.get("PUBLIC_APP_URL") ?? "https://giveprotocol.io";

  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonResponse(
      { success: false, error: "Server configuration error" },
      503,
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }
  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as Record<string, unknown>).token !== "string"
  ) {
    return jsonResponse({ success: false, error: "Required: token" }, 400);
  }
  const { token } = body as RequestBody;

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Atomically claim the token: only the first writer to flip used_at wins.
  const { data: tokenData, error: tokenError } = await serviceClient
    .from("wallet_designation_confirmations")
    .update({ used_at: new Date().toISOString() })
    .eq("token", token)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select()
    .maybeSingle();

  if (tokenError || !tokenData) {
    return jsonResponse(
      { success: false, error: "Invalid, expired, or already-used token" },
      400,
    );
  }
  const confirmation = tokenData as ConfirmationRow;

  // Load the full profile (state determines what to do next).
  const { data: profileData, error: profileError } = await serviceClient
    .from("charity_profiles")
    .select(
      "id, name, wallet_designation_status, wallet_address, authorized_signer_email, second_contact_email, pending_wallet_address",
    )
    .eq("id", confirmation.charity_profile_id)
    .maybeSingle();
  if (profileError || !profileData) {
    return jsonResponse(
      { success: false, error: "Charity profile not found" },
      404,
    );
  }
  const profile = profileData as ProfileRow;

  // Default 'initial' for tokens minted before changes existed.
  const isFirstWallet = (confirmation.purpose ?? "initial") === "initial";
  const expectedStatus = isFirstWallet
    ? "pending_email_confirmation"
    : "active";

  if (
    profile.wallet_designation_status !== expectedStatus ||
    !profile.pending_wallet_address ||
    profile.pending_wallet_address !== confirmation.candidate_address
  ) {
    return jsonResponse(
      {
        success: false,
        error: `Profile state inconsistent with wallet confirmation (status='${profile.wallet_designation_status}')`,
      },
      409,
    );
  }
  if (!profile.authorized_signer_email) {
    return jsonResponse(
      { success: false, error: "Missing authorized_signer_email" },
      500,
    );
  }

  const startedAt = new Date();
  const effectiveAt = new Date(
    startedAt.getTime() +
      (isFirstWallet ? FIRST_WALLET_HOLD_MS : WALLET_CHANGE_HOLD_MS),
  );

  // Guard the transition on the exact state we loaded. A
  // newer submission (or a concurrent confirmation) may have replaced the
  // pending address; only one request may start the cooldown.
  const { data: startedRows, error: updateError } = await serviceClient
    .from("charity_profiles")
    .update({
      wallet_designation_status: isFirstWallet
        ? "pending_initial_cooldown"
        : "pending_change_cooldown",
      pending_wallet_started_at: startedAt.toISOString(),
      pending_wallet_effective_at: effectiveAt.toISOString(),
    })
    .eq("id", profile.id)
    .eq("wallet_designation_status", expectedStatus)
    .eq("pending_wallet_address", confirmation.candidate_address)
    .select("id");
  if (updateError) {
    console.error("Failed to enter cooldown:", updateError);
    return jsonResponse(
      { success: false, error: "Could not start cooldown" },
      500,
    );
  }
  if (!startedRows || startedRows.length !== 1) {
    return jsonResponse(
      {
        success: false,
        error:
          "This confirmation link no longer matches the pending wallet. Please submit the wallet again.",
      },
      409,
    );
  }

  try {
    await sendCooldownStartedEmail({
      supabaseUrl,
      supabaseServiceKey,
      resendApiKey: resendApiKey ?? "",
      resendFromEmail,
      publicAppUrl,
      charityProfileId: profile.id,
      charityName: profile.name,
      toEmail: profile.authorized_signer_email,
      secondContactEmail: profile.second_contact_email,
      currentWalletAddress: profile.wallet_address ?? "(unknown)",
      newWalletAddress: profile.pending_wallet_address,
      effectiveAt: effectiveAt.toISOString(),
      isFirstWallet,
    });
  } catch (err) {
    // Email failure does NOT roll back the cooldown — the change is real
    // and the user can still cancel via the dashboard.
    console.error("Cooldown-started email failed:", err);
  }
  await textCurrentContacts(
    serviceClient,
    profile.id,
    isFirstWallet ? "wallet_hold_started" : "wallet_change_hold_started",
  );
  const letter = isFirstWallet
    ? "off"
    : await mailWalletChangeLetter(serviceClient, {
        charityProfileId: profile.id,
        charityName: profile.name,
        currentWalletAddress: profile.wallet_address ?? "(unknown)",
        newWalletAddress: profile.pending_wallet_address,
        startedAt,
        effectiveAt,
      });

  await serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: profile.id,
    previous_address: profile.wallet_address,
    new_address: profile.pending_wallet_address,
    action: "change_cooldown_started",
  });
  if (letter !== "off") {
    // The team can then see which charities got no letter.
    await serviceClient.from("charity_wallet_designations_history").insert({
      charity_profile_id: profile.id,
      new_address: profile.pending_wallet_address,
      action:
        letter === "sent" ? "change_letter_sent" : "change_letter_not_sent",
    });
  }

  return jsonResponse(
    {
      success: true,
      walletAddress: profile.wallet_address,
      pendingWalletAddress: profile.pending_wallet_address,
      cooldownEffectiveAt: effectiveAt.toISOString(),
      isFirstWallet,
      outcome: "cooldown_started",
    },
    200,
  );
});
