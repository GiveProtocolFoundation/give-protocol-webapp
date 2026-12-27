/**
 * WalletModal - Main wallet connection modal.
 * Two-step flow: Step 1 is network selection, Step 2 is wallet provider selection.
 */

import React, { useState, useCallback, useMemo, useEffect } from "react";
import { useTranslation } from "@/hooks/useTranslation";
import { AlertCircle, ArrowLeft } from "lucide-react";
import type { ChainType, UnifiedWalletProvider } from "@/types/wallet";
import type { ChainId, ChainConfig } from "@/contexts/ChainContext";
import { useChain } from "@/contexts/ChainContext";
import { WalletOption } from "./WalletOption";
import { NetworkGrid } from "../NetworkGrid";
import { Portal } from "@/components/ui/Portal";
import { DOCS_CONFIG } from "@/config/docs";
import { Logger } from "@/utils/logger";
import { isWalletConnectionCancelled } from "@/lib/wallets/errors";
import {
  getWalletBrowserLinks,
  hasInjectedWallet,
  isMobileBrowser,
} from "@/utils/mobileWallet";

/** Two-step modal flow: network selection then wallet selection. */
type ModalStep = "network" | "wallet";

/** Chain type tab configuration. */
const CHAIN_TABS: { type: ChainType; label: string; activeClass: string }[] = [
  { type: "evm", label: "EVM", activeClass: "bg-blue-600 text-white" },
  { type: "solana", label: "Solana", activeClass: "bg-emerald-600 text-white" },
];

/** Network selection step dialog content. */
const NetworkDialogContent: React.FC<{
  chains: ChainConfig[];
  selectedNetworkId: ChainId | null;
  onNetworkSelect: (_e: React.MouseEvent<HTMLButtonElement>) => void;
  onContinue: () => void;
  onClose: () => void;
}> = ({ chains, selectedNetworkId, onNetworkSelect, onContinue, onClose }) => {
  const { t } = useTranslation();
  return (
    <dialog
      open
      className="relative w-full max-w-md mx-4 max-h-[90dvh] flex flex-col overflow-hidden bg-white/95 dark:bg-surface-raised/95 backdrop-blur-[10px] rounded-2xl shadow-[0_10px_30px_rgba(0,0,0,0.1)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.5)] border border-white/30 dark:border-white/10"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200/50 dark:border-white/10">
        <h3
          id="wallet-modal-title"
          className="text-lg font-semibold text-gray-900 dark:text-white"
        >
          {t("modal.network.title")}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1 w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors text-xl leading-none"
          aria-label={t("modal.close")}
        >
          &times;
        </button>
      </div>

      {/* Network Stack */}
      <div className="px-4 py-4 flex-1 min-h-0 flex flex-col">
        <NetworkGrid
          chains={chains}
          selectedChainId={selectedNetworkId}
          onChainSelect={onNetworkSelect}
          comingSoonCount={0}
          className="flex-1 min-h-0"
        />
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-gray-200/50 dark:border-white/10">
        <button
          type="button"
          onClick={onContinue}
          disabled={selectedNetworkId === null}
          className="w-full min-h-[48px] px-6 py-3 bg-gradient-to-r from-emerald-700 to-teal-700 text-white rounded-xl font-semibold hover:from-emerald-600 hover:to-teal-600 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
        >
          {t("modal.network.nextStep")}
        </button>
        <div className="mt-2 text-center">
          <a
            href={DOCS_CONFIG.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center min-h-[44px] px-2 text-xs text-gray-600 hover:text-gray-800 dark:text-gray-300 dark:hover:text-gray-100 transition-colors"
          >
            {t("modal.network.learnMore")}
          </a>
        </div>
      </div>
    </dialog>
  );
};

/** Dialog content for wallet modal with chain tabs, wallet list, and footer. */
const WalletDialogContent: React.FC<{
  selectedChainType: ChainType;
  chainTabs: typeof CHAIN_TABS;
  onChainTabClick: (_e: React.MouseEvent<HTMLButtonElement>) => void;
  onBack: () => void;
  onClose: () => void;
  isConnecting: boolean;
  error: string | null;
  filteredWallets: UnifiedWalletProvider[];
  connectingWallet: string | null;
  onSelectWallet: (_wallet: UnifiedWalletProvider) => void;
  showWalletBrowserLinks: boolean;
}> = ({
  selectedChainType,
  chainTabs,
  onChainTabClick,
  onBack,
  onClose,
  isConnecting,
  error,
  filteredWallets,
  connectingWallet,
  onSelectWallet,
  showWalletBrowserLinks,
}) => {
  const { t } = useTranslation();
  const walletBrowserLinks = useMemo(
    () =>
      showWalletBrowserLinks && typeof window !== "undefined"
        ? getWalletBrowserLinks(window.location.href)
        : [],
    [showWalletBrowserLinks],
  );
  return (
    <dialog
      open
      className="relative w-full max-w-md mx-4 max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="p-1 w-11 h-11 sm:w-auto sm:h-auto flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            aria-label={t("modal.connect.backAria")}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h3
            id="wallet-modal-title"
            className="text-lg font-semibold text-gray-900 dark:text-white"
          >
            {t("modal.connect.title")}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isConnecting}
          className="p-1 w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors disabled:opacity-50 text-xl leading-none"
          aria-label={t("modal.close")}
        >
          &times;
        </button>
      </div>

      {/* Chain Type Tabs */}
      <div
        className="flex px-6 pt-4 gap-2"
        role="tablist"
        aria-label={t("modal.connect.chainTypeAria")}
      >
        {chainTabs.map(({ type, label, activeClass }) => (
          <button
            key={type}
            role="tab"
            aria-selected={selectedChainType === type}
            data-chain-type={type}
            onClick={onChainTabClick}
            className={`
            min-h-[44px] px-4 py-2.5 text-sm font-medium rounded-lg transition-colors
            ${
              selectedChainType === type
                ? activeClass
                : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
            }
          `}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Error Message */}
      {error !== null && (
        <div className="mx-6 mt-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg flex items-start gap-2">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* Unified Wallet List */}
      <div
        className="px-3 py-4 max-h-96 min-h-0 flex-1 overflow-y-auto space-y-1"
        role="menu"
      >
        {filteredWallets.length === 0 ? (
          <p className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
            {t("modal.connect.noWallets", {
              chainType: selectedChainType.toUpperCase(),
            })}
            <span className="block text-sm text-gray-400 dark:text-gray-500 mt-1">
              {t("modal.connect.tryDifferentChain")}
            </span>
          </p>
        ) : (
          filteredWallets.map((wallet) => (
            <WalletOption
              key={wallet.name}
              wallet={wallet}
              selectedChainType={selectedChainType}
              isConnecting={isConnecting}
              connectingWallet={connectingWallet}
              onSelect={onSelectWallet}
            />
          ))
        )}
      </div>

      {walletBrowserLinks.length > 0 && (
        <div className="px-6 pb-4">
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
            {t(
              "modal.connect.openInWalletBrowser",
              "Trouble returning from your wallet? Open this page in your wallet's browser:",
            )}
          </p>
          <div className="flex gap-2">
            {walletBrowserLinks.map((link) => (
              <a
                key={link.name}
                href={link.href}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center px-3 text-sm font-medium text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700/50 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
              >
                {link.name}
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="px-6 py-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 rounded-b-xl text-center space-y-1">
        <a
          href="https://ethereum.org/en/wallets/find-wallet/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center min-h-[36px] px-2 text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          {t("modal.connect.viewOtherWallets")}
        </a>
        <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
          {t("modal.connect.termsAgreement")}{" "}
          <a
            href="/legal"
            className="inline-block py-1 text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            {t("modal.connect.termsLink")}
          </a>{" "}
          {t("modal.connect.termsPrivacyConnector")}{" "}
          <a
            href="/privacy"
            className="inline-block py-1 text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            {t("modal.connect.privacyLink")}
          </a>
        </p>
      </div>
    </dialog>
  );
};

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallets: UnifiedWalletProvider[];
  onConnect: (
    _wallet: UnifiedWalletProvider,
    _chainType: ChainType,
  ) => Promise<void>;
  initialChainType?: ChainType;
  /** Restricts networks and tabs to these chain types; all when omitted. */
  allowedChainTypes?: ChainType[];
}

/**
 * Full-featured wallet selection modal with a two-step flow:
 * Step 1 — network selection via NetworkGrid.
 * Step 2 — wallet provider selection with chain type filter tabs.
 * @param isOpen - Whether modal is visible
 * @param onClose - Callback to close modal
 * @param wallets - Available wallet providers
 * @param onConnect - Callback when connecting to a wallet
 * @param initialChainType - Initial selected chain type for Step 2 (defaults to EVM)
 * @param allowedChainTypes - Optional restriction of networks and tabs
 */
export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  wallets,
  onConnect,
  initialChainType = "evm",
  allowedChainTypes,
}) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<ModalStep>("network");
  const [selectedNetworkId, setSelectedNetworkId] = useState<ChainId | null>(
    null,
  );
  const [selectedChainType, setSelectedChainType] =
    useState<ChainType>(initialChainType);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { availableChains, selectChain } = useChain();

  // Mainnet chains only for Step 1, limited to the allowed chain types
  const mainnetChains = useMemo(
    () =>
      availableChains.filter(
        (chain) =>
          !chain.isTestnet &&
          (allowedChainTypes === undefined ||
            allowedChainTypes.includes(chain.chainType ?? "evm")),
      ),
    [availableChains, allowedChainTypes],
  );

  const chainTabs = useMemo(
    () =>
      allowedChainTypes === undefined
        ? CHAIN_TABS
        : CHAIN_TABS.filter((tab) => allowedChainTypes.includes(tab.type)),
    [allowedChainTypes],
  );

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setStep("network");
      setSelectedNetworkId(null);
      setSelectedChainType(initialChainType);
      setIsConnecting(false);
      setConnectingWallet(null);
      setError(null);
    }
  }, [isOpen, initialChainType]);

  // Filter wallets by selected chain type, installed first
  const filteredWallets = useMemo(() => {
    const matching = wallets.filter((w) =>
      w.supportedChainTypes.includes(selectedChainType),
    );
    // With no injected wallet (the normal case on a phone), WalletConnect leads.
    const walletConnectFirst = !hasInjectedWallet();
    // Sort: installed wallets first, then alphabetical within each group
    return matching.sort((a, b) => {
      if (walletConnectFirst && a.name !== b.name) {
        if (a.name === "WalletConnect") return -1;
        if (b.name === "WalletConnect") return 1;
      }
      const aInstalled = a.isInstalled() ? 0 : 1;
      const bInstalled = b.isInstalled() ? 0 : 1;
      if (aInstalled !== bInstalled) return aInstalled - bInstalled;
      return a.name.localeCompare(b.name);
    });
  }, [wallets, selectedChainType]);

  // Phones without an injected wallet get links to open the page in a wallet's browser
  const showWalletBrowserLinks = useMemo(
    () =>
      isOpen &&
      selectedChainType === "evm" &&
      isMobileBrowser() &&
      !hasInjectedWallet(),
    [isOpen, selectedChainType],
  );

  const handleNetworkSelect = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const chainIdStr = e.currentTarget.dataset.chainId;
      if (chainIdStr) {
        setSelectedNetworkId(Number(chainIdStr) as ChainId);
      }
    },
    [],
  );

  const handleContinue = useCallback(() => {
    if (selectedNetworkId !== null) {
      selectChain(selectedNetworkId);
      // Determine chain type from selected network config
      const selectedConfig = mainnetChains.find(
        (c) => c.id === selectedNetworkId,
      );
      setSelectedChainType(selectedConfig?.chainType ?? "evm");
      setStep("wallet");
    }
  }, [selectedNetworkId, selectChain, mainnetChains]);

  const handleBack = useCallback(() => {
    setStep("network");
  }, []);

  const handleChainTabClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const chainType = e.currentTarget.dataset.chainType as ChainType;
      if (chainType) {
        setSelectedChainType(chainType);
        setError(null);
      }
    },
    [],
  );

  const handleSelectWallet = useCallback(
    async (wallet: UnifiedWalletProvider) => {
      setIsConnecting(true);
      setConnectingWallet(wallet.name);
      setError(null);

      try {
        await onConnect(wallet, selectedChainType);
        onClose();
      } catch (err) {
        // The donor closed the wallet picker: stay on the wallet list, no error.
        if (isWalletConnectionCancelled(err)) {
          return;
        }
        const message =
          err instanceof Error ? err.message : t("modal.connect.failedConnect");
        setError(message);
        Logger.error("Wallet connection failed in modal", {
          wallet: wallet.name,
          error: err,
        });
      } finally {
        setIsConnecting(false);
        setConnectingWallet(null);
      }
    },
    [onConnect, selectedChainType, onClose, t],
  );

  const handleBackdropClick = useCallback(() => {
    if (!isConnecting) {
      onClose();
    }
  }, [onClose, isConnecting]);

  // Dismiss on Escape
  useEffect(() => {
    if (!isOpen) return undefined;

    /** Dismiss modal on Escape key press. */
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isConnecting) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, isConnecting, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm">
        {/* Backdrop dismiss */}
        <button
          type="button"
          className="absolute inset-0 w-full h-full cursor-default"
          onClick={handleBackdropClick}
          aria-label={t("modal.close")}
          tabIndex={-1}
        />

        {step === "network" ? (
          <NetworkDialogContent
            chains={mainnetChains}
            selectedNetworkId={selectedNetworkId}
            onNetworkSelect={handleNetworkSelect}
            onContinue={handleContinue}
            onClose={onClose}
          />
        ) : (
          <WalletDialogContent
            selectedChainType={selectedChainType}
            chainTabs={chainTabs}
            onChainTabClick={handleChainTabClick}
            onBack={handleBack}
            onClose={onClose}
            isConnecting={isConnecting}
            error={error}
            filteredWallets={filteredWallets}
            connectingWallet={connectingWallet}
            onSelectWallet={handleSelectWallet}
            showWalletBrowserLinks={showWalletBrowserLinks}
          />
        )}
      </div>
    </Portal>
  );
};

export default WalletModal;
