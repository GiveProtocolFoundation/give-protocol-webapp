import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type HelcimMessage, paymentUrl, readHelcimMessage } from "./helcimPay";

/**
 * What Helcim's frame may do. Forms and pop-ups are for the bank's extra check
 * of a card. It may not move our page to another address. Its scripts keep
 * their own origin, which is not ours, so they cannot lift these limits.
 */
const FRAME_PERMISSIONS =
  "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox";

interface PaymentWindowProps {
  paymentToken: string;
  /** Called with what the window reports, and when the donor cancels */
  onMessage: (message: HelcimMessage) => void;
  onCancel: () => void;
}

/**
 * Helcim's card form, over the whole page. Our own button closes it too, in
 * case the frame does not load.
 * @param props - Token of the payment and what to do with its messages
 * @returns Dialog with the frame
 */
export const PaymentWindow: React.FC<PaymentWindowProps> = ({
  paymentToken,
  onMessage,
  onCancel,
}) => {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(
    /** Move the focus from the page behind into the card form */
    function focusFrame() {
      frame.current?.focus();
    },
    [],
  );
  useEffect(
    /** Listen to the frame while it is open */
    function listen() {
      /** Pass on the messages of this payment */
      const handleMessage = (event: MessageEvent): void => {
        const message = readHelcimMessage(event, paymentToken);
        if (message) onMessage(message);
      };
      window.addEventListener("message", handleMessage);
      /** Stop listening when the frame closes */
      const stopListening = (): void => {
        window.removeEventListener("message", handleMessage);
      };
      return stopListening;
    },
    [paymentToken, onMessage],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("checkout.window.title")}
      className="fixed inset-0 z-50 !m-0 flex flex-col bg-white"
    >
      <iframe
        ref={frame}
        src={paymentUrl(paymentToken)}
        title={t("checkout.window.title")}
        allow="payment"
        sandbox={FRAME_PERMISSIONS}
        className="w-full grow border-0"
      />
      <button
        type="button"
        onClick={onCancel}
        className="min-h-12 border-t border-gray-200 px-5 font-medium text-gray-700 underline"
      >
        {t("checkout.window.cancel")}
      </button>
    </div>
  );
};
