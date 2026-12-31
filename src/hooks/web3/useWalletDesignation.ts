/**
 * Hook for driving the wallet-designation flow from the charity portal UI.
 *
 * State machine:
 *   idle → requesting_nonce → awaiting_signature → submitting →
 *     - pending_email   (signature accepted, email sent — user must click link)
 *     - pending_safe    (Safe still collecting signers — re-poll later)
 *     - error           (any failure; surface message; user can retry)
 *
 * Smart-contract wallets (Safe): the Safe itself must be the connected
 * account (for example through WalletConnect from Safe{Wallet}). The chain the
 * Safe is connected on is sent with the request, because a Safe exists on one
 * chain. A multi-owner Safe only answers once every owner has signed, so after
 * a short wait the designation is handed to the server ("pending_safe") and a
 * signature that arrives later is passed on with a recheck.
 *
 * Safes that cannot sign messages (the Safe{Wallet} phone app refuses every
 * signing method) prove control with a transaction instead: the Safe executes
 * the zero-value proof call from request-nonce ("awaiting_transaction"), and
 * the server checks the execution on-chain.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import {
  requestNonce,
  submitSignature,
  submitSafeTxProof,
  recheckPending,
  recheckSafeTxProof,
  type SubmitResult,
} from "@/services/walletDesignationService";
import { Logger } from "@/utils/logger";
import { readWalletKind } from "@/services/walletCodeReader";
import {
  isJsonRpcSender,
  isSafeDesignationChain,
  isSigningUnsupportedError,
  PENDING_SAFE_SIGNATURE,
  sendSafeProofTransaction,
  waitForSignature,
  type SafeProofTransaction,
} from "@/utils/safeDesignation";

export type DesignationPhase =
  | "idle"
  | "requesting_nonce"
  | "awaiting_signature"
  | "awaiting_transaction"
  | "submitting"
  | "pending_email"
  | "pending_safe"
  | "error";

export interface UseWalletDesignationResult {
  phase: DesignationPhase;
  error: string | null;
  sentToEmail: string | null;
  candidateAddress: string | null;
  /** True when the wallet being designated is a smart-contract wallet (Safe). */
  isContractWallet: boolean;
  /** Chain the contract wallet was designated on, when it is one. */
  designationChainId: number | null;
  /** How the Safe proves control: a signed message or a transaction. */
  proofMethod: "signature" | "transaction";
  /** Kick off the flow with the wallet currently connected via Web3Context. */
  start: (_charityProfileId: string) => Promise<void>;
  /** Manually re-check pending Safe signatures for this profile. */
  recheck: (_charityProfileId: string) => Promise<void>;
  /** Reset back to idle (e.g. when closing the modal). */
  reset: () => void;
}

/**
 * Passes a Safe signature that arrived after the hand-off to the server.
 * @param charityProfileId - Charity profile being designated
 * @param lateSignature - Combined signature returned by Safe{Wallet}
 * @param isCurrent - Whether the attempt that started the signing is still current
 * @param onVerified - Called when the server verified the signature
 * @returns Resolves once the recheck finished
 */
async function forwardLateSafeSignature(
  charityProfileId: string,
  lateSignature: string,
  isCurrent: () => boolean,
  onVerified: () => void,
): Promise<void> {
  const result = await recheckPending(charityProfileId, lateSignature);
  if (!isCurrent() || !result.ok) return;
  if (result.data.results.some((r) => r.outcome === "verified")) {
    onVerified();
  }
}

/**
 * Passes a Safe transaction hash that arrived after the hand-off to the
 * server. A request that ends without one is only logged: the owners can
 * still finish in the Safe app, and "Re-check now" picks it up.
 * @param charityProfileId - Charity profile being designated
 * @param lateSafeTxHash - Still-open eth_sendTransaction request
 * @param isCurrent - Whether the attempt that sent it is still current
 * @param onVerified - Called when the server verified the proof
 * @returns Resolves once the recheck finished or the request ended
 */
async function forwardLateSafeTxHash(
  charityProfileId: string,
  lateSafeTxHash: Promise<string>,
  isCurrent: () => boolean,
  onVerified: () => void,
): Promise<void> {
  try {
    const safeTxHash = await lateSafeTxHash;
    const result = await recheckSafeTxProof(charityProfileId, { safeTxHash });
    if (
      isCurrent() &&
      result.ok &&
      result.data.results.some(isVerifiedResult)
    ) {
      onVerified();
    }
  } catch (err) {
    logProofRequestEnded(err);
  }
}

/**
 * Logs a proof-transaction request that ended without a usable answer.
 * @param err - Why it ended
 */
function logProofRequestEnded(err: unknown): void {
  Logger.info("Safe proof transaction request ended", { error: err });
}

/** State setters and context the proof outcome is applied with. */
interface ProofOutcomeContext {
  charityProfileId: string;
  isCurrent: () => boolean;
  onVerified: () => void;
  setError: (_error: string | null) => void;
  setPhase: (_phase: DesignationPhase) => void;
  setSentToEmail: (_email: string | null) => void;
}

/**
 * Handles a wallet that did not sign: a Safe that cannot sign messages (the
 * Safe{Wallet} phone app) proves control with a transaction instead; any
 * other failure is shown.
 * @param failure - The failed signing attempt
 * @param proof - Provider, Safe, proof call, nonce and chain
 * @param ctx - Profile, attempt check and state setters
 * @param setProofMethod - Records that the Safe proves with a transaction
 * @returns Resolves once the failure is handled
 */
async function handleSigningFailure(
  failure: { error: string; useTransactionProof: boolean },
  proof: ProveWithTransactionArgs,
  ctx: ProofOutcomeContext,
  setProofMethod: (_method: "signature" | "transaction") => void,
): Promise<void> {
  if (!failure.useTransactionProof) {
    ctx.setError(failure.error);
    ctx.setPhase("error");
    return;
  }
  setProofMethod("transaction");
  await designateWithTransaction(proof, ctx);
}

/**
 * Proves control with the Safe's transaction and applies the outcome, unless
 * a newer attempt has started meanwhile.
 * @param proof - Provider, Safe, proof call, nonce and chain
 * @param ctx - Profile, attempt check and state setters
 * @returns Resolves once the outcome is applied
 */
async function designateWithTransaction(
  proof: ProveWithTransactionArgs,
  ctx: ProofOutcomeContext,
): Promise<void> {
  ctx.setPhase("awaiting_transaction");
  const proved = await proveWithTransaction(proof);
  if (ctx.isCurrent()) applyProofOutcome(proved, ctx);
}

/**
 * Moves the designation to the phase a proof submission leads to, and
 * passes on a safeTxHash that arrives later.
 * @param proved - Result of proveWithTransaction
 * @param ctx - Profile, attempt check and state setters
 */
function applyProofOutcome(
  proved: ProofSubmission,
  ctx: ProofOutcomeContext,
): void {
  if (!proved.ok) {
    ctx.setError(proved.error);
    ctx.setPhase("error");
    return;
  }
  if (proved.result.status === "pending_email_confirmation") {
    ctx.setSentToEmail(proved.result.sentToEmail ?? null);
    ctx.setPhase("pending_email");
    return;
  }
  ctx.setPhase("pending_safe");
  if (proved.lateSafeTxHash) {
    forwardLateSafeTxHash(
      ctx.charityProfileId,
      proved.lateSafeTxHash,
      ctx.isCurrent,
      ctx.onVerified,
    );
  }
}

/**
 * Whether a recheck row was verified.
 * @param row - One recheck result
 * @returns True for a verified row
 */
function isVerifiedResult(row: { outcome: string }): boolean {
  return row.outcome === "verified";
}

/** Shown when the WalletConnect session does not allow message signing. */
export const SIGNING_NOT_ALLOWED_MESSAGE =
  "Your wallet connection does not allow message signing. Disconnect the wallet here, remove the Give Protocol connection in your wallet (in Safe{Wallet}, under WalletConnect), then connect again and retry.";

/** Shown when Safe{Wallet} is connected to the page but no owner is connected to it. */
export const NO_SAFE_SIGNER_MESSAGE =
  "No owner wallet is connected to your Safe. Open the Safe in Safe{Wallet}, connect one of its owner wallets there, then try again.";

/**
 * Whether Safe{Wallet} refused because no owner wallet is connected to it.
 * @param message - The wallet's error message
 * @returns True for that refusal
 */
function isNoSafeSignerError(message: string): boolean {
  return message.toLowerCase().includes("no signer attached");
}

/** Outcome of asking the connected wallet to sign the designation message. */
type CollectedSignature =
  | { ok: true; signature: string; lateSafeSignature: Promise<string> | null }
  | { ok: false; error: string; useTransactionProof: boolean };

/** Shown when a Safe cannot sign and the page cannot send the proof transaction. */
export const PROOF_TRANSACTION_UNAVAILABLE_MESSAGE =
  "This Safe connection can't sign messages, and the confirmation transaction could not be prepared. Reconnect the Safe and try again.";

/**
 * Turns a wallet signing failure into a message for the charity.
 * @param err - Error thrown by the wallet
 * @returns A short explanation
 */
function signingErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : "Signing failed";
  Logger.warn("User cancelled or wallet rejected signature", { message });
  if (message.includes("request() method")) {
    return SIGNING_NOT_ALLOWED_MESSAGE;
  }
  if (isNoSafeSignerError(message)) return NO_SAFE_SIGNER_MESSAGE;
  return message.toLowerCase().includes("reject")
    ? "Signature was rejected"
    : message;
}

/**
 * Asks the connected wallet to sign. A Safe whose owners have not all signed
 * within the wait gets the pending placeholder, and the still-open request is
 * returned so a late signature can be passed on.
 * @param signer - Connected wallet signer
 * @param message - Designation message from the server
 * @param contractWallet - Whether the wallet is, or may be, a smart-contract wallet
 * @returns The signature to submit, or an error message
 */
async function collectSignature(
  signer: { signMessage: (_message: string) => Promise<string> },
  message: string,
  contractWallet: boolean,
): Promise<CollectedSignature> {
  try {
    const signing = signer.signMessage(message);
    if (!contractWallet) {
      return { ok: true, signature: await signing, lateSafeSignature: null };
    }
    const waited = await waitForSignature(signing);
    if (waited.status === "signed") {
      return { ok: true, signature: waited.signature, lateSafeSignature: null };
    }
    return {
      ok: true,
      signature: PENDING_SAFE_SIGNATURE,
      lateSafeSignature: signing,
    };
  } catch (err) {
    return {
      ok: false,
      error: signingErrorMessage(err),
      // A Safe that cannot sign proves control with a transaction instead.
      useTransactionProof: contractWallet && isSigningUnsupportedError(err),
    };
  }
}

/** What proveWithTransaction needs. */
interface ProveWithTransactionArgs {
  provider: unknown;
  safeAddress: string;
  proofTransaction: SafeProofTransaction | undefined;
  nonce: string;
  chainId: number | undefined;
}

/** Outcome of asking a Safe to execute the proof transaction. */
type ProofSubmission =
  | { ok: true; result: SubmitResult; lateSafeTxHash: Promise<string> | null }
  | { ok: false; error: string };

/**
 * Asks the Safe to execute the proof transaction and submits it. The Safe
 * answers with its safeTxHash once an owner has created it; when that takes
 * longer than the wait, the designation is handed to the server without it
 * and the late hash is returned so it can be passed on.
 * @param args - Provider, Safe, proof call, nonce and chain
 * @returns The submit result, or an error message
 */
async function proveWithTransaction(
  args: ProveWithTransactionArgs,
): Promise<ProofSubmission> {
  if (!args.proofTransaction || !isJsonRpcSender(args.provider)) {
    return { ok: false, error: PROOF_TRANSACTION_UNAVAILABLE_MESSAGE };
  }
  const sending = sendSafeProofTransaction(
    args.provider,
    args.safeAddress,
    args.proofTransaction,
  );
  let safeTxHash: string | undefined;
  let lateSafeTxHash: Promise<string> | null = null;
  try {
    const waited = await waitForSignature(sending);
    if (waited.status === "signed") {
      safeTxHash = waited.signature;
    } else {
      lateSafeTxHash = sending;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Transaction failed";
    Logger.warn("Safe proof transaction was not created", { message });
    if (isNoSafeSignerError(message)) {
      return { ok: false, error: NO_SAFE_SIGNER_MESSAGE };
    }
    return {
      ok: false,
      error: message.toLowerCase().includes("reject")
        ? "The confirmation transaction was rejected"
        : message,
    };
  }
  const submitted = await submitSafeTxProof(
    args.nonce,
    args.chainId,
    safeTxHash,
  );
  if (!submitted.ok) return { ok: false, error: submitted.error };
  return { ok: true, result: submitted.data, lateSafeTxHash };
}

/**
 * Drives the wallet-designation state machine from the charity portal UI.
 * Wraps the request-nonce → sign → submit flow with optional Safe polling.
 * @returns Phase, error, candidate address, and the start/recheck/reset controls.
 */
export function useWalletDesignation(): UseWalletDesignationResult {
  const { signer, address, isConnected, provider, chainId } = useWeb3();
  const [phase, setPhase] = useState<DesignationPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [candidateAddress, setCandidateAddress] = useState<string | null>(null);
  const [isContractWallet, setIsContractWallet] = useState(false);
  const [designationChainId, setDesignationChainId] = useState<number | null>(
    null,
  );
  const [proofMethod, setProofMethod] = useState<"signature" | "transaction">(
    "signature",
  );
  // Bumped on every start/reset so a late Safe signature from an abandoned
  // attempt cannot change the state of a newer one.
  const attemptRef = useRef(0);
  useEffect(
    () => () => {
      attemptRef.current += 1;
    },
    [],
  );

  /** Returns the flow to idle and drops any late Safe signature. */
  const reset = useCallback(() => {
    attemptRef.current += 1;
    setPhase("idle");
    setError(null);
    setSentToEmail(null);
    setCandidateAddress(null);
    setIsContractWallet(false);
    setDesignationChainId(null);
    setProofMethod("signature");
  }, []);

  /**
   * Requests a nonce, collects the connected wallet's signature and submits it.
   * @param charityProfileId - Charity profile being designated
   */
  const start = useCallback(
    async (charityProfileId: string) => {
      if (!isConnected || !signer || !address) {
        setError("Connect a wallet first");
        setPhase("error");
        return;
      }
      const attempt = attemptRef.current + 1;
      attemptRef.current = attempt;
      setError(null);
      setCandidateAddress(address);
      setProofMethod("signature");

      setPhase("requesting_nonce");

      // A Safe is a contract on one chain: find out which kind of wallet this
      // is before asking the server for the message to sign. When the code
      // can't be read, treat the wallet like a Safe for the wait (a standard
      // wallet still signs within it) and let the server check the chain.
      const kind = await readWalletKind(chainId, address, provider);
      const contractWallet = kind === "contract";
      const mayBeContract = kind !== "eoa";
      setIsContractWallet(contractWallet);
      if (contractWallet && !isSafeDesignationChain(chainId)) {
        setError(
          "Your Safe is connected on a network Give Protocol does not support yet. Connect it on Base, Ethereum, Arbitrum, Polygon, Avalanche or Optimism.",
        );
        setPhase("error");
        return;
      }
      // Standard wallets sign for every chain at once, so they keep the
      // default (Base). Contract wallets name the chain they live on.
      const nonceChainId =
        mayBeContract && isSafeDesignationChain(chainId) && chainId !== null
          ? chainId
          : undefined;
      setDesignationChainId(nonceChainId ?? null);

      const nonceResult = await requestNonce(
        charityProfileId,
        address,
        nonceChainId,
      );
      if (!nonceResult.ok) {
        setError(nonceResult.error);
        setPhase("error");
        return;
      }

      /** Checks whether this designation attempt is still the active one. */
      const isCurrent = (): boolean => attemptRef.current === attempt;
      /** Advances the designation phase once a late Safe answer is verified. */
      const markVerified = (): void => setPhase("pending_email");

      setPhase("awaiting_signature");
      const signed = await collectSignature(
        signer,
        nonceResult.data.message,
        mayBeContract,
      );
      if (!signed.ok) {
        await handleSigningFailure(
          signed,
          {
            provider,
            safeAddress: address,
            proofTransaction: nonceResult.data.proofTransaction,
            nonce: nonceResult.data.nonce,
            chainId: nonceChainId,
          },
          {
            charityProfileId,
            isCurrent,
            onVerified: markVerified,
            setError,
            setPhase,
            setSentToEmail,
          },
          setProofMethod,
        );
        return;
      }
      const { signature, lateSafeSignature } = signed;

      setPhase("submitting");
      const submitResult = await submitSignature(
        nonceResult.data.nonce,
        signature,
        nonceChainId,
      );
      if (!submitResult.ok) {
        setError(submitResult.error);
        setPhase("error");
        return;
      }

      if (submitResult.data.status === "pending_email_confirmation") {
        setSentToEmail(submitResult.data.sentToEmail ?? null);
        setPhase("pending_email");
        return;
      }

      setPhase("pending_safe");
      if (lateSafeSignature) {
        // When the last owner signs while this page is open, Safe{Wallet}
        // returns the combined signature here: pass it to the server.
        lateSafeSignature
          .then((lateSignature) =>
            forwardLateSafeSignature(
              charityProfileId,
              lateSignature,
              isCurrent,
              markVerified,
            ),
          )
          .catch((err: unknown) => {
            // The request expired or was closed. The owners can still finish
            // in Safe{Wallet}; "Re-check now" picks their signature up.
            Logger.info("Safe signature request ended without a signature", {
              error: err,
            });
          });
      }
    },
    [isConnected, signer, address, provider, chainId],
  );

  /**
   * Asks the server to re-check a pending Safe signature.
   * @param charityProfileId - Charity profile being designated
   */
  const recheck = useCallback(async (charityProfileId: string) => {
    const result = await recheckPending(charityProfileId);
    if (!result.ok) {
      setError(result.error);
      setPhase("error");
      return;
    }
    const verified = result.data.results.find((r) => r.outcome === "verified");
    if (verified) {
      // Server has already sent the email; ask user to check inbox.
      setPhase("pending_email");
    }
    const expired = result.data.results.find((r) => r.outcome === "expired");
    if (expired && !verified) {
      setError(
        "The Safe approval window expired before enough owners approved. Please restart.",
      );
      setPhase("error");
    }
    // Otherwise: still_pending — leave phase as 'pending_safe'.
  }, []);

  return {
    phase,
    error,
    sentToEmail,
    candidateAddress,
    isContractWallet,
    designationChainId,
    proofMethod,
    start,
    recheck,
    reset,
  };
}
