/**
 * Supabase Edge Function: helcim-webhook
 * @module helcim-webhook
 * @description Receives Helcim webhook deliveries (MVP-OPS-06).
 *
 * Helcim documents two events, `cardTransaction` and `terminalCancel`. A
 * cardTransaction body carries only the card transaction `id`, so the handler
 * fetches the transaction from the Helcim API and acts on what it finds:
 *   - a refund or reverse of a recorded donation: record it as a
 *     processor-initiated refund and run finalize_fiat_refund;
 *   - an approved purchase with no fiat_donations row: log it for
 *     reconciliation (MVP-OPS-04);
 *   - anything else: acknowledge and ignore.
 *
 * Helcim sends no dispute or chargeback events. Chargebacks are recorded by
 * an admin through admin_record_fiat_dispute / admin_resolve_fiat_dispute.
 *
 * Verification follows Standard Webhooks (see ./verify.ts). Requests are
 * rejected when HELCIM_WEBHOOK_VERIFIER_TOKEN is unset.
 *
 * @see https://devdocs.helcim.com/docs/webhooks
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyHelcimWebhook } from "./verify.ts";

const jsonHeaders = { "Content-Type": "application/json" };

/** Helcim card transaction, as returned by GET /v2/card-transactions/{id}. */
interface HelcimCardTransaction {
  transactionId?: number | string;
  status?: string;
  type?: string;
  amount?: number | string;
  currency?: string;
  /**
   * Not in Helcim's published schema, which lists only purchase, preauth
   * and verify types. Read defensively; confirm in the sandbox.
   */
  originalTransactionId?: number | string;
  parentTransactionId?: number | string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a JSON success response
 * @param body - Response body
 * @returns JSON Response
 */
function jsonOk(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ success: true, ...body }), {
    status: 200,
    headers: jsonHeaders,
  });
}

/**
 * Build a JSON error response
 * @param status - HTTP status code
 * @param error - Error message
 * @returns JSON Response
 */
function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: jsonHeaders,
  });
}

/**
 * Fetch a card transaction from Helcim.
 * @param id - Card transaction id from the webhook body
 * @param apiToken - Helcim API token
 * @returns The transaction
 * @throws If Helcim does not return it
 */
async function fetchCardTransaction(
  id: string,
  apiToken: string,
): Promise<HelcimCardTransaction> {
  const response = await fetch(
    `https://api.helcim.com/v2/card-transactions/${encodeURIComponent(id)}`,
    { headers: { "api-token": apiToken, accept: "application/json" } },
  );
  if (!response.ok) {
    throw new Error(
      `Helcim card transaction ${id} lookup failed (${response.status})`,
    );
  }
  return (await response.json()) as HelcimCardTransaction;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * Record a refund or reverse made at Helcim outside the app.
 * @param supabase - Service-role client
 * @param txn - The refund transaction
 * @returns Response for Helcim
 */
async function handleRefund(
  supabase: ReturnType<typeof createClient>,
  txn: HelcimCardTransaction,
): Promise<Response> {
  const originalTxId = String(
    txn.originalTransactionId ?? txn.parentTransactionId ?? "",
  );
  const refundTxId = String(txn.transactionId ?? "");
  const amountCents = txn.amount ? Math.round(Number(txn.amount) * 100) : 0;

  if (!originalTxId) {
    console.warn(
      `Helcim ${txn.type} ${refundTxId} has no original transaction reference; reconcile manually`,
    );
    return jsonOk({ message: "Refund without original reference — logged", refundTxId });
  }

  const { data: donation, error: donationErr } = await supabase
    .from("fiat_donations")
    .select("id, amount_cents, currency, status, donor_email, donor_name")
    .eq("transaction_id", originalTxId)
    .maybeSingle();

  if (donationErr || !donation) {
    console.warn("Donation not found for Helcim refund:", originalTxId, donationErr);
    return jsonOk({ message: "Donation not found — skipped", originalTxId });
  }

  // Skip refunds already recorded, including ones process-refund initiated
  const { data: existingRefund } = await supabase
    .from("fiat_refunds")
    .select("id")
    .eq("donation_id", donation.id)
    .not("status", "in", "(failed,denied)")
    .limit(1)
    .maybeSingle();

  if (donation.status === "refunded" || existingRefund) {
    return jsonOk({ message: "Refund already recorded", donationId: donation.id });
  }

  const refundedAt = new Date().toISOString();
  const { data: refund, error: refundErr } = await supabase
    .from("fiat_refunds")
    .insert({
      donation_id: donation.id,
      amount_cents: amountCents || donation.amount_cents,
      currency: donation.currency,
      reason: `External ${txn.type} via Helcim`,
      refund_category: "processor_initiated",
      status: "completed",
      processor: "helcim",
      processor_refund_id: refundTxId,
      processor_response: txn,
      refunded_at: refundedAt,
    })
    .select("id")
    .single();

  if (refundErr) {
    console.error("Failed to create refund record:", refundErr);
    return jsonError(500, "Failed to record refund");
  }

  // Shared bookkeeping: donation refunded; recovery hold only if already granted
  const { error: finalizeErr } = await supabase.rpc("finalize_fiat_refund", {
    p_refund_id: refund.id,
  });
  if (finalizeErr) {
    console.error("finalize_fiat_refund error:", finalizeErr);
    return jsonError(500, "Refund recorded but bookkeeping failed");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (donation.donor_email && supabaseUrl && supabaseKey) {
    fetch(`${supabaseUrl}/functions/v1/refund-receipt`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        donorEmail: donation.donor_email,
        donorName: donation.donor_name,
        amountCents: amountCents || donation.amount_cents,
        currency: donation.currency,
        originalTransactionId: originalTxId,
        refundTransactionId: refundTxId,
        processor: "helcim",
        refundDate: refundedAt,
      }),
    }).catch((err) => console.error("Refund receipt trigger failed:", err));
  }

  return jsonOk({ message: "Refund recorded", refundId: refund.id, donationId: donation.id });
}

/**
 * Log an approved Helcim purchase that has no fiat_donations row, so a
 * payment taken but not recorded is visible for reconciliation.
 * @param supabase - Service-role client
 * @param txn - The purchase transaction
 * @returns Response for Helcim
 */
async function checkPurchaseRecorded(
  supabase: ReturnType<typeof createClient>,
  txn: HelcimCardTransaction,
): Promise<Response> {
  const txId = String(txn.transactionId ?? "");
  const { data: donation } = await supabase
    .from("fiat_donations")
    .select("id")
    .eq("transaction_id", txId)
    .maybeSingle();

  if (!donation) {
    console.warn(
      `Helcim purchase ${txId} (${txn.amount} ${txn.currency}) has no fiat_donations row; reconcile`,
    );
    return jsonOk({ message: "Purchase not recorded — logged", transactionId: txId });
  }
  return jsonOk({ message: "Purchase already recorded", donationId: donation.id });
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonError(405, "Method not allowed");
  }

  try {
    const rawBody = await req.text();

    // Fail closed: without a token every request would be accepted unsigned.
    const verifierToken = Deno.env.get("HELCIM_WEBHOOK_VERIFIER_TOKEN");
    if (!verifierToken) {
      console.error("HELCIM_WEBHOOK_VERIFIER_TOKEN is not configured; rejecting webhook");
      return jsonError(503, "Webhook verification not configured");
    }

    const verified = await verifyHelcimWebhook(
      verifierToken,
      {
        id: req.headers.get("webhook-id"),
        timestamp: req.headers.get("webhook-timestamp"),
        signature: req.headers.get("webhook-signature"),
      },
      rawBody,
    );
    if (!verified.ok) {
      console.error("Rejected Helcim webhook:", verified.reason);
      return jsonError(401, "Invalid webhook signature");
    }

    let payload: { id?: string | number; type?: string };
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return jsonError(400, "Invalid JSON body");
    }

    if (payload.type !== "cardTransaction") {
      return jsonOk({ message: "Event type not handled", type: payload.type ?? null });
    }
    if (payload.id === undefined || payload.id === null || String(payload.id) === "") {
      return jsonError(400, "Missing card transaction id");
    }

    const apiToken = Deno.env.get("HELCIM_API_TOKEN");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!apiToken || !supabaseUrl || !supabaseKey) {
      // 5xx so Helcim retries once configuration is fixed
      return jsonError(503, "Service not configured");
    }

    // A lookup failure returns 5xx, so Helcim retries the delivery.
    const txn = await fetchCardTransaction(String(payload.id), apiToken);
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const type = String(txn.type ?? "").toLowerCase();
    const approved = String(txn.status ?? "").toUpperCase() === "APPROVED";

    if (approved && (type === "refund" || type === "reverse")) {
      return await handleRefund(supabase, txn);
    }
    if (approved && type === "purchase") {
      return await checkPurchaseRecorded(supabase, txn);
    }
    return jsonOk({ message: "Card transaction not actionable", type, status: txn.status ?? null });
  } catch (error) {
    console.error("Helcim webhook error:", error);
    const msg = error instanceof Error ? error.message : "Webhook processing failed";
    return jsonError(500, msg);
  }
});
