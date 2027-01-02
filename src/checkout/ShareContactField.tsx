import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ChangeForm } from "./useGiftForm";

interface ShareContactFieldProps {
  isChecked: boolean;
  change: ChangeForm;
  charityName: string;
}

/**
 * Optional choice to give the charity the donor's name and email
 * (11 CCR § 317(a)). Never ticked in advance.
 * @param props - Current choice and how to change it
 * @returns Checkbox with an explanation
 */
export const ShareContactField: React.FC<ShareContactFieldProps> = ({
  isChecked,
  change,
  charityName,
}) => {
  const { t } = useTranslation();
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { checked } = event.target;
      change((current) => ({ ...current, sharesContact: checked }));
    },
    [change],
  );

  return (
    <div className="text-sm text-gray-700">
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1">
        <input
          type="checkbox"
          checked={isChecked}
          aria-describedby="share-contact-note"
          onChange={handleChange}
          className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
        />
        <span>{t("checkout.shareContact", { charity: charityName })}</span>
      </label>
      <p id="share-contact-note" className="ps-8 text-xs text-gray-600">
        {t("checkout.shareContactNote", { charity: charityName })}
      </p>
    </div>
  );
};
