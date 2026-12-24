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

const SUPERSEDED = "The donor started another payment";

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

/** Whether an attempt is still the one the donor started last */
export type AttemptCheck = () => boolean;

/** Steps of a payment, called by the payment methods */
export interface Checkout {
  state: CheckoutState;
  /**
   * Note that a payment sheet outside our page opens, before there is an order.
   * The form stays usable, because the sheet may close without telling us.
   * Returns a check that is false once the donor has started another payment.
   */
  begin: () => AttemptCheck;
  /**
   * Create an order; a new one for every attempt. Pass the check of `begin` to
   * go on with that attempt. Rejects once the donor started another payment.
   */
  start: (
    method: PaymentMethod,
    isLatest?: AttemptCheck,
  ) => Promise<{ orderId: string }>;
  /**
   * Take the payment after the donor approved it. Resolves to false only when
   * the donor was certainly not charged. An order of an earlier attempt is
   * never charged.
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
  // The only order that may be charged: the one of the latest attempt.
  const currentOrder = useRef<string | null>(null);

  const newAttempt = useCallback((): AttemptCheck => {
    attempts.current += 1;
    const attempt = attempts.current;
    orderProblem.current = null;
    currentOrder.current = null;
    /** Whether nothing else was started since */
    const isLatest = (): boolean => attempts.current === attempt;
    return isLatest;
  }, []);

  const begin = useCallback(() => {
    const isLatest = newAttempt();
    setState({ phase: "idle", problem: null });
    return isLatest;
  }, [newAttempt]);

  const start = useCallback(
    async (method: PaymentMethod, isLatest: AttemptCheck = newAttempt()) => {
      if (!gift) throw new Error("The gift is not complete");
      if (!isLatest()) throw new Error(SUPERSEDED);
      setState({ phase: "creating", method });
      try {
        const order = await createOrder(
          config,
          { ...gift.request, method },
          gift.accessToken,
        );
        if (!isLatest()) throw new Error(SUPERSEDED);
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
        currentOrder.current = order.orderId;
        setState({ phase: "approving", method });
        return { orderId: order.orderId };
      } catch (error) {
        // A payment that started later keeps its own state.
        if (isLatest()) {
          orderProblem.current = readProblem(error);
          setState({ phase: "idle", problem: orderProblem.current });
        }
        throw error;
      }
    },
    [config, gift, newAttempt],
  );

  const approve = useCallback(
    async (method: PaymentMethod, orderId: string) => {
      if (currentOrder.current !== orderId) return false;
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
