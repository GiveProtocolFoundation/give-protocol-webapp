import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatMoney, type GiftDraft, minimumMinor, parseAmount } from "./gift";

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** Everything the donor fills in, except the card */
export interface FormValues {
  gift: GiftDraft;
  name: string;
  email: string;
  isOldEnough: boolean;
  hasConsented: boolean;
  /** Agreement to be charged every month; asked for monthly gifts only */
  hasAgreedMonthly: boolean;
}

/** Changes the form from its current values */
export type ChangeForm = (update: (current: FormValues) => FormValues) => void;

interface FormErrors {
  amount: string | null;
  name: string | null;
  email: string | null;
  consent: string | null;
  monthly: string | null;
}

interface GiftForm {
  values: FormValues;
  change: ChangeForm;
  /** Null until the donor tries to pay */
  errors: FormErrors | null;
  /** Null while the amount cannot be used */
  giftMinor: number | null;
  isComplete: boolean;
  showErrors: () => void;
}

/**
 * Values and checks of the form
 * @param initialGift - Gift from the link
 * @returns Form state
 */
export function useGiftForm(initialGift: GiftDraft): GiftForm {
  const { t, i18n } = useTranslation();
  const [values, change] = useState<FormValues>({
    gift: initialGift,
    name: "",
    email: "",
    isOldEnough: false,
    hasConsented: false,
    hasAgreedMonthly: false,
  });
  const [areErrorsShown, setAreErrorsShown] = useState(false);

  const { gift } = values;
  const giftMinor = parseAmount(gift.amount, gift.currency);
  const errors = useMemo<FormErrors>(
    () => ({
      amount:
        giftMinor === null
          ? t("checkout.error.amount", {
              minimum: formatMoney(
                minimumMinor(gift.currency),
                gift.currency,
                i18n.language,
              ),
            })
          : null,
      name: values.name.trim() ? null : t("checkout.error.name"),
      email: EMAIL.test(values.email.trim()) ? null : t("checkout.error.email"),
      consent:
        values.isOldEnough && values.hasConsented
          ? null
          : t("checkout.error.consent"),
      monthly:
        gift.isMonthly && !values.hasAgreedMonthly
          ? t("checkout.error.monthly")
          : null,
    }),
    [giftMinor, gift, values, t, i18n.language],
  );
  const showErrors = useCallback(() => setAreErrorsShown(true), []);

  return {
    values,
    change,
    errors: areErrorsShown ? errors : null,
    giftMinor,
    isComplete: Object.values(errors).every((error) => error === null),
    showErrors,
  };
}
