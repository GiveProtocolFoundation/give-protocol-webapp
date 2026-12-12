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

/**
 * Records a verified change request and emails the authorized signer.
 * @param args - Profile, new wallet and signature details
 */
export async function startWalletChange(args: StartChangeArgs): Promise<void> {
  if (!args.profile.authorized_signer_email) {
    throw new Error(
      "Cannot send confirmation: charity has no authorized_signer_email",
    );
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

  await args.serviceClient
    .from("charity_profiles")
    .update({
      pending_wallet_address: args.candidateAddress,
      pending_wallet_kind: args.walletKind,
      pending_wallet_designation_signature: args.signature,
      pending_wallet_designation_message: args.message,
      pending_wallet_designation_chain_id: args.chainId,
      // status STAYS 'active' until email confirmation kicks off cooldown.
    })
    .eq("id", args.profile.id);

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

  await args.serviceClient.from("charity_wallet_designations_history").insert({
    charity_profile_id: args.profile.id,
    new_address: args.candidateAddress,
    wallet_kind: args.walletKind,
    action: "change_email_sent",
  });
}
