/**
 * Supabase Edge Function: donation-receipt
 * @module donation-receipt
 * @description Sends a donation receipt email to the donor after a successful
 * payment via Helcim or PayPal. This letter serves as an official record for
 * the donor's charitable contribution and may be used for tax purposes.
 * Called fire-and-forget from helcim-validate (primary live path),
 * helcim-payment (legacy direct API), and paypal-capture-order after the
 * donation is persisted. They send the service-role key; any other caller is
 * rejected, so the function cannot be used to send Give Protocol mail to
 * arbitrary addresses.
 * @version 3 — GIV-639: locale-aware copy via shared email-i18n module.
 *   Pass optional `locale` (BCP 47) in request payload; defaults to "en".
 *   US 501(c)(3)/IRS legal text stays verbatim English (IRS Pub. 1771).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { buildReceiptEmail, type DonationReceiptRequest } from "./email.ts";

const FROM_ADDRESS = "Give Protocol <notifications@giveprotocol.io>";
const REPLY_TO = "info@giveprotocol.io";

/** Build a JSON response */
function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (
    !serviceKey ||
    req.headers.get("Authorization") !== `Bearer ${serviceKey}`
  ) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");

  if (!resendApiKey) {
    console.warn("RESEND_API_KEY not configured — skipping donation receipt");
    return jsonResponse(
      { success: true, skipped: true, reason: "resend_not_configured" },
      200,
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }

  const reqObj = body as Record<string, unknown>;

  if (
    typeof reqObj.donorEmail !== "string" ||
    !reqObj.donorEmail.includes("@") ||
    typeof reqObj.amountCents !== "number" ||
    typeof reqObj.currency !== "string" ||
    typeof reqObj.transactionId !== "string" ||
    typeof reqObj.paymentMethod !== "string" ||
    typeof reqObj.donationDate !== "string"
  ) {
    return jsonResponse(
      {
        success: false,
        error:
          "Missing required fields: donorEmail, amountCents, currency, transactionId, paymentMethod, donationDate",
      },
      400,
    );
  }

  // Skip wallet-only placeholder emails (no real inbox behind them)
  if (reqObj.donorEmail.endsWith("@wallet.giveprotocol.io")) {
    return jsonResponse(
      { success: true, skipped: true, reason: "wallet_placeholder_email" },
      200,
    );
  }

  const request: DonationReceiptRequest = {
    donorEmail: reqObj.donorEmail,
    donorName: typeof reqObj.donorName === "string" ? reqObj.donorName : null,
    charityName:
      typeof reqObj.charityName === "string" ? reqObj.charityName : null,
    charityEin:
      typeof reqObj.charityEin === "string" ? reqObj.charityEin : null,
    charityCountryCode:
      typeof reqObj.charityCountryCode === "string"
        ? reqObj.charityCountryCode
        : null,
    charityCountry:
      typeof reqObj.charityCountry === "string" ? reqObj.charityCountry : null,
    causeName: typeof reqObj.causeName === "string" ? reqObj.causeName : null,
    recommendedCharity:
      typeof reqObj.recommendedCharity === "string"
        ? reqObj.recommendedCharity
        : null,
    fundName: typeof reqObj.fundName === "string" ? reqObj.fundName : null,
    amountCents: reqObj.amountCents,
    currency: reqObj.currency,
    transactionId: reqObj.transactionId,
    paymentMethod: reqObj.paymentMethod,
    donationDate: reqObj.donationDate,
    cardBrand: typeof reqObj.cardBrand === "string" ? reqObj.cardBrand : null,
    cardLast4: typeof reqObj.cardLast4 === "string" ? reqObj.cardLast4 : null,
    paypalEmail:
      typeof reqObj.paypalEmail === "string" ? reqObj.paypalEmail : null,
    processor: typeof reqObj.processor === "string" ? reqObj.processor : null,
    donationDetailUrl:
      typeof reqObj.donationDetailUrl === "string"
        ? reqObj.donationDetailUrl
        : null,
    locale: typeof reqObj.locale === "string" ? reqObj.locale : null,
  };

  const { subject, html, text } = buildReceiptEmail(request);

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
    const errText = await sendResponse.text();
    console.error(`Resend API error ${sendResponse.status}:`, errText);
    return jsonResponse(
      { success: false, error: "Email delivery failed" },
      500,
    );
  }

  const sendResult = (await sendResponse.json()) as Record<string, unknown>;
  console.log(
    `Donation receipt sent to ${request.donorEmail} (txId: ${request.transactionId}), emailId:`,
    sendResult.id,
  );

  return jsonResponse({ success: true, emailId: sendResult.id }, 200);
});
