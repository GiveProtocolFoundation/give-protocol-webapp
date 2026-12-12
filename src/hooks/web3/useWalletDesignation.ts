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
import {
  isContractWalletCode,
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

  const reset = useCallback(() => {
    attemptRef.current += 1;
    setPhase("idle");
    setError(null);
    setSentToEmail(null);
    setCandidateAddress(null);
    setIsContractWallet(false);
    setDesignationChainId(null);
  }, []);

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
      // is before asking the server for the message to sign.
      let contractWallet = false;
      if (provider) {
        try {
          contractWallet = isContractWalletCode(
            await provider.getCode(address),
          );
        } catch (err) {
          Logger.warn(
            "Could not read wallet code; treating as a standard wallet",
            {
              error: err,
            },
          );
        }
      }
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
        contractWallet && chainId !== null ? chainId : undefined;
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
      let signature: string;
      let lateSafeSignature: Promise<string> | null = null;
      try {
        const signing = signer.signMessage(nonceResult.data.message);
        if (contractWallet) {
          const waited = await waitForSignature(signing);
          if (waited.status === "signed") {
            signature = waited.signature;
          } else {
            signature = PENDING_SAFE_SIGNATURE;
            lateSafeSignature = signing;
          }
        } else {
          signature = await signing;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Signing failed";
        Logger.warn("User cancelled or wallet rejected signature", { message });
        setError(
          message.toLowerCase().includes("reject")
            ? "Signature was rejected"
            : message,
        );
        setPhase("error");
        return;
      }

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
          .then(async (lateSignature) => {
            const result = await recheckPending(
              charityProfileId,
              lateSignature,
            );
            if (attemptRef.current !== attempt || !result.ok) return;
            if (result.data.results.some((r) => r.outcome === "verified")) {
              setPhase("pending_email");
            }
          })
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
