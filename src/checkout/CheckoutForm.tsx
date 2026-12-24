import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { ART9_DONATION_CONSENT } from "@/constants/donationConsent";
import type { OrderRecipient } from "./api";
import type { CheckoutConfig } from "./config";
import { ConsentFields } from "./ConsentFields";
import { type Donor, findDonor } from "./donorSession";
import {
  formatMoney,
  type GiftDraft,
  type GiftRecipient,
  giftTotals,
  giftUrl,
} from "./gift";
import { GiftFields } from "./GiftFields";
import { MonthlyAgreement } from "./MonthlyAgreement";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { PaymentMethods } from "./PaymentMethods";
import { PaymentOutcome } from "./PaymentOutcome";
import { findOrder } from "./storedOrders";
import { TextField } from "./TextField";
import { useGiftForm } from "./useGiftForm";
import { usePayPalCheckout } from "./usePayPalCheckout";

/** Change this when the text of checkout.monthly.agree changes */
const MONTHLY_TERMS_VERSION = "monthly-v1";

interface CheckoutFormProps {
  config: CheckoutConfig;
  initialGift: GiftDraft;
  /** Who receives the gift, as shown to the donor */
  charityName: string;
}

/**
 * Name the recipient the way the server expects
 * @param recipient - Charity or fund
 * @returns Part of the order request
 */
function orderRecipient({ type, id }: GiftRecipient): OrderRecipient {
  return type === "fund"
    ? { givingType: "cef", fundId: id }
    : { givingType: "direct", charityId: id };
}

/**
 * The form: gift, donor, consent and payment
 * @param props - Settings, gift from the link and name of the charity
 * @returns Page
 */
export const CheckoutForm: React.FC<CheckoutFormProps> = ({
  config,
  initialGift,
  charityName,
}) => {
  const { t, i18n } = useTranslation();
  const [donor, setDonor] = useState<Donor | null>(null);
  const { values, change, errors, giftMinor, isComplete, showErrors } =
    useGiftForm(
      config.hasMonthly ? initialGift : { ...initialGift, isMonthly: false },
    );
  const { gift } = values;

  useEffect(
    /** Fill in the name and email of a signed-in donor */
    function prefillDonor() {
      findDonor(config).then((found) => {
        if (!found) return;
        setDonor(found);
        change((current) => ({
          ...current,
          name: current.name || found.name,
          email: current.email || found.email,
        }));
      });
    },
    [config, change],
  );

  const totalMinor =
    giftMinor === null ? null : giftTotals(giftMinor, gift).totalMinor;
  const totalText =
    totalMinor === null
      ? null
      : formatMoney(totalMinor, gift.currency, i18n.language);
  const name = values.name.trim();
  const email = values.email.trim();
  const confirmed = useMemo(
    () =>
      isComplete && giftMinor !== null && totalMinor !== null
        ? {
            request: {
              giftMinor,
              currency: gift.currency,
              coverFees: gift.coverFees,
              ...orderRecipient(gift.recipient),
              donor: { name, email },
              art9Consent: {
                version: ART9_DONATION_CONSENT.version,
                locale: i18n.language,
              },
              ...(gift.isMonthly && {
                donationType: "subscription" as const,
                monthlyTerms: {
                  version: MONTHLY_TERMS_VERSION,
                  locale: i18n.language,
                },
              }),
            },
            totalMinor,
            charityName,
            formUrl: giftUrl(gift),
            accessToken: donor?.accessToken,
          }
        : null,
    [
      isComplete,
      giftMinor,
      totalMinor,
      gift,
      name,
      email,
      charityName,
      donor,
      i18n.language,
    ],
  );
  const checkout = usePayPalCheckout(config, confirmed);
  const { state } = checkout;

  const fields = useRef<HTMLFieldSetElement>(null);
  const canPay = useCallback(() => {
    if (!isComplete) {
      // The errors must be on the page before the first one can get focus.
      flushSync(showErrors);
      fields.current
        ?.querySelector<HTMLInputElement>('[aria-invalid="true"]')
        ?.focus();
    }
    return isComplete;
  }, [isComplete, showErrors]);

  const handleName = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      change((current) => ({ ...current, name: value }));
    },
    [change],
  );
  const handleEmail = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      change((current) => ({ ...current, email: value }));
    },
    [change],
  );

  const order = state.phase === "done" ? findOrder(state.orderId) : null;
  if (state.phase === "done" && order) {
    return (
      <PaymentOutcome
        config={config}
        order={order}
        settlement={state.settlement}
      />
    );
  }

  const isBusy = state.phase !== "idle";
  const problem = state.phase === "idle" ? state.problem : null;
  return (
    <PageFrame title={t("checkout.title")}>
      <p className="text-center text-gray-700">
        {t("checkout.giftTo", { charity: charityName })}
      </p>
      <fieldset ref={fields} disabled={isBusy} className="min-w-0 space-y-5">
        <GiftFields
          values={values}
          change={change}
          error={errors?.amount ?? null}
          hasMonthly={config.hasMonthly}
          giftMinor={giftMinor}
        />
        <TextField
          label={t("checkout.name")}
          value={values.name}
          onChange={handleName}
          error={errors?.name}
          autoComplete="name"
          maxLength={200}
        />
        <TextField
          label={t("checkout.email")}
          type="email"
          value={values.email}
          onChange={handleEmail}
          error={errors?.email}
          autoComplete="email"
          maxLength={254}
        />
        <ConsentFields
          values={values}
          change={change}
          error={errors?.consent ?? null}
          charityName={charityName}
        />
        {gift.isMonthly && totalText && (
          <MonthlyAgreement
            hasAgreed={values.hasAgreedMonthly}
            change={change}
            error={errors?.monthly ?? null}
            totalText={totalText}
          />
        )}
      </fieldset>
      {problem && (
        <Notice tone="error">
          {t(`checkout.problem.${problem}`)} {t("checkout.notCharged")}
        </Notice>
      )}
      {isBusy && <Notice tone="info">{t("checkout.busy")}</Notice>}
      <PaymentMethods
        config={config}
        currency={gift.currency}
        totalMinor={totalMinor}
        checkout={checkout}
        donorName={name}
        canPay={canPay}
        isBusy={isBusy}
        isMonthly={gift.isMonthly}
        payLabel={
          totalText
            ? t(
                gift.isMonthly
                  ? "checkout.payCardMonthly"
                  : "checkout.payCardAmount",
                { amount: totalText },
              )
            : t("checkout.payCard")
        }
      />
      <p className="text-center text-xs text-gray-600">
        {t(gift.isMonthly ? "checkout.monthly.saved" : "checkout.oneTime")}{" "}
        <a href="/privacy" target="_blank" rel="noopener" className="underline">
          {t("checkout.privacy")}
        </a>
      </p>
    </PageFrame>
  );
};
