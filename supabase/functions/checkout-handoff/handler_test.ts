/**
 * Run with: deno test supabase/functions/checkout-handoff/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  fakeRequest,
  fakeToken,
  verifiedCharity,
} from "../_shared/testing/fake-supabase.ts";
import { handleHandoff } from "./handler.ts";

const CHARITY = "11111111-1111-4111-8111-111111111111";
const USER_TOKEN = fakeToken("authenticated");

const GIFT: JsonBody = {
  action: "create",
  platform: "android",
  charityId: CHARITY,
  giftMinor: 5000,
  currency: "USD",
  coverFees: true,
  art9Consent: { version: "v1", locale: "en" },
};

/**
 * Build a database with one charity and one donor account
 * @returns Fake database
 */
function setUp(): FakeDatabase {
  const charity = verifiedCharity(CHARITY);
  return createFakeDatabase({
    tables: {
      charity_profiles: [charity.page],
      profiles: [
        { id: "donor-1", user_id: "user-1", name: "Donor" },
        charity.account,
      ],
    },
    rpc: charity.rpc,
    users: { [USER_TOKEN]: { id: "user-1", email: "rosa@example.com" } },
  });
}

/**
 * Send one request
 * @param db - Fake database
 * @param body - Request body
 * @param token - Bearer token
 * @returns Response body
 */
function send(
  db: FakeDatabase,
  body: JsonBody,
  token?: string,
): Promise<JsonBody> {
  return handleHandoff(
    { supabase: db.client, supabaseUrl: "http://db", serviceKey: "key" },
    fakeRequest(token),
    body,
  );
}

for (const platform of ["android", "ios"]) {
  Deno.test(`${platform} keeps the signed-in donor`, async () => {
    const db = setUp();
    const { handoffToken } = await send(db, { ...GIFT, platform }, USER_TOKEN);
    const [row] = db.tables.checkout_handoffs;
    assertEquals(row.donor_id, "donor-1");
    assertEquals(JSON.stringify(row).includes(handoffToken as string), false);

    const gift = await send(db, { action: "redeem", handoffToken });
    assertEquals(gift.donor, {
      signedIn: true,
      maskedEmail: "r•••@example.com",
    });
    assertEquals(gift.charityName, "Test Charity");
    // The iOS app must not choose the amount, whatever it sends.
    const isAndroid = platform === "android";
    assertEquals(gift.giftMinor, isAndroid ? 5000 : null);
    assertEquals(gift.currency, isAndroid ? "USD" : null);
    assertEquals(gift.hasConsent, isAndroid);
  });
}

Deno.test("a guest stays a guest", async () => {
  const db = setUp();
  const { handoffToken } = await send(db, GIFT);
  const gift = await send(db, { action: "redeem", handoffToken });
  assertEquals(gift.donor, null);
});

Deno.test("a link works once and expires", async () => {
  const db = setUp();
  const { handoffToken } = await send(db, GIFT);
  const redeem = { action: "redeem", handoffToken };
  await send(db, redeem);
  const used = await assertRejects(() => send(db, redeem), HttpError);
  assertEquals(used.status, 410);

  const second = await send(db, GIFT);
  db.tables.checkout_handoffs[1].expires_at = new Date(0).toISOString();
  const expired = await assertRejects(
    () => send(db, { action: "redeem", handoffToken: second.handoffToken }),
    HttpError,
  );
  assertEquals(expired.status, 410);
});

Deno.test("a donor id in the request is refused", async () => {
  const error = await assertRejects(
    () => send(setUp(), { ...GIFT, donorId: "donor-1" }),
    HttpError,
  );
  assertEquals(error.status, 400);
});
