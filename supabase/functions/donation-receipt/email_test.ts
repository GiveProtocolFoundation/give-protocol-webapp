/**
 * Run with: deno test supabase/functions/donation-receipt/email_test.ts
 */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { buildReceiptEmail, type DonationReceiptRequest } from "./email.ts";

const GIFT: DonationReceiptRequest = {
  donorEmail: "ana@example.com",
  donorName: "Ana Donor",
  charityName: "Give Protocol Foundation",
  charityEin: "12-3456789",
  charityCountryCode: "US",
  recommendedCharity: "Test Charity",
  amountCents: 5000,
  currency: "USD",
  transactionId: "CAPTURE-1",
  paymentMethod: "Visa ending in 1111",
  processor: "PayPal",
  donationDate: "2026-12-23T12:00:00Z",
};
const TRANSLATIONS = [
  "es",
  "de",
  "fr",
  "ja",
  "zh-CN",
  "zh-TW",
  "th",
  "vi",
  "ko",
  "ar",
  "hi",
];

Deno.test("the Foundation is the recipient, not the charity", () => {
  const { subject, html, text } = buildReceiptEmail(GIFT);
  assertEquals(
    subject,
    "Your donation receipt from Give Protocol Foundation — $50.00",
  );
  for (const line of [
    "Thank you for your donation\n",
    "We've received your gift of $50.00 and your recommendation to support Test Charity.",
    "Recipient: Give Protocol Foundation\nEIN: 12-3456789\n",
    "Recommended charity: Test Charity\n",
    "irrevocable charitable donation made to Give Protocol Foundation (EIN 12-3456789), a 501(c)(3)",
    "has exclusive legal control over the contributed assets",
    "exercises full variance and discretion",
    "no goods or services were provided",
    "Keep this email as the receipt",
  ]) {
    assertStringIncludes(text, line);
  }
  assertStringIncludes(html, ">Recommended charity</td>");
  assertStringIncludes(html, ">Test Charity</td>");
  assertEquals(text.includes("delivered to"), false);
  assertEquals(text.includes("Every dollar"), false);
});

Deno.test("a fund is named as the fund", () => {
  const { text } = buildReceiptEmail({
    ...GIFT,
    recommendedCharity: null,
    fundName: "Test Fund",
  });
  assertStringIncludes(text, "Portfolio fund: Test Fund\n");
  assertEquals(text.includes("Recommended charity"), false);
});

Deno.test("other languages name both the Foundation and the charity", () => {
  for (const locale of TRANSLATIONS) {
    const { text } = buildReceiptEmail({ ...GIFT, locale });
    assertEquals(text.includes("{{"), false, locale);
    assertEquals(text.includes("received your gift"), false, locale);
    // Once in the opening and once in the table.
    assertEquals(text.split("Test Charity").length, 3, locale);
  }
});

Deno.test("a gift made directly to a charity reads as before", () => {
  const { text } = buildReceiptEmail({
    ...GIFT,
    charityName: "Test Charity",
    recommendedCharity: null,
  });
  assertStringIncludes(text, "delivered to Test Charity.");
  assertStringIncludes(text, "Charity: Test Charity\n");
});

Deno.test("a monthly receipt names the next payment and how to cancel", () => {
  const cancelUrl = "https://giveprotocol.io/monthly-gift#token";
  const nextChargeAt = "2027-02-24T12:00:00Z";
  const { text, html } = buildReceiptEmail({
    ...GIFT,
    nextChargeAt,
    cancelUrl,
  });
  assertStringIncludes(text, "The next payment is on February 24, 2027.");
  assertStringIncludes(text, `Cancel this monthly gift: ${cancelUrl}`);
  assertStringIncludes(html, `<a href="${cancelUrl}">`);
  assertEquals(buildReceiptEmail(GIFT).text.includes("monthly"), false);
});
