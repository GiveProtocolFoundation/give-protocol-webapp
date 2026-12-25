/**
 * Run with: deno test supabase/functions/_shared/monthly-email_test.ts
 */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { buildMonthlyEmail, type MonthlyEmail } from "./monthly-email.ts";
import { MONTHLY_STRINGS } from "./monthly-email-strings.ts";

const LINK = "https://giveprotocol.io/monthly-gift#token";
const EMAIL: MonthlyEmail = {
  kind: "retry",
  gift: {
    id: "gift",
    donor_id: null,
    donor_email: "donor@example.com",
    donor_name: "A <b>Donor</b>",
    locale: "en",
    total_minor: 2606,
    currency: "USD",
  },
  recipient: "Give Protocol Foundation (Test Charity)",
  retryAt: "2027-01-27T12:00:00Z",
  canResume: true,
};

Deno.test("a failed payment names the amount, the charity and the date", () => {
  const { subject, html, text } = buildMonthlyEmail(EMAIL, LINK);
  assertEquals(subject, "Your monthly gift could not be charged");
  assertStringIncludes(
    text,
    "$26.06 to Give Protocol Foundation (Test Charity). We will try again on January 27, 2027.",
  );
  assertStringIncludes(text, LINK);
  assertStringIncludes(html, "A &lt;b&gt;Donor&lt;/b&gt;");
});

Deno.test("a paused gift offers a restart only when it can work", () => {
  const paused: MonthlyEmail = { ...EMAIL, kind: "paused", retryAt: null };
  assertStringIncludes(
    buildMonthlyEmail(paused, LINK).text,
    "you can restart the gift",
  );
  const { text } = buildMonthlyEmail({ ...paused, canResume: false }, LINK);
  assertStringIncludes(text, "start a new monthly gift");
  assertEquals(text.includes("you can restart the gift"), false);
});

Deno.test("a cancelled gift has nothing left to manage", () => {
  const { text, html } = buildMonthlyEmail(
    { ...EMAIL, kind: "cancelled" },
    LINK,
  );
  assertEquals(text.includes(LINK) || html.includes(LINK), false);
});

Deno.test("every language fills in every value", () => {
  for (const locale of Object.keys(MONTHLY_STRINGS)) {
    for (const kind of ["retry", "paused", "cancelled"] as const) {
      const { text } = buildMonthlyEmail(
        { ...EMAIL, kind, gift: { ...EMAIL.gift, locale } },
        LINK,
      );
      assertEquals(text.includes("{{"), false, `${locale} ${kind}`);
      assertStringIncludes(text, "Test Charity");
    }
  }
});
