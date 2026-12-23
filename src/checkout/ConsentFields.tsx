import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ChangeForm, FormValues } from "./useGiftForm";

interface ConsentFieldsProps {
  values: FormValues;
  change: ChangeForm;
  error: string | null;
  charityName: string;
}

/**
 * Age confirmation and the consent required by GDPR Art. 9(2)(a)
 * @param props - Form values and how to change them
 * @returns Two checkboxes
 */
export const ConsentFields: React.FC<ConsentFieldsProps> = ({
  values,
  change,
  error,
  charityName,
}) => {
  const { t } = useTranslation();
  const handleAge = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { checked } = event.target;
      change((current) => ({ ...current, isOldEnough: checked }));
    },
    [change],
  );
  const handleConsent = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { checked } = event.target;
      change((current) => ({ ...current, hasConsented: checked }));
    },
    [change],
  );

  return (
    <div className="space-y-3 text-sm text-gray-700">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={values.isOldEnough}
          aria-invalid={error !== null && !values.isOldEnough}
          onChange={handleAge}
          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.age")}</span>
      </label>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={values.hasConsented}
          aria-invalid={error !== null && !values.hasConsented}
          onChange={handleConsent}
          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.consent", { charity: charityName })}</span>
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
