/**
 * Showing, cancelling and restarting monthly gifts.
 * @module manage-fiat-subscription/handler
 */

import { identifyDonor } from "../_shared/donor-identity.ts";
import type { FunctionContext } from "../_shared/function-context.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import {
  type MonthlyCharge,
  type MonthlySubscription,
  nameRecipient,
} from "../_shared/monthly-charge.ts";
import type { MonthlyEmail } from "../_shared/monthly-email.ts";
import { readGiftToken } from "../_shared/monthly-gift-link.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";

const MAX_REQUESTS = 60;
const ACTIONS = ["list", "cancel", "resume"] as const;
type Action = (typeof ACTIONS)[number];
/** Charge states that are not finished */
const OPEN_STATES = ["claimed", "pending", "failed"];

export interface ManageDeps {
  context: FunctionContext;
  /** SUBSCRIPTION_LINK_SECRET */
  linkSecret: string | undefined;
  sendEmail: (email: MonthlyEmail) => Promise<void>;
  /** Deletes the payment methods of cancelled gifts at PayPal */
  deleteTokens: () => Promise<unknown>;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/** The gifts a caller may manage */
interface Access {
  gifts: MonthlySubscription[];
  mayResume: boolean;
}

/** A failed charge that will be tried again */
type OpenCharge = MonthlyCharge & { next_attempt_at: string | null };

/**
 * Read the action
 * @param body - Request body
 * @returns Action
 */
function readAction(body: JsonBody): Action {
  const action = ACTIONS.find((entry) => entry === body.action);
  if (!action) throw new HttpError(400, "Invalid action");
  return action;
}

/**
 * Find the gifts that the caller may manage
 * @param deps - Dependencies
 * @param req - Incoming request
 * @param body - Request body
 * @returns The gifts; cancelled ones only for an email link
 * @throws HttpError 401 when the caller is neither signed in nor has a link
 */
async function findGifts(
  deps: ManageDeps,
  req: Request,
  body: JsonBody,
): Promise<Access> {
  const query = deps.context.supabase.from("fiat_subscriptions").select("*");
  if (body.token !== undefined) {
    const link = await readGiftToken(deps.linkSecret, body.token);
    if (!link) throw new HttpError(403, "This link is not valid");
    const { data, error } = await query.eq("id", link.giftId);
    if (error) throw error;
    return { gifts: data, mayResume: link.purpose === "manage" };
  }

  const donor = await identifyDonor(deps.context.supabase, req);
  if (!donor) throw new HttpError(401, "Please sign in");
  const { data, error } = await query
    .eq("donor_id", donor.id)
    .in("status", ["active", "paused", "awaiting_token"])
    .order("created_at", { ascending: false });
  if (error) throw error;
  return { gifts: data, mayResume: true };
}

/**
 * Whether a payment has started and may still complete. A claimed charge has
 * its order_id only from start_monthly_capture onwards.
 * @param charge - Charge that is not finished
 * @returns True when the donor may still be charged after cancelling
 */
function isUnderway(charge: OpenCharge): boolean {
  return (
    charge.state === "pending" ||
    (charge.state === "claimed" && charge.order_id !== null)
  );
}

/**
 * Whether a gift can start again with its saved payment method
 * @param gift - Monthly gift
 * @returns True when it was paused only because payments failed
 */
function isResumable(gift: MonthlySubscription): boolean {
  return (
    gift.status === "paused" &&
    gift.status_reason === "payment_failed" &&
    gift.vault_id !== null
  );
}

/**
 * Describe a gift for the donor. Leaves out the payment token, the name and the
 * email address, because an email link can be forwarded.
 * @param context - Database and settings
 * @param gift - Monthly gift
 * @param mayResume - Whether the caller may restart it
 * @returns Gift for the page
 */
async function describeGift(
  context: FunctionContext,
  gift: MonthlySubscription,
  mayResume: boolean,
): Promise<JsonBody> {
  const { data, error } = await context.supabase
    .from("fiat_subscription_charges")
    .select("*")
    .eq("subscription_id", gift.id)
    .in("state", OPEN_STATES);
  if (error) throw error;
  const charges = data as OpenCharge[];
  const isActive = gift.status === "active";
  return {
    id: gift.id,
    recipient: await nameRecipient(context, gift),
    totalMinor: gift.total_minor,
    currency: gift.currency,
    paymentMethod: gift.payment_method,
    cardBrand: gift.card_type,
    cardLastFour: gift.card_last_four,
    status: gift.status,
    nextChargeAt: isActive ? gift.next_charge_at : null,
    retryAt:
      (isActive &&
        charges.find((charge) => charge.next_attempt_at)?.next_attempt_at) ||
      null,
    isPaymentUnderway: charges.some(isUnderway),
    canResume: mayResume && isResumable(gift),
  };
}

/**
 * Cancel a gift. Billing stops in the database first; deleting the payment
 * method at PayPal and the confirmation email follow.
 * @param deps - Dependencies
 * @param gift - Monthly gift
 */
async function cancelGift(
  deps: ManageDeps,
  gift: MonthlySubscription,
): Promise<void> {
  const { context, background, deleteTokens, sendEmail } = deps;
  const { data: isNew, error } = await context.supabase.rpc(
    "cancel_monthly_gift",
    { p_subscription_id: gift.id, p_reason: "donor_cancelled" },
  );
  if (error) throw error;
  if (!isNew) return;
  background(deleteTokens());
  background(
    sendEmail({
      kind: "cancelled",
      gift,
      recipient: await nameRecipient(context, gift),
      retryAt: null,
      canResume: false,
    }),
  );
}

/**
 * Start a paused gift again
 * @param context - Database and settings
 * @param gift - Monthly gift
 * @throws HttpError 409 when it cannot start again
 */
async function resumeGift(
  context: FunctionContext,
  gift: MonthlySubscription,
): Promise<void> {
  const { data, error } = await context.supabase.rpc("resume_monthly_gift", {
    p_subscription_id: gift.id,
  });
  if (error) throw error;
  if (!data) throw new HttpError(409, "This gift cannot be restarted");
}

/**
 * Handle a manage-fiat-subscription request
 * @param deps - Dependencies
 * @param req - Incoming request
 * @param body - Request body
 * @returns The gifts the caller may manage
 */
export async function handleManage(
  deps: ManageDeps,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  const { context } = deps;
  const action = readAction(body);
  await limitAttempts(
    context.supabase,
    req,
    "manage-gift",
    MAX_REQUESTS,
    context.serviceKey,
  );
  let access = await findGifts(deps, req, body);

  if (action !== "list") {
    const gift =
      body.token === undefined
        ? access.gifts.find(({ id }) => id === body.giftId)
        : access.gifts[0];
    if (!gift) throw new HttpError(404, "Monthly gift not found");
    if (action === "cancel") {
      await cancelGift(deps, gift);
    } else {
      if (!access.mayResume) {
        throw new HttpError(403, "This link can only cancel the gift");
      }
      await resumeGift(context, gift);
    }
    access = await findGifts(deps, req, body);
  }

  const { gifts, mayResume } = access;
  return {
    gifts: await Promise.all(
      gifts.map((gift) => describeGift(context, gift, mayResume)),
    ),
  };
}
