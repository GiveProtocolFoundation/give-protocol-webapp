/**
 * Run with: deno test supabase/functions/manage-fiat-subscription
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { createGiftLink } from "../_shared/monthly-gift-link.ts";
import {
  type FakeDatabase,
  fakeRequest,
  fakeToken,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import {
  collectEmails,
  GIFT_ID,
  LINK_SECRET,
  setUpMonthlyGift,
} from "../_shared/testing/monthly-gift.ts";
import { handleManage } from "./handler.ts";

const PAUSED = { status: "paused", status_reason: "payment_failed" };

/**
 * Build a database with one signed-in donor and one monthly gift
 * @param gift - Gift columns that differ
 * @param charge - Charge columns that differ
 * @returns Fake database whose cancel and resume functions work
 */
function setUp(gift: Row = {}, charge: Row = {}): FakeDatabase {
  const db = setUpMonthlyGift(
    gift,
    { state: "recorded", ...charge },
    {
      users: { [fakeToken("authenticated")]: { id: "user-1" } },
      tables: { profiles: [{ id: "donor-1", user_id: "user-1", name: "D" }] },
      rpc: {
        cancel_monthly_gift: () => {
          const [row] = db.tables.fiat_subscriptions;
          const isNew = row.status !== "cancelled";
          Object.assign(row, { status: "cancelled", vault_id: null });
          return isNew;
        },
        resume_monthly_gift: () => {
          const [row] = db.tables.fiat_subscriptions;
          if (row.status_reason !== "payment_failed") return false;
          Object.assign(row, { status: "active", status_reason: null });
          return row.next_charge_at;
        },
      },
    },
  );
  return db;
}

/**
 * Send one request
 * @param db - Fake database
 * @param body - Request body
 * @param role - "authenticated" for the signed-in donor
 * @returns Answer, emails and how often payment methods were deleted
 */
async function send(db: FakeDatabase, body: JsonBody, role = "anon") {
  const { emails, sendEmail } = collectEmails();
  let deletions = 0;
  const answer = await handleManage(
    {
      context: { supabase: db.client, supabaseUrl: "", serviceKey: "key" },
      linkSecret: LINK_SECRET,
      sendEmail,
      deleteTokens: () => {
        deletions += 1;
        return Promise.resolve();
      },
      background: (task) => void task,
    },
    fakeRequest(fakeToken(role)),
    body,
  );
  return { gifts: answer.gifts as JsonBody[], emails, deletions };
}

/**
 * Create the token of an email link
 * @param purpose - What the link allows
 * @param giftId - Monthly gift
 * @returns Token
 */
async function tokenFor(
  purpose: "cancel" | "manage",
  giftId = GIFT_ID,
): Promise<string> {
  const link = await createGiftLink(LINK_SECRET, giftId, purpose);
  return String(link).split("#")[1];
}

/**
 * Check that a request is refused
 * @param db - Fake database
 * @param body - Request body
 * @param status - Expected HTTP status
 * @param role - Role of the caller
 */
async function refused(
  db: FakeDatabase,
  body: JsonBody,
  status: number,
  role = "anon",
): Promise<void> {
  const error = await assertRejects(() => send(db, body, role), HttpError);
  assertEquals(error.status, status);
}

Deno.test("a signed-in donor sees their own gifts only", async () => {
  const { gifts } = await send(setUp(), { action: "list" }, "authenticated");
  assertEquals(gifts, [
    {
      id: GIFT_ID,
      recipient: "Give Protocol Foundation (Test Charity)",
      totalMinor: 2606,
      currency: "USD",
      paymentMethod: "card",
      cardBrand: "VISA",
      cardLastFour: "1111",
      status: "active",
      nextChargeAt: "2027-02-24T10:00:00Z",
      retryAt: null,
      isPaymentUnderway: false,
      canResume: false,
    },
  ]);
  const other = setUp({ donor_id: "donor-2" });
  assertEquals(
    (await send(other, { action: "list" }, "authenticated")).gifts,
    [],
  );
  await refused(
    other,
    { action: "cancel", giftId: GIFT_ID },
    404,
    "authenticated",
  );
  await refused(other, { action: "list" }, 401);
});

Deno.test(
  "cancelling stops billing, deletes the method and confirms once",
  async () => {
    const db = setUp();
    const body = { action: "cancel", token: await tokenFor("cancel") };
    const first = await send(db, body);
    assertEquals(first.gifts[0].status, "cancelled");
    assertEquals(first.gifts[0].nextChargeAt, null);
    assertEquals(first.deletions, 1);
    assertEquals(first.emails[0].kind, "cancelled");
    const second = await send(db, body);
    assertEquals(second.gifts[0].status, "cancelled");
    assertEquals([second.deletions, second.emails.length], [0, 0]);
  },
);

Deno.test("a changed link is refused", async () => {
  const token = await tokenFor("cancel");
  const [, , signature] = token.split(".");
  for (const bad of [
    `${GIFT_ID}.manage.${signature}`,
    `bbbbbbbb-0000-4000-8000-000000000009.cancel.${signature}`,
    `${GIFT_ID}.cancel.`,
    "",
    7,
  ]) {
    await refused(setUp(), { action: "cancel", token: bad }, 403);
  }
});

Deno.test("only a link about a failed payment can restart a gift", async () => {
  const db = setUp(PAUSED);
  await refused(db, { action: "resume", token: await tokenFor("cancel") }, 403);
  const { gifts } = await send(db, {
    action: "resume",
    token: await tokenFor("manage"),
  });
  assertEquals(gifts[0].status, "active");
});

Deno.test("a gift without a payment method cannot restart", async () => {
  const db = setUp({
    status: "paused",
    status_reason: "payment_method_removed",
  });
  const { gifts } = await send(db, { action: "list" }, "authenticated");
  assertEquals(gifts[0].canResume, false);
  await refused(
    db,
    { action: "resume", giftId: GIFT_ID },
    409,
    "authenticated",
  );
});

Deno.test("a payment under way and a planned attempt are shown", async () => {
  const claimed = setUp({}, { state: "claimed" });
  const underway = setUp({}, { state: "claimed", order_id: "ORDER-1" });
  const failed = setUp(
    {},
    { state: "failed", next_attempt_at: "2027-01-27T10:00:00Z" },
  );
  const [first] = (await send(underway, { action: "list" }, "authenticated"))
    .gifts;
  const [untouched] = (await send(claimed, { action: "list" }, "authenticated"))
    .gifts;
  const [second] = (await send(failed, { action: "list" }, "authenticated"))
    .gifts;
  assertEquals(first.isPaymentUnderway, true);
  assertEquals(untouched.isPaymentUnderway, false);
  assertEquals(second.retryAt, "2027-01-27T10:00:00Z");
});
