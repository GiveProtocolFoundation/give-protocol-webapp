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
> = ({ method, sdk, checkout, canPay, isBusy }) => {
  const button = useRef<HTMLElement>(null);
  const { start, approve, stop } = checkout;

  // One session per set of steps; it holds no payment until it is started.
  const latest = useRef({ approve, stop });
  useEffect(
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
    function createSession() {
      const current =
        method === "venmo"
          ? sdk.createVenmoOneTimePaymentSession(callbacks)
          : sdk.createPayPalOneTimePaymentSession(callbacks);
      session.current = current;
      return function destroySession() {
        current.destroy();
      };
    },
    [sdk, method, callbacks],
  );

  useEffect(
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
      return function stopListening() {
        element?.removeEventListener("click", handleClick);
      };
    },
    [method, isBusy, canPay, start],
  );

  return React.createElement(`${method}-button`, {
    ref: button,
    type: "donate",
    class: "block w-full",
  });
};
