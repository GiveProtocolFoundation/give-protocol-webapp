import React from "react";
import { useTranslation } from "react-i18next";
import { ApplePayButton } from "./ApplePayButton";
import { CardFields } from "./CardFields";
import { type CheckoutConfig, googlePayEnvironment } from "./config";
import type { GiftCurrency } from "./gift";
import { GooglePayButton } from "./GooglePayButton";
import { Notice } from "./Notice";
import type { EligibleMethods, PayPalSdk } from "./paypal/types";
import type { Checkout } from "./usePayPalCheckout";
import { usePayPalSdk } from "./usePayPalSdk";
import { WalletButton } from "./WalletButton";

/** What every payment method needs */
export interface PaymentMethodProps {
  sdk: PayPalSdk;
  checkout: Checkout;
  donorName: string;
  /** Checks the form and shows what is missing */
  canPay: () => boolean;
  isBusy: boolean;
  /** Monthly gifts are paid by card or PayPal only, which can be saved */
  isMonthly: boolean;
}

/** What Google Pay and Apple Pay need: their sheets show the total */
export interface DeviceWalletProps extends PaymentMethodProps {
  eligible: EligibleMethods;
  currency: GiftCurrency;
  /** Null while the amount is not valid */
  totalMinor: number | null;
}

interface PaymentMethodsProps extends Omit<PaymentMethodProps, "sdk"> {
  config: CheckoutConfig;
  currency: GiftCurrency;
  totalMinor: number | null;
  payLabel: string;
}

/**
 * The ways to pay that PayPal offers for this donor and currency
 * @param props - Settings, currency and checkout steps
 * @returns Payment methods, or a loading or error message
 */
export const PaymentMethods: React.FC<PaymentMethodsProps> = ({
  config,
  currency,
  totalMinor,
  payLabel,
  ...method
}) => {
  const { t, i18n } = useTranslation();
  const { sdk, eligible, hasFailed, retry } = usePayPalSdk(
    config,
    i18n.language,
    currency,
    method.isMonthly,
  );

  if (hasFailed) {
    return (
      <Notice tone="error">
        <p>{t("checkout.methods.failed")}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-2 inline-flex min-h-11 items-center rounded-md px-3 py-2 font-medium underline"
        >
          {t("checkout.tryAgain")}
        </button>
      </Notice>
    );
  }
  if (!sdk || !eligible) {
    return (
      <p role="status" className="py-6 text-center text-gray-600">
        {t("checkout.methods.loading")}
      </p>
    );
  }

  const hasPayPal = eligible.isEligible("paypal");
  const { isMonthly } = method;
  const hasVenmo = !isMonthly && eligible.isEligible("venmo");
  const hasCard = eligible.isEligible("advanced_cards");
  if (!hasPayPal && !hasVenmo && !hasCard) {
    return <Notice tone="error">{t("checkout.methods.none")}</Notice>;
  }
  const deviceWallet = { sdk, eligible, currency, totalMinor, ...method };
  return (
    <div className="space-y-3">
      {!isMonthly && config.hasApplePay && eligible.isEligible("applepay") && (
        <ApplePayButton {...deviceWallet} />
      )}
      {!isMonthly &&
        config.hasGooglePay &&
        eligible.isEligible("googlepay") && (
          <GooglePayButton
            environment={googlePayEnvironment(config)}
            {...deviceWallet}
          />
        )}
      {hasPayPal && <WalletButton method="paypal" sdk={sdk} {...method} />}
      {hasVenmo && <WalletButton method="venmo" sdk={sdk} {...method} />}
      {hasCard && (
        <>
          {(hasPayPal || hasVenmo) && (
            <p className="py-2 text-center text-sm text-gray-600">
              {t("checkout.methods.orCard")}
            </p>
          )}
          <CardFields sdk={sdk} payLabel={payLabel} {...method} />
        </>
      )}
    </div>
  );
};
