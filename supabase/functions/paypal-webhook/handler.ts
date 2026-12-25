/**
 * Applying PayPal webhook events.
 * @module paypal-webhook/handler
 *
 * An event only says that something changed. The payment, refund or dispute is
 * always read again from PayPal, so late, repeated and out-of-order events all
 * lead to the same records.
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import { toMinorUnits } from "../_shared/money.ts";
import {
  applyChargePayment,
  type MonthlyCharge,
} from "../_shared/monthly-charge.ts";
import type { MonthlyEmail } from "../_shared/monthly-email.ts";
import {
  describeCapture,
  readCapture,
  readCaptures,
  readSettlement,
} from "../_shared/paypal-capture.ts";
import type {
  PayPalClient,
  PayPalObject,
  WebhookSignature,
} from "../_shared/paypal-client.ts";
import {
  type CheckoutSession,
  recordPayPalGift,
} from "../_shared/record-fiat-donation.ts";
import { isUuid, recordPayPalRefund } from "../_shared/record-refund.ts";
import { type DisputeSummary, readDispute } from "./dispute.ts";

/** What the handler needs besides the request */
export interface WebhookDeps {
  context: FunctionContext;
  paypal: PayPalClient;
  /** Id of our webhook at PayPal */
  webhookId: string | undefined;
  /** SUBSCRIPTION_LINK_SECRET */
  linkSecret: string | undefined;
  sendEmail: (email: MonthlyEmail) => Promise<void>;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/** The parts of an event used here */
interface PayPalEvent {
  id: string;
  event_type: string;
  resource: PayPalObject;
}

/** A recorded gift */
interface Gift {
  amount_cents: number;
  currency: string;
}

/** Outcome, returned for PayPal's delivery log */
type Outcome = "applied" | "ignored" | "duplicate";

/** Capture statuses in which the donor has paid */
const PAID_STATUSES = ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"];
/** Capture statuses in which no money moved */
const DECLINED_STATUSES = ["DECLINED", "FAILED"];
/** Session states in which a declined payment is news */
const WAITING_STATES = ["capturing", "pending"];

const SIGNATURE_HEADERS: Readonly<Record<keyof WebhookSignature, string>> = {
  auth_algo: "paypal-auth-algo",
  cert_url: "paypal-cert-url",
  transmission_id: "paypal-transmission-id",
  transmission_sig: "paypal-transmission-sig",
  transmission_time: "paypal-transmission-time",
};

/**
 * Read the signature headers
 * @param headers - Request headers
 * @returns Signature
 * @throws HttpError 400 when one is missing
 */
function readSignature(headers: Headers): WebhookSignature {
  const entries = Object.entries(SIGNATURE_HEADERS).map(([field, header]) => [
    field,
    headers.get(header),
  ]);
  if (entries.some(([, value]) => !value)) {
    throw new HttpError(400, "Missing signature");
  }
  return Object.fromEntries(entries) as WebhookSignature;
}

/**
 * Parse an event
 * @param rawBody - Request body
 * @returns The event
 * @throws HttpError 400 when the body is not a PayPal event
 */
function parseEvent(rawBody: string): PayPalEvent {
  let event: Partial<PayPalEvent> | null;
  try {
    event = JSON.parse(rawBody) as Partial<PayPalEvent> | null;
  } catch {
    event = null;
  }
  if (
    typeof event?.id !== "string" ||
    typeof event.event_type !== "string" ||
    typeof event.resource !== "object" ||
    event.resource === null
  ) {
    throw new HttpError(400, "Invalid event");
  }
  return event as PayPalEvent;
}

/**
 * Find the payment a refund belongs to
 * @param refund - PayPal refund, or the resource of a reversal
 * @returns Capture id, or null when the object has no link to one
 */
function readRefundedCapture(refund: PayPalObject): string | null {
  const links = (refund.links ?? []) as Array<{ rel?: string; href?: string }>;
  const parent = links.find(({ rel }) => rel === "up")?.href;
  return parent?.match(/\/captures\/([A-Za-z0-9-]+)/)?.[1] ?? null;
}

/**
 * Find the order of a payment
 * @param capture - PayPal capture
 * @returns Order id, or null when PayPal did not name it
 */
function readOrderId(capture: PayPalObject): string | null {
  const related = capture.supplementary_data as
    | { related_ids?: { order_id?: string } }
    | undefined;
  return related?.related_ids?.order_id ?? null;
}

/** Applies the events of one delivery */
class EventProcessor {
  private readonly deps: WebhookDeps;

  constructor(deps: WebhookDeps) {
    this.deps = deps;
  }

  /**
   * Look up a recorded gift
   * @param captureId - PayPal capture id
   * @returns The gift, or null
   */
  private async findGift(captureId: string): Promise<Gift | null> {
    const { data, error } = await this.deps.context.supabase
      .from("fiat_donations")
      .select("amount_cents, currency")
      .eq("processor", "paypal")
      .eq("transaction_id", captureId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  /**
   * Find the checkout session of a payment
   * @param capture - PayPal capture
   * @returns The session, or null for a payment made outside our checkout
   * @throws When the payment names a session that does not exist
   */
  private async findSession(
    capture: PayPalObject,
  ): Promise<CheckoutSession | null> {
    if (!isUuid(capture.custom_id)) return null;
    const { data, error } = await this.deps.context.supabase
      .from("checkout_sessions")
      .select("*")
      .eq("provider", "paypal")
      .eq("id", capture.custom_id)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new Error(`No session ${capture.custom_id} for ${capture.id}`);
    }
    return data as CheckoutSession;
  }

  /**
   * Find the monthly charge of a payment
   * @param capture - PayPal capture
   * @returns The charge, or null when a checkout made the payment
   */
  private async findMonthlyCharge(
    capture: PayPalObject,
  ): Promise<MonthlyCharge | null> {
    if (!isUuid(capture.custom_id)) return null;
    const { data, error } = await this.deps.context.supabase
      .from("fiat_subscription_charges")
      .select("*")
      .eq("id", capture.custom_id)
      .maybeSingle();
    if (error) throw error;
    return data as MonthlyCharge | null;
  }

  /**
   * Bring a monthly charge up to date
   * @param charge - The charge
   * @param capture - Its payment, from PayPal
   * @returns The recorded gift, or null when it is not paid
   */
  private async syncMonthlyCharge(
    charge: MonthlyCharge,
    capture: PayPalObject,
  ): Promise<Gift | null> {
    const payment = describeCapture(capture);
    const orderId = readOrderId(capture) ?? charge.order_id;
    if (!payment || !orderId) {
      throw new Error(`Payment ${capture.id} names no order or amount`);
    }
    const outcome = await applyChargePayment(
      this.deps,
      charge,
      orderId,
      payment,
    );
    return outcome === "recorded"
      ? { amount_cents: payment.amountMinor, currency: payment.currency }
      : null;
  }

  /**
   * Update a session whose payment is not complete
   * @param session - Checkout session
   * @param status - Status of the payment at PayPal
   */
  private async updateUnpaidSession(
    session: CheckoutSession,
    status: string,
  ): Promise<void> {
    let state: string | null = null;
    if (status === "PENDING") {
      state = "pending";
    } else if (DECLINED_STATUSES.includes(status)) {
      // Another attempt may be running. The session has failed only when each
      // attempt has an answer and none of them succeeded.
      const captures = readCaptures(
        await this.deps.paypal.getOrder(session.paypal_order_id),
      );
      const isOver =
        captures.length >= session.capture_attempts &&
        captures.every((entry) =>
          DECLINED_STATUSES.includes(String(entry.status)),
        );
      state = isOver ? "failed" : null;
    }
    if (!state) return;
    const { error } = await this.deps.context.supabase
      .from("checkout_sessions")
      .update({ state })
      .eq("id", session.id)
      .eq("capture_attempts", session.capture_attempts)
      .in("state", WAITING_STATES);
    if (error) throw error;
  }

  /**
   * Bring the record of a payment up to date
   * @param captureId - PayPal capture id
   * @returns The recorded gift, or null when it is not a completed gift of ours
   */
  async syncPayment(captureId: string): Promise<Gift | null> {
    const { context, paypal, background } = this.deps;
    const capture = await paypal.getCapture(captureId);
    const existing = await this.findGift(captureId);
    if (existing) {
      const { error } = await context.supabase.rpc("set_paypal_settlement", {
        p_capture_id: captureId,
        p_settlement: readSettlement(capture),
      });
      if (error) throw error;
      return existing;
    }

    const charge = await this.findMonthlyCharge(capture);
    if (charge) return this.syncMonthlyCharge(charge, capture);

    const session = await this.findSession(capture);
    if (!session) return null;
    const payment = describeCapture(capture);
    if (!payment || !PAID_STATUSES.includes(payment.status)) {
      await this.updateUnpaidSession(session, String(capture.status));
      return null;
    }

    const order = await paypal.getOrder(session.paypal_order_id);
    const gift = await recordPayPalGift(context, session, order, payment);
    background(gift.notify());
    return { amount_cents: payment.amountMinor, currency: payment.currency };
  }

  /**
   * Add a saved payment method to its monthly gift
   * @param token - PayPal payment token
   * @returns Whether it belongs to one of our monthly gifts
   */
  async applySavedMethod(token: PayPalObject): Promise<Outcome> {
    const orderId =
      (token.metadata as { order_id?: string } | undefined)?.order_id ?? null;
    if (await this.attachToken(token, orderId)) return "applied";
    if (!orderId) return "ignored";

    const { data: session, error } = await this.deps.context.supabase
      .from("checkout_sessions")
      .select("id")
      .eq("provider", "paypal")
      .eq("paypal_order_id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!session) return "ignored";

    // The token can arrive before the first payment was recorded.
    const capture = readCapture(await this.deps.paypal.getOrder(orderId));
    if (capture) await this.syncPayment(capture.id);
    if (await this.attachToken(token, orderId)) return "applied";
    throw new Error(`No monthly gift yet for order ${orderId}`);
  }

  /**
   * Store the token on the monthly gift that waits for it
   * @param token - PayPal payment token
   * @param orderId - Order that saved it, when PayPal names one
   * @returns False when no monthly gift matches
   */
  private async attachToken(
    token: PayPalObject,
    orderId: string | null,
  ): Promise<boolean> {
    const { data, error } = await this.deps.context.supabase.rpc(
      "attach_paypal_vault_token",
      {
        p_order_id: orderId,
        p_vault_id: String(token.id),
        p_customer_id:
          (token.customer as { id?: string } | undefined)?.id ?? null,
      },
    );
    if (error) throw error;
    return data === true;
  }

  /**
   * Pause the monthly gifts of a payment method that was removed, for example
   * by the donor on PayPal's site
   * @param vaultId - PayPal payment token id
   * @returns Whether a monthly gift used it
   */
  async applyRemovedMethod(vaultId: string): Promise<Outcome> {
    const { data, error } = await this.deps.context.supabase
      .from("fiat_subscriptions")
      .update({
        status: "paused",
        status_reason: "payment_method_removed",
        updated_at: new Date().toISOString(),
      })
      .eq("processor", "paypal")
      .eq("vault_id", vaultId)
      .eq("status", "active")
      .select("id");
    if (error) throw error;
    return data.length > 0 ? "applied" : "ignored";
  }

  /**
   * Record a refund
   * @param refundId - PayPal refund id
   * @returns Whether it was a refund of one of our gifts
   */
  async applyRefund(refundId: string): Promise<Outcome> {
    const refund = await this.deps.paypal.getRefund(refundId);
    const captureId = readRefundedCapture(refund);
    if (!captureId) throw new Error(`Refund ${refundId} names no payment`);
    return this.saveRefund(captureId, refund);
  }

  /**
   * Save a refund and email the donor
   * @param captureId - The refunded payment
   * @param refund - PayPal refund
   * @param reason - Reason stored when it was not started here
   * @returns Whether it was a refund of one of our gifts
   */
  private async saveRefund(
    captureId: string,
    refund: PayPalObject,
    reason?: string,
  ): Promise<Outcome> {
    // The refund can arrive before the payment itself was recorded.
    if (!(await this.syncPayment(captureId))) return "ignored";
    const { context, background } = this.deps;
    const saved = await recordPayPalRefund(context, captureId, refund, reason);
    if (saved) background(saved.notify());
    return "applied";
  }

  /**
   * Record a payment that PayPal took back. That normally comes with a dispute,
   * which then does the bookkeeping; without one it counts as a refund.
   * @param resource - Resource of the event
   * @returns Whether it was one of our gifts
   */
  async applyReversal(resource: PayPalObject): Promise<Outcome> {
    const captureId = readRefundedCapture(resource) ?? String(resource.id);
    const gift = await this.syncPayment(captureId);
    if (!gift) return "ignored";

    const disputeIds = await this.deps.paypal.listDisputeIds(captureId);
    if (disputeIds.length > 0) {
      for (const disputeId of disputeIds) await this.applyDispute(disputeId);
      return "applied";
    }
    return this.saveRefund(
      captureId,
      { ...resource, status: "COMPLETED" },
      "Payment reversed by PayPal",
    );
  }

  /**
   * Record a dispute and its outcome
   * @param disputeId - PayPal dispute id
   * @returns Whether it was about one of our gifts
   */
  async applyDispute(disputeId: string): Promise<Outcome> {
    const dispute = readDispute(await this.deps.paypal.getDispute(disputeId));
    const gifts: Array<{ captureId: string; gift: Gift }> = [];
    for (const captureId of dispute.captureIds) {
      const gift = await this.syncPayment(captureId);
      if (gift) gifts.push({ captureId, gift });
    }
    if (gifts.length === 0) return "ignored";
    if (gifts.length > 1) {
      throw new Error(`Dispute ${disputeId} covers several gifts`);
    }
    await this.openDispute(dispute, gifts[0].captureId, gifts[0].gift);
    if (dispute.isResolved) await this.resolveDispute(dispute);
    return "applied";
  }

  /**
   * Record an open dispute and hold the money
   * @param dispute - The dispute
   * @param captureId - The disputed payment
   * @param gift - Its gift
   */
  private async openDispute(
    dispute: DisputeSummary,
    captureId: string,
    gift: Gift,
  ): Promise<void> {
    // PayPal can state the amount in the donor's currency; then hold it all.
    const { amount } = dispute;
    const amountMinor =
      amount?.currency_code === gift.currency
        ? Math.min(
            toMinorUnits(amount.value, amount.currency_code),
            gift.amount_cents,
          )
        : gift.amount_cents;
    const { data, error } = await this.deps.context.supabase.rpc(
      "record_processor_dispute",
      {
        p_processor: "paypal",
        p_processor_dispute_id: dispute.id,
        p_transaction_id: captureId,
        p_amount_minor: amountMinor,
        p_currency: gift.currency,
        p_status: dispute.openStatus,
        p_reason: dispute.reason,
        p_dispute_fee_cents: dispute.feeCents,
        p_payload: { outcome: dispute.outcome, amount },
      },
    );
    if (error) throw error;
    if (!data.found) throw new Error(`Gift ${captureId} not found`);
  }

  /**
   * Apply the outcome of a dispute, or ask a person to
   * @param dispute - A resolved dispute that is already recorded
   */
  private async resolveDispute(dispute: DisputeSummary): Promise<void> {
    const { supabase } = this.deps.context;
    let note: string | null =
      `PayPal closed it as ${dispute.outcome ?? "unknown"}`;
    if (dispute.resolution) {
      const { data, error } = await supabase.rpc("resolve_processor_dispute", {
        p_processor: "paypal",
        p_processor_dispute_id: dispute.id,
        p_status: dispute.resolution,
        p_payload: { outcome: dispute.outcome, amount: dispute.amount },
      });
      if (error) throw error;
      note = data.conflict
        ? `PayPal changed the outcome to ${dispute.outcome} after it was recorded as ${data.status}`
        : null;
    }
    if (!note) return;
    const { error } = await supabase.rpc("flag_processor_dispute", {
      p_processor: "paypal",
      p_processor_dispute_id: dispute.id,
      p_note: note,
    });
    if (error) throw error;
  }
}

/**
 * Pick the work for an event
 * @param processor - Applies the event
 * @param event - Verified event
 * @returns The work, or null for an event type that needs none
 */
function planWork(
  processor: EventProcessor,
  event: PayPalEvent,
): (() => Promise<Outcome>) | null {
  const { resource } = event;
  switch (event.event_type) {
    case "PAYMENT.CAPTURE.COMPLETED":
    case "PAYMENT.CAPTURE.PENDING":
    case "PAYMENT.CAPTURE.DECLINED":
    case "PAYMENT.CAPTURE.DENIED":
      return async () => {
        await processor.syncPayment(String(resource.id));
        return "applied";
      };
    case "PAYMENT.CAPTURE.REFUNDED":
    case "PAYMENT.REFUND.PENDING":
    case "PAYMENT.REFUND.FAILED":
      return () => processor.applyRefund(String(resource.id));
    case "PAYMENT.CAPTURE.REVERSED":
      return () => processor.applyReversal(resource);
    case "CUSTOMER.DISPUTE.CREATED":
    case "CUSTOMER.DISPUTE.UPDATED":
    case "CUSTOMER.DISPUTE.RESOLVED":
      return () => processor.applyDispute(String(resource.dispute_id));
    case "VAULT.PAYMENT-TOKEN.CREATED":
      return () => processor.applySavedMethod(resource);
    case "VAULT.PAYMENT-TOKEN.DELETED":
      return () => processor.applyRemovedMethod(String(resource.id));
    default:
      return null;
  }
}

/**
 * Handle one webhook delivery
 * @param deps - Dependencies
 * @param req - Incoming request
 * @returns What was done
 * @throws HttpError 400 for a delivery PayPal did not send, 503 when PayPal
 * should try again; other errors also make PayPal try again
 */
export async function handleWebhook(
  deps: WebhookDeps,
  req: Request,
): Promise<Outcome> {
  const { context, paypal, webhookId } = deps;
  if (!webhookId) throw new HttpError(503, "PAYPAL_WEBHOOK_ID is not set");

  const signature = readSignature(req.headers);
  const rawBody = await req.text();
  const event = parseEvent(rawBody);
  let isGenuine: boolean;
  try {
    isGenuine = await paypal.isWebhookGenuine(signature, webhookId, rawBody);
  } catch (error) {
    throw new HttpError(503, `Signature not checked: ${error}`);
  }
  if (!isGenuine) throw new HttpError(400, "Invalid signature");

  const work = planWork(new EventProcessor(deps), event);
  if (!work) return "ignored";

  const { data: claim, error } = await context.supabase.rpc(
    "claim_paypal_event",
    {
      p_event_id: event.id,
      p_event_type: event.event_type,
      p_resource_id: String(event.resource.id ?? event.resource.dispute_id),
    },
  );
  if (error) throw error;
  if (claim === "done") return "duplicate";
  if (claim !== "claimed") throw new HttpError(503, "Event in progress");

  /**
   * Store the end state of the event
   * @param changes - Columns to set
   */
  async function closeEvent(changes: Record<string, unknown>): Promise<void> {
    const { error: closeError } = await context.supabase
      .from("paypal_webhook_events")
      .update(changes)
      .eq("event_id", event.id);
    if (closeError) throw closeError;
  }

  try {
    const outcome = await work();
    await closeEvent({
      status: "processed",
      processed_at: new Date().toISOString(),
    });
    return outcome;
  } catch (workError) {
    const message =
      (workError as { message?: string } | null)?.message ?? String(workError);
    await closeEvent({ status: "failed", last_error: message.slice(0, 500) });
    throw workError;
  }
}
