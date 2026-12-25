import React, { useEffect, useMemo, useRef } from "react";
import type { PaymentMethodProps } from "./PaymentMethods";
import type { WalletSession } from "./paypal/types";

/**
 * Whether PayPal should open in this tab. Phones often block or lose pop-ups.
 * @returns True on phones and tablets
 */
function prefersRedirect(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * PayPal or Venmo button, drawn by PayPal's SDK
 * @param props - Method, SDK and checkout steps
 * @returns Button
 */
export const WalletButton: React.FC<
  PaymentMethodProps & { method: "paypal" | "venmo" }
> = ({ method, sdk, checkout, canPay, isBusy, isMonthly }) => {
  const button = useRef<HTMLElement>(null);
  const { start, approve, stop } = checkout;

  // One session per set of steps; it holds no payment until it is started.
  const latest = useRef({ approve, stop });
  useEffect(
    /** Let the session call the current steps */
    function keepLatest() {
      latest.current = { approve, stop };
    },
    [approve, stop],
  );

  const callbacks = useMemo(
    () => ({
      onApprove: ({ orderId }: { orderId: string }) =>
        latest.current.approve(method, orderId),
      onCancel: () => latest.current.stop("cancelled"),
      onError: () => latest.current.stop("start"),
    }),
    [method],
  );

  const session = useRef<WalletSession | null>(null);
  useEffect(
    /** Create PayPal's session for this button */
    function createSession() {
      const current =
        method === "venmo"
          ? sdk.createVenmoOneTimePaymentSession(callbacks)
          : sdk.createPayPalOneTimePaymentSession({
              ...callbacks,
              savePayment: isMonthly,
            });
      session.current = current;
      /** End the session */
      const destroySession = (): void => {
        current.destroy();
      };
      return destroySession;
    },
    [sdk, method, callbacks, isMonthly],
  );

  useEffect(
    /** Start the payment on a click */
    function listen() {
      const element = button.current;
      /** Start at once: browsers allow a pop-up only right after the click */
      const handleClick = (): void => {
        if (isBusy || !canPay() || !session.current) return;
        const options =
          method === "paypal" && prefersRedirect()
            ? {
                presentationMode: "redirect" as const,
                autoRedirect: { enabled: true },
              }
            : { presentationMode: "auto" as const };
        session.current
          .start(options, start(method))
          .catch(() => latest.current.stop("start"));
      };
      element?.addEventListener("click", handleClick);
      /** Remove the click handler */
      const stopListening = (): void => {
        element?.removeEventListener("click", handleClick);
      };
      return stopListening;
    },
    [method, isBusy, canPay, start],
  );

  return React.createElement(`${method}-button`, {
    ref: button,
    type: "donate",
    class: "block w-full",
  });
};
