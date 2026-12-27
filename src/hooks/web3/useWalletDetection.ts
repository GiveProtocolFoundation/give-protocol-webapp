import { useEffect, useState } from "react";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { useWeb3 } from "@/contexts/Web3Context";
import { hasInjectedWallet } from "@/utils/mobileWallet";

/**
 * Synchronously probes whether an injected `window.ethereum` provider or an
 * EIP-6963 multi-injected wallet provider is present in the current browser.
 * Per EIP-6963, installed wallet extensions respond synchronously when
 * `"eip6963:requestProvider"` is dispatched on `window`.
 * @returns True when at least one EVM/browser wallet provider is detected
 */
export function detectBrowserWallet(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (hasInjectedWallet()) {
    return true;
  }

  let announced = false;
  /** Marks detection true when any EIP-6963 wallet announces itself. */
  const handleAnnounce = () => {
    announced = true;
  };

  try {
    window.addEventListener("eip6963:announceProvider", handleAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  } catch {
    // Ignore environments where custom event dispatch is restricted
  } finally {
    window.removeEventListener("eip6963:announceProvider", handleAnnounce);
  }

  return announced;
}

export interface WalletDetectionState {
  /** True when the donor currently has an active connected EVM wallet session. */
  isWalletConnected: boolean;
  /** True when a wallet is connected OR `window.ethereum` / EIP-6963 is present. */
  isWalletDetected: boolean;
}

/**
 * Detects both active wallet connection state and passive browser wallet presence
 * (`window.ethereum` or EIP-6963 `eip6963:announceProvider`), including extensions
 * that announce asynchronously after initial mount.
 * @returns Current wallet connection and detection flags
 */
export function useWalletDetection(): WalletDetectionState {
  const web3 = useWeb3();
  const multiChain = useMultiChainContext();
  const [providerDetected, setProviderDetected] =
    useState<boolean>(detectBrowserWallet);

  useEffect(() => {
    if (providerDetected || typeof window === "undefined") {
      return undefined;
    }

    if (hasInjectedWallet()) {
      setProviderDetected(true);
      return undefined;
    }

    /** Updates state if a wallet extension announces via EIP-6963 after mount. */
    const handleAnnounce = () => {
      setProviderDetected(true);
    };

    window.addEventListener("eip6963:announceProvider", handleAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    return () => {
      window.removeEventListener("eip6963:announceProvider", handleAnnounce);
    };
  }, [providerDetected]);

  const isMultiChainEvmConnected =
    multiChain.isConnected && multiChain.activeChainType === "evm";
  const isWalletConnected = Boolean(
    web3.isConnected || isMultiChainEvmConnected,
  );
  const isWalletDetected = isWalletConnected || providerDetected;

  return { isWalletConnected, isWalletDetected };
}
