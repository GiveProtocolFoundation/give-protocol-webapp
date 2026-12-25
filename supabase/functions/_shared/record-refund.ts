/**
 * Records a PayPal refund and tells the donor once.
 * @module _shared/record-refund
 *
 * Used by process-refund and paypal-webhook, which often learn of the same
 * refund at the same time.
 */

import type { FunctionContext } from "./function-context.ts";
import { callFunction } from "./internal-functions.ts";
import { toMinorUnits } from "./money.ts";
import type { PayPalObject } from "./paypal-client.ts";

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** PayPal refund status to fiat_refunds.status */
const REFUND_STATUSES: Readonly<Record<string, RefundStatus>> = {
  COMPLETED: "completed",
  PENDING: "processing",
  FAILED: "failed",
  CANCELLED: "failed",
};

export type RefundStatus = "completed" | "processing" | "failed";

/** Outcome of recording */
export interface RecordedRefund {
  /** fiat_refunds.id */
  refundId: string;
  status: RefundStatus;
  /** Emails the donor; does nothing unless this call completed the refund */
  notify: () => Promise<void>;
}

/** What record_paypal_refund returns */
interface RecordResult {
  found: boolean;
  refund_id: string;
  completed_now: boolean;
  conflict: boolean;
  partial?: boolean;
  donor_email?: string | null;
  donor_name?: string | null;
}

/**
 * Whether a value is a UUID
 * @param value - Any value
 * @returns True for a UUID string
 */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Record what PayPal says about a refund
 * @param context - Database and settings
 * @param captureId - The refunded payment
 * @param refund - PayPal refund
 * @param reason - Reason stored when the refund was not started here
 * @returns The refund, or null when the payment is not a recorded gift
 * @throws When the database refuses or PayPal's answer cannot be read
 */
export async function recordPayPalRefund(
  context: FunctionContext,
  captureId: string,
  refund: PayPalObject,
  reason = "Refund made in PayPal",
): Promise<RecordedRefund | null> {
  const amount = refund.amount as
    | { currency_code: string; value: string }
    | undefined;
  const status = REFUND_STATUSES[String(refund.status)];
  if (!status || !amount) {
    throw new Error(`Unreadable PayPal refund ${refund.id}: ${refund.status}`);
  }
  const amountMinor = toMinorUnits(amount.value, amount.currency_code);

  const { data, error } = await context.supabase.rpc("record_paypal_refund", {
    p_capture_id: captureId,
    p_paypal_refund_id: refund.id,
    p_amount_minor: amountMinor,
    p_currency: amount.currency_code,
    p_status: status,
    // Refunds started by an admin carry our own refund id.
    p_local_refund_id: isUuid(refund.custom_id) ? refund.custom_id : null,
    p_payload: {
      id: refund.id,
      status: refund.status,
      status_details: refund.status_details,
      amount,
      create_time: refund.create_time,
    },
    p_reason: reason,
  });
  if (error) throw error;

  const recorded = data as RecordResult;
  if (!recorded.found) return null;
  if (recorded.conflict) {
    console.error(
      `PayPal reports ${refund.status} for completed refund ${recorded.refund_id}; check it by hand`,
    );
  }

  /** Tell the donor about a refund that has just completed */
  async function notify(): Promise<void> {
    if (!recorded.completed_now || !recorded.donor_email) return;
    await callFunction(context, "refund-receipt", {
      donorEmail: recorded.donor_email,
      donorName: recorded.donor_name,
      amountCents: amountMinor,
      currency: amount?.currency_code,
      originalTransactionId: captureId,
      refundTransactionId: refund.id,
      processor: "paypal",
      refundDate: new Date().toISOString(),
      partial: recorded.partial === true,
    });
  }

  return {
    refundId: recorded.refund_id,
    status: recorded.conflict ? "completed" : status,
    notify,
  };
}
