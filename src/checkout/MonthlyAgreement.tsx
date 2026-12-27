import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ChangeForm } from "./useGiftForm";

interface MonthlyAgreementProps {
  hasAgreed: boolean;
  change: ChangeForm;
  error: string | null;
  /** Total of each payment, as shown to the donor */
  totalText: string;
}

/**
 * The donor's agreement to be charged every month
 * @param props - The answer, how to change it and the amount
 * @returns Checkbox
 */
export const MonthlyAgreement: React.FC<MonthlyAgreementProps> = ({
  hasAgreed,
  change,
  error,
  totalText,
}) => {
  const { t } = useTranslation();
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { checked } = event.target;
      change((current) => ({ ...current, hasAgreedMonthly: checked }));
    },
    [change],
  );

  return (
    <div className="space-y-3 text-sm text-gray-700">
      <label className="flex cursor-pointer items-start gap-3 py-1">
        <input
          type="checkbox"
          checked={hasAgreed}
          aria-invalid={error !== null}
          onChange={handleChange}
          className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.monthly.agree", { amount: totalText })}</span>
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
