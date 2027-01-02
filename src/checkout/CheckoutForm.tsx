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
import { acceptCurrentTerms } from "@/constants/terms";
import type { OrderRecipient } from "./api";
import type { CheckoutConfig } from "./config";
import { ConsentFields } from "./ConsentFields";
import { type Donor, findDonor } from "./donorSession";
import { isFoundation } from "./foundation";
import {
  formatMoney,
  type GiftDraft,
  type GiftRecipient,
  giftTotals,
  giftUrl,
} from "./gift";
import { GiftDetails } from "./GiftDetails";
import { GiftFields } from "./GiftFields";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { PaymentOutcome } from "./PaymentOutcome";
import { PaymentWindow } from "./PaymentWindow";
import { ShareContactField } from "./ShareContactField";
import { TextField } from "./TextField";
import { useCheckout } from "./useCheckout";
import { useGiftForm } from "./useGiftForm";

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
    useGiftForm(initialGift);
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

  const totals = giftMinor === null ? null : giftTotals(giftMinor, gift);
  const totalMinor = totals?.totalMinor ?? null;
  const cardCost =
    totals && formatMoney(totals.feeMinor, gift.currency, i18n.language);
  const totalText =
    totalMinor === null
      ? null
      : formatMoney(totalMinor, gift.currency, i18n.language);
  const name = values.name.trim();
  const email = values.email.trim();
  const isFund = gift.recipient.type === "fund";
  const canShareContact = !isFund && !isFoundation(charityName);
  const shareContact = canShareContact && values.sharesContact;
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
              shareContact,
              art9Consent: {
                version: ART9_DONATION_CONSENT.version,
                locale: i18n.language,
              },
              terms: acceptCurrentTerms(i18n.language),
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
      shareContact,
      charityName,
      donor,
      i18n.language,
    ],
  );
  const { state, start, handleMessage } = useCheckout(config, confirmed);

  const fields = useRef<HTMLFieldSetElement>(null);
  const handlePay = useCallback(() => {
    if (isComplete) {
      start();
      return;
    }
    // The errors must be on the page before the first one can get focus.
    flushSync(showErrors);
    fields.current
      ?.querySelector<HTMLInputElement>('[aria-invalid="true"]')
      ?.focus();
  }, [isComplete, showErrors, start]);
  const handleCancel = useCallback(() => {
    handleMessage({ status: "closed" });
  }, [handleMessage]);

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

  if (state.phase === "done") {
    return (
      <PaymentOutcome
        config={config}
        order={state.order}
        settlement={state.settlement}
      />
    );
  }

  const isBusy = state.phase !== "idle";
  const problem = state.phase === "idle" ? state.problem : null;
  return (
    <PageFrame title={t("checkout.title")}>
      <p className="text-center text-gray-700">
        {canShareContact
          ? t("checkout.giftRecommended", { charity: charityName })
          : t("checkout.giftTo", { charity: charityName })}
      </p>
      <fieldset ref={fields} disabled={isBusy} className="min-w-0 space-y-5">
        <GiftFields
          values={values}
          change={change}
          error={errors?.amount ?? null}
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
        {canShareContact && (
          <ShareContactField
            isChecked={values.sharesContact}
            change={change}
            charityName={charityName}
          />
        )}
        <GiftDetails
          charityName={charityName}
          isFund={isFund}
          cardCost={cardCost}
        />
        <ConsentFields
          values={values}
          change={change}
          error={errors?.consent ?? null}
          charityName={charityName}
        />
      </fieldset>
      {problem && (
        <Notice tone="error">
          {t(`checkout.problem.${problem}`)}{" "}
          {problem !== "cancelled" && t("checkout.notCharged")}
        </Notice>
      )}
      {isBusy && <Notice tone="info">{t("checkout.busy")}</Notice>}
      <button
        type="button"
        onClick={handlePay}
        disabled={isBusy}
        className="w-full rounded-md bg-emerald-700 px-5 py-3 text-lg font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {totalText
          ? t("checkout.payCardAmount", { amount: totalText })
          : t("checkout.payCard")}
      </button>
      <p className="text-center text-xs text-gray-600">
        {t("checkout.oneTime")}{" "}
        <a href="/privacy" target="_blank" rel="noopener" className="underline">
          {t("checkout.privacy")}
        </a>
      </p>
      {state.phase === "paying" && (
        <PaymentWindow
          paymentToken={state.paymentToken}
          onMessage={handleMessage}
          onCancel={handleCancel}
        />
      )}
    </PageFrame>
  );
};
