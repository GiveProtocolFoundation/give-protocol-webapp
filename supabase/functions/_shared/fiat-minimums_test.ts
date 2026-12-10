/**
 * Run with: deno test supabase/functions/_shared/fiat-minimums_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { fiatMinimumError } from "./fiat-minimums.ts";

Deno.test("USD 5 is accepted, 4.99 is not", () => {
  assertEquals(fiatMinimumError(5, "USD"), null);
  assertEquals(fiatMinimumError(4.99, "usd"), "Minimum donation is 5 USD");
});

Deno.test("zero-decimal currencies use whole units", () => {
  assertEquals(fiatMinimumError(800, "JPY"), null);
  assertEquals(fiatMinimumError(799, "JPY"), "Minimum donation is 800 JPY");
});

Deno.test("unlisted currencies are not checked", () => {
  assertEquals(fiatMinimumError(1, "XYZ"), null);
});
