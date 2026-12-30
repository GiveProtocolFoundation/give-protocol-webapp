import { useCallback, useMemo, useRef, useState } from "react";
import { ApiError, createCheckout, type GiftRequest } from "./api";
import type { CheckoutConfig } from "./config";
import type { HelcimMessage } from "./helcimPay";
import { askOnce, type Settlement, settlePayment } from "./settlePayment";
import { type StoredOrder, storeOrder } from "./storedOrders";

/**
 * Why there is no payment. The donor was certainly not charged, except after
 * "cancelled": closing the window can cross with a payment.
 */
export type Problem =
  | "cancelled"
  | "declined"
  | "session"
  | "tooMany"
  | "start";

export type CheckoutState =
  | { phase: "idle"; problem: Problem | null }
  | { phase: "creating" | "confirming" }
  /** Helcim's payment window is open */
  | { phase: "paying"; paymentToken: string }
  | { phase: "done"; order: StoredOrder; settlement: Settlement };

/** The gift as confirmed by the donor */
export interface ConfirmedGift {
  request: GiftRequest;
  /** Total shown to the donor */
  totalMinor: number;
  charityName: string;
  formUrl: string;
  accessToken?: string;
}

/**
 * Explain why a payment could not be started
 * @param error - Error
 * @returns Problem to show
 */
function readProblem(error: unknown): Problem {
  if (error instanceof ApiError && error.status === 401) return "session";
  if (error instanceof ApiError && error.status === 429) return "tooMany";
  return "start";
}

/** Steps of a payment */
export interface Checkout {
  state: CheckoutState;
  /** Open the payment window. Every attempt is a new payment at Helcim. */
  start: () => Promise<void>;
  /** Go on with what the payment window reported */
  handleMessage: (message: HelcimMessage) => Promise<void>;
}

/**
 * Runs one payment, from storing the gift to its outcome
 * @param config - Settings
 * @param gift - The gift as shown to the donor, or null while it is incomplete
 * @returns State and steps
 */
export function useCheckout(
  config: CheckoutConfig,
  gift: ConfirmedGift | null,
): Checkout {
  const [state, setState] = useState<CheckoutState>({
    phase: "idle",
    problem: null,
  });

  // The payment in the open window. Only its first message counts: the window
  // also reports that it closes after a payment.
  const openPayment = useRef<StoredOrder | null>(null);

  const start = useCallback(async () => {
    if (!gift) return;
    setState({ phase: "creating" });
    try {
      const created = await createCheckout(
        config,
        gift.request,
        gift.accessToken,
      );
      if (created.totalMinor !== gift.totalMinor) {
        throw new Error("The total is not the one the donor saw");
      }
      openPayment.current = {
        orderId: created.orderId,
        checkoutToken: created.checkoutToken,
        expiresAt: created.expiresAt,
        charityName: gift.charityName,
        formUrl: gift.formUrl,
      };
      setState({ phase: "paying", paymentToken: created.paymentToken });
    } catch (error) {
      setState({ phase: "idle", problem: readProblem(error) });
    }
  }, [config, gift]);

  const handleMessage = useCallback(
    async (message: HelcimMessage) => {
      const order = openPayment.current;
      if (!order) return;
      openPayment.current = null;
      if (message.status === "declined") {
        setState({ phase: "idle", problem: "declined" });
        return;
      }
      setState({ phase: "confirming" });
      /** Show the outcome; reloading its address asks for it again */
      const finish = (settled: StoredOrder, settlement: Settlement): void => {
        storeOrder(settled);
        window.history.replaceState(
          null,
          "",
          `/checkout/return?order=${encodeURIComponent(settled.orderId)}`,
        );
        setState({ phase: "done", order: settled, settlement });
      };

      if (message.status === "closed") {
        // The window can close just after the payment.
        const outcome = await askOnce(config, order);
        if (outcome?.status === "recorded") finish(order, outcome);
        else setState({ phase: "idle", problem: "cancelled" });
        return;
      }
      const paid = {
        ...order,
        transactionId: message.transactionId ?? undefined,
      };
      const settlement = await settlePayment(config, paid);
      if (settlement.status === "failed") {
        setState({ phase: "idle", problem: "declined" });
      } else {
        finish(paid, settlement);
      }
    },
    [config],
  );

  return useMemo(
    () => ({ state, start, handleMessage }),
    [state, start, handleMessage],
  );
}
