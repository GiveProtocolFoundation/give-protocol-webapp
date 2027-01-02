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
 * Age confirmation, the consent required by GDPR Art. 9(2)(a) and the Terms
 * @param props - Form values and how to change them
 * @returns Three checkboxes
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
  const handleTerms = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { checked } = event.target;
      change((current) => ({ ...current, hasAcceptedTerms: checked }));
    },
    [change],
  );

  return (
    <div className="space-y-3 text-sm text-gray-700">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
        <input
          type="checkbox"
          checked={values.isOldEnough}
          aria-invalid={error !== null && !values.isOldEnough}
          onChange={handleAge}
          className="h-5 w-5 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.age")}</span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 py-1">
        <input
          type="checkbox"
          checked={values.hasConsented}
          aria-invalid={error !== null && !values.hasConsented}
          onChange={handleConsent}
          className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.consent", { charity: charityName })}</span>
      </label>
      <div className="flex flex-wrap items-center gap-x-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
          <input
            type="checkbox"
            checked={values.hasAcceptedTerms}
            aria-invalid={error !== null && !values.hasAcceptedTerms}
            onChange={handleTerms}
            className="h-5 w-5 shrink-0 accent-emerald-700"
          />
          <span>{t("checkout.terms")}</span>
        </label>
        <a
          href="/legal"
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center underline"
        >
          {t("checkout.readTerms")}
        </a>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
