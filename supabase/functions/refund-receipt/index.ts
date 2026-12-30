/**
 * Supabase Edge Function: refund-receipt
 * @module refund-receipt
 * @description Sends the donor a refund notice after a fiat refund completes
 * (MVP-OPS-06). Called fire-and-forget by process-refund and the payment webhooks
 * with the service-role key; any other caller is rejected, so the function
 * cannot be used to send Give Protocol mail to arbitrary addresses.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { buildRefundEmail, parseRefundReceiptRequest } from "./email.ts";

const FROM_ADDRESS = "Give Protocol <notifications@giveprotocol.io>";
const REPLY_TO = "info@giveprotocol.io";

const jsonHeaders = { "Content-Type": "application/json" };

/**
 * Build a JSON response
 * @param body - Response body
 * @param status - HTTP status
 * @returns Response
 */
function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey || req.headers.get("Authorization") !== `Bearer ${serviceKey}`) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }

  const request = parseRefundReceiptRequest(body);
  if (!request) {
    return jsonResponse(
      {
        success: false,
        error:
          "Missing required fields: donorEmail, amountCents, currency, originalTransactionId, processor, refundDate",
      },
      400,
    );
  }

  if (request.donorEmail.endsWith("@wallet.giveprotocol.io")) {
    return jsonResponse({ success: true, skipped: true, reason: "wallet_placeholder_email" }, 200);
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) {
    console.warn("RESEND_API_KEY not configured — skipping refund receipt");
    return jsonResponse({ success: true, skipped: true, reason: "resend_not_configured" }, 200);
  }

  const { subject, html, text } = buildRefundEmail(request);

  const sendResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      reply_to: REPLY_TO,
      to: [request.donorEmail],
      subject,
      html,
      text,
    }),
  });

  if (!sendResponse.ok) {
    console.error(`Resend API error ${sendResponse.status}:`, await sendResponse.text());
    return jsonResponse({ success: false, error: "Email delivery failed" }, 500);
  }

  const sendResult = (await sendResponse.json()) as Record<string, unknown>;
  console.log(`Refund receipt sent (original tx ${request.originalTransactionId}), emailId:`, sendResult.id);
  return jsonResponse({ success: true, emailId: sendResult.id }, 200);
});
