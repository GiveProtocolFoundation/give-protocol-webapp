import React from "react";
import { useTranslation } from "react-i18next";
import { CardFields } from "./CardFields";
import type { CheckoutConfig } from "./config";
import type { GiftCurrency } from "./gift";
import { Notice } from "./Notice";
import type { PayPalSdk } from "./paypal/types";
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
}

interface PaymentMethodsProps extends Omit<PaymentMethodProps, "sdk"> {
  config: CheckoutConfig;
  currency: GiftCurrency;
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
  payLabel,
  ...method
}) => {
  const { t, i18n } = useTranslation();
  const { sdk, eligible, hasFailed, retry } = usePayPalSdk(
    config,
    i18n.language,
    currency,
  );

  if (hasFailed) {
    return (
      <Notice tone="error">
        <p>{t("checkout.methods.failed")}</p>
        <button type="button" onClick={retry} className="mt-2 underline">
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
  const hasVenmo = eligible.isEligible("venmo");
  const hasCard = eligible.isEligible("advanced_cards");
  if (!hasPayPal && !hasVenmo && !hasCard) {
    return <Notice tone="error">{t("checkout.methods.none")}</Notice>;
  }
  return (
    <div className="space-y-3">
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
