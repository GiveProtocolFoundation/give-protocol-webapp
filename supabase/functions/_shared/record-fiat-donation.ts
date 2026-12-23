/**
 * Records a captured PayPal payment and sends its receipt once.
 * @module _shared/record-fiat-donation
 *
 * Used by paypal-capture-order now and by the PayPal webhook later, so both
 * write the same gift the same way.
 */

import type { FunctionContext } from "./function-context.ts";
import {
  type CardSummary,
  type FundingSource,
  type OrderCapture,
  readCard,
  readFundingSource,
} from "./paypal-capture.ts";
import { resolveNames } from "./receipt-context.ts";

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
}

/** Outcome of recording */
export interface RecordedGift {
  donationId: string;
  /** False when the gift had already been recorded */
  created: boolean;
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
 * Record a completed payment: gift, consent and session in one transaction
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
  const { supabase, supabaseUrl, serviceKey } = context;
  const names = await resolveNames(supabase, {
    charityId: session.charity_id ?? undefined,
    causeId: session.cause_id ?? undefined,
    fundId: session.fund_id ?? undefined,
    amountUsd: 0,
    donationType: "one-time",
  });
  const fundingSource = readFundingSource(order);
  const card = readCard(order);

  const { data, error } = await supabase.rpc("record_paypal_gift", {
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
  });
  if (error) throw error;

  const { donation_id: donationId, created } = data as {
    donation_id: string;
    created: boolean;
  };

  /**
   * Call one of our own functions. The gift is safe either way, so a failure
   * is only logged.
   * @param name - Function name
   * @param body - JSON body
   */
  async function callFunction(name: string, body: unknown): Promise<void> {
    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) console.error(`${name} answered ${response.status}`);
    } catch (callError) {
      console.error(`${name} failed:`, callError);
    }
  }

  /** Send the receipt and request the optional attestation */
  async function notify(): Promise<void> {
    if (!created) return;
    await Promise.all([
      callFunction("donation-receipt", {
        donorEmail: session.donor_email,
        donorName: session.donor_name,
        charityName: names.charityName,
        causeName: names.causeName,
        fundName: names.fundName,
        amountCents: capture.amountMinor,
        currency: capture.currency,
        transactionId: capture.id,
        paymentMethod: describePayment(fundingSource, card),
        processor: "PayPal",
        donationDate: new Date().toISOString(),
        locale: session.consent_locale,
      }),
      callFunction("attest-fiat-donation", { donationId }),
    ]);
  }

  return { donationId, created, notify };
}
