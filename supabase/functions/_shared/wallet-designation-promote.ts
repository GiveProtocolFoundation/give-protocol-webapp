/**
 * Promote a verified wallet designation to the pending_email_confirmation
 * stage: write audit row, flip profile status, send confirmation email.
 *
 * Shared between the synchronous EOA path in wallet-designation-submit and
 * the async contract-recheck path in wallet-designation-recheck.
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { textCurrentContacts } from "./security-texts.ts";
import { sendWalletDesignationConfirmation } from "./wallet-designation-email.ts";

export interface PromoteProfile {
  id: string;
  name: string;
  authorized_signer_email: string | null;
  second_contact_email: string | null;
  wallet_address: string | null;
  wallet_designation_status: string;
  pending_wallet_address: string | null;
}

export interface PromoteInitiator {
  id: string;
  email: string | null;
}

export interface PromoteArgs {
  serviceClient: SupabaseClient;
  publicAppUrl: string;
  supabaseUrl: string;
  supabaseServiceKey: string;
  resendApiKey: string;
  resendFromEmail?: string;
  profile: PromoteProfile;
  candidateAddress: string;
  walletKind: "eoa" | "contract";
  chainId: number;
  initiatedBy: PromoteInitiator;
  signature: string;
  message: string;
  ip: string | null;
  userAgent: string | null;
}

/**
 * Records a verified first wallet and emails the authorized signer.
 * @param args - Profile as it was loaded, new wallet and signature details
 * @returns true when the wallet was recorded; false when the profile changed
 *   after it was loaded, in which case nothing was written or sent
 */
export async function promoteToPendingEmail(
  args: PromoteArgs,
): Promise<boolean> {
  if (!args.profile.authorized_signer_email) {
    throw new Error(
      "Cannot send confirmation: charity has no authorized_signer_email",
    );
  }

  // Everything about the new wallet waits on the pending_* columns until its
  // 72-hour hold ends, exactly like a change. Only the exact state that was
  // loaded may be replaced: a concurrent submission or a hold that has started
  // must not be overwritten.
  const updateQuery = args.serviceClient
    .from("charity_profiles")
    .update({
      wallet_designation_status: "pending_email_confirmation",
      pending_wallet_address: args.candidateAddress,
      pending_wallet_kind: args.walletKind,
      pending_wallet_designation_signature: args.signature,
      pending_wallet_designation_message: args.message,
      pending_wallet_designation_chain_id: args.chainId,
    })
    .eq("id", args.profile.id)
    .eq("wallet_designation_status", args.profile.wallet_designation_status);
  const { data: recordedRows, error: updateError } = await (
    args.profile.pending_wallet_address
      ? updateQuery.eq(
          "pending_wallet_address",
          args.profile.pending_wallet_address,
        )
      : updateQuery.is("pending_wallet_address", null)
  ).select("id");
  if (updateError) {
    throw new Error(`Failed to record wallet: ${updateError.message}`);
  }
  if (!recordedRows || recordedRows.length !== 1) return false;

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
    action:
      args.walletKind === "contract"
        ? "contract_signature_verified"
        : "initial_designation_submitted",
  });

  await sendWalletDesignationConfirmation({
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
    signature: args.signature,
    message: args.message,
    toEmail: args.profile.authorized_signer_email,
    secondContactEmail: args.profile.second_contact_email,
  });
  await textCurrentContacts(
    args.serviceClient,
    args.profile.id,
    "wallet_requested",
  );
  return true;
}
