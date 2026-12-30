/**
 * Confirming a card payment and recording the gift.
 * @module helcim-confirm-payment/handler
 *
 * The browser only names the transaction; what was paid is read from Helcim.
 * Say "failed" only when the donor was certainly not charged. Anything
 * uncertain is "pending": the page may ask again, and card-webhook records the
 * payment even when the page is closed.
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import type { HelcimClient } from "../_shared/helcim-client.ts";
import {
  type HelcimSession,
  isPaid,
  readTransaction,
  recordHelcimGift,
  type TransactionSummary,
} from "../_shared/helcim-payment.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";
import { isToken, sha256Hex } from "../_shared/secure-token.ts";

const MAX_REQUESTS = 30;

/** What the handler needs besides the request */
export interface ConfirmDeps {
  context: FunctionContext;
  getHelcim: () => HelcimClient;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/**
 * Describe the result for the page
 * @param session - Checkout session
 * @param status - Outcome
 * @param extra - More properties
 * @returns Response body
 */
function result(
  session: HelcimSession,
  status: "recorded" | "pending" | "failed",
  extra: JsonBody = {},
): JsonBody {
  return {
    status,
    giftMinor: session.gift_minor,
    feeCoverMinor: session.fee_cover_minor,
    totalMinor: session.total_minor,
    currency: session.currency,
    ...extra,
  };
}

/**
 * Find the session of this browser's payment
 * @param context - Database and settings
 * @param checkoutToken - Token given to the page that started the gift
 * @returns Checkout session
 */
async function findSession(
  context: FunctionContext,
  checkoutToken: unknown,
): Promise<HelcimSession> {
  if (!isToken(checkoutToken)) {
    throw new HttpError(400, "checkoutToken is required");
  }
  const { data, error } = await context.supabase
    .from("checkout_sessions")
    .select("*")
    .eq("provider", "helcim")
    .eq("checkout_token", await sha256Hex(checkoutToken))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(403, "Checkout session not found");
  return data as HelcimSession;
}

/**
 * Read the id of a Helcim transaction
 * @param value - transactionId from the request
 * @returns The id, or null when the page does not know it
 */
function readTransactionId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (!/^\d{1,18}$/.test(String(value))) {
    throw new HttpError(400, "Invalid transactionId");
  }
  return String(value);
}

/**
 * Keep a session whose payment is in doubt. It is not purged, and an admin
 * alert names it when nothing records the payment within a day.
 * @param context - Database and settings
 * @param session - Checkout session
 * @returns The answer for the page
 */
async function markInDoubt(
  context: FunctionContext,
  session: HelcimSession,
): Promise<JsonBody> {
  const { error } = await context.supabase
    .from("checkout_sessions")
    .update({ state: "capturing" })
    .eq("id", session.id)
    .eq("state", "created");
  if (error) console.error("Session not marked:", session.id, error);
  return result(session, "pending");
}

/**
 * Handle a helcim-confirm-payment request
 * @param deps - Dependencies
 * @param req - Incoming request
 * @param body - Request body
 * @returns Response body with status recorded, pending or failed
 */
export async function handleConfirm(
  deps: ConfirmDeps,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  const { context, background } = deps;
  await limitAttempts(
    context.supabase,
    req,
    "capture",
    MAX_REQUESTS,
    context.serviceKey,
  );
  const transactionId = readTransactionId(body.transactionId);
  const session = await findSession(context, body.checkoutToken);
  if (session.state === "recorded") return result(session, "recorded");
  if (!transactionId) return result(session, "pending");

  let payment: TransactionSummary | null = null;
  try {
    payment = readTransaction(
      await deps.getHelcim().getTransaction(transactionId),
    );
  } catch (error) {
    console.error("Payment lookup failed, session", session.id, error);
    return markInDoubt(context, session);
  }
  if (payment.invoiceNumber !== session.invoice_number) {
    console.error("Payment of another invoice, session", session.id);
    return markInDoubt(context, session);
  }
  if (!isPaid(payment)) {
    return result(session, "failed", { reason: "declined" });
  }

  try {
    const notify = await recordHelcimGift(context, session, payment);
    background(notify());
  } catch (error) {
    // The money has moved. The next request, or the webhook, records it.
    console.error("Payment not recorded, session", session.id, error);
    return markInDoubt(context, session);
  }
  return result(session, "recorded", { transactionId });
}
