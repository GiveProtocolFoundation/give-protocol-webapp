/**
 * Supabase Edge Function: wallet-designation-submit
 *
 * Consumes a nonce + signature pair, verifies the signature against the
 * candidate address (EOA via ecrecover, contract via EIP-1271), and either:
 *  - For EOAs: writes status = 'pending_email_confirmation' and sends
 *    the confirmation email immediately.
 *  - For verified contract wallets (Safe threshold already met): same as EOA.
 *  - For contract wallets whose isValidSignature returns false (Safe still
 *    collecting signers): persists the pending sig and sets status =
 *    'pending_signature_verification'; client can re-poll via
 *    wallet-designation-recheck.
 *
 * PR2: when the profile is already 'active' and the caller signs from a
 * different (or same) wallet, this is treated as a CHANGE request — the
 * confirmation email is reworded for a change and confirmation activates the
 * 72h cooldown rather than the new wallet directly. wallet_address is
 * preserved until cooldown elapses.
 *
 * Multisig: the body may carry chainId (the chain the Safe lives on; Base
 * when absent). It must match the chainId sent to request-nonce, because the
 * chain is part of the signed message. A client that cannot wait for every
 * Safe owner may submit signature "0x": the designation is parked and
 * wallet-designation-recheck finds the owners' signature later (on-chain
 * approval or Safe{Wallet}'s off-chain message). A change to a parked Safe
 * keeps the current wallet active and still goes through the 72h cooldown.
 *
 * Transaction proof (Safe{Wallet} phone app, which cannot sign messages):
 * the body carries proofMethod "safe_tx" instead of a signature, plus the
 * safeTxHash the wallet returned when it has one. The Safe proves control by
 * executing the zero-value proof call from request-nonce; executing needs the
 * Safe's full owner threshold. Until the execution is found on-chain the
 * designation is parked like a Safe still collecting signatures.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { ethers } from "https://esm.sh/ethers@6.9.0";
import { buildDesignationMessage } from "../_shared/wallet-designation-message.ts";
import { promoteToPendingEmail } from "../_shared/wallet-designation-promote.ts";
import {
  findLiveChangeConfirmation,
  startWalletChange,
} from "../_shared/wallet-designation-change.ts";
import { buildNoticeRecipients } from "../_shared/wallet-designation-recipients.ts";
import {
  collectOfficerNames,
  screenAndRecordSanctions,
} from "../_shared/ofac-screening.ts";
import {
  allowedDesignationChainIds,
  DESIGNATION_CHAIN_NAMES,
  resolveDesignationChainId,
} from "../_shared/designation-chains.ts";
import {
  findValidContractSignature,
  isContractWallet,
} from "../_shared/contract-signature.ts";
import {
  buildSafeTxProofCall,
  isHash32,
  safeTxProofSignature,
} from "../_shared/safe-tx-proof.ts";
import { verifySafeTxProof } from "../_shared/safe-tx-proof-verify.ts";

const PENDING_CONTRACT_SIG_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestBody {
  nonce: string;
  signature?: string;
  chainId?: number;
  proofMethod?: "signature" | "safe_tx";
  safeTxHash?: string;
}

interface NonceRow {
  nonce: string;
  user_id: string;
  charity_profile_id: string;
  candidate_address: string;
  issued_at: string;
  expires_at: string;
  consumed_at: string | null;
}

interface CharityProfileRow {
  id: string;
  name: string;
  claimed_by: string | null;
  authorized_signer_name: string | null;
  authorized_signer_email: string | null;
  second_contact_name: string | null;
  second_contact_email: string | null;
  wallet_address: string | null;
  wallet_designation_status: string;
  pending_wallet_address: string | null;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validateBody(body: unknown): body is RequestBody {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  if (typeof b.nonce !== "string") return false;
  if (b.proofMethod === "safe_tx") {
    return b.safeTxHash === undefined || isHash32(b.safeTxHash);
  }
  if (b.proofMethod !== undefined && b.proofMethod !== "signature") {
    return false;
  }
  return typeof b.signature === "string";
}

function readIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip");
}

const PENDING_CHANGE_RACE_ERROR =
  "Another wallet change was submitted at the same time and is waiting for email confirmation. Use the link sent to the authorized signer, or submit again after that link expires (within 24 hours).";

const FIRST_WALLET_RACE_ERROR =
  "Another wallet was submitted at the same time. Reload the page to see which one is waiting, then submit again if you need to.";

/**
 * Rejects a change while an earlier one still has a live confirmation link.
 * A pending change whose link expired does not block: startWalletChange
 * clears it.
 * @param serviceClient - Service-role Supabase client
 * @param profile - The charity profile being changed
 * @returns A 409 response when a live pending change exists, otherwise null
 */
async function pendingChangeConflict(
  serviceClient: SupabaseClient,
  profile: CharityProfileRow,
): Promise<Response | null> {
  if (
    profile.wallet_designation_status !== "active" ||
    !profile.pending_wallet_address
  ) {
    return null;
  }
  let liveUntil: string | null;
  try {
    liveUntil = await findLiveChangeConfirmation(
      serviceClient,
      profile.id,
      profile.pending_wallet_address,
    );
  } catch (err) {
    console.error("Pending change lookup failed:", err);
    return jsonResponse(
      { success: false, error: "Could not check for a pending wallet change" },
      500,
    );
  }
  if (!liveUntil) return null;
  return jsonResponse(
    {
      success: false,
      error: `A wallet change is already waiting for confirmation. Use the link emailed to the authorized signer, or submit a new change after that link expires at ${liveUntil}.`,
      pendingChangeExpiresAt: liveUntil,
    },
    409,
  );
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const resendFromEmail = Deno.env.get("RESEND_FROM_EMAIL") ?? undefined;
  const publicAppUrl =
    Deno.env.get("PUBLIC_APP_URL") ?? "https://giveprotocol.io";

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse(
      { success: false, error: "Server configuration error" },
      503,
    );
  }
  if (!resendApiKey) {
    return jsonResponse(
      { success: false, error: "Email service not configured" },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }
  if (!validateBody(body)) {
    return jsonResponse(
      {
        success: false,
        error: "Required: nonce, and signature or proofMethod \"safe_tx\"",
      },
      400,
    );
  }

  const chain = resolveDesignationChainId(
    body.chainId,
    allowedDesignationChainIds(Deno.env.get("DESIGNATION_EXTRA_CHAIN_IDS")),
  );
  if (!chain.ok) {
    return jsonResponse({ success: false, error: chain.error }, 400);
  }
  const chainId = chain.chainId;
  const useTxProof = body.proofMethod === "safe_tx";
  const submittedSignature = useTxProof ? "0x" : (body.signature ?? "0x");

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();
  if (userError || !user || !user.email) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Consume nonce atomically: only the first writer to flip consumed_at wins.
  const { data: nonceData, error: nonceError } = await serviceClient
    .from("wallet_designation_nonces")
    .update({ consumed_at: new Date().toISOString() })
    .eq("nonce", body.nonce)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .select()
    .maybeSingle();

  if (nonceError || !nonceData) {
    return jsonResponse(
      { success: false, error: "Invalid, expired, or already-used nonce" },
      400,
    );
  }
  const nonce = nonceData as NonceRow;
  if (nonce.user_id !== user.id) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }

  const { data: profileData, error: profileError } = await serviceClient
    .from("charity_profiles")
    .select(
      "id, name, claimed_by, authorized_signer_name, authorized_signer_email, second_contact_name, second_contact_email, wallet_address, wallet_designation_status, pending_wallet_address",
    )
    .eq("id", nonce.charity_profile_id)
    .maybeSingle();
  if (profileError || !profileData) {
    return jsonResponse(
      { success: false, error: "Charity profile not found" },
      404,
    );
  }
  const profile = profileData as CharityProfileRow;
  if (profile.claimed_by !== user.id) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }
  if (!profile.authorized_signer_email) {
    return jsonResponse(
      {
        success: false,
        error:
          "Charity has no authorized_signer_email on file. Update profile first.",
      },
      400,
    );
  }
  // PR2: reject a new submit while a change is already mid-cooldown.
  // The user must either cancel the pending change or wait it out.
  if (
    profile.wallet_designation_status === "pending_change_cooldown" ||
    profile.wallet_designation_status === "pending_initial_cooldown"
  ) {
    return jsonResponse(
      {
        success: false,
        error:
          "A wallet is already in its 72-hour hold. Cancel it before submitting another.",
      },
      409,
    );
  }
  // A change can also be awaiting email confirmation (status still 'active'
  // with pending_wallet_address set). Only a change whose confirmation link
  // is still live blocks a new one; an expired one is cleared on submit.
  const pendingConflict = await pendingChangeConflict(serviceClient, profile);
  if (pendingConflict) return pendingConflict;
  const isChange = profile.wallet_designation_status === "active";

  const message = buildDesignationMessage({
    charityName: profile.name,
    charityProfileId: profile.id,
    candidateAddress: nonce.candidate_address,
    userEmail: user.email,
    chainId,
    issuedAt: nonce.issued_at,
    nonce: nonce.nonce,
  });

  let isContract: boolean;
  try {
    isContract = await isContractWallet(nonce.candidate_address, chainId);
  } catch (err) {
    console.error("getCode failed:", err);
    return jsonResponse(
      {
        success: false,
        error: `Could not reach the ${DESIGNATION_CHAIN_NAMES[chainId] ?? chainId} network to check this wallet. Please try again.`,
      },
      503,
    );
  }

  if (useTxProof && !isContract) {
    return jsonResponse(
      {
        success: false,
        error:
          "A confirmation transaction only works for a Safe. Sign the message with this wallet instead.",
      },
      400,
    );
  }
  const proofData = useTxProof
    ? buildSafeTxProofCall({
        charityProfileId: profile.id,
        candidateAddress: nonce.candidate_address,
        chainId,
        nonce: nonce.nonce,
      }).data
    : null;

  let walletKind: "eoa" | "contract";
  let signatureValidNow: boolean | null;
  // The signature recorded for audit. For a Safe this becomes the owners'
  // combined signature once one is found.
  let acceptedSignature = submittedSignature;

  if (!isContract) {
    walletKind = "eoa";
    try {
      const recovered = ethers.verifyMessage(message, submittedSignature);
      signatureValidNow =
        recovered.toLowerCase() === nonce.candidate_address.toLowerCase();
    } catch (err) {
      console.error("ecrecover failed:", err);
      signatureValidNow = false;
    }
    if (!signatureValidNow) {
      return jsonResponse(
        { success: false, error: "Signature verification failed" },
        401,
      );
    }
  } else if (proofData) {
    walletKind = "contract";
    const provedBy = await verifySafeTxProof({
      safeAddress: nonce.candidate_address,
      chainId,
      expectedData: proofData,
      safeTxHash: body.safeTxHash ?? null,
    });
    signatureValidNow = provedBy !== null;
    if (provedBy) acceptedSignature = safeTxProofSignature(provedBy);
  } else {
    walletKind = "contract";
    const found = await findValidContractSignature({
      contractAddress: nonce.candidate_address,
      chainId,
      message,
      messageHash: ethers.hashMessage(message),
      candidates: [submittedSignature],
    });
    signatureValidNow = found !== null;
    if (found) acceptedSignature = found;
  }

  // Automatic OFAC sanctions screening (MVP-CHR-07 / GIV-1048).
  // Fail-closed: flagged wallets are rejected (403) and unavailable/unrecorded
  // screens return 503 so no unscreened payout wallet can advance. Every run
  // persists an immutable row in `charity_sanctions_screens`, surfacing
  // `sanctions_flagged` / `sanctions_unavailable` alerts in the admin queue.
  const sanctionsCheck = await screenAndRecordSanctions(serviceClient, {
    charityProfileId: profile.id,
    flow: "wallet_attribution",
    orgName: profile.name,
    officers: collectOfficerNames(
      profile.authorized_signer_name,
      profile.second_contact_name,
    ),
    wallets: [nonce.candidate_address],
  });

  if (sanctionsCheck.outcome.status === "flagged" || sanctionsCheck.outcome.flagged) {
    return jsonResponse(
      {
        success: false,
        code: "sanctions_flagged",
        error:
          "This payout wallet cannot be designated because it was flagged by sanctions screening. Our compliance team has been notified.",
      },
      403,
    );
  }
  if (sanctionsCheck.outcome.status === "unavailable" || !sanctionsCheck.recorded) {
    return jsonResponse(
      {
        success: false,
        code: "sanctions_unavailable",
        error:
          "Sanctions screening is temporarily unavailable. Please try again shortly.",
      },
      503,
    );
  }

  const ip = readIp(req);
  const userAgent = req.headers.get("user-agent");

  // Contract sig that has not yet reached threshold — park it.
  if (walletKind === "contract" && signatureValidNow !== true) {
    const expiresAt = new Date(
      Date.now() + PENDING_CONTRACT_SIG_TTL_MS,
    ).toISOString();
    const messageHash = ethers.hashMessage(message);

    const { error: pendingError } = await serviceClient
      .from("wallet_designation_pending_contract_sigs")
      .insert({
        charity_profile_id: profile.id,
        candidate_address: nonce.candidate_address,
        message_hash: messageHash,
        signature: submittedSignature,
        message,
        chain_id: chainId,
        initiated_by: user.id,
        expires_at: expiresAt,
        proof_method: useTxProof ? "safe_tx" : "signature",
        proof_data: proofData,
        safe_tx_hash: useTxProof ? (body.safeTxHash ?? null) : null,
      });

    if (pendingError) {
      console.error("Failed to persist pending sig:", pendingError);
      return jsonResponse(
        { success: false, error: "Could not record pending signature" },
        500,
      );
    }

    // A CHANGE leaves the current wallet active (donations keep flowing);
    // recheck starts the change confirmation + cooldown once owners sign.
    if (!isChange) {
      // Only from the state that was loaded, so a hold that started meanwhile
      // is not knocked back.
      const { data: parkedRows, error: parkError } = await serviceClient
        .from("charity_profiles")
        .update({ wallet_designation_status: "pending_signature_verification" })
        .eq("id", profile.id)
        .eq("wallet_designation_status", profile.wallet_designation_status)
        .select("id");
      if (parkError || !parkedRows || parkedRows.length !== 1) {
        if (parkError) console.error("Failed to park wallet:", parkError);
        // The message carries the nonce, so its hash is unique to this request.
        await serviceClient
          .from("wallet_designation_pending_contract_sigs")
          .delete()
          .eq("charity_profile_id", profile.id)
          .eq("message_hash", messageHash);
        return parkError
          ? jsonResponse(
              { success: false, error: "Could not record pending signature" },
              500,
            )
          : jsonResponse(
              { success: false, error: FIRST_WALLET_RACE_ERROR },
              409,
            );
      }
    }

    await serviceClient.from("charity_wallet_designations_history").insert({
      charity_profile_id: profile.id,
      changed_by: user.id,
      previous_address: profile.wallet_address,
      new_address: nonce.candidate_address,
      wallet_kind: "contract",
      signature: submittedSignature,
      message,
      chain_id: chainId,
      ip,
      user_agent: userAgent,
      action: "contract_signature_pending",
    });

    return jsonResponse(
      {
        success: true,
        status: "pending_signature_verification",
        proofMethod: useTxProof ? "safe_tx" : "signature",
        candidateAddress: nonce.candidate_address,
        chainId,
        isChange,
        expiresAt,
      },
      200,
    );
  }

  // Signature accepted.
  if (isChange) {
    // CHANGE flow: wallet_address stays at the current address until cooldown
    // promotes the new one. Persist the new wallet attestation on the
    // pending_wallet_* columns and send a change-confirmation email.
    let started: boolean;
    try {
      started = await startWalletChange({
        serviceClient,
        supabaseUrl,
        supabaseServiceKey,
        resendApiKey,
        resendFromEmail,
        publicAppUrl,
        profile,
        candidateAddress: nonce.candidate_address,
        walletKind,
        chainId,
        initiatedBy: { id: user.id, email: user.email },
        signature: acceptedSignature,
        message,
        ip,
        userAgent,
      });
    } catch (err) {
      console.error("Change submission failed:", err);
      return jsonResponse(
        {
          success: false,
          error: err instanceof Error ? err.message : "Change submission failed",
        },
        500,
      );
    }
    if (!started) {
      return jsonResponse(
        {
          success: false,
          error: PENDING_CHANGE_RACE_ERROR,
        },
        409,
      );
    }

    return jsonResponse(
      {
        success: true,
        status: "pending_email_confirmation",
        isChange: true,
        sentToEmail:
          buildNoticeRecipients(
            profile.authorized_signer_email,
            profile.second_contact_email,
          ).join(", ") || null,
        candidateAddress: nonce.candidate_address,
      },
      200,
    );
  }

  // INITIAL flow (unset → pending_email_confirmation →
  // pending_initial_cooldown → active).
  let recorded: boolean;
  try {
    recorded = await promoteToPendingEmail({
      serviceClient,
      publicAppUrl,
      supabaseUrl,
      supabaseServiceKey,
      resendApiKey,
      resendFromEmail,
      profile,
      candidateAddress: nonce.candidate_address,
      walletKind,
      chainId,
      initiatedBy: { id: user.id, email: user.email },
      signature: acceptedSignature,
      message,
      ip,
      userAgent,
    });
  } catch (err) {
    console.error("Promotion to pending_email failed:", err);
    return jsonResponse(
      {
        success: false,
        error: err instanceof Error ? err.message : "Promotion failed",
      },
      500,
    );
  }
  if (!recorded) {
    return jsonResponse(
      { success: false, error: FIRST_WALLET_RACE_ERROR },
      409,
    );
  }

  return jsonResponse(
    {
      success: true,
      status: "pending_email_confirmation",
      isChange: false,
      sentToEmail:
        buildNoticeRecipients(
          profile.authorized_signer_email,
          profile.second_contact_email,
        ).join(", ") || null,
      candidateAddress: nonce.candidate_address,
    },
    200,
  );
});
