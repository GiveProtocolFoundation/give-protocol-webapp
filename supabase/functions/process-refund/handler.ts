/**
 * Refunding a gift on an admin's request (MVP-OPS-06).
 * @module process-refund/handler
 *
 * The rules are in admin_process_refund (PPA 9.7): no refund on request;
 * duplicate, erroneous or unauthorized charges at any time; donor mistakes and
 * changed circumstances only before the grant. The refund covers whatever part
 * of the gift has not been refunded yet.
 *
 * A PayPal refund whose request got no answer stays "processing". The webhook
 * completes it, or the admin sends the same request again: PayPal recognises
 * the refund id and does not refund twice.
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { toPayPalValue } from "../_shared/money.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "../_shared/paypal-client.ts";
import { recordPayPalRefund } from "../_shared/record-refund.ts";
import { parseRefundRequest } from "./refund-request.ts";

/** What the handler needs besides the request */
export interface RefundDeps {
  context: FunctionContext;
  getPayPal: () => PayPalClient;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/** What admin_process_refund returns */
interface ApprovedRefund {
  success: boolean;
  error?: string;
  refund_id: string;
  resumed: boolean;
  donation_id: string;
  amount_cents: number;
  currency: string;
  processor: string;
  transaction_id: string;
}

/**
 * Update a refund row
 * @param context - Database and settings
 * @param refundId - fiat_refunds.id
 * @param changes - Columns to set
 */
async function updateRefund(
  context: FunctionContext,
  refundId: string,
  changes: Record<string, unknown>,
): Promise<void> {
  const { error } = await context.supabase
    .from("fiat_refunds")
    .update(changes)
    .eq("id", refundId);
  if (error) throw error;
}

/**
 * Refund through PayPal and record the result
 * @param deps - Dependencies
 * @param refund - Approved refund
 * @returns Status and PayPal's refund id
 */
async function refundPayPalGift(
  deps: RefundDeps,
  refund: ApprovedRefund,
): Promise<JsonBody> {
  const { context, background } = deps;
  const currency = refund.currency.toUpperCase();
  let answer: PayPalObject;
  try {
    answer = await deps
      .getPayPal()
      .refundCapture(refund.transaction_id, refund.refund_id, {
        amount: {
          currency_code: currency,
          value: toPayPalValue(refund.amount_cents, currency),
        },
        // Lets the webhook match its event to this refund.
        custom_id: refund.refund_id,
      });
  } catch (error) {
    console.error("PayPal refund failed:", refund.refund_id, error);
    if (error instanceof PayPalError && error.isRefusal) {
      await updateRefund(context, refund.refund_id, {
        status: "failed",
        processor_response: { error: error.issue },
      });
      throw new HttpError(502, `PayPal refused the refund: ${error.issue}`);
    }
    return { status: "processing", processorRefundId: null };
  }

  const recorded = await recordPayPalRefund(context, refund.transaction_id, {
    ...answer,
    custom_id: refund.refund_id,
  });
  if (!recorded) throw new Error("The refunded gift was not found");
  background(recorded.notify());
  if (recorded.status === "failed") {
    throw new HttpError(502, "PayPal could not make the refund");
  }
  return { status: recorded.status, processorRefundId: answer.id };
}

/**
 * Refuse a refund that PayPal did not take the payment for
 * @param deps - Dependencies
 * @param refund - Approved refund
 * @throws HttpError 422, always
 */
async function refuseUnknownProcessor(
  deps: RefundDeps,
  refund: ApprovedRefund,
): Promise<never> {
  await updateRefund(deps.context, refund.refund_id, {
    status: "failed",
    processor_response: { error: "unsupported_processor" },
  });
  throw new HttpError(
    422,
    `This gift was paid through ${refund.processor}, which can no longer be refunded here. Refund it in that processor's own account.`,
  );
}

/**
 * Handle a process-refund request
 * @param deps - Dependencies
 * @param adminId - User id of the verified admin
 * @param body - Request body
 * @returns Response body; status is "completed", or "processing" while the
 * processor has not confirmed the refund
 */
export async function handleRefund(
  deps: RefundDeps,
  adminId: string,
  body: JsonBody,
): Promise<JsonBody> {
  const { supabase } = deps.context;
  const parsed = parseRefundRequest(body);
  if (!parsed.ok) throw new HttpError(400, parsed.error);

  const { data, error } = await supabase.rpc("admin_process_refund", {
    p_donation_id: parsed.value.donationId,
    p_category: parsed.value.category,
    p_reason: parsed.value.reason,
    p_admin_user_id: adminId,
  });
  if (error) throw error;
  const refund = data as ApprovedRefund;
  if (!refund.success) {
    throw new HttpError(422, refund.error ?? "Refund declined");
  }

  const { data: claimed, error: claimError } = await supabase
    .from("fiat_refunds")
    .update({ status: "processing" })
    .eq("id", refund.refund_id)
    .eq("status", "approved")
    .select("id");
  if (claimError) throw claimError;
  if (claimed.length === 0 && !refund.resumed) {
    throw new HttpError(409, "Refund is already being processed");
  }

  if (refund.processor !== "paypal") {
    return refuseUnknownProcessor(deps, refund);
  }
  const outcome = await refundPayPalGift(deps, refund);
  return {
    refundId: refund.refund_id,
    donationId: refund.donation_id,
    processor: refund.processor,
    amountCents: refund.amount_cents,
    currency: refund.currency,
    ...outcome,
  };
}
