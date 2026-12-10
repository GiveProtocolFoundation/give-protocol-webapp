/**
 * Unit tests for process-refund request validation.
 *
 * Run with: deno test supabase/functions/process-refund/refund-request_test.ts
 */

import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { parseRefundRequest } from "./refund-request.ts";

const DONATION_ID = "3f0c2a8e-6b1d-4c2e-9a7f-1b2c3d4e5f60";

Deno.test("accepts a duplicate-charge refund", () => {
  const r = parseRefundRequest({
    donationId: DONATION_ID,
    category: "duplicate_charge",
    reason: "  Charged twice  ",
  });
  assertEquals(r, {
    ok: true,
    value: { donationId: DONATION_ID, category: "duplicate_charge", reason: "Charged twice" },
  });
});

Deno.test("rejects a request with no category (no refund on request)", () => {
  const r = parseRefundRequest({ donationId: DONATION_ID, reason: "Changed my mind" });
  assertEquals(r.ok, false);
});

Deno.test("rejects processor_initiated, which only the webhook records", () => {
  const r = parseRefundRequest({
    donationId: DONATION_ID,
    category: "processor_initiated",
    reason: "x",
  });
  assertEquals(r.ok, false);
});

Deno.test("rejects a non-UUID donationId", () => {
  const r = parseRefundRequest({ donationId: "123", category: "erroneous_charge", reason: "x" });
  assertEquals(r.ok, false);
});

Deno.test("rejects an empty reason", () => {
  const r = parseRefundRequest({ donationId: DONATION_ID, category: "erroneous_charge", reason: " " });
  assertEquals(r.ok, false);
});

Deno.test("rejects a non-object body", () => {
  assertEquals(parseRefundRequest(null).ok, false);
  assertEquals(parseRefundRequest("x").ok, false);
});
