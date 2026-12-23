/**
 * Run with: deno test supabase/functions/_shared/paypal-capture_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  isCaptureRefused,
  readFundingSource,
  readSettlement,
  toMinorUnits,
} from "./paypal-capture.ts";

const UNSETTLED = {
  settlement_currency: null,
  settled_gross_minor: null,
  processor_fee_minor: null,
  net_minor: null,
  exchange_rate: null,
};

Deno.test("amounts use the currency's minor units", () => {
  assertEquals(toMinorUnits("25.10", "usd"), 2510);
  assertEquals(toMinorUnits("800", "JPY"), 800);
});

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

Deno.test("only a refusal proves the donor was not charged", () => {
  assertEquals(isCaptureRefused(422, '{"issue":"INSTRUMENT_DECLINED"}'), true);
  assertEquals(
    isCaptureRefused(422, '{"issue":"ORDER_ALREADY_CAPTURED"}'),
    false,
  );
  assertEquals(isCaptureRefused(500, ""), false);
});
