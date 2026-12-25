import {
  ApiError,
  captureOrder,
  type CaptureResponse,
  type MonthlyGift,
} from "./api";
import type { CheckoutConfig } from "./config";
import type { StoredOrder } from "./storedOrders";

/** Waits before each question about a payment that is not settled yet */
const DELAYS_MS = [0, 2_000, 4_000, 8_000];

/** What became of a payment */
export type Settlement =
  | {
      status: "recorded";
      totalMinor: number;
      currency: string;
      /** Null for a one-time gift */
      monthly: MonthlyGift | null;
    }
  /** Unknown or still in progress: never tell the donor to pay again */
  | { status: "pending" }
  /** The donor was certainly not charged */
  | { status: "failed"; reason: "declined" | "authentication" | "expired" };

/**
 * Wait
 * @param delay - Milliseconds
 * @returns Resolves after the delay
 */
function wait(delay: number): Promise<void> {
  /** Resolve after the delay */
  const start = (resolve: () => void): void => {
    setTimeout(resolve, delay);
  };
  return new Promise(start);
}

/**
 * Read a final answer
 * @param answer - Answer of the capture function
 * @returns The outcome, or null when it is not final
 */
function readAnswer(answer: CaptureResponse): Settlement | null {
  if (answer.status === "recorded") {
    const { totalMinor, currency, monthly = null } = answer;
    return { status: "recorded", totalMinor, currency, monthly };
  }
  if (answer.status !== "failed") return null;
  return {
    status: "failed",
    reason:
      answer.reason === "authentication_failed" ? "authentication" : "declined",
  };
}

/**
 * Ask the server once to take the payment
 * @param config - Settings
 * @param order - The order
 * @returns The outcome, or null when it is not known yet
 */
async function askOnce(
  config: CheckoutConfig,
  order: StoredOrder,
): Promise<Settlement | null> {
  try {
    return readAnswer(await captureOrder(config, order));
  } catch (error) {
    // 410 is the only refusal that proves that nothing was charged. After any
    // other error, or no answer, the payment may have gone through.
    return error instanceof ApiError && error.status === 410
      ? { status: "failed", reason: "expired" }
      : null;
  }
}

/**
 * Take the payment of an approved order and wait for the outcome. Asking again
 * is safe: the server never charges an order twice.
 * @param config - Settings
 * @param order - The order
 * @param delays - Waits before each question
 * @returns The outcome
 */
export async function settlePayment(
  config: CheckoutConfig,
  order: StoredOrder,
  [delay, ...later]: readonly number[] = DELAYS_MS,
): Promise<Settlement> {
  await wait(delay);
  const outcome = await askOnce(config, order);
  if (outcome) return outcome;
  return later.length > 0
    ? settlePayment(config, order, later)
    : { status: "pending" };
}
