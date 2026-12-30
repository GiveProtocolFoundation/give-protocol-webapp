/**
 * Helcim's payment window (HelcimPay.js). Helcim serves the frame, so card data
 * never reaches our page. Their start.js only builds this address and adds the
 * frame, so the page does both itself and runs no script of Helcim.
 */

export const HELCIM_ORIGIN = "https://secure.helcim.app";

/** What the payment window reports */
export type HelcimMessage =
  /** Paid. The id is null when Helcim's message could not be read. */
  | { status: "paid"; transactionId: string | null }
  | { status: "declined" }
  /** The donor closed the window */
  | { status: "closed" };

/**
 * Address of the payment window
 * @param paymentToken - Token from helcim-create-checkout
 * @returns URL for the frame
 */
export function paymentUrl(paymentToken: string): string {
  // Helcim compares the origin with the sites allowed for the API token.
  const origin = encodeURIComponent(window.location.origin);
  return `${HELCIM_ORIGIN}/helcim-pay/${encodeURIComponent(paymentToken)}?allowExit&origin=${origin}`;
}

/**
 * Find the transaction id in the message about a payment. Helcim documents
 * the message as an object and sends it as JSON text in some versions.
 * @param message - eventMessage
 * @returns The id, or null
 */
function readTransactionId(message: unknown): string | null {
  let content = message;
  try {
    if (typeof content === "string") content = JSON.parse(content);
  } catch {
    return null;
  }
  const outer = content as { data?: { data?: unknown } } | null;
  const data = (outer?.data?.data ?? outer?.data) as
    | { transactionId?: unknown }
    | undefined;
  const id = String(data?.transactionId ?? "");
  return /^\d+$/.test(id) ? id : null;
}

/**
 * Read a message sent to our page
 * @param event - Message event
 * @param paymentToken - Token of the open payment window
 * @returns What happened, or null when the message is not from this window
 */
export function readHelcimMessage(
  { origin, data }: Pick<MessageEvent, "origin" | "data">,
  paymentToken: string,
): HelcimMessage | null {
  if (origin !== HELCIM_ORIGIN) return null;
  if (data?.eventName !== `helcim-pay-js-${paymentToken}`) return null;
  switch (data.eventStatus) {
    case "SUCCESS":
      return {
        status: "paid",
        transactionId: readTransactionId(data.eventMessage),
      };
    case "ABORTED":
      return { status: "declined" };
    case "HIDE":
      return { status: "closed" };
    default:
      return null;
  }
}
