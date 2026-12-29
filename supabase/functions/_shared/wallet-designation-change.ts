/**
 * Start a payout wallet CHANGE once the new wallet's signature is verified:
 * stamp the pending_wallet_* columns, send the change-confirmation email, and
 * write the audit rows. Confirming that email starts the 72h cooldown; the
 * current wallet keeps receiving donations until the cooldown ends.
 *
 * Shared by wallet-designation-submit (signature verified at once) and
 * wallet-designation-recheck (a Safe's owners finished signing later), so a
 * change to a multi-owner Safe goes through the same cooldown as any other.
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { textCurrentContacts } from "./security-texts.ts";
import { sendChangeConfirmationEmail } from "./wallet-designation-cooldown-emails.ts";

export interface ChangeProfile {
  id: string;
  name: string;
  authorized_signer_email: string | null;
  second_contact_email: string | null;
  wallet_address: string | null;
}

export interface StartChangeArgs {
  serviceClient: SupabaseClient;
  supabaseUrl: string;
  supabaseServiceKey: string;
  resendApiKey: string;
  resendFromEmail?: string;
  publicAppUrl: string;
  profile: ChangeProfile;
  candidateAddress: string;
  walletKind: "eoa" | "contract";
  chainId: number;
  initiatedBy: { id: string; email: string | null };
  signature: string;
  message: string;
  ip: string | null;
  userAgent: string | null;
}

/** Columns that hold an unconfirmed wallet change, cleared together. */
const CLEARED_PENDING_CHANGE = {
  pending_wallet_address: null,
  pending_wallet_kind: null,
  pending_wallet_designation_signature: null,
  pending_wallet_designation_message: null,
  pending_wallet_designation_chain_id: null,
};

/**
 * Finds the confirmation link that can still confirm a pending wallet change.
 * @param serviceClient - Service-role Supabase client
 * @param profileId - Charity profile id
 * @param candidateAddress - Pending wallet address the link would confirm
 * @returns The link's expiry (ISO string), or null when no unused, unexpired
 *   change-confirmation link exists for that address
 */
export async function findLiveChangeConfirmation(
  serviceClient: SupabaseClient,
  profileId: string,
  candidateAddress: string,
): Promise<string | null> {
  const { data, error } = await serviceClient
    .from("wallet_designation_confirmations")
    .select("expires_at")
    .eq("charity_profile_id", profileId)
    .eq("candidate_address", candidateAddress)
    .eq("purpose", "change")
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: false })
    .limit(1);
  if (error) {
    throw new Error(`Failed to look up change confirmation: ${error.message}`);
  }
  const rows = (data ?? []) as Array<{ expires_at: string }>;
  return rows.length > 0 ? rows[0].expires_at : null;
}

/**
 * Clears an unconfirmed wallet change whose confirmation link can no longer
 * be used (expired, used up, or never sent), so the charity can submit a new
 * change. A change that still has a live link is left alone.
 * @param serviceClient - Service-role Supabase client
 * @param profileId - Charity profile id
 */
async function releaseStalePendingChange(
  serviceClient: SupabaseClient,
  profileId: string,
): Promise<void> {
  const { data: profileRow, error: profileError } = await serviceClient
    .from("charity_profiles")
    .select("wallet_designation_status, pending_wallet_address")
    .eq("id", profileId)
    .maybeSingle();
  if (profileError) {
    throw new Error(`Failed to load profile: ${profileError.message}`);
  }
  const current = profileRow as {
    wallet_designation_status: string;
    pending_wallet_address: string | null;
  } | null;
  const staleAddress = current?.pending_wallet_address;
  if (current?.wallet_designation_status !== "active" || !staleAddress) {
    return;
  }
  if (
    await findLiveChangeConfirmation(serviceClient, profileId, staleAddress)
  ) {
    return;
  }

  // Conditional on the exact stale state so a concurrent confirm or a
  // concurrent release cannot be overwritten.
  const { data: releasedRows, error: releaseError } = await serviceClient
    .from("charity_profiles")
    .update(CLEARED_PENDING_CHANGE)
    .eq("id", profileId)
    .eq("wallet_designation_status", "active")
    .eq("pending_wallet_address", staleAddress)
    .select("id");
  if (releaseError) {
    throw new Error(
      `Failed to clear expired wallet change: ${releaseError.message}`,
    );
  }
  if (!releasedRows || releasedRows.length !== 1) {
    return;
  }
  await serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: profileId,
    new_address: staleAddress,
    action: "expired",
  });
}

/**
 * Undoes a change whose confirmation email could not be sent: frees the
 * pending slot and voids any confirmation link minted for it, so the charity
 * can retry at once instead of being locked out.
 * @param args - The change that failed to start
 */
async function rollBackUnsentChange(args: StartChangeArgs): Promise<void> {
  await args.serviceClient
    .from("charity_profiles")
    .update(CLEARED_PENDING_CHANGE)
    .eq("id", args.profile.id)
    .eq("wallet_designation_status", "active")
    .eq("pending_wallet_address", args.candidateAddress);
  await args.serviceClient
    .from("wallet_designation_confirmations")
    .update({ used_at: new Date().toISOString() })
    .eq("charity_profile_id", args.profile.id)
    .eq("candidate_address", args.candidateAddress)
    .eq("purpose", "change")
    .is("used_at", null);
}

/**
 * Records a verified change request and emails the authorized signer.
 * @param args - Profile, new wallet and signature details
 * @returns true when the pending change was recorded; false when another
 *   change is still waiting on a live confirmation link
 */
export async function startWalletChange(
  args: StartChangeArgs,
): Promise<boolean> {
  if (!args.profile.authorized_signer_email) {
    throw new Error(
      "Cannot send confirmation: charity has no authorized_signer_email",
    );
  }

  // An earlier change whose link expired (or was never delivered) must not
  // block this one forever.
  await releaseStalePendingChange(args.serviceClient, args.profile.id);

  // Claim the single pending-change slot atomically. Concurrent submissions
  // (or a submission while a change is still awaiting email confirmation)
  // must not overwrite pending_wallet_address or send a second confirmation.
  const { data: startedRows, error: updateError } = await args.serviceClient
    .from("charity_profiles")
    .update({
      pending_wallet_address: args.candidateAddress,
      pending_wallet_kind: args.walletKind,
      pending_wallet_designation_signature: args.signature,
      pending_wallet_designation_message: args.message,
      pending_wallet_designation_chain_id: args.chainId,
      // status STAYS 'active' until email confirmation kicks off cooldown.
    })
    .eq("id", args.profile.id)
    .eq("wallet_designation_status", "active")
    .is("pending_wallet_address", null)
    .select("id");
  if (updateError) {
    throw new Error(`Failed to start wallet change: ${updateError.message}`);
  }
  if (!startedRows || startedRows.length !== 1) {
    return false;
  }

  await args.serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: args.profile.id,
    changed_by: args.initiatedBy.id,
    previous_address: args.profile.wallet_address,
    new_address: args.candidateAddress,
    wallet_kind: args.walletKind,
    signature: args.signature,
    message: args.message,
    chain_id: args.chainId,
    ip: args.ip,
    user_agent: args.userAgent,
    action: "change_submitted",
  });

  try {
    await sendChangeConfirmationEmail({
      supabaseUrl: args.supabaseUrl,
      supabaseServiceKey: args.supabaseServiceKey,
      resendApiKey: args.resendApiKey,
      resendFromEmail: args.resendFromEmail,
      publicAppUrl: args.publicAppUrl,
      charityProfileId: args.profile.id,
      charityName: args.profile.name,
      candidateAddress: args.candidateAddress,
      walletKind: args.walletKind,
      chainId: args.chainId,
      initiatedByEmail: args.initiatedBy.email ?? "(unknown)",
      currentWalletAddress: args.profile.wallet_address ?? "(unknown)",
      signature: args.signature,
      message: args.message,
      toEmail: args.profile.authorized_signer_email,
      secondContactEmail: args.profile.second_contact_email,
    });
  } catch (err) {
    await rollBackUnsentChange(args);
    throw err;
  }

  await args.serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: args.profile.id,
    new_address: args.candidateAddress,
    wallet_kind: args.walletKind,
    action: "change_email_sent",
  });
  await textCurrentContacts(
    args.serviceClient,
    args.profile.id,
    "wallet_requested",
  );

  return true;
}
