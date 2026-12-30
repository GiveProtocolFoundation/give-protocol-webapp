/**
 * Run with: deno test --allow-env supabase/functions/_shared/wallet-change-letter_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { letterHtml, mailWalletChangeLetter } from "./wallet-change-letter.ts";
import { createFakeDatabase } from "./testing/fake-supabase.ts";

const LETTER = {
  charityProfileId: "charity-1",
  charityName: "Test <Charity> with a very long registered legal name",
  currentWalletAddress: "0xold",
  newWalletAddress: "0xnew",
  startedAt: new Date("2026-12-30T12:00:00Z"),
  effectiveAt: new Date("2027-01-09T12:00:00Z"),
};
const RECORD = {
  ein: "123456789",
  country: "US",
  street: "1 Main St",
  city: "Baltimore",
  state: "MD",
  zip: "21201-1234",
};

/**
 * Mail the letter and collect what went to Lob.
 * @param street - Street in the IRS record
 * @param status - How Lob answers
 * @param isOn - Whether the Lob settings are present
 * @returns The outcome and the requests
 */
async function mail(street = RECORD.street, status = 200, isOn = true) {
  const { client } = createFakeDatabase({
    tables: {
      charity_profiles: [{ id: "charity-1", ein: "12-3456789" }],
      charity_organizations: [{ ...RECORD, street }],
    },
  });
  const sent: Array<{ headers: Headers; body: Record<string, unknown> }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (_input, init) => {
    sent.push({
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return Promise.resolve(new Response("{}", { status }));
  };
  const settings = { LOB_API_KEY: "test_key", LOB_FROM_ADDRESS_ID: "adr_1" };
  for (const [name, value] of Object.entries(settings)) {
    if (isOn) Deno.env.set(name, value);
    else Deno.env.delete(name);
  }
  try {
    return { outcome: await mailWalletChangeLetter(client, LETTER), sent };
  } finally {
    globalThis.fetch = realFetch;
    for (const name of Object.keys(settings)) Deno.env.delete(name);
  }
}

Deno.test("mails the address in the IRS record", async () => {
  const { outcome, sent } = await mail();
  assertEquals(outcome, "sent");
  assertEquals(sent[0].body.to, {
    company: LETTER.charityName.slice(0, 40),
    address_line1: "1 Main St",
    address_city: "Baltimore",
    address_state: "MD",
    address_zip: "21201-1234",
  });
  assertEquals(sent[0].body.from, "adr_1");
  assertEquals(sent[0].body.use_type, "operational");
  assertEquals(
    sent[0].headers.get("Idempotency-Key"),
    `wallet-change-charity-1-${LETTER.startedAt.getTime()}`,
  );
});

Deno.test("says when to act, without a link that acts", () => {
  const html = letterHtml(LETTER);
  assertEquals(html.includes("January 9, 2027"), true);
  assertEquals(html.includes("Test &lt;Charity&gt;"), true);
  assertEquals(html.includes("token="), false);
  assertEquals(html.length < 10_000, true);
});

Deno.test("sends nothing without an address or without Lob", async () => {
  assertEquals((await mail("")).outcome, "no_address");
  const off = await mail(RECORD.street, 200, false);
  assertEquals([off.outcome, off.sent.length], ["off", 0]);
});

Deno.test("does not throw when Lob refuses", async () => {
  assertEquals((await mail(RECORD.street, 422)).outcome, "failed");
});
