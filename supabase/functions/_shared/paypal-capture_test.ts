/**
 * Run with: deno test supabase/functions/_shared/paypal-capture_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  orderMatchesSession,
  passes3dSecure,
  readCapture,
  readCard,
  readFundingSource,
  readSettlement,
} from "./paypal-capture.ts";

const UNSETTLED = {
  settlement_currency: null,
  settled_gross_minor: null,
  processor_fee_minor: null,
  net_minor: null,
  exchange_rate: null,
};

Deno.test("a USD gift settles at the charged amount", () => {
  assertEquals(
    readSettlement({
      seller_receivable_breakdown: {
        gross_amount: { currency_code: "USD", value: "100.00" },
        paypal_fee: { currency_code: "USD", value: "2.48" },
        net_amount: { currency_code: "USD", value: "97.52" },
      },
    }),
    {
      settlement_currency: "USD",
      settled_gross_minor: 10000,
      processor_fee_minor: 248,
      net_minor: 9752,
      exchange_rate: null,
    },
  );
});

Deno.test(
  "a EUR gift converted to USD keeps the USD amounts and the rate",
  () => {
    assertEquals(
      readSettlement({
        seller_receivable_breakdown: {
          gross_amount: { currency_code: "EUR", value: "100.00" },
          paypal_fee: { currency_code: "EUR", value: "3.00" },
          net_amount: { currency_code: "EUR", value: "97.00" },
          receivable_amount: { currency_code: "USD", value: "106.70" },
          exchange_rate: {
            source_currency: "EUR",
            target_currency: "USD",
            value: "1.10",
          },
        },
      }),
      {
        settlement_currency: "USD",
        settled_gross_minor: 11000,
        processor_fee_minor: 330,
        net_minor: 10670,
        exchange_rate: 1.1,
      },
    );
  },
);

Deno.test("a JPY gift converted to USD is stored in US cents", () => {
  const settlement = readSettlement({
    seller_receivable_breakdown: {
      gross_amount: { currency_code: "JPY", value: "10000" },
      net_amount: { currency_code: "JPY", value: "9700" },
      receivable_amount: { currency_code: "USD", value: "64.02" },
      exchange_rate: { value: "0.0066" },
    },
  });
  assertEquals(settlement.settled_gross_minor, 6600);
  assertEquals(settlement.net_minor, 6402);
});

Deno.test("a pending capture or a missing rate leaves settlement empty", () => {
  assertEquals(readSettlement({ status: "PENDING" }), UNSETTLED);
  assertEquals(
    readSettlement({
      seller_receivable_breakdown: {
        gross_amount: { currency_code: "EUR", value: "100.00" },
        receivable_amount: { currency_code: "USD", value: "106.70" },
      },
    }),
    UNSETTLED,
  );
});

Deno.test("the funding source is read only when it is a known one", () => {
  assertEquals(readFundingSource({ payment_source: { venmo: {} } }), "venmo");
  assertEquals(readFundingSource({ payment_source: { ideal: {} } }), null);
  assertEquals(readFundingSource({}), null);
});

Deno.test("the card behind a wallet is read", () => {
  const card = { brand: "VISA", last_digits: "1111" };
  const expected = { brand: "VISA", lastFour: "1111" };
  assertEquals(readCard({ payment_source: { card } }), expected);
  assertEquals(
    readCard({ payment_source: { google_pay: { card } } }),
    expected,
  );
  assertEquals(readCard({ payment_source: { paypal: {} } }), {
    brand: null,
    lastFour: null,
  });
});

/**
 * Build an order holding captures with the given statuses
 * @param statuses - Capture statuses, oldest first
 * @returns PayPal order
 */
function orderWith(...statuses: string[]): Record<string, unknown> {
  return {
    purchase_units: [
      {
        payments: {
          captures: statuses.map((status) => ({
            id: `capture-${status}`,
            status,
            amount: { currency_code: "USD", value: "25.00" },
          })),
        },
      },
    ],
  };
}

Deno.test("a completed payment wins over an earlier decline", () => {
  assertEquals(
    readCapture(orderWith("DECLINED", "COMPLETED"))?.id,
    "capture-COMPLETED",
  );
  assertEquals(readCapture(orderWith("DECLINED"))?.status, "DECLINED");
  assertEquals(readCapture(orderWith()), null);
  assertEquals(readCapture({}), null);
});

Deno.test("an order must match the session's id, amount and currency", () => {
  const order = {
    purchase_units: [
      { custom_id: "s1", amount: { currency_code: "JPY", value: "3000" } },
    ],
  };
  const session = { id: "s1", total_minor: 3000, currency: "JPY" };
  assertEquals(orderMatchesSession(order, session), true);
  assertEquals(orderMatchesSession(order, { ...session, id: "s2" }), false);
  assertEquals(
    orderMatchesSession(order, { ...session, total_minor: 1 }),
    false,
  );
  assertEquals(
    orderMatchesSession(order, { ...session, currency: "USD" }),
    false,
  );
});

/**
 * Build an order with a 3D Secure result
 * @param shift - Liability shift
 * @param enrollment - Enrollment status
 * @returns PayPal order
 */
function secured(shift: string, enrollment: string): Record<string, unknown> {
  return {
    payment_source: {
      card: {
        authentication_result: {
          liability_shift: shift,
          three_d_secure: { enrollment_status: enrollment },
        },
      },
    },
  };
}

Deno.test("3D Secure is checked for the card in Google Pay too", () => {
  const { payment_source: card } = secured("NO", "Y");
  assertEquals(passes3dSecure({ payment_source: { google_pay: card } }), false);
  const { payment_source: unlisted } = secured("NO", "N");
  assertEquals(
    passes3dSecure({ payment_source: { google_pay: unlisted } }),
    true,
  );
});

Deno.test("3D Secure blocks a failed or unfinished check only", () => {
  assertEquals(passes3dSecure({ payment_source: { card: {} } }), true);
  assertEquals(passes3dSecure(secured("POSSIBLE", "Y")), true);
  assertEquals(passes3dSecure(secured("NO", "N")), true);
  assertEquals(passes3dSecure(secured("NO", "Y")), false);
  assertEquals(passes3dSecure(secured("UNKNOWN", "Y")), false);
  assertEquals(passes3dSecure(secured("UNKNOWN", "U")), false);
});
