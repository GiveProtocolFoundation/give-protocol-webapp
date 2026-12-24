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
    "Give Protocol Foundation has received your donation.",
    "Recipient: Give Protocol Foundation\nEIN: 12-3456789\n",
    "Recommended charity: Test Charity\n",
    "You recommended that it support Test Charity.",
    "Give Protocol Foundation is a registered 501(c)(3)",
    "No goods or services were provided",
  ]) {
    assertStringIncludes(text, line);
  }
  assertStringIncludes(html, ">Recommended charity</td>");
  assertStringIncludes(html, ">Test Charity</td>");
  assertEquals(text.includes("delivered to"), false);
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
    assertEquals(text.includes("has received your donation"), false, locale);
    // Once in the table and once in the note.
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
