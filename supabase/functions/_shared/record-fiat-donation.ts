/**
 * Records a captured PayPal payment and sends its receipt once.
 * @module _shared/record-fiat-donation
 *
 * Used by paypal-capture-order and paypal-webhook, so both write the same gift
 * the same way.
 */

import type { FunctionContext } from "./function-context.ts";
import { createGiftLink } from "./monthly-gift-link.ts";
import { callFunction } from "./internal-functions.ts";
import {
  type CardSummary,
  type FundingSource,
  type OrderCapture,
  readCard,
  readFundingSource,
  readSavedMethod,
} from "./paypal-capture.ts";
import {
  FOUNDATION_COUNTRY,
  FOUNDATION_EIN,
  FOUNDATION_NAME,
} from "./foundation.ts";
import { type DonationType, resolveNames } from "./receipt-context.ts";

/** Row of checkout_sessions, as far as PayPal gifts use it */
export interface CheckoutSession {
  id: string;
  state: string;
  paypal_order_id: string;
  currency: string;
  gift_minor: number;
  fee_cover_minor: number;
  total_minor: number;
  capture_attempts: number;
  charity_id: string | null;
  cause_id: string | null;
  fund_id: string | null;
  donor_email: string;
  donor_name: string;
  consent_locale: string;
  expires_at: string;
  donation_type?: DonationType;
}

/** Monthly gift that the first payment started */
export interface MonthlyGift {
  /** "active", or "awaiting_token" until PayPal sends the saved method */
  status: string;
  nextChargeAt: string;
}

/** Outcome of recording */
export interface RecordedGift {
  donationId: string;
  /** False when the gift had already been recorded */
  created: boolean;
  /** Null for a one-time gift */
  monthly: MonthlyGift | null;
  /** Sends the receipt; does nothing when the gift was already recorded */
  notify: () => Promise<void>;
}

const FUNDING_LABELS: Readonly<Record<FundingSource, string>> = {
  card: "Card",
  google_pay: "Google Pay",
  apple_pay: "Apple Pay",
  paypal: "PayPal",
  venmo: "Venmo",
};

/**
 * Describe how the donor paid
 * @param source - Funding source
 * @param card - Card behind it, if any
 * @returns For example "Google Pay (Visa ending in 1111)"
 */
export function describePayment(
  source: FundingSource | null,
  card: CardSummary,
): string {
  const label = source ? FUNDING_LABELS[source] : "PayPal";
  return card.lastFour
    ? `${label} (${[card.brand, "ending in", card.lastFour].filter(Boolean).join(" ")})`
    : label;
}

/**
 * Create the cancel link for the first receipt of a monthly gift
 * @param context - Database and settings
 * @param sessionId - Checkout session that started the gift
 * @returns The link, or null; a missing link must not stop the receipt
 */
async function findCancelLink(
  context: FunctionContext,
  sessionId: string,
): Promise<string | null> {
  const { data, error } = await context.supabase
    .from("fiat_subscriptions")
    .select("id")
    .eq("checkout_session_id", sessionId)
    .maybeSingle();
  if (error || !data) {
    console.error("No cancel link for session", sessionId, error);
    return null;
  }
  const secret = Deno.env.get("SUBSCRIPTION_LINK_SECRET");
  return createGiftLink(secret, data.id, "cancel");
}

/**
 * Record a completed payment: gift, consent and session in one transaction,
 * and for the first payment of a monthly gift also the monthly gift
 * @param context - Database and settings
 * @param session - The checkout session
 * @param order - PayPal order or capture response
 * @param capture - The completed payment inside it
 * @returns The gift, and whether this call created it
 * @throws When the database refuses, for example because the amount differs
 */
export async function recordPayPalGift(
  context: FunctionContext,
  session: CheckoutSession,
  order: Record<string, unknown>,
  capture: OrderCapture,
): Promise<RecordedGift> {
  const { supabase } = context;
  const names = await resolveNames(supabase, {
    charityId: session.charity_id ?? undefined,
    causeId: session.cause_id ?? undefined,
    fundId: session.fund_id ?? undefined,
    amountUsd: 0,
    donationType: session.donation_type ?? "one-time",
  });
  const fundingSource = readFundingSource(order);
  const card = readCard(order);

  const args = {
    p_session_id: session.id,
    p_order_id: session.paypal_order_id,
    p_capture_id: capture.id,
    p_amount_minor: capture.amountMinor,
    p_currency: capture.currency,
    p_funding_source: fundingSource,
    p_card_brand: card.brand,
    p_card_last_four: card.lastFour,
    p_settlement: capture.settlement,
    p_cause_name: names.causeName,
    p_fund_name: names.fundName,
  };
  const isMonthly = session.donation_type === "subscription";
  const saved = readSavedMethod(order);
  const { data, error } = isMonthly
    ? await supabase.rpc("record_paypal_monthly_gift", {
        ...args,
        p_vault: { id: saved.id, customer_id: saved.customerId },
      })
    : await supabase.rpc("record_paypal_gift", args);
  if (error) throw error;

  const { donation_id: donationId, created } = data as {
    donation_id: string;
    created: boolean;
  };
  const monthly = isMonthly
    ? { status: data.monthly_status, nextChargeAt: data.next_charge_at }
    : null;

  /** Send the receipt and request the optional attestation */
  async function notify(): Promise<void> {
    if (!created) return;
    const cancelUrl = monthly && (await findCancelLink(context, session.id));
    await Promise.all([
      callFunction(context, "donation-receipt", {
        donorEmail: session.donor_email,
        donorName: session.donor_name,
        charityName: FOUNDATION_NAME,
        charityEin: FOUNDATION_EIN,
        charityCountryCode: FOUNDATION_COUNTRY,
        recommendedCharity: names.charityName ?? names.causeName,
        causeName: names.causeName,
        fundName: names.fundName,
        amountCents: capture.amountMinor,
        currency: capture.currency,
        transactionId: capture.id,
        paymentMethod: describePayment(fundingSource, card),
        processor: "PayPal",
        donationDate: new Date().toISOString(),
        locale: session.consent_locale,
        ...(monthly && { nextChargeAt: monthly.nextChargeAt, cancelUrl }),
      }),
      callFunction(context, "attest-fiat-donation", { donationId }),
    ]);
  }

  return { donationId, created, monthly, notify };
}
