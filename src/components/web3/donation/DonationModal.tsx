import React, {
  useCallback,
  useReducer,
  useMemo,
  useState,
  useEffect,
  useId,
} from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { X, CheckCircle2, Calendar, Zap, Wallet, Info } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  isCardCheckoutOpen,
  isMonthlyCardCheckoutOpen,
} from "@/config/cardCheckout";
import { isScheduledCryptoOpen } from "@/config/scheduledCryptoGifts";
import { ENV } from "@/config/env";
import { cn } from "@/utils/cn";

// Components
import { PostDonationShare } from "@/components/social/PostDonationShare";
import { DonationForm, type DonatedAmount } from "./DonationForm";
import { ScheduledDonationForm } from "./ScheduledDonationForm";
import { WalletNetworkNotice } from "./WalletNetworkNotice";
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
  isCryptoGivingOpen,
  type ChainId,
} from "@/config/contracts";
import { findRecipient } from "@/checkout/gift";
import { useWeb3 } from "@/contexts/Web3Context";
import { useWalletDetection } from "@/hooks/web3/useWalletDetection";
import { useRegisterDonationActive } from "@/lib/consent/DonationActiveContext";
import {
  getPreferredPaymentMethod,
  setPreferredPaymentMethod,
} from "@/utils/givingPreference";
import {
  type FiatCurrencyConfig,
  getFiatCurrencyByCode,
} from "@/config/fiatCurrencies";

/** Subtle secondary link rendered below the Card form when no browser wallet is detected. */
function SecondaryCryptoOption({
  onSelectCrypto,
  label,
}: {
  onSelectCrypto: () => void;
  label: string;
}): React.ReactElement {
  return (
    <div className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-800 text-center">
      <button
        type="button"
        onClick={onSelectCrypto}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium text-gray-500 hover:text-emerald-700 dark:text-gray-400 dark:hover:text-emerald-300 hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors"
      >
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </button>
    </div>
  );
}

/** Inline notice shown inside the modal when a donor tries to select Wallet for a charity without one. */
function WalletUnavailableNotice({
  message,
}: {
  message: string;
}): React.ReactElement {
  return (
    <div
      role="status"
      className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300"
    >
      <Info
        className="h-4 w-4 shrink-0 text-slate-400 mt-0.5"
        aria-hidden="true"
      />
      <p>{message}</p>
    </div>
  );
}

/** Top-right 44x44px close button rendered inside ModalShell. */
function ModalCloseButton({
  onClose,
  disabled,
  label,
}: {
  onClose: () => void;
  disabled: boolean;
  label: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClose}
      disabled={disabled}
      className="absolute top-3 right-3 sm:top-4 sm:right-4 h-11 w-11 inline-flex items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors z-10 bg-white/85 dark:bg-slate-800/85 backdrop-blur-sm rounded-full hover:bg-white dark:hover:bg-slate-700 disabled:opacity-50"
      aria-label={label}
    >
      <X className="h-5 w-5" />
    </button>
  );
}

/** Shared accessible modal overlay + card shell with single scroll container and close button */
function ModalShell({
  onClose,
  children,
  titleId,
  canClose = true,
  dark,
}: {
  onClose: () => void;
  children: React.ReactNode;
  titleId: string;
  canClose?: boolean;
  dark?: boolean;
}): React.ReactElement {
  const { t } = useTranslation();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";

    /** Dismiss the donation modal on Escape unless a nested dialog is open above it. */
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        !canClose ||
        e.defaultPrevented ||
        document.getElementById("wallet-modal-title")
      ) {
        return;
      }
      onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [onClose, canClose]);

  const content = (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 z-50 animate-fadeIn overflow-hidden">
      {canClose && (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={onClose}
          className="absolute inset-0 w-full h-full cursor-default"
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col"
      >
        <Card
          hover={false}
          className={cn(
            "w-full relative shadow-2xl rounded-2xl animate-slideIn flex flex-col flex-1 min-h-0 overflow-hidden",
            dark && "dark:bg-slate-900",
          )}
        >
          <ModalCloseButton
            onClose={onClose}
            disabled={!canClose}
            label={t("modal.closeAriaLabel")}
          />
          {children}
        </Card>
      </div>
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
  titleId,
  primaryWallet,
}: {
  result: DonationResult;
  charityName: string;
  onClose: () => void;
  titleId: string;
  primaryWallet?: CharityWallet | null;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div className="p-5 sm:p-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-8 flex-1 min-h-0 overflow-y-auto overscroll-contain text-center">
      <div className="w-16 h-16 mx-auto mb-4 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center">
        <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
      </div>
      <h2
        id={titleId}
        className="text-2xl font-semibold text-gray-900 dark:text-white mb-2"
      >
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
  monthlyCardAvailable: boolean;
  isWalletConnected: boolean;
  preferredMethod: PaymentMethod | null;
}

/**
 * Resolves the initial payment method according to donor context:
 * 1. Hard availability guards (`!cryptoAvailable` -> card, `!cardAvailable` -> crypto).
 *    With neither, the card step says so.
 * 2. Connected wallet on a network that takes donations defaults to `"crypto"`
 *    (both Once and Monthly).
 * 3. Returning donor with recorded `"crypto"` giving preference defaults to `"crypto"`.
 * 4. All other visitors (unconnected with no giving history or `"card"` preference)
 *    default directly to `"card"` for zero-friction checkout.
 */
function resolveInitialPaymentMethod({
  cryptoAvailable,
  cardAvailable,
  isWalletConnected,
  preferredMethod,
}: Omit<
  InitialSelection,
  "frequency" | "monthlyCardAvailable"
>): PaymentMethod {
  if (!cryptoAvailable) return "card";
  if (!cardAvailable) return "crypto";
  if (isWalletConnected) return "crypto";
  if (preferredMethod === "crypto") return "crypto";
  return "card";
}

/**
 * Whether a payment method can take a monthly gift now
 * @param method - Card or crypto
 * @param monthlyCardAvailable - Whether monthly card gifts are open
 * @returns True when monthly is on offer
 */
function canGiveMonthly(
  method: PaymentMethod,
  monthlyCardAvailable: boolean,
): boolean {
  return method === "crypto" ? isScheduledCryptoOpen() : monthlyCardAvailable;
}

/**
 * Creates the initial reducer state for the donation modal based on wallet
 * connection state, recorded giving preference, and card/monthly availability.
 */
function createInitialState(selection: InitialSelection): DonationModalState {
  const paymentMethod = resolveInitialPaymentMethod(selection);
  const canKeepMonthly = canGiveMonthly(
    paymentMethod,
    selection.monthlyCardAvailable,
  );
  return {
    paymentMethod,
    frequency:
      selection.frequency === "monthly" && canKeepMonthly ? "monthly" : "once",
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
    case "SET_PAYMENT_METHOD": {
      const canKeepMonthly = canGiveMonthly(
        action.payload,
        isMonthlyCardCheckoutOpen(),
      );
      return {
        ...state,
        paymentMethod: action.payload,
        frequency: canKeepMonthly ? state.frequency : "once",
      };
    }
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

const DEFAULT_USD_CURRENCY: FiatCurrencyConfig = {
  code: "USD",
  name: "US Dollar",
  symbol: "$",
  processor: "helcim",
  presets: [25, 50, 100, 250],
  minimum: 5,
  enabled: true,
};

/** Resolves a fiat currency config by code, falling back to USD. */
function resolveFiatCurrency(code: string): FiatCurrencyConfig {
  return getFiatCurrencyByCode(code) ?? DEFAULT_USD_CURRENCY;
}

/** Resolves the modal heading based on step, frequency, and charity name. */
function resolveModalTitle(
  step: DonationModalState["step"],
  frequency: DonationFrequency,
  charityName: string,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (step === "success") {
    return t("modal.donation.successTitle");
  }
  return frequency === "monthly"
    ? t("modal.donation.supportMonthly", { charityName })
    : t("modal.donation.donateToCharity", { charityName });
}

/** Computes which toggle and link controls are visible in the modal header/footer. */
function getModalControlsVisibility({
  isWalletDetected,
  cryptoOpen,
  cardAvailable,
  cryptoAvailable,
  monthlyCardAvailable,
  paymentMethod,
}: {
  isWalletDetected: boolean;
  /** Whether any network takes crypto gifts; if none does, card is the only way */
  cryptoOpen: boolean;
  cardAvailable: boolean;
  cryptoAvailable: boolean;
  monthlyCardAvailable: boolean;
  paymentMethod: PaymentMethod;
}): {
  showPaymentToggle: boolean;
  showFrequencyToggle: boolean;
  showSecondaryCrypto: boolean;
} {
  return {
    showPaymentToggle:
      paymentMethod === "crypto" || (cryptoOpen && isWalletDetected),
    showFrequencyToggle: canGiveMonthly(paymentMethod, monthlyCardAvailable),
    showSecondaryCrypto:
      !isWalletDetected &&
      cardAvailable &&
      cryptoAvailable &&
      paymentMethod === "card",
  };
}

/** Badge indicating whether the current donation flow is one-time or monthly. */
function FrequencyBadge({
  frequency,
}: {
  frequency: DonationFrequency;
}): React.ReactElement {
  const { t } = useTranslation();
  if (frequency === "monthly") {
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
}

/** Modal header displaying the title, frequency badge, and optional wallet-type badge. */
function DonationModalHeader({
  titleId,
  modalTitle,
  frequency,
  primaryWallet,
}: {
  titleId: string;
  modalTitle: string;
  frequency: DonationFrequency;
  primaryWallet?: CharityWallet | null;
}): React.ReactElement {
  return (
    <div className="mb-6 pr-10">
      <h2
        id={titleId}
        className="flex items-center gap-3 mb-2 text-xl sm:text-2xl font-semibold text-gray-900 dark:text-white"
      >
        {modalTitle}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <FrequencyBadge frequency={frequency} />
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
  );
}

/** Segmented payment method control with optional inline unavailable-wallet notice. */
function PaymentMethodSection({
  paymentMethod,
  onChange,
  disabled,
  cryptoAvailable,
  showUnavailableNotice,
  onCryptoUnavailableClick,
  unavailableMessage,
}: {
  paymentMethod: PaymentMethod;
  onChange: (_method: PaymentMethod) => void;
  disabled: boolean;
  cryptoAvailable: boolean;
  showUnavailableNotice: boolean;
  onCryptoUnavailableClick: () => void;
  unavailableMessage: string;
}): React.ReactElement {
  return (
    <div className="mb-6">
      <PaymentMethodToggle
        value={paymentMethod}
        onChange={onChange}
        disabled={disabled}
        cryptoDisabled={!cryptoAvailable}
        onCryptoUnavailableClick={
          !cryptoAvailable ? onCryptoUnavailableClick : undefined
        }
      />
      {showUnavailableNotice && !cryptoAvailable && (
        <WalletUnavailableNotice message={unavailableMessage} />
      )}
    </div>
  );
}

/** Body region that renders the active crypto or card donation form. */
function DonationPaymentBody({
  paymentMethod,
  frequency,
  isMounted,
  isProcessing,
  charityAddress,
  charityName,
  recipient,
  amount,
  onAmountChange,
  selectedFiatCurrency,
  onCurrencyChange,
  selectedToken,
  walletOnClosedNetwork,
  onCryptoSuccess,
  onScheduleSuccess,
  onClose,
}: {
  paymentMethod: PaymentMethod;
  frequency: DonationFrequency;
  isMounted: boolean;
  isProcessing: boolean;
  charityAddress: string;
  charityName: string;
  recipient: ReturnType<typeof findRecipient>;
  amount: number;
  onAmountChange: (_amount: number) => void;
  selectedFiatCurrency: FiatCurrencyConfig;
  onCurrencyChange: (_currency: FiatCurrencyConfig) => void;
  selectedToken: TokenConfig;
  /** The connected wallet is on a network that takes no donations */
  walletOnClosedNetwork: boolean;
  onCryptoSuccess: (_donated: DonatedAmount) => void;
  onScheduleSuccess: () => void;
  onClose: () => void;
}): React.ReactElement {
  const { t } = useTranslation();

  let content: React.ReactElement;
  if (paymentMethod === "crypto" && walletOnClosedNetwork) {
    content = <WalletNetworkNotice />;
  } else if (paymentMethod === "crypto" && frequency === "once") {
    content = (
      <DonationForm
        charityAddress={charityAddress}
        charityName={charityName}
        onSuccess={onCryptoSuccess}
      />
    );
  } else if (paymentMethod === "crypto") {
    content = (
      <ScheduledDonationForm
        charityAddress={charityAddress}
        charityName={charityName}
        onSuccess={onScheduleSuccess}
        onClose={onClose}
      />
    );
  } else if (!isMounted) {
    content = (
      <div className="flex flex-col items-center justify-center py-12 text-gray-500 dark:text-gray-400">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent mb-3" />
        <p className="text-sm">{t("modal.donation.loadingPaymentForm")}</p>
      </div>
    );
  } else {
    content = (
      <CardGift
        recipient={recipient}
        amount={amount}
        onAmountChange={onAmountChange}
        currency={selectedFiatCurrency}
        onCurrencyChange={onCurrencyChange}
        selectedToken={selectedToken}
        frequency={frequency}
      />
    );
  }

  return (
    <div
      className={cn(
        "transition-opacity duration-200 ease-out",
        isProcessing && "opacity-50 pointer-events-none",
      )}
    >
      {content}
    </div>
  );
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
  cryptoAvailable: charityTakesCrypto = true,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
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
  const monthlyCardAvailable = cardAvailable && isMonthlyCardCheckoutOpen();
  const cryptoOpen = isCryptoGivingOpen(ENV.SHOW_TESTNETS);
  const cryptoAvailable = charityTakesCrypto && cryptoOpen;
  const { chainId } = useWeb3();
  const { isWalletConnected, isWalletDetected } = useWalletDetection();
  const walletOnClosedNetwork =
    isWalletConnected &&
    Boolean(chainId) &&
    getDonationDeployment(chainId as ChainId) === null;
  const [state, dispatch] = useReducer(
    donationReducer,
    {
      frequency,
      cryptoAvailable,
      cardAvailable,
      monthlyCardAvailable,
      isWalletConnected: isWalletConnected && !walletOnClosedNetwork,
      preferredMethod: getPreferredPaymentMethod(),
    },
    createInitialState,
  );

  // Get token and contract address for the active chain
  const activeChainId = (chainId ?? CHAIN_IDS.BASE) as ChainId;
  const availableTokens = useMemo(
    () => getERC20TokensForChain(activeChainId),
    [activeChainId],
  );

  const [selectedToken, setSelectedToken] = useState<TokenConfig>(
    availableTokens[0],
  );

  // Display-only trust signal: a chain without a configured contract must not
  // crash card gifts.
  const contractAddress = useMemo(
    () => getDonationDeployment(activeChainId)?.address,
    [activeChainId],
  );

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
  const selectedFiatCurrency = useMemo<FiatCurrencyConfig>(
    () => resolveFiatCurrency(state.fiatCurrencyCode),
    [state.fiatCurrencyCode],
  );

  const [showWalletUnavailableNotice, setShowWalletUnavailableNotice] =
    useState(false);

  // Action handlers
  const handlePaymentMethodChange = useCallback(
    (method: PaymentMethod) => {
      setShowWalletUnavailableNotice(false);
      if (isWalletDetected) {
        setPreferredPaymentMethod(method);
      }
      dispatch({ type: "SET_PAYMENT_METHOD", payload: method });
    },
    [isWalletDetected],
  );

  const handleCryptoUnavailableClick = useCallback(() => {
    setShowWalletUnavailableNotice(true);
  }, []);

  const handleSwitchToCrypto = useCallback(() => {
    dispatch({ type: "SET_PAYMENT_METHOD", payload: "crypto" });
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
      setPreferredPaymentMethod("crypto");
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

  const modalTitle = useMemo(
    () => resolveModalTitle(state.step, state.frequency, charityName, t),
    [state.step, state.frequency, charityName, t],
  );

  const { showPaymentToggle, showFrequencyToggle, showSecondaryCrypto } =
    getModalControlsVisibility({
      isWalletDetected,
      cryptoOpen,
      cardAvailable,
      cryptoAvailable,
      monthlyCardAvailable,
      paymentMethod: state.paymentMethod,
    });
  const isProcessing = state.step === "processing";

  // Render success state
  if (state.step === "success" && state.result) {
    return (
      <ModalShell onClose={onClose} titleId={titleId}>
        <SuccessContent
          result={state.result}
          charityName={charityName}
          onClose={onClose}
          titleId={titleId}
          primaryWallet={primaryWallet}
        />
      </ModalShell>
    );
  }

  // Main input state
  return (
    <ModalShell
      onClose={onClose}
      titleId={titleId}
      canClose={!isProcessing}
      dark
    >
      <div className="p-5 sm:p-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-8 flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <DonationModalHeader
          titleId={titleId}
          modalTitle={modalTitle}
          frequency={state.frequency}
          primaryWallet={primaryWallet}
        />

        {showPaymentToggle && (
          <PaymentMethodSection
            paymentMethod={state.paymentMethod}
            onChange={handlePaymentMethodChange}
            disabled={isProcessing}
            cryptoAvailable={cryptoAvailable}
            showUnavailableNotice={showWalletUnavailableNotice}
            onCryptoUnavailableClick={handleCryptoUnavailableClick}
            unavailableMessage={t(
              "charity.profile.donate.cryptoUnavailable",
              "Wallet donations haven't yet been set up for this charity. You can still give by card.",
            )}
          />
        )}

        {showFrequencyToggle && (
          <div className="mb-6">
            <DonationFrequencyToggle
              value={state.frequency}
              onChange={handleFrequencyChange}
              disabled={isProcessing}
            />
          </div>
        )}

        <DonationPaymentBody
          paymentMethod={state.paymentMethod}
          frequency={state.frequency}
          isMounted={isMounted}
          isProcessing={isProcessing}
          charityAddress={charityAddress}
          charityName={charityName}
          recipient={recipient}
          amount={state.amount}
          onAmountChange={handleAmountChange}
          selectedFiatCurrency={selectedFiatCurrency}
          onCurrencyChange={handleCurrencyChange}
          selectedToken={selectedToken}
          walletOnClosedNetwork={walletOnClosedNetwork}
          onCryptoSuccess={showCryptoSuccess}
          onScheduleSuccess={handleScheduleSuccess}
          onClose={onClose}
        />

        {showSecondaryCrypto && (
          <SecondaryCryptoOption
            onSelectCrypto={handleSwitchToCrypto}
            label={t("donation.switchToCrypto", "Pay with Crypto / Wallet")}
          />
        )}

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
