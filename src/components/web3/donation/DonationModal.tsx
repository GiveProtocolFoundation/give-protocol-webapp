import React, {
  useCallback,
  useReducer,
  useMemo,
  useState,
  useEffect,
} from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { X, CheckCircle2, Calendar, Zap } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { isCardCheckoutOpen } from "@/config/cardCheckout";
import { cn } from "@/utils/cn";

// Components
import { PostDonationShare } from "@/components/social/PostDonationShare";
import { DonationForm, type DonatedAmount } from "./DonationForm";
import { ScheduledDonationForm } from "./ScheduledDonationForm";
import { CardGift } from "./CardGift";
import { PaymentMethodToggle } from "./PaymentMethodToggle";
import { DonationFrequencyToggle } from "./DonationFrequencyToggle";
import { TrustSignals } from "./TrustSignals";

// Types
import type {
  PaymentMethod,
  DonationFrequency,
  DonationResult,
  DonationModalState,
  DonationModalAction,
} from "./types/donation";
import type { CharityWallet } from "@/types/charityWallet";
import { WalletTypeBadge } from "@/components/charity/WalletTypeBadge";
import { getERC20TokensForChain, type TokenConfig } from "@/config/tokens";
import { getDisplaySymbol } from "@/utils/donationTokens";
import {
  CHAIN_IDS,
  getDonationDeployment,
  type ChainId,
} from "@/config/contracts";
import { findRecipient } from "@/checkout/gift";
import { useWeb3 } from "@/contexts/Web3Context";
import { useRegisterDonationActive } from "@/lib/consent/DonationActiveContext";
import {
  type FiatCurrencyConfig,
  getFiatCurrencyByCode,
} from "@/config/fiatCurrencies";

/** Shared modal overlay + card shell with close button */
function ModalShell({
  onClose,
  children,
  dark,
}: {
  onClose: () => void;
  children: React.ReactNode;
  dark?: boolean;
}): React.ReactElement {
  const { t } = useTranslation();
  const content = (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 z-50 animate-fadeIn overflow-y-auto">
      <Card
        className={cn(
          "w-full max-w-md relative shadow-2xl rounded-2xl animate-slideIn my-4 sm:my-8",
          dark && "dark:bg-slate-900",
        )}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors z-10 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm rounded-full p-2.5 sm:p-1 hover:bg-white dark:hover:bg-slate-700"
          aria-label={t("modal.closeAriaLabel")}
        >
          <X className="h-6 w-6" />
        </button>
        {children}
      </Card>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(content, document.body) as React.ReactElement;
  }
  return content;
}

/** Success confirmation content */
function SuccessContent({
  result,
  charityName,
  onClose,
  primaryWallet,
}: {
  result: DonationResult;
  charityName: string;
  onClose: () => void;
  primaryWallet?: CharityWallet | null;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div className="p-5 sm:p-8 text-center">
      <div className="w-16 h-16 mx-auto mb-4 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center">
        <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
      </div>
      <h2 className="text-2xl font-semibold text-gray-900 dark:text-white mb-2">
        {t("modal.donation.successTitle")}
      </h2>
      <p className="text-gray-600 dark:text-gray-400 mb-4">
        {result.isRecurring
          ? t("modal.donation.donationProcessedRecurring", {
              amount: `${result.amount} ${result.currency}`,
              charityName,
            })
          : t("modal.donation.donationProcessedOneTime", {
              amount: `${result.amount} ${result.currency}`,
              charityName,
            })}
      </p>
      {primaryWallet && primaryWallet.wallet_type !== "eoa" && (
        <div className="flex justify-center mb-4">
          <WalletTypeBadge
            walletType={primaryWallet.wallet_type}
            signerThreshold={primaryWallet.signer_threshold}
            signerCount={primaryWallet.signer_count}
            custodianName={primaryWallet.custodian_name}
          />
        </div>
      )}
      {result.isRecurring && (
        <p className="text-sm text-emerald-600 dark:text-emerald-400 mb-4">
          {t("modal.donation.recurringNote")}
        </p>
      )}
      <PostDonationShare charityName={charityName} />
      <Button onClick={onClose} className="mt-6" fullWidth>
        {t("modal.donation.done")}
      </Button>
    </div>
  );
}

interface DonationModalProps {
  /** Display name of the charity */
  charityName: string;
  /** Blockchain address of the charity */
  charityAddress: string;
  /** Charity page id; card gifts need this or a fund id */
  charityId?: string;
  /** Portfolio fund id; the gift then goes to Give Protocol Foundation */
  fundId?: string;
  /** Donation frequency - determines modal mode */
  frequency: DonationFrequency;
  /** Callback when modal is closed */
  onClose: () => void;
  /** Optional callback after successful donation */
  onSuccess?: (_result: DonationResult) => void;
  /** Optional primary wallet record for displaying wallet-type badge */
  primaryWallet?: CharityWallet | null;
  /** False when the charity has no usable wallet: card only (default true) */
  cryptoAvailable?: boolean;
}

/** Entry options that decide which payment method the modal opens on. */
interface InitialSelection {
  frequency: DonationFrequency;
  cryptoAvailable: boolean;
  cardAvailable: boolean;
}

/**
 * Creates the initial reducer state for the donation modal. Monthly gifts are
 * wallet-only for now, so a monthly entry opens on the wallet, or falls back to
 * a one-time card gift when the charity has no usable wallet. The modal also
 * opens on the wallet when card gifts are switched off, and on sample pages,
 * which have no charity or fund for a card gift.
 */
function createInitialState({
  frequency,
  cryptoAvailable,
  cardAvailable,
}: InitialSelection): DonationModalState {
  const isWalletMonthly = frequency === "monthly" && cryptoAvailable;
  return {
    paymentMethod:
      isWalletMonthly || (cryptoAvailable && !cardAvailable)
        ? "crypto"
        : "card",
    frequency: isWalletMonthly ? "monthly" : "once",
    step: "input",
    amount: 0,
    fiatCurrencyCode: "USD",
    result: null,
  };
}

/** Reducer that manages donation modal state transitions for payment method, amount, and processing status. */
function donationReducer(
  state: DonationModalState,
  action: DonationModalAction,
): DonationModalState {
  switch (action.type) {
    case "SET_PAYMENT_METHOD":
      // Card gifts are one-time only, so leaving the wallet drops monthly
      return {
        ...state,
        paymentMethod: action.payload,
        frequency: action.payload === "card" ? "once" : state.frequency,
      };
    case "SET_FREQUENCY":
      return { ...state, frequency: action.payload };
    case "SET_AMOUNT":
      return { ...state, amount: action.payload };
    case "SET_FIAT_CURRENCY":
      // Reset amount when currency changes (presets differ)
      return {
        ...state,
        fiatCurrencyCode: action.payload,
        amount: 0,
      };
    case "START_PROCESSING":
      return { ...state, step: "processing" };
    case "SET_SUCCESS":
      return { ...state, step: "success", result: action.payload };
    default:
      return state;
  }
}

/**
 * Unified donation modal supporting both crypto and card payments
 * @component DonationModal
 * @description Full-featured donation gateway with payment method (card/crypto)
 * and frequency (once/monthly) toggles. The `frequency` prop seeds the initial
 * selection; the user can switch inside the modal. Monthly is offered for
 * wallet gifts only.
 * @param {Object} props - Component props
 * @param {string} props.charityName - Display name of the charity
 * @param {string} props.charityAddress - Blockchain address
 * @param {string} [props.charityId] - Charity page id for card gifts
 * @param {string} [props.fundId] - Portfolio fund id for card gifts
 * @param {DonationFrequency} props.frequency - Initial frequency ('once' or 'monthly'); the user can toggle inside the modal.
 * @param {function} props.onClose - Close callback
 * @param {function} [props.onSuccess] - Success callback
 * @param {boolean} [props.cryptoAvailable] - False when only card gifts are possible
 * @returns {React.ReactElement} Donation modal
 */
export const DonationModal: React.FC<DonationModalProps> = ({
  charityName,
  charityAddress,
  charityId,
  fundId,
  frequency,
  onClose,
  onSuccess,
  primaryWallet,
  cryptoAvailable = true,
}) => {
  const { t } = useTranslation();
  useRegisterDonationActive();
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const recipient = useMemo(
    () => findRecipient({ charityId, fundId }),
    [charityId, fundId],
  );
  const cardAvailable = recipient !== null && isCardCheckoutOpen();
  const { chainId } = useWeb3();
  const [state, dispatch] = useReducer(
    donationReducer,
    { frequency, cryptoAvailable, cardAvailable },
    createInitialState,
  );

  // Get token for fiat presets
  const availableTokens = useMemo(() => {
    return getERC20TokensForChain(chainId ?? CHAIN_IDS.BASE);
  }, [chainId]);

  const [selectedToken, setSelectedToken] = useState<TokenConfig>(
    availableTokens[0],
  );

  // Display-only trust signal: a chain without a configured contract must not
  // crash card gifts.
  const contractAddress = useMemo(() => {
    return getDonationDeployment((chainId ?? CHAIN_IDS.BASE) as ChainId)
      ?.address;
  }, [chainId]);

  // Update selected token when chain changes
  useEffect(() => {
    if (
      availableTokens.length > 0 &&
      !availableTokens.includes(selectedToken)
    ) {
      setSelectedToken(availableTokens[0]);
    }
  }, [availableTokens, selectedToken]);

  // Resolve fiat currency config from state
  const selectedFiatCurrency = useMemo<FiatCurrencyConfig>(() => {
    return (
      getFiatCurrencyByCode(state.fiatCurrencyCode) ?? {
        code: "USD",
        name: "US Dollar",
        symbol: "$",
        processor: "paypal" as const,
        presets: [25, 50, 100, 250],
        minimum: 5,
        enabled: true,
      }
    );
  }, [state.fiatCurrencyCode]);

  // Action handlers
  const handlePaymentMethodChange = useCallback((method: PaymentMethod) => {
    dispatch({ type: "SET_PAYMENT_METHOD", payload: method });
  }, []);

  const handleFrequencyChange = useCallback((next: DonationFrequency) => {
    dispatch({ type: "SET_FREQUENCY", payload: next });
  }, []);

  const handleAmountChange = useCallback((amount: number) => {
    dispatch({ type: "SET_AMOUNT", payload: amount });
  }, []);

  const handleCurrencyChange = useCallback((currency: FiatCurrencyConfig) => {
    dispatch({ type: "SET_FIAT_CURRENCY", payload: currency.code });
  }, []);

  // Success handlers
  /** Shows the confirmation with what the donor actually gave. */
  const showCryptoSuccess = useCallback(
    ({ amount, currency }: DonatedAmount) => {
      const result: DonationResult = {
        transactionId: "crypto-tx", // Actual hash handled by form
        amount,
        currency,
        paymentMethod: "crypto",
        isRecurring: state.frequency === "monthly",
        timestamp: new Date(),
      };
      dispatch({ type: "SET_SUCCESS", payload: result });
      onSuccess?.(result);
    },
    [state.frequency, onSuccess],
  );

  /** Shows the confirmation for a monthly schedule. */
  const handleScheduleSuccess = useCallback(() => {
    showCryptoSuccess({
      amount: state.amount,
      currency: getDisplaySymbol(selectedToken),
    });
  }, [showCryptoSuccess, state.amount, selectedToken]);

  // Modal title based on state and frequency
  const modalTitle = useMemo(() => {
    if (state.step === "success") {
      return t("modal.donation.successTitle");
    }
    return state.frequency === "monthly"
      ? t("modal.donation.supportMonthly", { charityName })
      : t("modal.donation.donateToCharity", { charityName });
  }, [state.step, state.frequency, charityName, t]);

  // Frequency badge component
  const FrequencyBadge = useMemo(() => {
    if (state.frequency === "monthly") {
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 rounded-full text-xs font-semibold">
          <Calendar className="w-3 h-3" />
          {t("modal.donation.monthly")}
        </div>
      );
    }
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded-full text-xs font-semibold">
        <Zap className="w-3 h-3" />
        {t("modal.donation.oneTime")}
      </div>
    );
  }, [state.frequency, t]);

  // Render success state
  if (state.step === "success" && state.result) {
    return (
      <ModalShell onClose={onClose}>
        <SuccessContent
          result={state.result}
          charityName={charityName}
          onClose={onClose}
          primaryWallet={primaryWallet}
        />
      </ModalShell>
    );
  }

  // Main input state
  return (
    <ModalShell onClose={onClose} dark>
      <div className="p-5 sm:p-8 max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-4rem)] overflow-y-auto">
        {/* Header with title and frequency badge */}
        <div className="mb-6 pr-8">
          <h2 className="flex items-center gap-3 mb-2 text-2xl font-semibold text-gray-900 dark:text-white">
            {modalTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {FrequencyBadge}
            {primaryWallet && primaryWallet.wallet_type !== "eoa" && (
              <WalletTypeBadge
                walletType={primaryWallet.wallet_type}
                signerThreshold={primaryWallet.signer_threshold}
                signerCount={primaryWallet.signer_count}
                custodianName={primaryWallet.custodian_name}
              />
            )}
          </div>
        </div>

        {/* Payment Method Toggle */}
        <div className="mb-6">
          <PaymentMethodToggle
            value={state.paymentMethod}
            onChange={handlePaymentMethodChange}
            disabled={state.step === "processing"}
            cryptoDisabled={!cryptoAvailable}
          />
        </div>

        {/* Frequency toggle: monthly gifts are wallet-only for now */}
        {state.paymentMethod === "crypto" && (
          <div className="mb-6">
            <DonationFrequencyToggle
              value={state.frequency}
              onChange={handleFrequencyChange}
              disabled={state.step === "processing"}
            />
          </div>
        )}

        {/* Content based on payment method */}
        <div
          className={cn(
            "transition-opacity duration-200 ease-out",
            state.step === "processing" && "opacity-50 pointer-events-none",
          )}
        >
          {state.paymentMethod === "crypto" && state.frequency === "once" && (
            <DonationForm
              charityAddress={charityAddress}
              charityName={charityName}
              onSuccess={showCryptoSuccess}
            />
          )}
          {state.paymentMethod === "crypto" && state.frequency !== "once" && (
            <ScheduledDonationForm
              charityAddress={charityAddress}
              charityName={charityName}
              onSuccess={handleScheduleSuccess}
              onClose={onClose}
            />
          )}
          {state.paymentMethod !== "crypto" && !isMounted && (
            <div className="flex flex-col items-center justify-center py-12 text-gray-500 dark:text-gray-400">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent mb-3" />
              <p className="text-sm">
                {t("modal.donation.loadingPaymentForm")}
              </p>
            </div>
          )}
          {state.paymentMethod !== "crypto" && isMounted && (
            <CardGift
              recipient={recipient}
              amount={state.amount}
              onAmountChange={handleAmountChange}
              currency={selectedFiatCurrency}
              onCurrencyChange={handleCurrencyChange}
              selectedToken={selectedToken}
            />
          )}
        </div>

        {/* Trust signals */}
        <div className="mt-6">
          <TrustSignals
            paymentMethod={state.paymentMethod}
            contractAddress={contractAddress}
          />
        </div>
      </div>
    </ModalShell>
  );
};
