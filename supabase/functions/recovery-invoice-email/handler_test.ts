/**
 * Run with: deno test supabase/functions/recovery-invoice-email/handler_test.ts
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import {
  buildInvoiceEmail,
  type InvoiceEmail,
  type RecoveryInvoice,
} from "./email.ts";
import { handleInvoiceEmail, type InvoiceEmailDeps } from "./handler.ts";

const INVOICE: RecoveryInvoice = {
  id: "inv-1",
  invoice_number: "GPF-R-00007",
  charity_id: "charity-1",
  charity_name: "Water & <Life>",
  amount_cents: 9460,
  line_items: [
    { kind: "refund", gift_date: "2026-10-05T12:00:00Z", amount_cents: 7960 },
    { kind: "dispute_fee", gift_date: "2026-10-09T12:00:00Z", amount_cents: 1500 },
  ],
  status: "issued",
  issued_at: "2026-12-28T12:00:00Z",
  due_at: "2027-01-27T12:00:00Z",
};

/**
 * Build dependencies that record what was sent
 * @param invoice - Invoice found, if any
 * @param recipient - Address of the charity's account
 * @returns Dependencies, sent emails and marked invoices
 */
function setUp(
  invoice: RecoveryInvoice | null,
  recipient: string | null = "charity@example.com",
) {
  const sent: Array<{ to: string; email: InvoiceEmail }> = [];
  const marked: string[] = [];
  const deps: InvoiceEmailDeps = {
    findInvoice: () => Promise.resolve(invoice),
    findRecipient: () => Promise.resolve(recipient),
    send: (to, email) => {
      sent.push({ to, email });
      return Promise.resolve();
    },
    markEmailed: (id) => {
      marked.push(id);
      return Promise.resolve();
    },
  };
  return { deps, sent, marked };
}

Deno.test("sends the invoice to the charity and records it", async () => {
  const { deps, sent, marked } = setUp(INVOICE);
  assertEquals(await handleInvoiceEmail(deps, { invoiceId: "inv-1" }), { emailed: true });
  assertEquals(sent.map((mail) => mail.to), ["charity@example.com"]);
  assertEquals(marked, ["inv-1"]);
});

Deno.test("sends nothing for a closed or missing invoice or a missing address", async () => {
  const cases: Array<[RecoveryInvoice | null, string | null, number]> = [
    [null, "a@example.com", 404],
    [{ ...INVOICE, status: "paid" }, "a@example.com", 422],
    [{ ...INVOICE, status: "void" }, "a@example.com", 422],
    [INVOICE, null, 422],
    [INVOICE, "0xabc@wallet.giveprotocol.io", 422],
  ];
  for (const [invoice, recipient, status] of cases) {
    const { deps, sent, marked } = setUp(invoice, recipient);
    const error = await assertRejects(
      () => handleInvoiceEmail(deps, { invoiceId: "inv-1" }),
      HttpError,
    );
    assertEquals((error as HttpError).status, status);
    assertEquals([sent.length, marked.length], [0, 0]);
  }
});

Deno.test("does not record an email that failed", async () => {
  const { deps, marked } = setUp(INVOICE);
  deps.send = () => Promise.reject(new HttpError(502, "Email delivery failed"));
  await assertRejects(() => handleInvoiceEmail(deps, { invoiceId: "inv-1" }), HttpError);
  assertEquals(marked, []);
});

Deno.test("email states number, lines, total and due date, and escapes the name", () => {
  const { subject, html, text } = buildInvoiceEmail(INVOICE);
  assertEquals(
    subject,
    "Invoice GPF-R-00007 from Give Protocol Foundation: $94.60 due January 27, 2027",
  );
  assertStringIncludes(text, "Refunded gift (gift of October 5, 2026): $79.60");
  assertStringIncludes(text, "Payment dispute fee (gift of October 9, 2026): $15.00");
  assertStringIncludes(text, "Total due: $94.60");
  assertStringIncludes(html, "Water &amp; &lt;Life&gt;");
  assert(!html.includes("<Life>"));
});
