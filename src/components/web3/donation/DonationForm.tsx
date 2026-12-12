import React, { useState, useCallback, useMemo, useRef } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import { Button } from "@/components/ui/Button";
import { getDonationAmountError, validateAmount } from "@/utils/validation";
import { useDonation, DonationType } from "@/hooks/web3/useDonation";
import { useDonationBalance } from "@/hooks/web3/useDonationBalance";
import { useGasEstimate } from "@/hooks/web3/useGasEstimate";
import { useToast } from "@/contexts/ToastContext";
import { useAuth } from "@/contexts/AuthContext";
import { Logger } from "@/utils/logger";
import { TokenSelector } from "./TokenSelector";
import { DualAmountInput } from "./DualAmountInput";
import { FiatPresets } from "./FiatPresets";
import { GasEstimateDisplay } from "./GasEstimateDisplay";
import { NetworkFundsSuggestion } from "./NetworkFundsSuggestion";
import { getDisplaySymbol, toDisplayToken } from "@/utils/donationTokens";
import { getERC20TokensForChain, type TokenConfig } from "@/config/tokens";
import { CHAIN_IDS } from "@/config/contracts";
import { useCurrencyContext } from "@/contexts/CurrencyContext";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { ART9_DONATION_CONSENT } from "@/constants/donationConsent";
import { useTranslation } from "@/hooks/useTranslation";
import { usePlatformConfig } from "@/hooks/usePlatformConfig";
import { supabase } from "@/lib/supabase";

interface DonationFormProps {
  charityAddress: string;
  charityName: string;
  onSuccess?: () => void;
}

/**
 * Form component for making donations to charities
 * @function DonationForm
 * @description Comprehensive donation form that supports both native and ERC20 token donations.
 * Includes wallet connection check, donation type selection, amount validation, and transaction processing.
 * @param {Object} props - Component props
 * @param {string} props.charityAddress - The blockchain address of the charity to receive the donation
 * @param {string} props.charityName - Display name of the charity (used in consent statement)
 * @param {function} [props.onSuccess] - Optional callback function called after successful donation submission
 * @returns {React.ReactElement} Complete donation form with type selection, amount input, and submit functionality
 * @example
 * ```tsx
 * <DonationForm
 *   charityAddress="0x1234...abcd"
 *   charityName="Example Charity"
 *   onSuccess={() => refreshDonationList()}
 * />
 * ```
 */
export function DonationForm({
  charityAddress,
  charityName,
  onSuccess,
}: DonationFormProps) {
  const [hasMounted, setHasMounted] = useState(false);
  React.useEffect(() => {
    setHasMounted(true);
  }, []);

  const { isConnected, connect, chainId } = useWeb3();
  const {
    donate,
    loading,
    approving,
    wrapping = false,
    error: donationError,
  } = useDonation();
  const { showToast, dismissToast } = useToast();
  const { user } = useAuth();
  const { t, language } = useTranslation();
  const { supportedTokens } = usePlatformConfig();
  const { convertToFiat } = useCurrencyContext();
  const pendingToastIdRef = useRef<string | null>(null);
  const [art9Consented, setArt9Consented] = useState(false);

  // Get ERC20 tokens for the current chain, filtered by admin-enabled tokens.
  // supportedTokens is null while loading or on fetch error — show all.
  const availableTokens = useMemo(() => {
    const tokens = getERC20TokensForChain(chainId ?? CHAIN_IDS.BASE);
    if (!supportedTokens) return tokens;
    return tokens.filter((tk) => supportedTokens.includes(tk.symbol));
  }, [chainId, supportedTokens]);

  const [amount, setAmount] = useState(0);
  const [selectedToken, setSelectedToken] = useState<TokenConfig>(
    availableTokens[0],
  );
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const {
    balance,
    tokenBalance,
    canWrapNative,
    isLoading: isLoadingBalance,
  } = useDonationBalance(selectedToken);
  const displaySymbol = getDisplaySymbol(selectedToken);
  const displayToken = useMemo(
    () => toDisplayToken(selectedToken),
    [selectedToken],
  );
  // ETH option: the part of the amount not covered by WETH is wrapped first.
  const needsWrap =
    canWrapNative &&
    amount > 0 &&
    tokenBalance !== null &&
    amount > tokenBalance;

  const donationAmountUsd = useMemo(() => {
    if (amount <= 0) return null;
    const usd = convertToFiat(amount, selectedToken.coingeckoId);
    return usd > 0 ? usd : null;
  }, [amount, selectedToken.coingeckoId, convertToFiat]);

  const {
    gasEstimate,
    isLoading: isLoadingGas,
    gasRatio,
    isHighGasRatio,
  } = useGasEstimate(donationAmountUsd);

  // Reset selected token when chain changes
  React.useEffect(() => {
    if (
      availableTokens.length > 0 &&
      !availableTokens.includes(selectedToken)
    ) {
      setSelectedToken(availableTokens[0]);
      setAmount(0);
    }
  }, [availableTokens, selectedToken]);

  const handleAmountChange = useCallback((newAmount: number) => {
    setAmount(newAmount);
  }, []);

  const handleTokenSelect = useCallback((token: TokenConfig) => {
    setSelectedToken(token);
    setAmount(0); // Reset amount when token changes
  }, []);

  const handleArt9ConsentChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setArt9Consented(e.target.checked);
    },
    [],
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");

      if (!charityAddress) {
        setError("Charity address is missing");
        return;
      }

      // GIV-984: 0 < amount <= 1,000,000 on the crypto path too
      const amountError = getDonationAmountError(amount);
      if (amountError) {
        setError(amountError);
        return;
      }

      // Art. 9(2)(a) explicit consent gate (GIV-655)
      if (!art9Consented) {
        setError(
          t(
            "donation.art9Consent.required",
            "You must consent to donation data processing to proceed.",
          ),
        );
        return;
      }

      // Validate balance
      if (balance !== null && amount > balance) {
        setError(
          `Insufficient balance. You only have ${balance.toFixed(6)} ${displaySymbol} available.`,
        );
        return;
      }

      const toastId = showToast({
        type: "info",
        title: "Transaction submitted",
        message: "Waiting for on-chain confirmation\u2026",
        persistent: true,
      });
      pendingToastIdRef.current = toastId;

      try {
        // All donations are ERC20 tokens (native tokens not supported by contract)
        await donate({
          charityAddress,
          amount: amount.toString(),
          type: DonationType._TOKEN,
          _tokenAddress: selectedToken.address,
          wrapNativeIfNeeded: canWrapNative,
        });

        // Art. 9(2)(a) consent record — RLS-guarded authenticated insert (GIV-655)
        if (user?.id) {
          const { error: consentErr } = await supabase
            .from("donation_consents")
            .insert({
              user_id: user.id,
              charity_wallet_address: charityAddress,
              donation_type: "crypto",
              consent_text_version: ART9_DONATION_CONSENT.version,
              locale: language,
            });
          if (consentErr) {
            Logger.error("Failed to write Art.9 donation consent", {
              error: consentErr,
            });
          }
        }

        if (pendingToastIdRef.current) {
          dismissToast(pendingToastIdRef.current);
          pendingToastIdRef.current = null;
        }
        showToast({
          type: "success",
          title: "Donation confirmed",
          message: "Your contribution is recorded on-chain.",
        });

        setSuccessMessage(`Successfully donated ${amount} ${displaySymbol}!`);
        setAmount(0);

        setTimeout(() => {
          setSuccessMessage("");
          onSuccess?.();
        }, 3000);

        Logger.info("Donation submitted", {
          charity: charityAddress,
          amount,
          token: selectedToken.symbol,
        });
      } catch (err) {
        if (pendingToastIdRef.current) {
          dismissToast(pendingToastIdRef.current);
          pendingToastIdRef.current = null;
        }
        const errMsg =
          err instanceof Error ? err.message : "Failed to process donation";
        showToast({ type: "error", title: "Donation failed", message: errMsg });
        setError(errMsg);
      }
    },
    [
      amount,
      art9Consented,
      t,
      balance,
      charityAddress,
      selectedToken,
      displaySymbol,
      canWrapNative,
      donate,
      onSuccess,
      showToast,
      dismissToast,
      user,
      language,
    ],
  );

  if (!hasMounted) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-gray-500 dark:text-gray-400">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent mb-3" />
        <p className="text-sm">Loading wallet...</p>
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="text-center">
        <p className="mb-4 text-gray-600">Connect your wallet to donate</p>
        <Button onClick={connect}>Connect Wallet</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {(error || donationError) && (
        <div className="flex items-center gap-2 p-4 bg-red-50 border-2 border-red-200 text-red-700 rounded-xl animate-fadeIn">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">{error || donationError}</p>
        </div>
      )}

      {successMessage && (
        <div className="flex items-center gap-2 p-4 bg-green-50 border-2 border-green-200 text-green-700 rounded-xl animate-fadeIn">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">{successMessage}</p>
        </div>
      )}

      <NetworkFundsSuggestion />

      <TokenSelector
        selectedToken={selectedToken}
        onSelectToken={handleTokenSelect}
        walletBalance={balance ?? undefined}
        isLoadingBalance={isLoadingBalance}
        availableTokens={availableTokens}
      />

      <FiatPresets
        selectedToken={displayToken}
        onAmountSelect={handleAmountChange}
      />

      <DualAmountInput
        token={displayToken}
        value={amount}
        onChange={handleAmountChange}
        maxBalance={balance ?? undefined}
      />

      <GasEstimateDisplay
        gasEstimate={gasEstimate}
        isLoading={isLoadingGas}
        gasRatio={gasRatio}
        isHighGasRatio={isHighGasRatio}
        isHighGasChain={gasEstimate?.isHighGasChain ?? false}
      />

      {/* Art. 9(2)(a) donation consent gate (GIV-655) */}
      <label className="flex items-start gap-3 cursor-pointer select-none">
        <input
          id="art9-consent"
          type="checkbox"
          checked={art9Consented}
          onChange={handleArt9ConsentChange}
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
          aria-required="true"
        />
        <span className="text-sm text-gray-700 dark:text-gray-300">
          {t(
            "donation.art9Consent.statement",
            ART9_DONATION_CONSENT.statement,
            {
              charity: charityName,
            },
          )}
        </span>
      </label>

      {/* Two-step approval/donation progress (MVP-SEC-04), plus a wrap step
          when ETH must become WETH first */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {needsWrap && (
          <>
            <span
              className={
                wrapping
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-gray-500 dark:text-gray-400"
              }
            >
              {t("donation.wrap.step", "Wrap {{native}}", {
                native: displaySymbol,
              })}
            </span>
            <span className="text-gray-300 dark:text-gray-600">→</span>
          </>
        )}
        <span
          className={
            approving
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-gray-500 dark:text-gray-400"
          }
        >
          1. {t("donation.approval.step.approve", "Approve")}
        </span>
        <span className="text-gray-300 dark:text-gray-600">→</span>
        <span
          className={
            loading && !approving
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-gray-500 dark:text-gray-400"
          }
        >
          2. {t("donation.approval.step.send", "Send donation")}
        </span>
      </div>

      {needsWrap && tokenBalance !== null && (
        <p className="text-xs text-gray-600 dark:text-gray-300">
          {t(
            "donation.wrap.explainer",
            "Donations are sent as {{wrapped}}, the token form of {{native}}. Your wallet will first ask you to wrap {{amount}} {{native}} into {{wrapped}}. Wrapping is 1:1 and costs only a network fee.",
            {
              wrapped: selectedToken.symbol,
              native: displaySymbol,
              amount: (amount - tokenBalance).toFixed(6),
            },
          )}
        </p>
      )}

      {/* Exact-amount approval security note (MVP-SEC-04) */}
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {t(
          "donation.approval.securityNote",
          "For your security, only the exact donation amount is approved — never unlimited token access.",
        )}
      </p>

      <Button
        type="submit"
        disabled={
          loading ||
          approving ||
          wrapping ||
          !validateAmount(amount) ||
          !art9Consented ||
          isLoadingBalance ||
          (balance !== null && amount > balance)
        }
        fullWidth
        size="lg"
        icon={
          loading || approving || wrapping ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : undefined
        }
        className="font-bold text-lg shadow-xl hover:shadow-2xl"
      >
        {(() => {
          if (wrapping)
            return t("donation.wrap.inProgress", "Wrapping {{native}}...", {
              native: displaySymbol,
            });
          if (approving) return "Approving Token...";
          if (loading) return "Processing Donation...";
          if (successMessage) return "Donation Successful!";
          if (isLoadingBalance) return "Loading Balance...";
          return "Donate Now";
        })()}
      </Button>
    </form>
  );
}
