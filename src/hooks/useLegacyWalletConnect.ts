import { useCallback } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { createWalletConnectProvider } from "@/lib/wallets";
import type { WalletProvider } from "@/hooks/useWallet";

/**
 * Connect a wallet chosen from the legacy wallet prompt (post-login modal and reminder banner).
 * Injected wallets connect through Web3Context as before; WalletConnect goes through
 * MultiChainContext, which Web3Context then syncs from.
 * @returns Function that connects the chosen wallet
 */
export function useLegacyWalletConnect(): (
  _wallet: WalletProvider,
) => Promise<void> {
  const { connect } = useWeb3();
  const multiChain = useMultiChainContext();

  return useCallback(
    async (wallet: WalletProvider) => {
      if (wallet.name === "WalletConnect") {
        const walletConnect = createWalletConnectProvider();
        if (!walletConnect) {
          throw new Error("WalletConnect is not configured");
        }
        await multiChain.connect(walletConnect, "evm");
        return;
      }
      await connect(wallet.provider);
    },
    [connect, multiChain],
  );
}
