/**
 * Email that invoices a charity for refunded or disputed gifts already granted
 * to it (PPA 9.5(e), 9.6).
 * @module recovery-invoice-email/email
 * @description Pure builder so the copy can be tested without sending mail.
 * English only, like the agreement it is sent under. It names no donor.
 */

import { gpfBrandHeader } from "../_shared/email-brand.ts";
import { FOUNDATION_NAME } from "../_shared/foundation.ts";

const SUPPORT_EMAIL = "info@giveprotocol.io";
const PORTAL_URL = "https://giveprotocol.io/charity-portal";

export interface InvoiceLine {
  kind: "refund" | "dispute" | "dispute_fee";
  gift_date: string;
  amount_cents: number;
}

/** A row of list_recovery_invoices */
export interface RecoveryInvoice {
  id: string;
  invoice_number: string;
  charity_id: string;
  charity_name: string;
  amount_cents: number;
  line_items: InvoiceLine[];
  status: "issued" | "paid" | "void";
  issued_at: string;
  due_at: string;
}

export interface InvoiceEmail {
  subject: string;
  html: string;
  text: string;
}

const LINE_LABELS: Record<InvoiceLine["kind"], string> = {
  refund: "Refunded gift",
  dispute: "Gift returned after a payment dispute",
  dispute_fee: "Payment dispute fee",
};

/** Escape HTML special characters */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Format US cents
 * @param cents - Amount
 * @returns For example "$79.60"
 */
function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/**
 * Format a date for the email
 * @param iso - ISO 8601 date
 * @returns For example "December 9, 2026"
 */
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Build the invoice email
 * @param invoice - Invoice to send
 * @returns Subject, HTML and text bodies
 */
export function buildInvoiceEmail(invoice: RecoveryInvoice): InvoiceEmail {
  const total = formatUsd(invoice.amount_cents);
  const due = formatDate(invoice.due_at);
  const subject = `Invoice ${invoice.invoice_number} from ${FOUNDATION_NAME}: ${total} due ${due}`;
  const opening =
    `Gifts that ${FOUNDATION_NAME} had already granted to ${invoice.charity_name} were later ` +
    "refunded to the donor or returned after a payment dispute. Under Sections 9.5 and 9.6 of the " +
    "Platform Participation Agreement, we ask you to return the amount below, because we do not " +
    "expect to recover it from your upcoming grants. Refunded and disputed amounts are shown less " +
    "the platform fee we held on them.";
  const payment =
    `Please pay by ${due}. Reply to this email for payment instructions, and quote ` +
    `${invoice.invoice_number}. We will not deduct this amount from your grants as well.`;

  const lines = invoice.line_items.map((line): [string, string] => [
    `${LINE_LABELS[line.kind]} (gift of ${formatDate(line.gift_date)})`,
    formatUsd(line.amount_cents),
  ]);

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#333;">
  ${gpfBrandHeader()}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
    <h1 style="font-size:18px;">Invoice ${escapeHtml(invoice.invoice_number)}</h1>
    <p>Issued ${formatDate(invoice.issued_at)} to ${escapeHtml(invoice.charity_name)}</p>
    <p>${escapeHtml(opening)}</p>
    <table style="border-collapse:collapse;margin:16px 0;width:100%;">
      ${lines.map(([label, amount]) => `<tr><td style="padding:4px 16px 4px 0;">${label}</td><td style="padding:4px 0;text-align:right;">${amount}</td></tr>`).join("\n      ")}
      <tr><td style="padding:8px 16px 4px 0;border-top:1px solid #e5e7eb;"><strong>Total due</strong></td><td style="padding:8px 0 4px;border-top:1px solid #e5e7eb;text-align:right;"><strong>${total}</strong></td></tr>
    </table>
    <p>${escapeHtml(payment)}</p>
    <p>You can also see this invoice in your <a href="${PORTAL_URL}">charity portal</a>.</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
    <p style="font-size:12px;color:#6b7280;">Give Protocol &middot; giveprotocol.io<br>Questions? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</p>
  </div>
</body>
</html>`;

  const text = [
    `Invoice ${invoice.invoice_number}`,
    `Issued ${formatDate(invoice.issued_at)} to ${invoice.charity_name}`,
    "",
    opening,
    "",
    ...lines.map(([label, amount]) => `${label}: ${amount}`),
    `Total due: ${total}`,
    "",
    payment,
    "",
    `You can also see this invoice in your charity portal: ${PORTAL_URL}`,
    "",
    "---",
    `Give Protocol · giveprotocol.io · Questions? Reply to this email or write to ${SUPPORT_EMAIL}.`,
  ].join("\n");

  return { subject, html, text };
}
