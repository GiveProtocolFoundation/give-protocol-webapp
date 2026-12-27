import React, { useCallback } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { isGiftCurrency } from "../../../../supabase/functions/_shared/money.ts";
import { type GiftRecipient, giftUrl, parseAmount } from "@/checkout/gift";
import { isCardCheckoutOpen } from "@/config/cardCheckout";
import {
  type FiatCurrencyConfig,
  formatCurrencyAmount,
  getFiatMinimum,
  isZeroDecimalCurrency,
} from "@/config/fiatCurrencies";
import type { TokenConfig } from "@/config/tokens";
import { useTranslation } from "@/hooks/useTranslation";
import { setPreferredPaymentMethod } from "@/utils/givingPreference";
import { FiatCurrencySelector } from "./FiatCurrencySelector";
import { FiatPresets } from "./FiatPresets";
import type { DonationFrequency } from "./types/donation";

interface CardGiftProps {
  /** Charity or fund that the gift is for, or null when the page has none */
  recipient: GiftRecipient | null;
  /** Chosen amount in major units, 0 when none is chosen */
  amount: number;
  onAmountChange: (_amount: number) => void;
  currency: FiatCurrencyConfig;
  onCurrencyChange: (_currency: FiatCurrencyConfig) => void;
  /** Token for the shared amount buttons; card gifts don't convert to it */
  selectedToken: TokenConfig;
  /** One-time or recurring monthly card gift (defaults to "once") */
  frequency?: DonationFrequency;
}

/**
 * Address of the checkout page with this gift filled in. It holds no personal
 * data: the donor enters name, email and consent on the checkout page.
 * @param recipient - Charity or fund
 * @param amount - Amount in major units
 * @param currencyCode - Currency
 * @param isMonthly - Whether this is a monthly recurring gift
 * @returns Path, or null when the amount is not allowed
 */
function checkoutPath(
  recipient: GiftRecipient,
  amount: number,
  currencyCode: string,
  isMonthly: boolean,
): string | null {
  if (!isGiftCurrency(currencyCode)) return null;
  const typed = String(amount);
  if (parseAmount(typed, currencyCode) === null) return null;
  return giftUrl({
    recipient,
    amount: typed,
    currency: currencyCode,
    coverFees: false,
    isMonthly,
  });
}

/**
 * Card side of the donation modal: choose a currency and an amount, then
 * continue to the checkout page. No payment happens here.
 * @param props - The gift so far and its setters
 * @returns Card gift step
 */
export const CardGift: React.FC<CardGiftProps> = ({
  recipient,
  amount,
  onAmountChange,
  currency,
  onCurrencyChange,
  selectedToken,
  frequency = "once",
}) => {
  const { t } = useTranslation();
  const handleContinueClick = useCallback(() => {
    setPreferredPaymentMethod("card");
  }, []);

  if (!recipient || !isCardCheckoutOpen()) {
    return (
      <p
        role="status"
        className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
      >
        {recipient
          ? t("donation.card.unavailable")
          : t("donation.card.noRecipient")}
      </p>
    );
  }

  const isMonthly = frequency === "monthly";
  const path = checkoutPath(recipient, amount, currency.code, isMonthly);
  return (
    <div className="space-y-6">
      <FiatCurrencySelector value={currency.code} onChange={onCurrencyChange} />

      <FiatPresets
        key={currency.code}
        selectedToken={selectedToken}
        onAmountSelect={onAmountChange}
        directFiat
        presets={currency.presets}
        minimum={getFiatMinimum(currency)}
        currencySymbol={currency.symbol}
        zeroDecimal={isZeroDecimalCurrency(currency.code)}
      />

      {amount > 0 && (
        <div className="text-center p-4 bg-gray-50 dark:bg-slate-800 rounded-xl">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {t("modal.donation.amountLabel")}
          </p>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {formatCurrencyAmount(amount, currency)}
            {isMonthly && (
              <span className="ml-1.5 text-base font-medium text-gray-500 dark:text-gray-400">
                / {t("modal.donation.perMonth", "per month")}
              </span>
            )}
          </p>
        </div>
      )}

      <div className="space-y-2">
        {path ? (
          <a
            href={path}
            onClick={handleContinueClick}
            className="flex min-h-[48px] w-full items-center justify-center rounded-[10px] bg-emerald-700 px-6 py-3 text-lg font-medium text-white shadow-cta transition-colors hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
          >
            {t("donation.card.continue")}
            <ArrowRight aria-hidden="true" className="ml-2 h-5 w-5" />
          </a>
        ) : (
          <Button type="button" size="lg" fullWidth disabled>
            {t("donation.card.continue")}
          </Button>
        )}
        <p className="text-center text-xs text-gray-500 dark:text-gray-400">
          {t("donation.card.nextStep")}
        </p>
      </div>
    </div>
  );
};
