import { useCallback, useMemo, useRef, useState } from "react";
import {
  ApiError,
  createOrder,
  type GiftRequest,
  type PaymentMethod,
} from "./api";
import type { CheckoutConfig } from "./config";
import { type Settlement, settlePayment } from "./settlePayment";
import { findOrder, storeOrder } from "./storedOrders";

/** Why there is no payment; the donor was not charged in any of these cases */
export type Problem =
  | "cancelled"
  | "declined"
  | "authentication"
  | "expired"
  | "session"
  | "tooMany"
  | "start";

export type CheckoutState =
  | { phase: "idle"; problem: Problem | null }
  | { phase: "creating" | "approving" | "capturing"; method: PaymentMethod }
  | { phase: "done"; orderId: string; settlement: Settlement };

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
 * Explain why an order could not be created
 * @param error - Error
 * @returns Problem to show
 */
function readProblem(error: unknown): Problem {
  if (error instanceof ApiError && error.status === 401) return "session";
  if (error instanceof ApiError && error.status === 429) return "tooMany";
  return "start";
}

/** Steps of a payment, called by the payment methods */
export interface Checkout {
  state: CheckoutState;
  /**
   * Note that a payment sheet outside our page opens, before there is an order.
   * The form stays usable, because the sheet may close without telling us.
   * Returns a check that is false once the donor has started another payment.
   */
  begin: () => () => boolean;
  /** Create an order; a new one for every attempt */
  start: (method: PaymentMethod) => Promise<{ orderId: string }>;
  /**
   * Take the payment after the donor approved it. Resolves to false only when
   * the donor was certainly not charged.
   */
  approve: (method: PaymentMethod, orderId: string) => Promise<boolean>;
  /** Stop without a payment */
  stop: (problem: Problem) => void;
}

/**
 * Runs one payment at a time, from creating the order to its outcome
 * @param config - Settings
 * @param gift - The gift as shown to the donor, or null while it is incomplete
 * @returns State and steps
 */
export function usePayPalCheckout(
  config: CheckoutConfig,
  gift: ConfirmedGift | null,
): Checkout {
  const [state, setState] = useState<CheckoutState>({
    phase: "idle",
    problem: null,
  });
  // The reason an order failed, because PayPal reports only that it failed.
  const orderProblem = useRef<Problem | null>(null);

  // Counts what the donor started, so that a forgotten sheet cannot pay too.
  const attempts = useRef(0);

  const begin = useCallback(() => {
    attempts.current += 1;
    const attempt = attempts.current;
    orderProblem.current = null;
    setState({ phase: "idle", problem: null });
    /** Whether nothing else was started since */
    const isLatest = (): boolean => attempts.current === attempt;
    return isLatest;
  }, []);

  const start = useCallback(
    async (method: PaymentMethod) => {
      if (!gift) throw new Error("The gift is not complete");
      attempts.current += 1;
      orderProblem.current = null;
      setState({ phase: "creating", method });
      try {
        const order = await createOrder(
          config,
          { ...gift.request, method },
          gift.accessToken,
        );
        if (order.totalMinor !== gift.totalMinor) {
          throw new Error("The total is not the one the donor saw");
        }
        storeOrder({
          orderId: order.orderId,
          checkoutToken: order.checkoutToken,
          expiresAt: order.expiresAt,
          charityName: gift.charityName,
          formUrl: gift.formUrl,
        });
        setState({ phase: "approving", method });
        return { orderId: order.orderId };
      } catch (error) {
        orderProblem.current = readProblem(error);
        setState({ phase: "idle", problem: orderProblem.current });
        throw error;
      }
    },
    [config, gift],
  );

  const approve = useCallback(
    async (method: PaymentMethod, orderId: string) => {
      setState({ phase: "capturing", method });
      const order = findOrder(orderId);
      const settlement: Settlement = order
        ? await settlePayment(config, order)
        : { status: "failed", reason: "expired" };
      if (settlement.status === "failed") {
        setState({ phase: "idle", problem: settlement.reason });
        return false;
      }
      // Reloading this address asks for the outcome again.
      window.history.replaceState(
        null,
        "",
        `/checkout/return?token=${encodeURIComponent(orderId)}`,
      );
      setState({ phase: "done", orderId, settlement });
      return true;
    },
    [config],
  );

  const stop = useCallback((problem: Problem) => {
    setState((current) =>
      // Once the payment is being taken, only its outcome counts.
      current.phase === "capturing" || current.phase === "done"
        ? current
        : { phase: "idle", problem: orderProblem.current ?? problem },
    );
  }, []);

  return useMemo(
    () => ({ state, begin, start, approve, stop }),
    [state, begin, start, approve, stop],
  );
}
