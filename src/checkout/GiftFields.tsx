import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { formatMoney, type GiftDraft, giftTotals } from "./gift";
import { TextField } from "./TextField";
import type { ChangeForm, FormValues } from "./useGiftForm";

interface GiftFieldsProps {
  values: FormValues;
  change: ChangeForm;
  error: string | null;
  giftMinor: number | null;
}

/**
 * Amount, fee cover and total
 * @param props - Form values and how to change them
 * @returns Fields
 */
export const GiftFields: React.FC<GiftFieldsProps> = ({
  values,
  change,
  error,
  giftMinor,
}) => {
  const { t, i18n } = useTranslation();
  const { gift } = values;

  const changeGift = useCallback(
    (update: Partial<GiftDraft>) =>
      change((current) => ({
        ...current,
        gift: { ...current.gift, ...update },
      })),
    [change],
  );
  const handleAmount = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      changeGift({ amount: event.target.value }),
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
      <TextField
        label={`${t("checkout.amount")} (${gift.currency})`}
        inputMode="decimal"
        value={gift.amount}
        onChange={handleAmount}
        error={error}
        autoComplete="off"
      />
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
