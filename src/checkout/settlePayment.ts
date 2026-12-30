import { confirmPayment, type ConfirmResponse } from "./api";
import type { CheckoutConfig } from "./config";
import type { StoredOrder } from "./storedOrders";

/** Waits before each question about a payment that is not settled yet */
const DELAYS_MS = [0, 2_000, 4_000, 8_000];

/** What became of a payment */
export type Settlement =
  | { status: "recorded"; totalMinor: number; currency: string }
  /** Unknown or still in progress: never tell the donor to pay again */
  | { status: "pending" }
  /** The donor was certainly not charged */
  | { status: "failed" };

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
 * @param answer - Answer of helcim-confirm-payment
 * @returns The outcome, or null when it is not final
 */
function readAnswer({
  status,
  totalMinor,
  currency,
}: ConfirmResponse): Settlement | null {
  if (status === "recorded") return { status, totalMinor, currency };
  return status === "failed" ? { status } : null;
}

/**
 * Ask the server once about a payment
 * @param config - Settings
 * @param order - The payment
 * @returns The outcome, or null when it is not known yet
 */
export async function askOnce(
  config: CheckoutConfig,
  order: StoredOrder,
): Promise<Settlement | null> {
  try {
    return readAnswer(await confirmPayment(config, order));
  } catch {
    // Without an answer, the payment may have gone through.
    return null;
  }
}

/**
 * Wait for the outcome of a payment. Asking again is safe: nothing here
 * charges the donor.
 * @param config - Settings
 * @param order - The payment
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
