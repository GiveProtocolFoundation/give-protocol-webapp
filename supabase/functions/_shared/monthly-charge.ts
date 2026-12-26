/**
 * Charging a monthly gift after its first month.
 * @module _shared/monthly-charge
 *
 * The order is created and stored before it is charged. Whatever happens
 * afterwards, the next run can ask PayPal what became of that order, and PayPal
 * charges one order at most once.
 */

import {
  FOUNDATION_COUNTRY,
  FOUNDATION_EIN,
  FOUNDATION_NAME,
  withRecommendation,
} from "./foundation.ts";
import type { FunctionContext } from "./function-context.ts";
import { assertRecipientAcceptsGifts } from "./gift-details.ts";
import { callFunction } from "./internal-functions.ts";
import { HttpError } from "./json-endpoint.ts";
import { toPayPalValue } from "./money.ts";
import type { MonthlyEmail } from "./monthly-email.ts";
import { createGiftLink } from "./monthly-gift-link.ts";
import {
  type CardSummary,
  type OrderCapture,
  readCapture,
  readCard,
} from "./paypal-capture.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "./paypal-client.ts";
import { type GivingType, resolveNames } from "./receipt-context.ts";
import { describePayment } from "./record-fiat-donation.ts";

/** Row of fiat_subscription_charges */
export interface MonthlyCharge {
  id: string;
  subscription_id: string;
  period: string;
  state: string;
  attempts: number;
  order_id: string | null;
  claimed_until: string | null;
}

/** Row of fiat_subscriptions */
export interface MonthlySubscription {
  id: string;
  donor_id: string | null;
  donor_email: string;
  donor_name: string;
  locale: string;
  giving_type: GivingType;
  charity_id: string | null;
  cause_id: string | null;
  fund_id: string | null;
  total_minor: number;
  currency: string;
  payment_method: "card" | "paypal";
  card_type: string | null;
  card_last_four: string | null;
  vault_id: string | null;
  status: string;
  status_reason: string | null;
  next_charge_at: string;
  created_at: string;
}

export interface MonthlyDeps {
  context: FunctionContext;
  paypal: PayPalClient;
  /** SUBSCRIPTION_LINK_SECRET */
  linkSecret: string | undefined;
  sendEmail: (email: MonthlyEmail) => Promise<void>;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/** What became of a charge */
export type ChargeOutcome =
  "recorded" | "pending" | "retry" | "paused" | "ignored";

/** Capture statuses in which the donor has paid */
const PAID_STATUSES = ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"];
/** How long to wait for PayPal's message before asking about a pending payment */
const PENDING_CHECK_MS = 24 * 3_600_000;
/** Our note on a charge whose gift was cancelled or paused */
const NOT_ACTIVE = "The monthly gift is no longer active";
/** PayPal cuts descriptions here */
const MAX_DESCRIPTION = 127;

/** Card fields for a payment whose order was not read */
const UNKNOWN_CARD: CardSummary = { brand: null, lastFour: null };

/**
 * Load a monthly gift
 * @param context - Database and settings
 * @param id - fiat_subscriptions.id
 * @returns The monthly gift
 */
export async function loadSubscription(
  context: FunctionContext,
  id: string,
): Promise<MonthlySubscription> {
  const { data, error } = await context.supabase
    .from("fiat_subscriptions")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`Monthly gift ${id} not found`);
  return data as MonthlySubscription;
}

/**
 * Look up the names of the charity, cause or fund of a monthly gift
 * @param context - Database and settings
 * @param gift - The monthly gift
 * @returns Names, null where there is none
 */
function lookUpNames(
  context: FunctionContext,
  gift: MonthlySubscription,
): ReturnType<typeof resolveNames> {
  return resolveNames(context.supabase, {
    charityId: gift.charity_id ?? undefined,
    causeId: gift.cause_id ?? undefined,
    fundId: gift.fund_id ?? undefined,
    amountUsd: 0,
    donationType: "subscription",
  });
}

/**
 * Name the recipient as the donor knows it
 * @param context - Database and settings
 * @param gift - The monthly gift
 * @returns For example "Give Protocol Foundation (Red Cross)"
 */
export async function nameRecipient(
  context: FunctionContext,
  gift: MonthlySubscription,
): Promise<string> {
  const names = await lookUpNames(context, gift);
  return withRecommendation(
    FOUNDATION_NAME,
    names.charityName ?? names.causeName ?? names.fundName,
  );
}

/** Works on one charge */
class ChargeWorker {
  private readonly deps: MonthlyDeps;
  private readonly charge: MonthlyCharge;
  private readonly gift: MonthlySubscription;

  constructor(
    deps: MonthlyDeps,
    charge: MonthlyCharge,
    gift: MonthlySubscription,
  ) {
    this.deps = deps;
    this.charge = { ...charge };
    this.gift = gift;
  }

  /**
   * Bring the charge to its next state
   * @returns What became of it
   * @throws When PayPal gave no clear answer; a later run continues
   */
  async run(): Promise<ChargeOutcome> {
    const order = await this.findOrder();
    const capture = order && readCapture(order);
    if (order && capture) return this.settle(capture, readCard(order));
    if (this.gift.status !== "active") return this.refuse(NOT_ACTIVE);
    if (!(await this.hasRecipient())) {
      return this.refuse("Recipient not available", "recipient_unavailable");
    }
    const orderId =
      (order && this.charge.order_id) ?? (await this.createOrder());
    const tokenId = await this.start(orderId);
    return tokenId ? this.pay(orderId, tokenId) : this.refuse(NOT_ACTIVE);
  }

  /**
   * Read the order of an earlier run
   * @returns The order, or null when there is none. PayPal forgets an unpaid
   * order after some hours but keeps a paid one, so a missing order is unpaid.
   */
  private async findOrder(): Promise<PayPalObject | null> {
    if (!this.charge.order_id) return null;
    try {
      return await this.deps.paypal.getOrder(this.charge.order_id);
    } catch (error) {
      if (error instanceof PayPalError && error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Check that the charity, cause or fund still accepts gifts
   * @returns False when it was removed or closed
   */
  private async hasRecipient(): Promise<boolean> {
    try {
      await assertRecipientAcceptsGifts(this.deps.context.supabase, {
        givingType: this.gift.giving_type,
        charityId: this.gift.charity_id,
        causeId: this.gift.cause_id,
        fundId: this.gift.fund_id,
      });
      return true;
    } catch (error) {
      if (error instanceof HttpError) return false;
      throw error;
    }
  }

  /**
   * Create the order. Charges nothing yet.
   * @returns PayPal order id
   */
  private async createOrder(): Promise<string> {
    const { context, paypal } = this.deps;
    const { charge, gift } = this;
    const recipient = await nameRecipient(context, gift);
    const order = await paypal.createOrder(
      {
        intent: "CAPTURE",
        purchase_units: [
          {
            custom_id: charge.id,
            // PayPal refuses a second payment with the same invoice id.
            invoice_id: `gp-sub-${gift.id.slice(0, 8)}-${charge.period.replace("-", "")}`,
            description: `Monthly donation to ${recipient}`.slice(
              0,
              MAX_DESCRIPTION,
            ),
            amount: {
              currency_code: gift.currency,
              value: toPayPalValue(gift.total_minor, gift.currency),
            },
          },
        ],
      },
      // After a lost answer PayPal returns the same order. A forgotten order
      // is part of the id, so that its replacement is a new one.
      `${charge.id}-${charge.attempts}-${charge.order_id ?? "order"}`,
    );
    if (typeof order.id !== "string") throw new Error("PayPal sent no order");
    return order.id;
  }

  /**
   * Store the order and check a last time that the gift is still active. After
   * this, a cancellation tells the donor that a payment is under way.
   * @param orderId - PayPal order id
   * @returns Payment token to charge, or null when the gift was cancelled
   * @throws When another run took the charge over
   */
  private async start(orderId: string): Promise<string | null> {
    const { charge } = this;
    const { data, error } = await this.deps.context.supabase.rpc(
      "start_monthly_capture",
      {
        p_charge_id: charge.id,
        p_claimed_until: charge.claimed_until,
        p_order_id: orderId,
      },
    );
    if (error) throw error;
    if (data) charge.order_id = orderId;
    return data;
  }

  /**
   * Charge the saved payment method
   * @param orderId - PayPal order id
   * @param tokenId - PayPal payment token
   * @returns What became of the charge
   */
  private async pay(orderId: string, tokenId: string): Promise<ChargeOutcome> {
    const { paypal } = this.deps;
    const { charge, gift } = this;
    const source =
      gift.payment_method === "card"
        ? { payment_type: "RECURRING", usage: "SUBSEQUENT" }
        : { usage_pattern: "RECURRING_PREPAID", usage: "SUBSEQUENT" };
    let order: PayPalObject;
    try {
      order = await paypal.captureOrder(
        orderId,
        `${charge.id}-${charge.attempts}`,
        {
          [gift.payment_method]: {
            vault_id: tokenId,
            stored_credential: { payment_initiator: "MERCHANT", ...source },
          },
        },
      );
    } catch (error) {
      if (!(error instanceof PayPalError)) throw error;
      // PayPal answers 403 or 404 for a payment method it no longer has.
      const mayBeGone = error.status === 403 || error.status === 404;
      if (!error.isRefusal && !mayBeGone) throw error;
      if (!(await paypal.hasPaymentToken(tokenId))) {
        return this.refuse("Payment method removed", "payment_method_removed");
      }
      if (!error.isRefusal) throw error;
      return this.refuse(error.issue ?? "Refused");
    }
    const capture = readCapture(order);
    if (capture) return this.settle(capture, readCard(order));
    if (order.status === "PAYER_ACTION_REQUIRED") {
      return this.refuse("PAYER_ACTION_REQUIRED");
    }
    throw new Error(`Order ${orderId} has no payment: ${order.status}`);
  }

  /**
   * Store the result of a payment
   * @param capture - The payment
   * @param card - Card that was charged
   * @returns What became of the charge
   */
  async settle(
    capture: OrderCapture,
    card: CardSummary,
  ): Promise<ChargeOutcome> {
    if (PAID_STATUSES.includes(capture.status)) {
      await this.record(capture, card);
      return "recorded";
    }
    if (capture.status !== "PENDING") {
      return this.refuse(`Payment ${capture.status}`);
    }
    const { error } = await this.deps.context.supabase
      .from("fiat_subscription_charges")
      .update({
        state: "pending",
        capture_id: capture.id,
        claimed_until: new Date(Date.now() + PENDING_CHECK_MS).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", this.charge.id)
      .in("state", ["claimed", "pending"]);
    if (error) throw error;
    return "pending";
  }

  /**
   * Record the gift and send its receipt once
   * @param capture - A completed payment
   * @param card - Card that was charged
   */
  private async record(
    capture: OrderCapture,
    card: CardSummary,
  ): Promise<void> {
    const { context, background, linkSecret } = this.deps;
    const { charge, gift } = this;
    const names = await lookUpNames(context, gift);
    const { data, error } = await context.supabase.rpc(
      "record_paypal_monthly_charge",
      {
        p_charge_id: charge.id,
        p_order_id: charge.order_id,
        p_capture_id: capture.id,
        p_amount_minor: capture.amountMinor,
        p_currency: capture.currency,
        p_card_brand: card.brand,
        p_card_last_four: card.lastFour,
        p_settlement: capture.settlement,
        p_cause_name: names.causeName,
        p_fund_name: names.fundName,
      },
    );
    if (error) throw error;
    if (!data.created) return;

    const isActive = gift.status === "active";
    const receipt = {
      donorEmail: gift.donor_email,
      donorName: gift.donor_name,
      charityName: FOUNDATION_NAME,
      charityEin: FOUNDATION_EIN,
      charityCountryCode: FOUNDATION_COUNTRY,
      recommendedCharity: names.charityName ?? names.causeName,
      causeName: names.causeName,
      fundName: names.fundName,
      amountCents: capture.amountMinor,
      currency: capture.currency,
      transactionId: capture.id,
      paymentMethod: describePayment(gift.payment_method, {
        brand: card.brand ?? gift.card_type,
        lastFour: card.lastFour ?? gift.card_last_four,
      }),
      processor: "PayPal",
      donationDate: new Date().toISOString(),
      locale: gift.locale,
      ...(isActive && {
        nextChargeAt: gift.next_charge_at,
        cancelUrl: await createGiftLink(linkSecret, gift.id, "cancel"),
      }),
    };
    background(
      Promise.all([
        callFunction(context, "donation-receipt", receipt),
        callFunction(context, "attest-fiat-donation", {
          donationId: data.donation_id,
        }),
      ]),
    );
  }

  /**
   * Store a refusal and tell the donor once
   * @param message - Why, for our records
   * @param pauseReason - Pauses the gift now instead of trying again
   * @returns What became of the charge
   */
  private async refuse(
    message: string,
    pauseReason: string | null = null,
  ): Promise<ChargeOutcome> {
    const { context, background, sendEmail } = this.deps;
    const { charge, gift } = this;
    const { data, error } = await context.supabase.rpc(
      "fail_paypal_monthly_charge",
      {
        p_charge_id: charge.id,
        p_order_id: charge.order_id,
        p_error: message,
        p_pause_reason: pauseReason,
      },
    );
    if (error) throw error;
    const { outcome, next_attempt_at: retryAt } = data as {
      outcome: "retry" | "paused" | "ignored";
      next_attempt_at?: string;
    };
    if (outcome !== "ignored") {
      background(
        sendEmail({
          kind: outcome,
          gift,
          recipient: await nameRecipient(context, gift),
          retryAt: retryAt ?? null,
          canResume: pauseReason === null,
        }),
      );
    }
    return outcome;
  }
}

/**
 * Charge a claimed monthly charge, or find out what became of it
 * @param deps - Dependencies
 * @param charge - Charge from claim_monthly_charges
 * @returns What became of it
 * @throws When PayPal gave no clear answer; a later run continues
 */
export async function workOnCharge(
  deps: MonthlyDeps,
  charge: MonthlyCharge,
): Promise<ChargeOutcome> {
  const gift = await loadSubscription(deps.context, charge.subscription_id);
  return new ChargeWorker(deps, charge, gift).run();
}

/**
 * Apply PayPal's message about the payment of a monthly charge
 * @param deps - Dependencies
 * @param charge - The charge that the payment names
 * @param orderId - Order of the payment
 * @param capture - The payment
 * @returns What became of the charge
 */
export async function applyChargePayment(
  deps: MonthlyDeps,
  charge: MonthlyCharge,
  orderId: string,
  capture: OrderCapture,
): Promise<ChargeOutcome> {
  const isPaid = PAID_STATUSES.includes(capture.status);
  // A late message about an earlier attempt matters only when it was paid.
  if (!isPaid && charge.order_id !== orderId) return "ignored";
  const gift = await loadSubscription(deps.context, charge.subscription_id);
  return new ChargeWorker(deps, { ...charge, order_id: orderId }, gift).settle(
    capture,
    UNKNOWN_CARD,
  );
}
