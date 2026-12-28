/**
 * Client-side service for the charity wallet-designation flow.
 *
 * Wraps the four edge functions:
 *  - wallet-designation-request-nonce
 *  - wallet-designation-submit
 *  - wallet-designation-recheck
 *  - wallet-designation-confirm
 *
 * Components and hooks should call these functions rather than writing
 * to charity_profiles.wallet_address directly. Direct writes are blocked
 * by RLS — only the service-role edge functions can update the column.
 */

import { supabase } from "@/lib/supabase";
import { Logger } from "@/utils/logger";
import type { SafeProofTransaction } from "@/utils/safeDesignation";

export type WalletDesignationStatus =
  | "unset"
  | "pending_signature_verification"
  | "pending_email_confirmation"
  | "pending_initial_cooldown"
  | "active"
  | "pending_change_cooldown";

export interface RequestNonceResult {
  nonce: string;
  message: string;
  expiresAt: string;
  chainId: number;
  /** Zero-value call a Safe can execute instead of signing (phone app). */
  proofTransaction?: SafeProofTransaction;
}

export interface SubmitResult {
  status: "pending_signature_verification" | "pending_email_confirmation";
  candidateAddress: string;
  sentToEmail?: string;
  expiresAt?: string;
  /** True when the submit was a CHANGE (profile already had an active wallet). */
  isChange?: boolean;
  /** How the parked Safe must prove control. */
  proofMethod?: "signature" | "safe_tx";
}

export interface CancelResult {
  source: "email_link" | "dashboard";
}

export interface RecheckResultRow {
  pendingId: string;
  outcome: "verified" | "still_pending" | "expired" | "skipped";
  reason?: string;
}

export interface RecheckResult {
  results: RecheckResultRow[];
}

export interface ConfirmResult {
  /** The wallet that takes effect when its 72-hour hold ends. */
  pendingWalletAddress: string;
  /** When the hold ends. */
  cooldownEffectiveAt: string;
}

/** Discriminated outcome — the success/error split callers care about. */
type ServiceOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

/** Shape of the error supabase-js returns for a non-2xx edge function reply. */
interface FunctionInvokeError {
  message?: string;
  context?: { status?: number; json?: () => Promise<unknown> };
}

/** Message shown when the signed-in account does not manage the profile. */
export const NOT_PROFILE_OWNER_MESSAGE =
  "The account you're signed in with doesn't manage this charity profile. Sign in with the account that claimed it, or ask Give Protocol support to move the profile to this account.";

/**
 * Turns an edge function error into the message the server sent, instead of
 * supabase-js's generic "non-2xx status code" text.
 * @param error - Error returned by supabase.functions.invoke
 * @param fallback - Message to use when the server sent none
 * @returns A message for the charity
 */
export async function functionErrorMessage(
  error: FunctionInvokeError,
  fallback: string,
): Promise<string> {
  const status = error.context?.status;
  if (status === 403) return NOT_PROFILE_OWNER_MESSAGE;
  try {
    const body = (await error.context?.json?.()) as
      { error?: unknown } | undefined;
    if (typeof body?.error === "string" && body.error.length > 0) {
      return body.error;
    }
  } catch {
    // Body was not JSON; fall back below.
  }
  return error.message ?? fallback;
}

/**
 * Request a one-time nonce + canonical message for the user to sign with
 * the candidate wallet. Caller must be authenticated and own the charity
 * profile (claimed_by).
 * @param charityProfileId - Charity profile being configured
 * @param candidateAddress - Wallet to designate
 * @param chainId - Chain the wallet lives on (needed for a Safe); the server
 *   defaults to Base when omitted
 * @returns The nonce and the exact message to sign
 */
export async function requestNonce(
  charityProfileId: string,
  candidateAddress: string,
  chainId?: number,
): Promise<ServiceOutcome<RequestNonceResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-request-nonce",
      {
        body: {
          charityProfileId,
          candidateAddress,
          ...(chainId === undefined ? {} : { chainId }),
        },
      },
    );
    if (error) {
      Logger.error("wallet-designation-request-nonce failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Request failed"),
      };
    }
    const resp = data as {
      success?: boolean;
      error?: string;
    } & RequestNonceResult;
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Request failed" };
    }
    return {
      ok: true,
      data: {
        nonce: resp.nonce,
        message: resp.message,
        expiresAt: resp.expiresAt,
        chainId: resp.chainId,
        proofTransaction: resp.proofTransaction,
      },
    };
  } catch (err) {
    Logger.error("requestNonce threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Request failed",
    };
  }
}

/**
 * Submit the signed attestation. Returns the next state the profile is
 * in: either pending_email_confirmation (signature verified, email sent)
 * or pending_signature_verification (Safe still collecting signers).
 * @param nonce - Nonce from requestNonce
 * @param signature - Wallet signature, or "0x" when a Safe's owners are
 *   still signing (the server then waits for their signature)
 * @param chainId - Same chain id that was sent to requestNonce
 * @returns The designation's next status
 */
export function submitSignature(
  nonce: string,
  signature: string,
  chainId?: number,
): Promise<ServiceOutcome<SubmitResult>> {
  return invokeSubmit({
    nonce,
    signature,
    ...(chainId === undefined ? {} : { chainId }),
  });
}

/**
 * Submit a Safe's proof-of-control transaction instead of a signature (for
 * the Safe{Wallet} phone app, which cannot sign messages). The server checks
 * on-chain that the Safe executed the proof call; until then the designation
 * waits like a Safe collecting signatures.
 * @param nonce - Nonce from requestNonce
 * @param chainId - Chain the Safe lives on (same as sent to requestNonce)
 * @param safeTxHash - Safe transaction hash the wallet returned, if it has yet
 * @returns The designation's next status
 */
export function submitSafeTxProof(
  nonce: string,
  chainId: number | undefined,
  safeTxHash?: string,
): Promise<ServiceOutcome<SubmitResult>> {
  return invokeSubmit({
    nonce,
    proofMethod: "safe_tx",
    ...(chainId === undefined ? {} : { chainId }),
    ...(safeTxHash === undefined ? {} : { safeTxHash }),
  });
}

/**
 * Calls wallet-designation-submit.
 * @param body - Request body
 * @returns The designation's next status
 */
async function invokeSubmit(
  body: Record<string, unknown>,
): Promise<ServiceOutcome<SubmitResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-submit",
      { body },
    );
    if (error) {
      Logger.error("wallet-designation-submit failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Submit failed"),
      };
    }
    const resp = data as { success?: boolean; error?: string } & SubmitResult;
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Submit failed" };
    }
    return {
      ok: true,
      data: {
        status: resp.status,
        candidateAddress: resp.candidateAddress,
        sentToEmail: resp.sentToEmail,
        expiresAt: resp.expiresAt,
        isChange: (resp as { isChange?: boolean }).isChange,
        proofMethod: resp.proofMethod,
      },
    };
  } catch (err) {
    Logger.error("submitSignature threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Submit failed",
    };
  }
}

/**
 * Re-check a charity's pending Safe designation on-chain.
 * @param charityProfileId - Charity profile with a pending Safe signature
 * @param signature - Optional signature the Safe returned after the first
 *   submit (multi-owner Safes answer once every owner has signed)
 * @returns One result per pending signature
 */
export function recheckPending(
  charityProfileId: string,
  signature?: string,
): Promise<ServiceOutcome<RecheckResult>> {
  return invokeRecheck({
    charityProfileId,
    ...(signature === undefined ? {} : { signature }),
  });
}

/**
 * Re-check a Safe that proves control with a transaction, passing on what
 * the wallet returned after the first submit.
 * @param charityProfileId - Charity profile with a pending Safe proof
 * @param proof - The safeTxHash the Safe returned late, or the chain
 *   transaction hash of the execution
 * @returns One result per pending proof
 */
export function recheckSafeTxProof(
  charityProfileId: string,
  proof: { safeTxHash?: string; txHash?: string },
): Promise<ServiceOutcome<RecheckResult>> {
  return invokeRecheck({
    charityProfileId,
    ...(proof.safeTxHash === undefined ? {} : { safeTxHash: proof.safeTxHash }),
    ...(proof.txHash === undefined ? {} : { txHash: proof.txHash }),
  });
}

/**
 * Calls wallet-designation-recheck.
 * @param body - Request body
 * @returns One result per pending row
 */
async function invokeRecheck(
  body: Record<string, unknown>,
): Promise<ServiceOutcome<RecheckResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-recheck",
      { body },
    );
    if (error) {
      Logger.error("wallet-designation-recheck failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Recheck failed"),
      };
    }
    const resp = data as {
      success?: boolean;
      error?: string;
      results?: RecheckResultRow[];
    };
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Recheck failed" };
    }
    return { ok: true, data: { results: resp.results ?? [] } };
  } catch (err) {
    Logger.error("recheckPending threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Recheck failed",
    };
  }
}

/**
 * Confirm the wallet via the email magic-link token, which starts its 72-hour
 * hold. Unauthenticated —
 * the token itself is the proof. Called from the
 * /charity-portal/confirm-wallet route.
 */
export async function confirmWalletByToken(
  token: string,
): Promise<ServiceOutcome<ConfirmResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-confirm",
      { body: { token } },
    );
    if (error) {
      Logger.error("wallet-designation-confirm failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Confirm failed"),
      };
    }
    const resp = data as { success?: boolean; error?: string } & ConfirmResult;
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Confirm failed" };
    }
    return {
      ok: true,
      data: {
        pendingWalletAddress: resp.pendingWalletAddress,
        cooldownEffectiveAt: resp.cooldownEffectiveAt,
      },
    };
  } catch (err) {
    Logger.error("confirmWalletByToken threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Confirm failed",
    };
  }
}

/**
 * Cancel a wallet change that is currently in cooldown. Initiated from the
 * dashboard (authenticated, server verifies caller is claimed_by). The
 * other cancel path — email magic link — is handled by the
 * /charity-portal/cancel-wallet-change page calling
 * `cancelWalletChangeByToken` with the unauthenticated token.
 */
export async function cancelWalletChange(
  charityProfileId: string,
): Promise<ServiceOutcome<CancelResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-cancel",
      { body: { charityProfileId } },
    );
    if (error) {
      Logger.error("wallet-designation-cancel (dashboard) failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Cancel failed"),
      };
    }
    const resp = data as {
      success?: boolean;
      error?: string;
      source?: "email_link" | "dashboard";
    };
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Cancel failed" };
    }
    return { ok: true, data: { source: resp.source ?? "dashboard" } };
  } catch (err) {
    Logger.error("cancelWalletChange threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Cancel failed",
    };
  }
}

/**
 * Cancel a pending wallet change via the email magic-link token.
 * Unauthenticated — the token itself is the proof.
 */
export async function cancelWalletChangeByToken(
  token: string,
): Promise<ServiceOutcome<CancelResult>> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "wallet-designation-cancel",
      { body: { token } },
    );
    if (error) {
      Logger.error("wallet-designation-cancel (token) failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, "Cancel failed"),
      };
    }
    const resp = data as {
      success?: boolean;
      error?: string;
      source?: "email_link" | "dashboard";
    };
    if (!resp.success) {
      return { ok: false, error: resp.error ?? "Cancel failed" };
    }
    return { ok: true, data: { source: resp.source ?? "email_link" } };
  } catch (err) {
    Logger.error("cancelWalletChangeByToken threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Cancel failed",
    };
  }
}

/**
 * Fetch the current designation status + wallet address for a charity
 * profile. Used by the DesignatedWalletCard and the onboarding checklist
 * to render the correct state. Includes pending_wallet_* fields for the
 * cooldown panel.
 */
export async function getDesignationState(charityProfileId: string): Promise<{
  status: WalletDesignationStatus;
  walletAddress: string | null;
  walletKind: "eoa" | "contract" | null;
  designatedAt: string | null;
  pendingWalletAddress: string | null;
  pendingWalletEffectiveAt: string | null;
} | null> {
  try {
    const { data, error } = await supabase
      .from("charity_profiles")
      .select(
        "wallet_designation_status, wallet_address, wallet_kind, wallet_designated_at, pending_wallet_address, pending_wallet_effective_at",
      )
      .eq("id", charityProfileId)
      .maybeSingle();
    if (error || !data) {
      return null;
    }
    const row = data as {
      wallet_designation_status: WalletDesignationStatus;
      wallet_address: string | null;
      wallet_kind: "eoa" | "contract" | null;
      wallet_designated_at: string | null;
      pending_wallet_address: string | null;
      pending_wallet_effective_at: string | null;
    };
    return {
      status: row.wallet_designation_status ?? "unset",
      walletAddress: row.wallet_address,
      walletKind: row.wallet_kind,
      designatedAt: row.wallet_designated_at,
      pendingWalletAddress: row.pending_wallet_address ?? null,
      pendingWalletEffectiveAt: row.pending_wallet_effective_at ?? null,
    };
  } catch (err) {
    Logger.error("getDesignationState threw", { error: err });
    return null;
  }
}
