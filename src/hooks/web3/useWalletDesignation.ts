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
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import {
  requestNonce,
  submitSignature,
  recheckPending,
} from "@/services/walletDesignationService";
import { Logger } from "@/utils/logger";
import { readWalletKind } from "@/services/walletCodeReader";
import {
  isSafeDesignationChain,
  PENDING_SAFE_SIGNATURE,
  waitForSignature,
} from "@/utils/safeDesignation";

export type DesignationPhase =
  | "idle"
  | "requesting_nonce"
  | "awaiting_signature"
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
  /** Kick off the flow with the wallet currently connected via Web3Context. */
  start: (_charityProfileId: string) => Promise<void>;
  /** Manually re-check pending Safe signatures for this profile. */
  recheck: (_charityProfileId: string) => Promise<void>;
  /** Reset back to idle (e.g. when closing the modal). */
  reset: () => void;
}

/** Minimal provider surface needed to read a wallet's bytecode. */
interface CodeReader {
  getCode: (_address: string) => Promise<string>;
}

/**
 * Finds out whether the connected account is a smart-contract wallet (Safe).
 * A failed read is treated as a standard wallet so the flow can continue.
 * @param provider - Provider of the connected network, if any
 * @param address - Connected account
 * @returns True for a contract wallet
 */
async function detectContractWallet(
  provider: CodeReader | null | undefined,
  address: string,
): Promise<boolean> {
  if (!provider) return false;
  try {
    return isContractWalletCode(await provider.getCode(address));
  } catch (err) {
    Logger.warn("Could not read wallet code; treating as a standard wallet", {
      error: err,
    });
    return false;
  }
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

/** Outcome of asking the connected wallet to sign the designation message. */
type CollectedSignature =
  | { ok: true; signature: string; lateSafeSignature: Promise<string> | null }
  | { ok: false; error: string };

/**
 * Turns a wallet signing failure into a message for the charity.
 * @param err - Error thrown by the wallet
 * @returns A short explanation
 */
function signingErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : "Signing failed";
  Logger.warn("User cancelled or wallet rejected signature", { message });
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
 * @param contractWallet - Whether the wallet is a smart-contract wallet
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
    return { ok: false, error: signingErrorMessage(err) };
  }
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

/** Shown when the WalletConnect session does not allow message signing. */
export const SIGNING_NOT_ALLOWED_MESSAGE =
  "Your wallet connection does not allow message signing. Disconnect the wallet here, remove the Give Protocol connection in your wallet (in Safe{Wallet}, under WalletConnect), then connect again and retry.";

/** Outcome of asking the connected wallet to sign the designation message. */
type CollectedSignature =
  | { ok: true; signature: string; lateSafeSignature: Promise<string> | null }
  | { ok: false; error: string };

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
    return { ok: false, error: signingErrorMessage(err) };
  }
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

      setPhase("awaiting_signature");
      const signed = await collectSignature(
        signer,
        nonceResult.data.message,
        mayBeContract,
      );
      if (!signed.ok) {
        setError(signed.error);
        setPhase("error");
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
        /** Checks whether this designation attempt is still the active one. */
        const isCurrent = (): boolean => attemptRef.current === attempt;
        /** Advances the designation phase once the late Safe signature is verified. */
        const markVerified = (): void => setPhase("pending_email");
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
        "The Safe signature window expired before threshold was reached. Please restart.",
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
    start,
    recheck,
    reset,
  };
}
