import React, { useCallback, useId } from "react";
import { useTranslation } from "react-i18next";

interface FrequencyFieldsProps {
  isMonthly: boolean;
  onChange: (update: { isMonthly: boolean }) => void;
}

/**
 * Choice between a one-time and a monthly gift
 * @param props - The choice and how to change it
 * @returns Two radio buttons
 */
export const FrequencyFields: React.FC<FrequencyFieldsProps> = ({
  isMonthly,
  onChange,
}) => {
  const { t } = useTranslation();
  const name = useId();
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      onChange({ isMonthly: event.target.value === "monthly" }),
    [onChange],
  );

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium text-gray-700">
        {t("checkout.frequency")}
      </legend>
      <div className="grid grid-cols-2 gap-3">
        {(["once", "monthly"] as const).map((option) => (
          <label
            key={option}
            className="flex min-h-12 items-center gap-3 rounded-md border border-gray-300 px-3 text-gray-900 has-[:checked]:border-emerald-700 has-[:checked]:bg-emerald-50"
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={isMonthly === (option === "monthly")}
              onChange={handleChange}
              className="h-4 w-4 shrink-0 accent-emerald-700"
            />
            <span>{t(`checkout.frequency.${option}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};
