import React, { useState, useCallback, useMemo, useRef } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import { Button } from "@/components/ui/Button";
import { getDonationAmountError, validateAmount } from "@/utils/validation";
import { useDonation, DonationType } from "@/hooks/web3/useDonation";
import { useDonationTokens } from "@/hooks/web3/useDonationTokens";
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
import { WalletNetworkNotice } from "./WalletNetworkNotice";
import { WalletConnectPrompt } from "./WalletConnectPrompt";
import { getDisplaySymbol, toDisplayToken } from "@/utils/donationTokens";
import { getERC20TokensForChain, type TokenConfig } from "@/config/tokens";
import { CHAIN_IDS } from "@/config/contracts";
import { useCurrencyContext } from "@/contexts/CurrencyContext";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { ART9_DONATION_CONSENT } from "@/constants/donationConsent";
import { useTranslation } from "@/hooks/useTranslation";
import { supabase } from "@/lib/supabase";
import {
  findLimitProblem,
  formatLimit,
  toTokenDecimal,
  type DonationLimits,
  type LimitProblem,
} from "@/utils/donationV3";
import { parseUnits } from "ethers";
import type { TFunction } from "i18next";

interface DonationFormProps {
  charityAddress: string;
  charityName: string;
  onSuccess?: (_gift: DonatedAmount) => void;
}

/** What the donor gave, for the confirmation screen. */
export interface DonatedAmount {
  amount: number;
  currency: string;
}

type Translate = TFunction;

/**
 * Explain which of the contract's limits an amount breaks.
 * @param problem - The broken limit
 * @param decimals - Token decimals
 * @param symbol - Symbol shown to the donor
 * @param t - Translation function
 * @returns Message for the donor
 */
function getLimitMessage(
  problem: LimitProblem,
  decimals: number,
  symbol: string,
  t: Translate,
): string {
  if (problem.reason === "notAccepted") {
    return t(
      "donation.limits.notAccepted",
      "{{token}} donations aren't accepted on this network. Choose another currency.",
      { token: symbol },
    );
  }
  const vars = { limit: formatLimit(problem.limit, decimals), token: symbol };
  if (problem.reason === "belowMinimum") {
    return t(
      "donation.limits.belowMinimum",
      "The minimum donation is {{limit}} {{token}}.",
      vars,
    );
  }
  if (problem.reason === "aboveMaximum") {
    return t(
      "donation.limits.aboveMaximum",
      "The maximum per donation is {{limit}} {{token}}.",
      vars,
    );
  }
  return t(
    "donation.limits.daily",
    "This network has a 24-hour donation limit, and {{limit}} {{token}} of it is left. Try a smaller amount, another currency or another network.",
    vars,
  );
}

interface LimitCheckParams {
  amount: number;
  token: TokenConfig;
  limits: DonationLimits | null;
  symbol: string;
  t: Translate;
}

/**
 * Check the typed amount against the contract's limits.
 * @param params - Amount, currency and its limits (null when unknown)
 * @returns Message for the donor, or null when there is nothing to report
 */
function getLimitError({
  amount,
  token,
  limits,
  symbol,
  t,
}: LimitCheckParams): string | null {
  if (!limits || !validateAmount(amount)) return null;
  const units = parseUnits(
    toTokenDecimal(amount.toString(), token.decimals),
    token.decimals,
  );
  const problem = findLimitProblem(units, limits);
  return problem ? getLimitMessage(problem, token.decimals, symbol, t) : null;
}

interface ContractNoticeProps {
  paused: boolean;
  noCurrencies: boolean;
  limits: DonationLimits | null;
  limitError: string | null;
  decimals: number;
  symbol: string;
  t: Translate;
}

/**
 * What the donation contract allows right now: that it is paused, that it
 * takes no currency here, or the minimum and maximum for the chosen currency.
 * @param props - Contract state and the chosen currency
 * @returns The notice, or null when there is nothing to say
 */
function ContractNotice({
  paused,
  noCurrencies,
  limits,
  limitError,
  decimals,
  symbol,
  t,
}: ContractNoticeProps): React.ReactElement | null {
  if (paused || noCurrencies) {
    return (
      <p role="alert" className="text-sm font-medium text-amber-600">
        {paused
          ? t(
              "donation.limits.paused",
              "Crypto donations are paused right now. Please try again later, or donate by card.",
            )
          : t(
              "donation.limits.noCurrencies",
              "No currencies are open for donations on this network. Try another network, or donate by card.",
            )}
      </p>
    );
  }
  if (limitError) {
    return (
      <p role="alert" className="text-sm font-medium text-red-600">
        {limitError}
      </p>
    );
  }
  if (!limits) return null;
  return (
    <p className="text-xs text-gray-500 dark:text-gray-400">
      {t(
        "donation.limits.range",
        "Minimum {{min}} {{token}}, maximum {{max}} {{token}} per donation.",
        {
          min: formatLimit(limits.minDonation, decimals),
          max: formatLimit(limits.perTxCap, decimals),
          token: symbol,
        },
      )}
    </p>
  );
}

interface ValidationParams {
  charityAddress: string;
  amount: number;
  art9Consented: boolean;
  balance: number | null;
  displaySymbol: string;
  limitError: string | null;
  t: Translate;
}

/**
 * Validates donation form fields prior to submitting a transaction.
 * @param params - Validation inputs
 * @returns Error message string if invalid, or null if valid
 */
function validateDonationSubmission({
  charityAddress,
  amount,
  art9Consented,
  balance,
  displaySymbol,
  limitError,
  t,
}: ValidationParams): string | null {
  if (!charityAddress) {
    return "Charity address is missing";
  }

  // GIV-984: 0 < amount <= 1,000,000 on the crypto path too
  const amountError = getDonationAmountError(amount);
  if (amountError) {
    return amountError;
  }

  // Art. 9(2)(a) explicit consent gate (GIV-655)
  if (!art9Consented) {
    return t(
      "donation.art9Consent.required",
      "You must consent to donation data processing to proceed.",
    );
  }

  if (limitError) {
    return limitError;
  }

  if (balance !== null && amount > balance) {
    return `Insufficient balance. You only have ${balance.toFixed(6)} ${displaySymbol} available.`;
  }

  return null;
}

/**
 * Persists an Art. 9(2)(a) donation consent record for authenticated donors.
 * @param userId - Authenticated user ID
 * @param charityAddress - Charity wallet address
 * @param locale - Active UI language
 */
async function recordArt9Consent(
  userId: string | undefined,
  charityAddress: string,
  locale: string,
): Promise<void> {
  if (!userId) return;
  const { error: consentErr } = await supabase
    .from("donation_consents")
    .insert({
      user_id: userId,
      charity_wallet_address: charityAddress,
      donation_type: "crypto",
      consent_text_version: ART9_DONATION_CONSENT.version,
      locale,
    });
  if (consentErr) {
    Logger.error("Failed to write Art.9 donation consent", {
      error: consentErr,
    });
  }
}

interface SubmitLabelParams {
  wrapping: boolean;
  approving: boolean;
  loading: boolean;
  successMessage: string;
  isLoadingBalance: boolean;
  displaySymbol: string;
  t: Translate;
}

/**
 * Resolves the label for the donation submit button based on current state.
 * @param params - Button state parameters
 * @returns Button label text
 */
function getSubmitButtonLabel({
  wrapping,
  approving,
  loading,
  successMessage,
  isLoadingBalance,
  displaySymbol,
  t,
}: SubmitLabelParams): string {
  if (wrapping) {
    return t("donation.wrap.inProgress", "Wrapping {{native}}...", {
      native: displaySymbol,
    });
  }
  if (approving) return "Approving Token...";
  if (loading) return "Processing Donation...";
  if (successMessage) return "Donation Successful!";
  if (isLoadingBalance) return "Loading Balance...";
  return "Donate Now";
}

interface SubmitDisabledParams {
  isBusy: boolean;
  amount: number;
  art9Consented: boolean;
  isLoadingBalance: boolean;
  balance: number | null;
  /** The contract is paused, takes no currency here, or refuses this amount */
  contractRefuses: boolean;
}

/**
 * Determines whether the donation submit button should be disabled.
 * @param params - Form state relevant to submission eligibility
 * @returns True when submission should be blocked
 */
function isDonationSubmitDisabled({
  isBusy,
  amount,
  art9Consented,
  isLoadingBalance,
  balance,
  contractRefuses,
}: SubmitDisabledParams): boolean {
  if (contractRefuses) return true;
  if (isBusy || isLoadingBalance || !art9Consented || !validateAmount(amount)) {
    return true;
  }
  return balance !== null && amount > balance;
}

interface DonationProgressStepsProps {
  needsWrap: boolean;
  /** The native coin needs no approval, so there is one step */
  isNative: boolean;
  wrapping: boolean;
  approving: boolean;
  loading: boolean;
  tokenBalance: number | null;
  amount: number;
  selectedSymbol: string;
  displaySymbol: string;
  t: Translate;
}

const ACTIVE_STEP_CLASS = "text-emerald-600 dark:text-emerald-400";
const INACTIVE_STEP_CLASS = "text-gray-500 dark:text-gray-400";

/**
 * Displays the multi-step approval, wrap, and donation progress indicator.
 * @param props - Step progress properties
 * @returns Progress indicator and optional wrap explainer
 */
function DonationProgressSteps({
  needsWrap,
  isNative,
  wrapping,
  approving,
  loading,
  tokenBalance,
  amount,
  selectedSymbol,
  displaySymbol,
  t,
}: DonationProgressStepsProps): React.ReactElement | null {
  if (isNative) return null;
  return (
    <>
      {/* Two-step approval/donation progress (MVP-SEC-04), plus a wrap step
          when ETH must become WETH first */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {needsWrap && (
          <>
            <span
              className={wrapping ? ACTIVE_STEP_CLASS : INACTIVE_STEP_CLASS}
            >
              {t("donation.wrap.step", "Wrap {{native}}", {
                native: displaySymbol,
              })}
            </span>
            <span className="text-gray-300 dark:text-gray-600">→</span>
          </>
        )}
        <span className={approving ? ACTIVE_STEP_CLASS : INACTIVE_STEP_CLASS}>
          1. {t("donation.approval.step.approve", "Approve")}
        </span>
        <span className="text-gray-300 dark:text-gray-600">→</span>
        <span
          className={
            loading && !approving ? ACTIVE_STEP_CLASS : INACTIVE_STEP_CLASS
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
              wrapped: selectedSymbol,
              native: displaySymbol,
              amount: (amount - tokenBalance).toFixed(6),
            },
          )}
        </p>
      )}
    </>
  );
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

  const { isConnected, chainId } = useWeb3();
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
  const { convertToFiat } = useCurrencyContext();
  const pendingToastIdRef = useRef<string | null>(null);
  const [art9Consented, setArt9Consented] = useState(false);

  // Currencies the donation contract takes on the current chain
  const {
    tokens: availableTokens,
    getLimits,
    usesV3,
    paused,
    refresh: refreshLimits,
  } = useDonationTokens();

  const [amount, setAmount] = useState(0);
  const [selectedToken, setSelectedToken] = useState<TokenConfig>(
    availableTokens[0] ?? getERC20TokensForChain(chainId ?? CHAIN_IDS.BASE)[0],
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
  const limits = getLimits(selectedToken);
  const limitError = getLimitError({
    amount,
    token: selectedToken,
    limits,
    symbol: displaySymbol,
    t,
  });
  const noCurrencies = usesV3 && availableTokens.length === 0;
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

  const dismissPendingToast = useCallback(() => {
    if (pendingToastIdRef.current) {
      dismissToast(pendingToastIdRef.current);
      pendingToastIdRef.current = null;
    }
  }, [dismissToast]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");

      const validationError = validateDonationSubmission({
        charityAddress,
        amount,
        art9Consented,
        balance,
        displaySymbol,
        limitError,
        t,
      });
      if (validationError) {
        setError(validationError);
        return;
      }

      const toastId = showToast({
        type: "info",
        title: "Transaction submitted",
        message: "Waiting for on-chain confirmation\u2026",
        persistent: true,
      });
      pendingToastIdRef.current = toastId;

      // What reaches the contract: the token cannot carry more decimals
      const sentAmount = toTokenDecimal(
        amount.toString(),
        selectedToken.decimals,
      );

      try {
        // The native coin is only offered where DonationV3 accepts it
        await donate({
          charityAddress,
          amount: sentAmount,
          type: selectedToken.isNative
            ? DonationType._NATIVE
            : DonationType._TOKEN,
          _tokenAddress: selectedToken.address,
          tokenSymbol: displaySymbol,
          wrapNativeIfNeeded: canWrapNative,
        });

        // Art. 9(2)(a) consent record — RLS-guarded authenticated insert (GIV-655)
        await recordArt9Consent(user?.id, charityAddress, language);

        dismissPendingToast();
        showToast({
          type: "success",
          title: "Donation confirmed",
          message: "Your contribution is recorded on-chain.",
        });

        setSuccessMessage(
          `Successfully donated ${sentAmount} ${displaySymbol}!`,
        );
        setAmount(0);
        refreshLimits();

        setTimeout(() => {
          setSuccessMessage("");
          onSuccess?.({
            amount: Number(sentAmount),
            currency: displaySymbol,
          });
        }, 3000);

        Logger.info("Donation submitted", {
          charity: charityAddress,
          amount: sentAmount,
          token: selectedToken.symbol,
        });
      } catch (err) {
        dismissPendingToast();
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
      limitError,
      refreshLimits,
      canWrapNative,
      donate,
      onSuccess,
      showToast,
      dismissPendingToast,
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
      <WalletConnectPrompt
        message={t(
          "donation.wallet.connectOncePrompt",
          "Connect your wallet to donate",
        )}
      />
    );
  }

  const displayedError = error || donationError;
  const isBusy = loading || approving || wrapping;
  const isSubmitDisabled = isDonationSubmitDisabled({
    isBusy,
    amount,
    art9Consented,
    isLoadingBalance,
    balance,
    contractRefuses: paused || noCurrencies || limitError !== null,
  });

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {displayedError && (
        <div className="flex items-center gap-2 p-4 bg-red-50 border-2 border-red-200 text-red-700 rounded-xl animate-fadeIn">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">{displayedError}</p>
        </div>
      )}

      {successMessage && (
        <div className="flex items-center gap-2 p-4 bg-green-50 border-2 border-green-200 text-green-700 rounded-xl animate-fadeIn">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">{successMessage}</p>
        </div>
      )}

      <WalletNetworkNotice />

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

      <ContractNotice
        paused={paused}
        noCurrencies={noCurrencies}
        limits={limits}
        limitError={limitError}
        decimals={selectedToken.decimals}
        symbol={displaySymbol}
        t={t}
      />

      <GasEstimateDisplay
        gasEstimate={gasEstimate}
        isLoading={isLoadingGas}
        gasRatio={gasRatio}
        isHighGasRatio={isHighGasRatio}
        isHighGasChain={gasEstimate?.isHighGasChain ?? false}
      />

      {/* Art. 9(2)(a) donation consent gate (GIV-655) */}
      <label className="flex items-start gap-3 py-1 cursor-pointer select-none">
        <input
          id="art9-consent"
          type="checkbox"
          checked={art9Consented}
          onChange={handleArt9ConsentChange}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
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

      <DonationProgressSteps
        needsWrap={needsWrap}
        isNative={selectedToken.isNative}
        wrapping={wrapping}
        approving={approving}
        loading={loading}
        tokenBalance={tokenBalance}
        amount={amount}
        selectedSymbol={selectedToken.symbol}
        displaySymbol={displaySymbol}
        t={t}
      />

      {/* Exact-amount approval security note (MVP-SEC-04) */}
      {!selectedToken.isNative && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t(
            "donation.approval.securityNote",
            "For your security, only the exact donation amount is approved — never unlimited token access.",
          )}
        </p>
      )}

      <Button
        type="submit"
        disabled={isSubmitDisabled}
        fullWidth
        size="lg"
        icon={isBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : undefined}
        className="font-bold text-lg shadow-xl hover:shadow-2xl"
      >
        {getSubmitButtonLabel({
          wrapping,
          approving,
          loading,
          successMessage,
          isLoadingBalance,
          displaySymbol,
          t,
        })}
      </Button>
    </form>
  );
}
