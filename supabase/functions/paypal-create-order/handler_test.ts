/**
 * Run with: deno test supabase/functions/paypal-create-order/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import type { PayPalClient, PayPalObject } from "../_shared/paypal-client.ts";
import { sha256Hex } from "../_shared/secure-token.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  fakeRequest,
  fakeToken,
  type Row,
  verifiedCharity,
} from "../_shared/testing/fake-supabase.ts";
import { handleCreateOrder } from "./handler.ts";

const CHARITY = "11111111-1111-4111-8111-111111111111";
const FUND = "33333333-3333-4333-8333-333333333333";
const CLOSED_FUND = "44444444-4444-4444-8444-444444444444";
const DONOR = "22222222-2222-4222-8222-222222222222";
const USER_TOKEN = fakeToken("authenticated");
const APP_TOKEN = "a".repeat(64);

const CAUSE = "77777777-7777-4777-8777-777777777777";

const GUEST_GIFT: JsonBody = {
  method: "card",
  giftMinor: 10000,
  currency: "USD",
  coverFees: true,
  charityId: CHARITY,
  donor: { name: "Guest Donor", email: "guest@example.com" },
  art9Consent: { version: "v1", locale: "en" },
};

const FUND_GIFT: JsonBody = {
  ...GUEST_GIFT,
  givingType: "cef",
  charityId: undefined,
  fundId: FUND,
};

/**
 * Build a database with one charity, two funds and one donor account
 * @param handoffs - Rows of checkout_handoffs
 * @param waitSeconds - Answer of the attempt limiter
 * @returns Fake database
 */
function setUp(handoffs: Row[] = [], waitSeconds = 0): FakeDatabase {
  const charity = verifiedCharity(CHARITY);
  return createFakeDatabase({
    tables: {
      charity_profiles: [charity.page],
      portfolio_funds: [
        { id: FUND, name: "Test Fund", status: "active" },
        { id: CLOSED_FUND, name: "Closed Fund", status: "paused" },
      ],
      profiles: [
        { id: DONOR, user_id: "user-1", name: "Signed In" },
        charity.account,
      ],
      causes: [{ id: CAUSE, charity_id: CHARITY, status: "active" }],
      checkout_handoffs: handoffs,
    },
    rpc: { hit_payment_rate_limit: () => waitSeconds, ...charity.rpc },
    users: { [USER_TOKEN]: { id: "user-1", email: "donor@example.com" } },
  });
}

/**
 * Send one request
 * @param db - Fake database
 * @param body - Request body
 * @param token - Bearer token
 * @param createOrder - PayPal's answer
 * @returns The response and the orders sent to PayPal
 */
async function send(
  db: FakeDatabase,
  body: JsonBody,
  token?: string,
  createOrder: () => PayPalObject = () => ({ id: "ORDER-1" }),
) {
  const orders: PayPalObject[] = [];
  const paypal = {
    createOrder: (order: PayPalObject) => {
      orders.push(order);
      return new Promise((resolve) => resolve(createOrder()));
    },
  } as unknown as PayPalClient;
  const response = await handleCreateOrder(
    { supabase: db.client, supabaseUrl: "http://db", serviceKey: "key" },
    paypal,
    fakeRequest(token),
    body,
  );
  return { response, orders };
}

/**
 * Check that a request is refused before PayPal is contacted
 * @param status - Expected HTTP status
 * @param body - Request body
 * @param db - Fake database
 * @param token - Bearer token
 */
async function assertRefused(
  status: number,
  body: JsonBody,
  db = setUp(),
  token?: string,
): Promise<void> {
  const error = await assertRejects(() => send(db, body, token), HttpError);
  assertEquals(error.status, status);
  assertEquals(db.tables.checkout_sessions?.length ?? 0, 0);
}

Deno.test("a guest gift is stored first and priced on the server", async () => {
  const db = setUp();
  const { response, orders } = await send(db, GUEST_GIFT);
  const [session] = db.tables.checkout_sessions;

  assertEquals(response.totalMinor, 10275);
  assertEquals(session.total_minor, 10275);
  assertEquals(session.donor_id, null);
  assertEquals(session.donor_email, "guest@example.com");
  assertEquals(session.consent_version, "v1");
  assertEquals(session.paypal_order_id, "ORDER-1");
  // Only the hash of the token is stored.
  assertEquals(
    session.checkout_token,
    await sha256Hex(response.checkoutToken as string),
  );

  const [unit] = orders[0].purchase_units as PayPalObject[];
  assertEquals(unit.custom_id, session.id);
  assertEquals(
    unit.description,
    "Donation to Give Protocol Foundation (Test Charity)",
  );
  assertEquals(unit.amount, { currency_code: "USD", value: "102.75" });
});

Deno.test(
  "a gift to a fund names the Foundation and keeps the fund",
  async () => {
    const db = setUp();
    const { orders } = await send(db, FUND_GIFT);
    const [session] = db.tables.checkout_sessions;
    assertEquals(session.fund_id, FUND);
    assertEquals(session.charity_id, null);
    const [unit] = orders[0].purchase_units as PayPalObject[];
    assertEquals(
      unit.description,
      "Donation to Give Protocol Foundation (Test Fund)",
    );
  },
);

Deno.test("a gift to an unknown or closed fund is refused", async () => {
  await assertRefused(400, { ...FUND_GIFT, fundId: DONOR });
  await assertRefused(400, { ...FUND_GIFT, fundId: CLOSED_FUND });
});

const CAUSE_GIFT: JsonBody = {
  ...GUEST_GIFT,
  givingType: "cif",
  charityId: undefined,
  causeId: CAUSE,
};

/**
 * Check that gifts to the charity and to its cause are both refused
 * @param change - Puts the charity in a state that may not receive gifts
 */
async function assertCharityRefused(
  change: (db: FakeDatabase) => void,
): Promise<void> {
  const db = setUp();
  change(db);
  await assertRefused(400, GUEST_GIFT, db);
  await assertRefused(400, CAUSE_GIFT, db);
}

Deno.test("a charity that is not verified gets no gifts", async () => {
  await assertCharityRefused((db) => {
    db.tables.charity_profiles[0].status = "unclaimed";
  });
  await assertCharityRefused((db) => {
    db.tables.charity_profiles[0].status = "claimed-pending";
  });
});

Deno.test("a verified page that nobody claimed gets no gifts", async () => {
  await assertCharityRefused((db) => {
    db.tables.charity_profiles[0].claimed_by = null;
  });
});

Deno.test(
  "a charity whose account is not in good standing gets no gifts",
  async () => {
    await assertCharityRefused((db) => {
      // The page keeps "verified"; the database's check answers for the account.
      db.tables.profiles[1].id = "suspended-account";
    });
  },
);

Deno.test("a gift to a verified charity's cause is accepted", async () => {
  const { orders } = await send(setUp(), CAUSE_GIFT);
  assertEquals(orders.length, 1);
});

Deno.test("a gift with two recipients is refused", async () => {
  await assertRefused(400, { ...GUEST_GIFT, fundId: FUND });
  await assertRefused(400, { ...FUND_GIFT, charityId: CHARITY });
});

Deno.test("the largest gift is one million", async () => {
  await assertRefused(400, { ...GUEST_GIFT, giftMinor: 100_000_001 });
  await assertRefused(400, {
    ...GUEST_GIFT,
    giftMinor: 1_000_001,
    currency: "JPY",
  });
  const { orders } = await send(setUp(), {
    ...GUEST_GIFT,
    giftMinor: 100_000_000,
    coverFees: false,
  });
  assertEquals(orders.length, 1);
});

Deno.test("yen are sent without decimals", async () => {
  const { orders } = await send(setUp(), {
    ...GUEST_GIFT,
    giftMinor: 3000,
    currency: "JPY",
    coverFees: false,
  });
  const [unit] = orders[0].purchase_units as PayPalObject[];
  assertEquals(unit.amount, { currency_code: "JPY", value: "3000" });
});

Deno.test("a signed-in donor is taken from the token", async () => {
  const db = setUp();
  await send(db, { ...GUEST_GIFT, donor: undefined }, USER_TOKEN);
  const [session] = db.tables.checkout_sessions;
  assertEquals(session.donor_id, DONOR);
  assertEquals(session.donor_email, "donor@example.com");
});

Deno.test(
  "invalid requests are refused before anything is stored",
  async () => {
    await assertRefused(400, { ...GUEST_GIFT, donorId: DONOR });
    await assertRefused(400, { ...GUEST_GIFT, art9Consent: undefined });
    await assertRefused(400, { ...GUEST_GIFT, giftMinor: 499 });
    await assertRefused(400, { ...GUEST_GIFT, giftMinor: 1000.5 });
    await assertRefused(400, { ...GUEST_GIFT, currency: "INR" });
    await assertRefused(400, { ...GUEST_GIFT, charityId: undefined });
    await assertRefused(400, { ...GUEST_GIFT, charityId: DONOR });
    await assertRefused(400, { ...GUEST_GIFT, donor: { name: "No Email" } });
    await assertRefused(400, { ...GUEST_GIFT, method: "cash" });
    await assertRefused(400, {
      ...GUEST_GIFT,
      method: "venmo",
      currency: "EUR",
    });
  },
);

Deno.test("an expired sign-in is an error, not a guest gift", async () => {
  await assertRefused(
    401,
    GUEST_GIFT,
    setUp(),
    `${fakeToken("authenticated")}x`,
  );
});

Deno.test("too many attempts are refused", async () => {
  await assertRefused(429, GUEST_GIFT, setUp([], 60));
});

Deno.test("a failed order leaves a failed session", async () => {
  const db = setUp();
  const error = await assertRejects(
    () =>
      send(db, GUEST_GIFT, undefined, () => {
        throw new Error("PayPal is down");
      }),
    HttpError,
  );
  assertEquals(error.status, 502);
  assertEquals(db.tables.checkout_sessions[0].state, "failed");
});

/**
 * Build a redeemed link from the Android app
 * @returns Row of checkout_handoffs
 */
async function redeemedLink(): Promise<Row> {
  return {
    id: "handoff-1",
    donor_id: DONOR,
    giving_type: "direct",
    charity_id: CHARITY,
    cause_id: null,
    fund_id: null,
    gift_minor: 5000,
    currency: "USD",
    cover_fees: false,
    consent_version: "v1",
    consent_locale: "es",
    consented_at: "2026-12-23T00:00:00.000Z",
    checkout_token_hash: await sha256Hex(APP_TOKEN),
    checkout_expires_at: new Date(Date.now() + 60_000).toISOString(),
  };
}

Deno.test("a gift from the app keeps the donor and the consent", async () => {
  const db = setUp([await redeemedLink()]);
  const gift = { method: "card", handoffCheckoutToken: APP_TOKEN };
  await send(db, gift);
  const [session] = db.tables.checkout_sessions;
  assertEquals(session.donor_id, DONOR);
  assertEquals(session.total_minor, 5000);
  assertEquals(session.consented_at, "2026-12-23T00:00:00.000Z");

  // Once it is paid, the same link cannot start another gift.
  session.state = "recorded";
  const error = await assertRejects(() => send(db, gift), HttpError);
  assertEquals(error.status, 409);
});

Deno.test("an expired app token is refused", async () => {
  const link = await redeemedLink();
  link.checkout_expires_at = new Date(Date.now() - 1000).toISOString();
  await assertRefused(
    410,
    { method: "card", handoffCheckoutToken: APP_TOKEN },
    setUp([link]),
  );
});

Deno.test(
  "a fund that closed after the app made the link is refused",
  async () => {
    const link = {
      ...(await redeemedLink()),
      giving_type: "cef",
      charity_id: null,
      fund_id: CLOSED_FUND,
    };
    await assertRefused(
      400,
      { method: "card", handoffCheckoutToken: APP_TOKEN },
      setUp([link]),
    );
  },
);

const MONTHLY_GIFT: JsonBody = {
  ...GUEST_GIFT,
  donationType: "subscription",
  monthlyTerms: { version: "monthly-v1", locale: "de" },
};

Deno.test("a monthly gift by card saves the card", async () => {
  const db = setUp();
  const { orders } = await send(db, MONTHLY_GIFT);
  const [session] = db.tables.checkout_sessions;
  assertEquals(session.donation_type, "subscription");
  const terms = session.monthly_terms as JsonBody;
  assertEquals([terms.version, terms.locale], ["monthly-v1", "de"]);
  assertEquals(typeof terms.agreedAt, "string");

  const { card } = orders[0].payment_source as Record<string, PayPalObject>;
  assertEquals(card.attributes, {
    verification: { method: "SCA_WHEN_REQUIRED" },
    vault: { store_in_vault: "ON_SUCCESS" },
  });
  assertEquals(card.stored_credential, {
    payment_initiator: "CUSTOMER",
    payment_type: "RECURRING",
    usage: "FIRST",
  });
});

Deno.test("a monthly gift by PayPal saves the account", async () => {
  const { orders } = await send(setUp(), { ...MONTHLY_GIFT, method: "paypal" });
  const { paypal } = orders[0].payment_source as Record<string, PayPalObject>;
  const { vault } = paypal.attributes as { vault: PayPalObject };
  assertEquals(vault.store_in_vault, "ON_SUCCESS");
  assertEquals(vault.usage_type, "MERCHANT");
  assertEquals(vault.permit_multiple_payment_tokens, true);
  const [unit] = orders[0].purchase_units as PayPalObject[];
  assertEquals(
    unit.description,
    "Monthly donation to Give Protocol Foundation (Test Charity)",
  );
});

Deno.test("a one-time gift saves nothing", async () => {
  const db = setUp();
  for (const method of ["card", "paypal"]) {
    const { orders } = await send(db, { ...GUEST_GIFT, method });
    const source = JSON.stringify(orders[0].payment_source);
    assertEquals(/vault|stored_credential/.test(source), false);
  }
  assertEquals(db.tables.checkout_sessions[0].donation_type, "one-time");
  assertEquals(db.tables.checkout_sessions[0].monthly_terms, null);
});

Deno.test("a monthly gift needs agreement and a method to save", async () => {
  await assertRefused(400, { ...MONTHLY_GIFT, monthlyTerms: undefined });
  for (const method of ["venmo", "google_pay", "apple_pay"]) {
    await assertRefused(400, { ...MONTHLY_GIFT, method });
  }
});
