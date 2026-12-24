import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toPayPalValue } from "../../supabase/functions/_shared/money.ts";
import type { DeviceWalletProps } from "./PaymentMethods";
import {
  type ApplePayNamespace,
  type ApplePayPayment,
  type ApplePayRequest,
  openApplePay,
} from "./paypal/applePay";
import { payPalLocale } from "./paypal/loadSdk";
import type { ApplePaySession } from "./paypal/types";
import type { Checkout } from "./usePayPalCheckout";

/** Name on Apple's sheet, the same as on the PayPal order */
const MERCHANT_NAME = "Give Protocol";
/** Version 4 is available from iOS 12.1 */
const APPLE_PAY_VERSION = 4;
const BUTTON_STYLE = {
  "--apple-pay-button-width": "100%",
  "--apple-pay-button-height": "48px",
  "--apple-pay-button-border-radius": "4px",
  display: "block",
};

/**
 * Open Apple's sheet and pay with the card chosen there
 * @param Sheet - Apple's sheet
 * @param session - PayPal's session
 * @param checkout - Checkout steps
 * @param request - The payment, as shown on the sheet
 */
function openSheet(
  Sheet: ApplePayNamespace,
  session: ApplePaySession,
  { begin, start, approve, stop }: Checkout,
  request: ApplePayRequest,
): void {
  const isLatest = begin();
  const sheet = new Sheet(APPLE_PAY_VERSION, request);
  let isClosed = false;

  /**
   * Close the sheet with a result
   * @param isPaid - False when the donor was not charged
   */
  const finish = (isPaid: boolean): void => {
    try {
      sheet.completePayment({
        status: isPaid ? Sheet.STATUS_SUCCESS : Sheet.STATUS_FAILURE,
      });
    } catch {
      // Apple closes the sheet itself when an answer takes too long.
    }
  };

  /** Never charge a donor who closed the sheet or started another payment */
  const checkOpen = (): void => {
    if (isClosed || !isLatest()) throw new Error("The sheet is closed");
  };

  /**
   * Create the order and hand Apple's card to PayPal
   * @param payment - Answer of Apple
   * @returns Order id
   */
  const confirm = async (payment: ApplePayPayment): Promise<string> => {
    // Rejects when another payment started before the order was ready.
    const { orderId } = await start("apple_pay", isLatest);
    checkOpen();
    await session.confirmOrder({
      orderId,
      token: payment.token,
      billingContact: payment.billingContact,
    });
    checkOpen();
    return orderId;
  };

  sheet.onvalidatemerchant = ({ validationURL }) => {
    session
      .validateMerchant({
        validationUrl: validationURL,
        displayName: MERCHANT_NAME,
      })
      .then(({ merchantSession }) =>
        sheet.completeMerchantValidation(merchantSession),
      )
      .catch(() => {
        if (isClosed) return;
        isClosed = true;
        if (isLatest()) stop("start");
        sheet.abort();
      });
  };
  sheet.onpaymentauthorized = ({ payment }) => {
    if (!isLatest()) {
      finish(false);
      return;
    }
    confirm(payment)
      .then((orderId) => approve("apple_pay", orderId))
      .then(finish)
      .catch(() => {
        if (isLatest()) stop(isClosed ? "cancelled" : "declined");
        finish(false);
      });
  };
  sheet.oncancel = () => {
    if (isClosed) return;
    isClosed = true;
    if (isLatest()) stop("cancelled");
  };
  sheet.begin();
}

/**
 * Apple Pay button. Shown only when this browser can use Apple Pay.
 * @param props - SDK, eligibility, total and checkout steps
 * @returns Button, or nothing
 */
export const ApplePayButton: React.FC<DeviceWalletProps> = ({
  sdk,
  eligible,
  currency,
  totalMinor,
  checkout,
  canPay,
  isBusy,
}) => {
  const { i18n } = useTranslation();
  const [ready, setReady] = useState<{ Sheet: ApplePayNamespace } | null>(null);
  const button = useRef<HTMLElement>(null);

  useEffect(
    /** Find out whether this donor can use Apple Pay */
    function prepare() {
      let isCurrent = true;
      openApplePay().then(
        (applePay) => isCurrent && setReady(applePay),
        // The other payment methods still work.
        () => isCurrent && setReady(null),
      );
      /** Ignore an answer that comes too late */
      const cancel = (): void => {
        isCurrent = false;
      };
      return cancel;
    },
    [],
  );

  useEffect(
    /** Open the sheet on a click */
    function listen() {
      const element = button.current;
      /** Open the sheet at once: Apple allows it only right after the click */
      const handleClick = (): void => {
        if (!ready || isBusy || !canPay() || totalMinor === null) return;
        try {
          const session = sdk.createApplePayOneTimePaymentSession();
          const { merchantCapabilities, supportedNetworks, merchantCountry } =
            session.formatConfigForPaymentRequest(
              eligible.getDetails("applepay").config,
            );
          openSheet(ready.Sheet, session, checkout, {
            merchantCapabilities,
            supportedNetworks,
            countryCode: merchantCountry ?? "US",
            currencyCode: currency,
            requiredBillingContactFields: ["name", "postalAddress"],
            total: {
              label: MERCHANT_NAME,
              amount: toPayPalValue(totalMinor, currency),
              type: "final",
            },
          });
        } catch {
          checkout.stop("start");
        }
      };
      element?.addEventListener("click", handleClick);
      /** Remove the click handler */
      const stopListening = (): void => {
        element?.removeEventListener("click", handleClick);
      };
      return stopListening;
    },
    [ready, sdk, eligible, currency, totalMinor, checkout, canPay, isBusy],
  );

  if (!ready) return null;
  return React.createElement("apple-pay-button", {
    ref: button,
    buttonstyle: "black",
    type: "donate",
    locale: payPalLocale(i18n.language),
    style: BUTTON_STYLE,
  });
};
