/**
 * Unit tests for the refund receipt email.
 *
 * Run with: deno test supabase/functions/refund-receipt/email_test.ts
 */

import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  buildRefundEmail,
  formatRefundAmount,
  parseRefundReceiptRequest,
} from "./email.ts";

const BASE = {
  donorEmail: "donor@example.com",
  donorName: "Ada <script>",
  amountCents: 2500,
  currency: "usd",
  originalTransactionId: "12345",
  refundTransactionId: "R-1",
  processor: "paypal",
  refundDate: "2026-12-09T12:00:00Z",
};

Deno.test("parses a valid request and upper-cases currency", () => {
  const r = parseRefundReceiptRequest(BASE);
  assert(r !== null);
  assertEquals(r.currency, "USD");
});

Deno.test("rejects missing or non-positive amounts", () => {
  assertEquals(parseRefundReceiptRequest({ ...BASE, amountCents: 0 }), null);
  assertEquals(parseRefundReceiptRequest({ ...BASE, amountCents: "25" }), null);
  assertEquals(
    parseRefundReceiptRequest({ ...BASE, donorEmail: "nope" }),
    null,
  );
});

Deno.test("formats zero-decimal currencies without dividing", () => {
  assertEquals(formatRefundAmount(2500, "USD"), "$25.00");
  assertStringIncludes(formatRefundAmount(2500, "JPY"), "2,500");
});

Deno.test("email states the receipt is void and escapes the name", () => {
  const r = parseRefundReceiptRequest(BASE);
  assert(r !== null);
  const email = buildRefundEmail(r);
  assertStringIncludes(email.subject, "$25.00");
  assertStringIncludes(email.text, "void for the refunded amount");
  assertStringIncludes(email.html, "Ada &lt;script&gt;");
  assert(!email.html.includes("<script>"));
});

Deno.test("a partial refund is described as part of the contribution", () => {
  const request = parseRefundReceiptRequest({ ...BASE, partial: true });
  assert(request !== null);
  const email = buildRefundEmail(request);
  assertStringIncludes(email.text, "refunded part of your contribution");
  assertStringIncludes(email.html, "refunded part of your contribution");
});
