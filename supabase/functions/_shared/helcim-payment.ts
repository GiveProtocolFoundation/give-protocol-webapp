/**
 * Turns Helcim card transactions into gifts and refunds.
 * @module _shared/helcim-payment
 *
 * Used by helcim-confirm-payment, card-webhook and process-refund. The
 * transaction is always read from Helcim, never taken from the browser. It
 * belongs to the checkout session whose invoice number it carries.
 */

import type { FunctionContext } from "./function-context.ts";
import { sendGiftReceipt } from "./gift-receipt.ts";
import type { HelcimTransaction } from "./helcim-client.ts";
import { callFunction } from "./internal-functions.ts";
import { toMinorUnits } from "./money.ts";
import { resolveNames } from "./receipt-context.ts";

/** Marks the invoices of our checkout among others in the Helcim account */
export const INVOICE_PREFIX = "GP-";

/** Row of checkout_sessions, as far as Helcim gifts use it */
export interface HelcimSession {
  id: string;
  state: string;
  invoice_number: string;
  currency: string;
  gift_minor: number;
  fee_cover_minor: number;
  total_minor: number;
  charity_id: string | null;
  cause_id: string | null;
  fund_id: string | null;
  donor_email: string;
  donor_name: string;
  consent_locale: string;
}

const CARD_BRANDS: Readonly<Record<string, string>> = {
  VI: "Visa",
  MC: "Mastercard",
  AX: "American Express",
  AM: "American Express",
  DI: "Discover",
};

/** What we need to know about a transaction */
export interface TransactionSummary {
  id: string;
  /** Lower case, for example "purchase" */
  type: string;
  isApproved: boolean;
  invoiceNumber: string | null;
  /** Settlement batch the payment is in */
  batchId: string | null;
  amountMinor: number;
  currency: string;
  cardBrand: string | null;
  cardLastFour: string | null;
}

/**
 * Create a number for the invoice of a new checkout
 * @returns For example "GP-3F2A9C0D1B4E5F60"
 */
export function createInvoiceNumber(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return INVOICE_PREFIX + hex.join("").toUpperCase();
}

/**
 * Read a transaction
 * @param transaction - Answer from Helcim
 * @returns Summary
 * @throws When a part that every transaction has is missing
 */
export function readTransaction(
  transaction: HelcimTransaction,
): TransactionSummary {
  const { transactionId, amount, currency, cardNumber, cardType } = transaction;
  const amountMinor = Math.abs(toMinorUnits(amount ?? "", currency ?? ""));
  if (!transactionId || !currency || !(amountMinor > 0)) {
    throw new Error(`Unreadable Helcim transaction ${transactionId}`);
  }
  return {
    id: String(transactionId),
    type: String(transaction.type ?? "").toLowerCase(),
    isApproved: String(transaction.status ?? "").toUpperCase() === "APPROVED",
    invoiceNumber: transaction.invoiceNumber || null,
    batchId: transaction.cardBatchId ? String(transaction.cardBatchId) : null,
    amountMinor,
    currency: currency.toUpperCase(),
    cardBrand: CARD_BRANDS[String(cardType ?? "").toUpperCase()] ?? null,
    cardLastFour: cardNumber?.match(/\d{4}$/)?.[0] ?? null,
  };
}

/**
 * Whether a transaction is a payment that went through
 * @param payment - Transaction
 * @returns True when the donor was charged
 */
export function isPaid(payment: TransactionSummary): boolean {
  return payment.isApproved && payment.type === "purchase";
}

/**
 * Find the checkout session a transaction belongs to
 * @param context - Database and settings
 * @param invoiceNumber - Invoice number of the transaction
 * @returns The session, or null when our checkout did not make it
 */
export async function findHelcimSession(
  context: FunctionContext,
  invoiceNumber: string | null,
): Promise<HelcimSession | null> {
  if (!invoiceNumber) return null;
  const { data, error } = await context.supabase
    .from("checkout_sessions")
    .select("*")
    .eq("provider", "helcim")
    .eq("invoice_number", invoiceNumber)
    .maybeSingle();
  if (error) throw error;
  return data as HelcimSession | null;
}

/**
 * Record a paid transaction: gift, consent and session in one database
 * transaction. Safe to repeat.
 * @param context - Database and settings
 * @param session - Session with the transaction's invoice number
 * @param payment - Paid transaction, read from Helcim
 * @returns Sends the receipt; does nothing when the gift was already recorded
 * @throws When the database refuses, for example because the amount differs
 */
export async function recordHelcimGift(
  context: FunctionContext,
  session: HelcimSession,
  payment: TransactionSummary,
): Promise<() => Promise<void>> {
  const names = await resolveNames(context.supabase, {
    charityId: session.charity_id ?? undefined,
    causeId: session.cause_id ?? undefined,
    fundId: session.fund_id ?? undefined,
    amountUsd: 0,
    donationType: "one-time",
  });
  const { data, error } = await context.supabase.rpc("record_helcim_gift", {
    p_session_id: session.id,
    p_invoice_number: payment.invoiceNumber,
    p_transaction_id: payment.id,
    p_amount_minor: payment.amountMinor,
    p_currency: payment.currency,
    p_card_brand: payment.cardBrand,
    p_card_last_four: payment.cardLastFour,
    p_cause_name: names.causeName,
    p_fund_name: names.fundName,
  });
  if (error) throw error;
  const gift = data as { donation_id: string; created: boolean };

  /** Send the receipt of a gift that this call recorded */
  async function notify(): Promise<void> {
    if (!gift.created) return;
    const card = [payment.cardBrand, "ending in", payment.cardLastFour];
    await sendGiftReceipt(context, session, names, {
      donationId: gift.donation_id,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      transactionId: payment.id,
      paymentMethod: payment.cardLastFour
        ? `Card (${card.filter(Boolean).join(" ")})`
        : "Card",
      processor: "Helcim",
    });
  }
  return notify;
}

/** What record_helcim_refund returns */
interface RefundResult {
  found: boolean;
  completed_now: boolean;
  original_transaction_id?: string;
  partial?: boolean;
  donor_email?: string | null;
  donor_name?: string | null;
}

/**
 * Record a completed refund or reversal. Safe to repeat.
 * @param context - Database and settings
 * @param gift - Invoice number, or id of the original payment when an admin
 * started the refund here
 * @param refund - Approved refund transaction from Helcim
 * @param localRefundId - fiat_refunds.id, when an admin started it here
 * @returns Emails the donor once, or null when it is not a gift of ours
 */
export async function recordHelcimRefund(
  context: FunctionContext,
  gift: { invoiceNumber?: string; transactionId?: string },
  refund: TransactionSummary,
  localRefundId: string | null = null,
): Promise<(() => Promise<void>) | null> {
  const { data, error } = await context.supabase.rpc("record_helcim_refund", {
    p_invoice_number: gift.invoiceNumber ?? null,
    p_transaction_id: gift.transactionId ?? null,
    p_refund_transaction_id: refund.id,
    p_amount_minor: refund.amountMinor,
    p_currency: refund.currency,
    p_local_refund_id: localRefundId,
    p_payload: { ...refund },
  });
  if (error) throw error;
  const recorded = data as RefundResult;
  if (!recorded.found) return null;

  /** Tell the donor about a refund that this call completed */
  async function notify(): Promise<void> {
    if (!recorded.completed_now || !recorded.donor_email) return;
    await callFunction(context, "refund-receipt", {
      donorEmail: recorded.donor_email,
      donorName: recorded.donor_name,
      amountCents: refund.amountMinor,
      currency: refund.currency,
      originalTransactionId: recorded.original_transaction_id,
      refundTransactionId: refund.id,
      processor: "helcim",
      refundDate: new Date().toISOString(),
      partial: recorded.partial === true,
    });
  }
  return notify;
}
