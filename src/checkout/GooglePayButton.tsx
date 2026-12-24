import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toPayPalValue } from "../../supabase/functions/_shared/money.ts";
import type { DeviceWalletProps } from "./PaymentMethods";
import {
  type GooglePaymentsClient,
  googleButtonLocale,
  googlePayRequest,
  openGooglePay,
} from "./paypal/googlePay";
import type {
  GooglePayConfig,
  GooglePaymentMethodData,
  GooglePaySession,
} from "./paypal/types";
import type { AttemptCheck, Checkout } from "./usePayPalCheckout";

/** Google Pay once it can be used */
interface ReadyGooglePay {
  client: GooglePaymentsClient;
  session: GooglePaySession;
  config: GooglePayConfig;
}

/**
 * Whether the donor closed Google's sheet
 * @param error - Error of loadPaymentData
 * @returns True when nothing went wrong
 */
function isCancelled(error: unknown): boolean {
  return (error as { statusCode?: string } | null)?.statusCode === "CANCELED";
}

/**
 * Pay with the card chosen in Google's sheet, which is closed by now. The
 * bank's check opens on our page and could not appear above the sheet.
 * @param session - PayPal's session
 * @param checkout - Checkout steps
 * @param paymentMethodData - Answer of Google
 * @param isLatest - False once the donor started another payment
 */
async function payWithGoogle(
  session: GooglePaySession,
  { start, approve, stop }: Checkout,
  paymentMethodData: GooglePaymentMethodData,
  isLatest: AttemptCheck,
): Promise<void> {
  // Rejects when another payment started before the order was ready.
  const { orderId } = await start("google_pay", isLatest);
  const { status } = await session.confirmOrder({ orderId, paymentMethodData });
  if (!isLatest()) return;
  if (status === "PAYER_ACTION_REQUIRED") {
    try {
      await session.initiatePayerAction({ orderId });
    } catch {
      if (isLatest()) stop("authentication");
      return;
    }
    if (!isLatest()) return;
  }
  // The server checks the bank's answer again before it takes the payment.
  await approve("google_pay", orderId);
}

/**
 * Google Pay button. Shown only when this browser can use Google Pay.
 * @param props - SDK, eligibility, total and checkout steps
 * @returns Button, or nothing
 */
export const GooglePayButton: React.FC<
  DeviceWalletProps & { environment: "TEST" | "PRODUCTION" }
> = ({
  sdk,
  eligible,
  environment,
  currency,
  totalMinor,
  checkout,
  canPay,
  isBusy,
}) => {
  const { t, i18n } = useTranslation();
  const [ready, setReady] = useState<ReadyGooglePay | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const pay = useRef<() => void>(() => undefined);

  useEffect(
    /** Find out whether this donor can use Google Pay */
    function prepare() {
      let isCurrent = true;
      const session = sdk.createGooglePayOneTimePaymentSession();
      const config = session.formatConfigForPaymentRequest(
        eligible.getDetails("googlepay").config,
      );
      openGooglePay(config, environment).then(
        (client) =>
          isCurrent && setReady(client && { client, session, config }),
        // The other payment methods still work.
        () => isCurrent && setReady(null),
      );
      /** Ignore an answer that comes too late */
      const cancel = (): void => {
        isCurrent = false;
      };
      return cancel;
    },
    [sdk, eligible, environment],
  );

  useEffect(
    /** Let the button use the gift that is on the page now */
    function keepLatest() {
      /** Open Google's sheet at once: browsers allow it only after a click */
      pay.current = (): void => {
        if (!ready || isBusy || !canPay() || totalMinor === null) return;
        const { client, session, config } = ready;
        const isLatest = checkout.begin();
        /** Pay with the chosen card, unless the donor went on without it */
        const handleCard = ({
          paymentMethodData,
        }: {
          paymentMethodData: GooglePaymentMethodData;
        }): void => {
          if (!isLatest()) return;
          payWithGoogle(session, checkout, paymentMethodData, isLatest).catch(
            () => isLatest() && checkout.stop("declined"),
          );
        };
        /** Say why there is no payment */
        const handleClosed = (error: unknown): void => {
          if (!isLatest()) return;
          checkout.stop(isCancelled(error) ? "cancelled" : "start");
        };
        client
          .loadPaymentData(
            googlePayRequest(config, {
              currency,
              amount: toPayPalValue(totalMinor, currency),
              label: t("checkout.total"),
            }),
          )
          .then(handleCard, handleClosed);
      };
    },
    [ready, isBusy, canPay, totalMinor, currency, checkout, t],
  );

  useEffect(
    /** Put Google's button on the page */
    function showButton() {
      if (!ready) return undefined;
      const button = ready.client.createButton({
        onClick: () => pay.current(),
        buttonType: "donate",
        buttonSizeMode: "fill",
        buttonLocale: googleButtonLocale(i18n.language),
      });
      container.current?.appendChild(button);
      /** Remove the button */
      const removeButton = (): void => {
        button.remove();
      };
      return removeButton;
    },
    [ready, i18n.language],
  );

  return ready && <div ref={container} className="h-12" />;
};
