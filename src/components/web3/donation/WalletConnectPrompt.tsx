import React, { useCallback, useState } from "react";
import { AlertCircle, Wallet } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { WalletModal } from "@/components/web3/WalletModal/WalletModal";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { useTranslation } from "@/hooks/useTranslation";
import { useUnifiedWallets } from "@/hooks/useWallet";
import { isWalletConnectionCancelled } from "@/lib/wallets/errors";
import type { ChainType, UnifiedWalletProvider } from "@/types/wallet";
import { setPreferredPaymentMethod } from "@/utils/givingPreference";
import { Logger } from "@/utils/logger";

interface WalletConnectPromptProps {
  /** Localized prompt explaining why a wallet connection is needed. */
  message: string;
}

/**
 * Mobile-friendly wallet connection prompt rendered inside donation forms when no
 * EVM wallet is connected. Opens the unified two-step {@link WalletModal} (supporting
 * WalletConnect, mobile wallet deep-links, and injected browser wallets) rather than
 * calling `window.ethereum` directly.
 * @param props - Component props
 * @returns Prompt card and portaled wallet modal
 */
export const WalletConnectPrompt: React.FC<WalletConnectPromptProps> = ({
  message,
}) => {
  const { t } = useTranslation();
  const { wallets: unifiedWallets } = useUnifiedWallets();
  const multiChain = useMultiChainContext();
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const handleOpenModal = useCallback(() => {
    setConnectionError(null);
    setShowWalletModal(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setShowWalletModal(false);
  }, []);

  const handleConnect = useCallback(
    async (wallet: UnifiedWalletProvider, chainType: ChainType) => {
      try {
        setConnectionError(null);
        await multiChain.connect(wallet, chainType);
        setPreferredPaymentMethod("crypto");
        setShowWalletModal(false);
        Logger.info("Wallet connected from donation modal", {
          wallet: wallet.name,
          chainType,
        });
      } catch (err) {
        if (isWalletConnectionCancelled(err)) {
          throw err;
        }
        const errMessage =
          err instanceof Error ? err.message : "Failed to connect wallet";
        setConnectionError(errMessage);
        Logger.error("Donation wallet connection failed", {
          wallet: wallet.name,
          chainType,
          error: err,
        });
        throw err;
      }
    },
    [multiChain],
  );

  const isNonEvmConnected =
    multiChain.isConnected && multiChain.activeChainType !== "evm";

  return (
    <>
      <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50/80 dark:bg-slate-800/60 p-5 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400">
          <Wallet className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="text-base font-medium text-gray-900 dark:text-white">
          {message}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t(
            "donation.wallet.connectHelper",
            "Supports WalletConnect, mobile wallet apps, and browser wallets.",
          )}
        </p>
        {isNonEvmConnected && (
          <p
            role="status"
            className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
          >
            {t(
              "donation.wallet.evmRequired",
              "On-chain donations require an EVM network. Connect an EVM wallet to continue.",
            )}
          </p>
        )}
        {connectionError && (
          <div
            role="alert"
            className="flex items-center justify-center gap-2 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{connectionError}</span>
          </div>
        )}
        <div className="pt-1">
          <Button
            type="button"
            onClick={handleOpenModal}
            className="min-h-[48px] w-full sm:w-auto px-6 font-semibold"
          >
            {t("modal.connect.title", "Connect Wallet")}
          </Button>
        </div>
      </div>

      <WalletModal
        isOpen={showWalletModal}
        onClose={handleCloseModal}
        wallets={unifiedWallets}
        onConnect={handleConnect}
        initialChainType="evm"
      />
    </>
  );
};
