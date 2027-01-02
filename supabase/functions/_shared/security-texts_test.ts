/**
 * Run with: deno test --allow-env supabase/functions/_shared/security-texts_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { textCurrentContacts, toDialable } from "./security-texts.ts";
import { createFakeDatabase } from "./testing/fake-supabase.ts";

const SETTINGS = {
  TWILIO_ACCOUNT_SID: "AC1",
  TWILIO_AUTH_TOKEN: "token",
  TWILIO_FROM_NUMBER: "+18005550100",
};

const API_KEY = {
  TWILIO_API_KEY_SID: "SK1",
  TWILIO_API_KEY_SECRET: "secret",
};

/**
 * Text the contacts of a charity and collect what went to the provider.
 * @param phones - Numbers on file
 * @param status - How the provider answers
 * @param isOn - Whether the provider settings are present
 * @param consentAt - When the representative agreed to texts
 * @param key - API key settings, if any
 * @param headers - Collects the Authorization header of each request
 * @returns The messages sent, as form fields
 */
async function textWith(
  phones: [string | null, string | null],
  status = 201,
  isOn = true,
  consentAt: string | null = "2026-12-29T00:00:00Z",
  key: Record<string, string> = {},
  headers: string[] = [],
): Promise<URLSearchParams[]> {
  const { client } = createFakeDatabase({
    tables: {
      charity_profiles: [
        {
          id: "charity-1",
          name: "Test Charity",
          authorized_signer_phone: phones[0],
          authorized_signer_text_consent_at: consentAt,
          second_contact_phone: phones[1],
        },
      ],
    },
  });
  const sent: URLSearchParams[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (_input, init) => {
    sent.push(new URLSearchParams(String(init?.body)));
    headers.push(new Headers(init?.headers).get("Authorization") ?? "");
    return Promise.resolve(new Response("{}", { status }));
  };
  // Settings of the machine that runs the test must not count.
  const names = Object.keys({ ...SETTINGS, ...API_KEY });
  for (const name of names) Deno.env.delete(name);
  for (const [name, value] of Object.entries({ ...SETTINGS, ...key })) {
    if (isOn) Deno.env.set(name, value);
  }
  try {
    await textCurrentContacts(client, "charity-1", "wallet_hold_started");
  } finally {
    globalThis.fetch = realFetch;
    for (const name of names) Deno.env.delete(name);
  }
  return sent;
}

Deno.test("reads numbers as people type them", () => {
  assertEquals(toDialable("(202) 555-0123"), "+12025550123");
  assertEquals(toDialable("1 202 555 0123"), "+12025550123");
  assertEquals(toDialable("+44 20 7946 0958"), "+442079460958");
  assertEquals(toDialable("555-0123"), null);
  assertEquals(toDialable("ask for Ann"), null);
  assertEquals(toDialable(null), null);
});

Deno.test("texts both contacts, without a link that acts", async () => {
  const sent = await textWith(["(202) 555-0123", "+442079460958"]);
  assertEquals(
    sent.map((message) => message.get("To")),
    ["+12025550123", "+442079460958"],
  );
  const body = sent[0].get("Body") ?? "";
  assertEquals(body.includes("Test Charity"), true);
  assertEquals(body.includes("token="), false);
});

Deno.test("texts a shared number once and skips a missing one", async () => {
  assertEquals((await textWith(["2025550123", "+12025550123"])).length, 1);
  assertEquals((await textWith(["2025550123", null])).length, 1);
  assertEquals((await textWith([null, null])).length, 0);
});

Deno.test("does not text a number given for verification only", async () => {
  const sent = await textWith(["2025550123", "2025550199"], 201, true, null);
  assertEquals(
    sent.map((message) => message.get("To")),
    ["+12025550199"],
  );
});

Deno.test("sends nothing while the provider is not set up", async () => {
  assertEquals((await textWith(["2025550123", null], 201, false)).length, 0);
});

Deno.test("signs in with the API key when one is set", async () => {
  const withToken: string[] = [];
  const withKey: string[] = [];
  const phones: [string, null] = ["2025550123", null];
  await textWith(phones, 201, true, "2026-12-29T00:00:00Z", {}, withToken);
  await textWith(phones, 201, true, "2026-12-29T00:00:00Z", API_KEY, withKey);
  assertEquals(withToken, [`Basic ${btoa("AC1:token")}`]);
  assertEquals(withKey, [`Basic ${btoa("SK1:secret")}`]);
});

Deno.test("does not throw when the provider refuses", async () => {
  assertEquals((await textWith(["2025550123", null], 400)).length, 1);
});
