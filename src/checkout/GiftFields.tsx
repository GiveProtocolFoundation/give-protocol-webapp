import React, { useCallback, useId } from "react";
import { useTranslation } from "react-i18next";
import {
  formatMoney,
  GIFT_CURRENCIES,
  type GiftCurrency,
  type GiftDraft,
  giftTotals,
} from "./gift";
import { FrequencyFields } from "./FrequencyFields";
import { TextField } from "./TextField";
import type { ChangeForm, FormValues } from "./useGiftForm";

interface GiftFieldsProps {
  values: FormValues;
  change: ChangeForm;
  error: string | null;
  hasMonthly: boolean;
  giftMinor: number | null;
}

/**
 * Amount, currency, fee cover and total
 * @param props - Form values and how to change them
 * @returns Fields
 */
export const GiftFields: React.FC<GiftFieldsProps> = ({
  values,
  change,
  error,
  hasMonthly,
  giftMinor,
}) => {
  const { t, i18n } = useTranslation();
  const currencyId = useId();
  const { gift } = values;

  const changeGift = useCallback(
    (update: Partial<GiftDraft>) =>
      change((current) => ({
        ...current,
        gift: { ...current.gift, ...update },
        // The agreement was for the earlier amount.
        hasAgreedMonthly: false,
      })),
    [change],
  );
  const handleAmount = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      changeGift({ amount: event.target.value }),
    [changeGift],
  );
  const handleCurrency = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) =>
      changeGift({ currency: event.target.value as GiftCurrency }),
    [changeGift],
  );
  const handleFees = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      changeGift({ coverFees: event.target.checked }),
    [changeGift],
  );

  const totals = giftMinor === null ? null : giftTotals(giftMinor, gift);
  return (
    <>
      {hasMonthly && (
        <FrequencyFields isMonthly={gift.isMonthly} onChange={changeGift} />
      )}
      <div className="grid grid-cols-[1fr_auto] gap-4">
        <TextField
          label={t("checkout.amount")}
          inputMode="decimal"
          value={gift.amount}
          onChange={handleAmount}
          error={error}
          autoComplete="off"
        />
        <div>
          <label
            htmlFor={currencyId}
            className="mb-1 block text-sm font-medium text-gray-700"
          >
            {t("checkout.currency")}
          </label>
          <select
            id={currencyId}
            value={gift.currency}
            onChange={handleCurrency}
            className="h-12 rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900"
          >
            {GIFT_CURRENCIES.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        </div>
      </div>
      {totals && (
        <>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={gift.coverFees}
              onChange={handleFees}
              className="h-5 w-5 shrink-0 accent-emerald-700"
            />
            <span>
              {t("checkout.coverFees", {
                amount: formatMoney(
                  totals.feeMinor,
                  gift.currency,
                  i18n.language,
                ),
              })}
            </span>
          </label>
          <p className="flex justify-between border-t border-gray-200 pt-4 text-lg font-medium text-gray-900">
            <span>{t("checkout.total")}</span>
            <span>
              {formatMoney(totals.totalMinor, gift.currency, i18n.language)}
            </span>
          </p>
        </>
      )}
    </>
  );
};
