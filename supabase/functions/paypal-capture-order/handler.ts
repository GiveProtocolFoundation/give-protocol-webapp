/**
 * Taking the payment for a gift and recording it.
 * @module paypal-capture-order/handler
 *
 * The rule throughout: say "failed" only when the donor was certainly not
 * charged. Anything uncertain is "pending"; the page may ask again, and the
 * same request never charges twice.
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";
import {
  type OrderCapture,
  orderMatchesSession,
  passes3dSecure,
  readCapture,
} from "../_shared/paypal-capture.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "../_shared/paypal-client.ts";
import {
  type CheckoutSession,
  type MonthlyGift,
  recordPayPalGift,
} from "../_shared/record-fiat-donation.ts";
import { isToken, sha256Hex } from "../_shared/secure-token.ts";

const MAX_REQUESTS = 30;
/** Declined cards a donor may replace before starting again */
const MAX_CAPTURE_ATTEMPTS = 5;
/** States from which no payment has been taken */
const UNPAID_STATES = ["created", "approved", "failed"];
/** Capture statuses in which no money moved */
const DECLINED_STATUSES = ["DECLINED", "FAILED"];

/** What the handler needs besides the request */
export interface CaptureDeps {
  context: FunctionContext;
  paypal: PayPalClient;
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
  session: CheckoutSession,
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
 * Find the session of an order. Knowing the order id is not enough: the token
 * was given only to the page that created the order.
 * @param context - Database and settings
 * @param body - Request body
 * @returns Checkout session
 */
async function findSession(
  context: FunctionContext,
  body: JsonBody,
): Promise<CheckoutSession> {
  const { orderId, checkoutToken } = body;
  if (typeof orderId !== "string" || !isToken(checkoutToken)) {
    throw new HttpError(400, "orderId and checkoutToken are required");
  }
  const { data, error } = await context.supabase
    .from("checkout_sessions")
    .select("*")
    .eq("provider", "paypal")
    .eq("checkout_token", await sha256Hex(checkoutToken))
    .eq("paypal_order_id", orderId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(403, "Checkout session not found");
  return data as CheckoutSession;
}

/**
 * Move a session from one known state to another
 * @param context - Database and settings
 * @param session - Session as last read
 * @param changes - New column values
 * @returns False when another request changed the session first
 */
async function moveSession(
  context: FunctionContext,
  session: CheckoutSession,
  changes: Partial<CheckoutSession> & { validated?: boolean },
): Promise<boolean> {
  const { data, error } = await context.supabase
    .from("checkout_sessions")
    .update(changes)
    .eq("id", session.id)
    .eq("state", session.state)
    .eq("capture_attempts", session.capture_attempts)
    .select("id");
  if (error) throw error;
  if (data.length === 0) return false;
  Object.assign(session, changes);
  return true;
}

/**
 * Decide whether an order may be charged now. Every charge passes through
 * here, the first request and a repeated one alike.
 * @param session - Checkout session
 * @param order - The order at PayPal
 * @param attempt - Number of the attempt this charge belongs to
 * @returns Why not: an error, or a failed result; null when it may be charged
 */
function findObstacle(
  session: CheckoutSession,
  order: PayPalObject,
  attempt: number,
): HttpError | JsonBody | null {
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    return new HttpError(410, "This checkout has expired. Please start again.");
  }
  if (attempt > MAX_CAPTURE_ATTEMPTS) {
    return new HttpError(429, "Too many attempts. Please start again.");
  }
  if (!orderMatchesSession(order, session)) {
    console.error("PayPal order does not match session", session.id);
    return new HttpError(409, "This payment does not match the gift");
  }
  if (!passes3dSecure(order)) {
    return result(session, "failed", { reason: "authentication_failed" });
  }
  return null;
}

/**
 * Check an order and claim its session before it is charged
 * @param deps - Dependencies
 * @param session - Checkout session; becomes "capturing"
 * @param order - The order at PayPal
 * @returns The answer when it must not be charged, or null to go ahead
 */
async function prepareCharge(
  deps: CaptureDeps,
  session: CheckoutSession,
  order: PayPalObject,
): Promise<JsonBody | null> {
  // A session already in "capturing" repeats its last attempt under the same
  // PayPal request id; any other session starts a new attempt.
  const isRepeat = session.state === "capturing";
  const attempt = session.capture_attempts + (isRepeat ? 0 : 1);
  const obstacle = findObstacle(session, order, attempt);
  if (obstacle && isRepeat) {
    // The earlier request may still go through, so do not say it failed.
    console.error("Repeated capture not sent, session", session.id);
    return result(session, "pending");
  }
  if (obstacle instanceof HttpError) throw obstacle;
  if (obstacle || isRepeat) return obstacle;

  const claimed = await moveSession(deps.context, session, {
    state: "capturing",
    capture_attempts: attempt,
  });
  if (!claimed) throw new HttpError(409, "This payment is being processed");
  return null;
}

/**
 * Ask PayPal to take the payment
 * @param deps - Dependencies
 * @param session - Session in state "capturing"
 * @returns The captured order, or the result when there is none
 */
async function charge(
  deps: CaptureDeps,
  session: CheckoutSession,
): Promise<{ order: PayPalObject } | { outcome: JsonBody }> {
  try {
    // Repeating a request after a timeout reuses the id, so PayPal returns the
    // first payment. A new attempt after a decline gets a new id.
    const requestId = `${session.id}-${session.capture_attempts}`;
    return {
      order: await deps.paypal.captureOrder(session.paypal_order_id, requestId),
    };
  } catch (error) {
    console.error("PayPal capture failed for session", session.id, error);
    if (error instanceof PayPalError && error.isRefusal) {
      await moveSession(deps.context, session, { state: "failed" });
      return {
        outcome: result(session, "failed", { reason: error.issue }),
      };
    }
    return { outcome: result(session, "pending") };
  }
}

/**
 * Record the outcome of a payment
 * @param deps - Dependencies
 * @param session - Checkout session
 * @param order - The order at PayPal
 * @param capture - The payment inside it
 * @returns Response body
 */
async function settle(
  deps: CaptureDeps,
  session: CheckoutSession,
  order: PayPalObject,
  capture: OrderCapture,
): Promise<JsonBody> {
  if (DECLINED_STATUSES.includes(capture.status)) {
    await moveSession(deps.context, session, { state: "failed" });
    return result(session, "failed", { reason: "declined" });
  }
  if (capture.status !== "COMPLETED") {
    await moveSession(deps.context, session, { state: "pending" });
    return result(session, "pending");
  }

  let monthly: MonthlyGift | null;
  try {
    await moveSession(deps.context, session, {
      state: "captured",
      validated: true,
    });
    const gift = await recordPayPalGift(deps.context, session, order, capture);
    monthly = gift.monthly;
    deps.background(gift.notify());
  } catch (error) {
    // The money has moved. The next request, or the webhook, records it.
    console.error("Captured payment not recorded, session", session.id, error);
    return result(session, "pending");
  }
  return result(session, "recorded", { transactionId: capture.id, monthly });
}

/**
 * Look up the monthly gift that a payment started
 * @param context - Database and settings
 * @param session - Checkout session
 * @returns The monthly gift, or null for a one-time gift
 */
async function findMonthlyGift(
  context: FunctionContext,
  session: CheckoutSession,
): Promise<MonthlyGift | null> {
  if (session.donation_type !== "subscription") return null;
  const { data, error } = await context.supabase
    .from("fiat_subscriptions")
    .select("status, next_charge_at")
    .eq("checkout_session_id", session.id)
    .maybeSingle();
  if (error) throw error;
  return data && { status: data.status, nextChargeAt: data.next_charge_at };
}

/**
 * Answer a repeated request for a gift that is already recorded
 * @param context - Database and settings
 * @param session - Session in state "recorded"
 * @returns Response body
 */
async function repeatResult(
  context: FunctionContext,
  session: CheckoutSession,
): Promise<JsonBody> {
  const { data, error } = await context.supabase
    .from("fiat_donations")
    .select("transaction_id")
    .eq("checkout_session_id", session.id)
    .maybeSingle();
  if (error) throw error;
  return result(session, "recorded", {
    transactionId: data?.transaction_id ?? null,
    monthly: await findMonthlyGift(context, session),
  });
}

/**
 * Handle a paypal-capture-order request
 * @param deps - Dependencies
 * @param req - Incoming request
 * @param body - Request body
 * @returns Response body with status recorded, pending or failed
 */
export async function handleCapture(
  deps: CaptureDeps,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  const { context, paypal } = deps;
  await limitAttempts(
    context.supabase,
    req,
    "capture",
    MAX_REQUESTS,
    context.serviceKey,
  );
  const session = await findSession(context, body);
  if (session.state === "recorded") return repeatResult(context, session);
  const isUnpaid = UNPAID_STATES.includes(session.state);

  let order: PayPalObject;
  try {
    order = await paypal.getOrder(session.paypal_order_id);
  } catch (error) {
    console.error("PayPal order lookup failed, session", session.id, error);
    if (isUnpaid)
      throw new HttpError(502, "The payment could not be completed");
    return result(session, "pending");
  }

  let capture = readCapture(order);
  const mayCharge = isUnpaid || session.state === "capturing";
  if (mayCharge && (!capture || DECLINED_STATUSES.includes(capture.status))) {
    const refused = await prepareCharge(deps, session, order);
    if (refused) return refused;
    const charged = await charge(deps, session);
    if ("outcome" in charged) return charged.outcome;
    order = charged.order;
    capture = readCapture(order);
  }

  return capture
    ? await settle(deps, session, order, capture)
    : result(session, "pending");
}
