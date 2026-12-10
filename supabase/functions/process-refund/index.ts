/**
 * Supabase Edge Function: process-refund
 * @module process-refund
 * @description Admin-only fiat refund (MVP-OPS-06). Applies the refund rules in
 * admin_process_refund, calls the payment processor (Helcim or PayPal), then
 * runs finalize_fiat_refund, which marks the donation refunded and, only when
 * the contribution was already granted, creates the PPA 9.5(e) recovery hold.
 *
 * Refund rules (MVP spec v0.9, PPA 9.7): no refund on request; duplicate,
 * erroneous, or unauthorized charges at any time; donor mistakes and material
 * changes in circumstances only before the grant. There is no day-count window.
 *
 * Flow:
 *   1. Verify the caller is an active admin (is_admin_user)
 *   2. admin_process_refund(donationId, category, reason) creates an approved refund
 *   3. Claim the refund (approved -> processing) so it is processed once
 *   4. Call Helcim POST /v2/payments/refund or PayPal POST /v2/payments/captures/{id}/refund
 *   5. Mark the refund completed and call finalize_fiat_refund
 *   6. Fire-and-forget: send the refund receipt email
 *
 * On-chain attestation reversal is not attempted: attestations are OUT of MVP
 * (spec section 2), and finalize_fiat_refund records it as skipped.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { parseRefundRequest } from "./refund-request.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

interface ApprovedRefund {
  success: boolean;
  error?: string;
  refund_id: string;
  donation_id: string;
  amount_cents: number;
  currency: string;
  processor: string;
  transaction_id: string;
  granted: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a JSON success response
 * @param body - Response body object
 * @returns Response with JSON content-type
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
 * @returns Response with JSON content-type
 */
function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: jsonHeaders,
  });
}

// ---------------------------------------------------------------------------
// Helcim refund
// ---------------------------------------------------------------------------

/**
 * Process a refund via Helcim API
 * @param transactionId - Original Helcim transaction ID
 * @param amountCents - Refund amount in cents
 * @returns Helcim refund response
 */
async function refundViaHelcim(
  transactionId: string,
  amountCents: number,
): Promise<{ refundTransactionId: string; rawResponse: Record<string, unknown> }> {
  const apiToken = Deno.env.get("HELCIM_API_TOKEN");
  if (!apiToken) {
    throw new Error("HELCIM_API_TOKEN not configured");
  }

  const amount = (amountCents / 100).toFixed(2);

  const response = await fetch("https://api.helcim.com/v2/payments/refund", {
    method: "POST",
    headers: {
      "api-token": apiToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      originalTransactionId: Number(transactionId),
      amount: Number(amount),
      ipAddress: "0.0.0.0",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Helcim refund API error:", response.status, errorText);
    throw new Error(
      `Helcim refund failed (${response.status}): ${errorText.slice(0, 300)}`,
    );
  }

  const data = await response.json();
  return {
    refundTransactionId: String(data.transactionId || ""),
    rawResponse: data as Record<string, unknown>,
  };
}

// ---------------------------------------------------------------------------
// PayPal refund
// ---------------------------------------------------------------------------

/**
 * Get PayPal API base URL from environment
 * @returns PayPal API base URL
 */
function getPayPalBaseUrl(): string {
  const mode = Deno.env.get("PAYPAL_MODE") || "sandbox";
  return mode === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

/**
 * Obtain PayPal OAuth2 access token
 * @returns Access token string
 */
async function getPayPalAccessToken(): Promise<string> {
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID");
  const clientSecret = Deno.env.get("PAYPAL_CLIENT_SECRET");

  if (!clientId || !clientSecret) {
    throw new Error("PayPal credentials not configured");
  }

  const baseUrl = getPayPalBaseUrl();
  const credentials = btoa(`${clientId}:${clientSecret}`);

  const response = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("PayPal OAuth2 error:", errorText);
    throw new Error("Failed to obtain PayPal access token");
  }

  const tokenData = await response.json();
  return tokenData.access_token;
}

/**
 * Process a refund via PayPal API
 * @param captureId - Original PayPal capture ID (stored as transaction_id)
 * @param amountCents - Refund amount in cents
 * @param currency - Currency code
 * @returns PayPal refund response
 */
async function refundViaPayPal(
  captureId: string,
  amountCents: number,
  currency: string,
): Promise<{ refundId: string; rawResponse: Record<string, unknown> }> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();
  const amount = (amountCents / 100).toFixed(2);

  const response = await fetch(
    `${baseUrl}/v2/payments/captures/${captureId}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: {
          value: amount,
          currency_code: currency.toUpperCase(),
        },
      }),
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error("PayPal refund API error:", response.status, errorText);
    throw new Error(
      `PayPal refund failed (${response.status}): ${errorText.slice(0, 300)}`,
    );
  }

  const data = await response.json();
  return {
    refundId: (data as Record<string, unknown>).id as string || "",
    rawResponse: data as Record<string, unknown>,
  };
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonError(405, "Method not allowed");
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseAnonKey || !supabaseKey) {
      return jsonError(503, "Database service unavailable");
    }

    // Step 1: caller must be an active admin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonError(401, "Unauthorized");
    }
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonError(401, "Unauthorized");
    }
    const { data: isAdmin } = await userClient.rpc("is_admin_user");
    if (isAdmin !== true) {
      return jsonError(403, "Forbidden: admin role required");
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonError(400, "Invalid JSON body");
    }
    const parsed = parseRefundRequest(body);
    if (!parsed.ok) {
      return jsonError(400, parsed.error);
    }
    const request = parsed.value;

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Step 2: apply the refund rules and create the approved refund
    const { data: approval, error: approvalError } = await supabase.rpc(
      "admin_process_refund",
      {
        p_donation_id: request.donationId,
        p_category: request.category,
        p_reason: request.reason,
        p_admin_user_id: user.id,
      },
    );
    if (approvalError) {
      console.error("admin_process_refund error:", approvalError);
      return jsonError(500, "Failed to evaluate refund");
    }
    const refund = approval as ApprovedRefund;
    if (!refund.success) {
      return jsonError(422, refund.error ?? "Refund declined");
    }

    // Step 3: claim the refund so a retry cannot refund twice
    const { data: claimed } = await supabase
      .from("fiat_refunds")
      .update({ status: "processing" })
      .eq("id", refund.refund_id)
      .eq("status", "approved")
      .select("id");
    if (!claimed || claimed.length === 0) {
      return jsonError(409, "Refund is already being processed");
    }

    // Step 4: call the payment processor
    let processorRefundId: string;
    let processorResponse: Record<string, unknown>;
    try {
      if (refund.processor === "paypal") {
        const result = await refundViaPayPal(
          refund.transaction_id,
          refund.amount_cents,
          refund.currency,
        );
        processorRefundId = result.refundId;
        processorResponse = result.rawResponse;
      } else {
        const result = await refundViaHelcim(
          refund.transaction_id,
          refund.amount_cents,
        );
        processorRefundId = result.refundTransactionId;
        processorResponse = result.rawResponse;
      }
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : "Processor refund failed";
      console.error("Processor refund error:", errorMsg);
      await supabase
        .from("fiat_refunds")
        .update({ status: "failed", processor_response: { error: errorMsg } })
        .eq("id", refund.refund_id);
      return jsonError(502, errorMsg);
    }

    // Step 5: record completion, then the shared bookkeeping
    const now = new Date().toISOString();
    await supabase
      .from("fiat_refunds")
      .update({
        status: "completed",
        processor_refund_id: processorRefundId,
        processor_response: processorResponse,
        refunded_at: now,
      })
      .eq("id", refund.refund_id);

    const { data: finalized, error: finalizeError } = await supabase.rpc(
      "finalize_fiat_refund",
      { p_refund_id: refund.refund_id },
    );
    if (finalizeError) {
      // The processor has refunded; surface the bookkeeping failure loudly.
      console.error("finalize_fiat_refund error:", finalizeError);
      return jsonError(
        500,
        `Refund ${refund.refund_id} completed at the processor but bookkeeping failed; re-run finalize_fiat_refund`,
      );
    }

    // Step 6: fire-and-forget refund receipt
    const { data: donation } = await supabase
      .from("fiat_donations")
      .select("donor_email, donor_name")
      .eq("id", refund.donation_id)
      .single();
    if (donation?.donor_email) {
      fetch(`${supabaseUrl}/functions/v1/refund-receipt`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          donorEmail: donation.donor_email,
          donorName: donation.donor_name,
          amountCents: refund.amount_cents,
          currency: refund.currency,
          originalTransactionId: refund.transaction_id,
          refundTransactionId: processorRefundId,
          processor: refund.processor,
          refundDate: now,
        }),
      }).catch((err) =>
        console.error("Refund receipt trigger failed (non-blocking):", err),
      );
    }

    return jsonOk({
      refundId: refund.refund_id,
      donationId: refund.donation_id,
      processorRefundId,
      processor: refund.processor,
      amountCents: refund.amount_cents,
      currency: refund.currency,
      finalized,
    });
  } catch (error) {
    console.error("Process refund error:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Refund processing failed";
    return jsonError(500, errorMessage);
  }
});
