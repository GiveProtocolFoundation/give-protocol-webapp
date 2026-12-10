/**
 * Refund receipt email body (MVP-OPS-06).
 * @module refund-receipt/email
 * @description Pure builder so the copy can be tested without sending mail.
 * English only for now; the donation receipt's locale strings do not yet have
 * refund copy.
 */

import { gpfBrandHeader } from "../_shared/email-brand.ts";

const SUPPORT_EMAIL = "info@giveprotocol.io";

/** Zero-decimal currencies, kept in sync with donation-receipt. */
const ZERO_DECIMAL_CURRENCIES = [
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
  "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
];

export interface RefundReceiptRequest {
  donorEmail: string;
  donorName: string | null;
  amountCents: number;
  currency: string;
  originalTransactionId: string;
  refundTransactionId: string | null;
  processor: string;
  refundDate: string;
}

export interface RefundEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Validate a refund-receipt request body.
 * @param body - Parsed JSON body
 * @returns The request, or null if a required field is missing
 */
export function parseRefundReceiptRequest(
  body: unknown,
): RefundReceiptRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const o = body as Record<string, unknown>;
  if (
    typeof o.donorEmail !== "string" ||
    !o.donorEmail.includes("@") ||
    typeof o.amountCents !== "number" ||
    !Number.isFinite(o.amountCents) ||
    o.amountCents <= 0 ||
    typeof o.currency !== "string" ||
    typeof o.originalTransactionId !== "string" ||
    typeof o.processor !== "string" ||
    typeof o.refundDate !== "string"
  ) {
    return null;
  }
  return {
    donorEmail: o.donorEmail,
    donorName: typeof o.donorName === "string" && o.donorName.trim() ? o.donorName : null,
    amountCents: o.amountCents,
    currency: o.currency.toUpperCase(),
    originalTransactionId: o.originalTransactionId,
    refundTransactionId:
      typeof o.refundTransactionId === "string" && o.refundTransactionId
        ? o.refundTransactionId
        : null,
    processor: o.processor,
    refundDate: o.refundDate,
  };
}

/** Escape HTML special characters */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Format minor units as a currency string, e.g. 2500 USD -> "$25.00".
 * @param amountCents - Amount in minor units
 * @param currency - ISO 4217 code
 * @returns Formatted amount
 */
export function formatRefundAmount(amountCents: number, currency: string): string {
  const major = ZERO_DECIMAL_CURRENCIES.includes(currency)
    ? amountCents
    : amountCents / 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(major);
  } catch {
    return `${major.toFixed(2)} ${currency}`;
  }
}

/**
 * Format an ISO date for the email.
 * @param iso - ISO 8601 date string
 * @returns Date like "December 9, 2026", or the input if unparseable
 */
function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Build the refund receipt. It states that the earlier acknowledgment is void
 * for the refunded amount (MVP-OPS-06 item 5).
 * @param r - Validated request
 * @returns Subject, HTML and text bodies
 */
export function buildRefundEmail(r: RefundReceiptRequest): RefundEmail {
  const amount = formatRefundAmount(r.amountCents, r.currency);
  const date = formatDate(r.refundDate);
  const name = r.donorName ?? "Donor";
  const method = r.processor === "paypal" ? "PayPal" : "card";
  const subject = `Your refund of ${amount} from Give Protocol Foundation`;

  const rows: Array<[string, string]> = [
    ["Amount refunded", amount],
    ["Refund date", date],
    ["Original transaction", r.originalTransactionId],
  ];
  if (r.refundTransactionId) rows.push(["Refund reference", r.refundTransactionId]);

  const voidNotice =
    "The donation receipt we issued for this contribution is void for the refunded amount. " +
    "Do not use it to claim a tax deduction for that amount.";
  const timing =
    `The refund has been sent to your original ${method} payment method. ` +
    "When it appears on your statement depends on your card issuer or PayPal.";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#333;">
  ${gpfBrandHeader()}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
    <p>Dear ${escapeHtml(name)},</p>
    <p>Give Protocol Foundation has refunded your contribution.</p>
    <table style="border-collapse:collapse;margin:16px 0;">
      ${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#6b7280;">${escapeHtml(k)}</td><td style="padding:4px 0;">${escapeHtml(v)}</td></tr>`).join("\n      ")}
    </table>
    <p>${escapeHtml(timing)}</p>
    <p style="background:#fef3c7;border:1px solid #fcd34d;border-radius:6px;padding:12px;font-size:13px;">${escapeHtml(voidNotice)}</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
    <p style="font-size:12px;color:#6b7280;">Give Protocol &middot; giveprotocol.io<br>Questions? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</p>
  </div>
</body>
</html>`;

  const text = [
    `Dear ${name},`,
    "",
    "Give Protocol Foundation has refunded your contribution.",
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    timing,
    "",
    voidNotice,
    "",
    "---",
    `Give Protocol · giveprotocol.io · Questions? Reply to this email or write to ${SUPPORT_EMAIL}.`,
  ].join("\n");

  return { subject, html, text };
}
