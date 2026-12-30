import React, { useCallback } from "react";
import {
  getEnabledCurrencies,
  type FiatCurrencyConfig,
} from "@/config/fiatCurrencies";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/utils/cn";

interface FiatCurrencySelectorProps {
  /** Selected currency code */
  value: string;
  /** Callback when currency changes */
  onChange: (_currency: FiatCurrencyConfig) => void;
  /** Whether the selector is disabled */
  disabled?: boolean;
}

const enabledCurrencies = getEnabledCurrencies();

/**
 * Native select dropdown for fiat currency selection.
 * Format: "USD — US Dollar"
 * @param {FiatCurrencySelectorProps} props - Component props
 * @returns {React.ReactElement | null} The selector, or null when there is one currency
 */
export const FiatCurrencySelector: React.FC<FiatCurrencySelectorProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const currency = enabledCurrencies.find((c) => c.code === e.target.value);
      if (currency) {
        onChange(currency);
      }
    },
    [onChange],
  );

  // There is nothing to choose while card gifts use one currency.
  if (enabledCurrencies.length < 2) return null;
  return (
    <div className="space-y-1.5">
      <label
        htmlFor="fiat-currency-select"
        className="block text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        {t("donation.currency.label", "Currency")}
      </label>
      <div className="relative">
        <select
          id="fiat-currency-select"
          value={value}
          onChange={handleChange}
          disabled={disabled}
          className={cn(
            "w-full min-h-[48px] bg-none rounded-xl border-2 bg-white dark:bg-slate-800 px-4 py-3",
            "text-base sm:text-sm font-medium text-gray-900 dark:text-white",
            "border-gray-300 dark:border-slate-600",
            "focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 focus:outline-none",
            "transition-colors duration-200",
            disabled && "opacity-50 cursor-not-allowed",
          )}
          aria-label="Select currency"
        >
          {enabledCurrencies.map((currency) => (
            <option key={currency.code} value={currency.code}>
              {currency.code} — {currency.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};
