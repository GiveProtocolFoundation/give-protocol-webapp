/**
 * Run with: deno test supabase/functions/_shared/money_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  isGiftCurrency,
  toMajorUnits,
  toMinorUnits,
  toPayPalValue,
} from "./money.ts";
import { feeCoverMinor } from "./processor-fees.ts";

Deno.test("yen have no decimals, dollars have two", () => {
  assertEquals(toMinorUnits("25.10", "usd"), 2510);
  assertEquals(toMinorUnits("800", "JPY"), 800);
  assertEquals(toMajorUnits(2510, "USD"), 25.1);
  assertEquals(toPayPalValue(2500, "USD"), "25.00");
  assertEquals(toPayPalValue(3000, "JPY"), "3000");
});

Deno.test("currencies PayPal cannot take are refused", () => {
  assertEquals(isGiftCurrency("CHF"), true);
  assertEquals(isGiftCurrency("INR"), false);
  assertEquals(isGiftCurrency("usd"), false);
});

Deno.test("fee cover follows (gift + fixed) / (1 - rate)", () => {
  assertEquals(feeCoverMinor(10000, "USD"), 275);
  assertEquals(feeCoverMinor(500, "USD"), 61);
  assertEquals(feeCoverMinor(3000, "JPY"), 118);
});
