/**
 * Run with: deno test supabase/functions/paypal-capture-order/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "../_shared/paypal-client.ts";
import { sha256Hex } from "../_shared/secure-token.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  fakeRequest,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { handleCapture } from "./handler.ts";

const TOKEN = "b".repeat(64);
const REQUEST: JsonBody = { orderId: "ORDER-1", checkoutToken: TOKEN };

/**
 * Build a PayPal order for the test session
 * @param status - Status of its payment; none when omitted
 * @param extra - More order properties
 * @returns PayPal order
 */
function order(status?: string, extra: PayPalObject = {}): PayPalObject {
  const amount = { currency_code: "USD", value: "25.00" };
  return {
    id: "ORDER-1",
    payment_source: { card: { brand: "VISA", last_digits: "1111" } },
    purchase_units: [
      {
        custom_id: "session-1",
        amount,
        payments: status
          ? { captures: [{ id: "CAPTURE-1", status, amount }] }
          : undefined,
      },
    ],
    ...extra,
  };
}

/**
 * Build a database holding one checkout session
 * @param changes - Columns that differ from a fresh session
 * @param record - What record_paypal_gift does
 * @returns Fake database
 */
async function setUp(
  changes: Row = {},
  record?: () => unknown,
): Promise<FakeDatabase> {
  const session: Row = {
    id: "session-1",
    provider: "paypal",
    paypal_order_id: "ORDER-1",
    checkout_token: await sha256Hex(TOKEN),
    state: "created",
    capture_attempts: 0,
    gift_minor: 2500,
    fee_cover_minor: 0,
    total_minor: 2500,
    currency: "USD",
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    ...changes,
  };
  return createFakeDatabase({
    tables: {
      checkout_sessions: [session],
      charity_profiles: [{ id: "charity-1", name: "Test Charity" }],
      portfolio_funds: [{ id: "fund-1", name: "Test Fund" }],
      fiat_donations: [
        { checkout_session_id: "session-1", transaction_id: "CAPTURE-1" },
      ],
    },
    rpc: {
      record_paypal_gift:
        record ??
        (() => {
          session.state = "recorded";
          return { donation_id: "gift-1", created: true };
        }),
      record_paypal_monthly_gift: () => ({
        donation_id: "gift-1",
        created: true,
        monthly_status: "active",
        next_charge_at: "2027-01-24T00:00:00Z",
      }),
    },
  });
}

/**
 * Send one capture request
 * @param db - Fake database
 * @param found - The order as PayPal first reports it
 * @param capture - PayPal's answer to the capture
 * @param body - Request body
 * @returns Response and the capture request ids sent to PayPal
 */
async function send(
  db: FakeDatabase,
  found: PayPalObject,
  capture: () => PayPalObject = () => order("COMPLETED"),
  body = REQUEST,
) {
  const requestIds: string[] = [];
  const paypal = {
    getOrder: () => Promise.resolve(found),
    captureOrder: (_orderId: string, requestId: string) => {
      requestIds.push(requestId);
      return new Promise((resolve) => resolve(capture()));
    },
  } as unknown as PayPalClient;
  const response = await handleCapture(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      paypal,
      background: (task) => void task,
    },
    fakeRequest(),
    body,
  );
  return { response, requestIds };
}

/**
 * Count the gifts sent for recording
 * @param db - Fake database
 * @returns Number of calls
 */
function recordings(db: FakeDatabase): number {
  return db.rpcCalls.filter(({ name }) => name === "record_paypal_gift").length;
}

/** Run a test without sending the receipt */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

Deno.test("an approved order is charged and recorded", OPTIONS, async () => {
  const db = await setUp();
  const { response, requestIds } = await send(db, order());
  assertEquals(response.status, "recorded");
  assertEquals(response.transactionId, "CAPTURE-1");
  assertEquals(requestIds, ["session-1-1"]);
  const args = db.rpcCalls.find(
    ({ name }) => name === "record_paypal_gift",
  )?.args;
  assertEquals(args?.p_amount_minor, 2500);
  assertEquals(args?.p_funding_source, "card");
  assertEquals(args?.p_card_last_four, "1111");
});

Deno.test("a recorded gift is not charged again", async () => {
  const db = await setUp({ state: "recorded" });
  const { response, requestIds } = await send(db, order("REFUNDED"));
  assertEquals(response.status, "recorded");
  assertEquals(requestIds, []);
  assertEquals(recordings(db), 0);
});

Deno.test(
  "a timeout is pending; asking again reuses the request",
  OPTIONS,
  async () => {
    const db = await setUp();
    const lost = await send(db, order(), () => {
      throw new PayPalError("timeout", null, null);
    });
    assertEquals(lost.response.status, "pending");
    assertEquals(db.tables.checkout_sessions[0].state, "capturing");

    const again = await send(db, order());
    assertEquals(again.response.status, "recorded");
    assertEquals(again.requestIds, lost.requestIds);
  },
);

Deno.test(
  "a payment found at PayPal is recorded, not repeated",
  OPTIONS,
  async () => {
    const db = await setUp({ state: "capturing", capture_attempts: 1 });
    const { response, requestIds } = await send(db, order("COMPLETED"));
    assertEquals(response.status, "recorded");
    assertEquals(requestIds, []);
  },
);

Deno.test("a declined card can be replaced", OPTIONS, async () => {
  const db = await setUp();
  const declined = await send(db, order(), () => {
    throw new PayPalError("declined", 422, "INSTRUMENT_DECLINED");
  });
  assertEquals(declined.response.status, "failed");
  assertEquals(declined.response.reason, "INSTRUMENT_DECLINED");
  assertEquals(recordings(db), 0);

  const second = await send(db, order("DECLINED"));
  assertEquals(second.response.status, "recorded");
  assertEquals(second.requestIds, ["session-1-2"]);
});

Deno.test("a declined payment inside a completed order fails", async () => {
  const db = await setUp();
  const { response } = await send(db, order(), () => order("DECLINED"));
  assertEquals(response.status, "failed");
  assertEquals(db.tables.checkout_sessions[0].state, "failed");
});

Deno.test("a pending payment is not a gift yet", async () => {
  const db = await setUp();
  const { response } = await send(db, order(), () => order("PENDING"));
  assertEquals(response.status, "pending");
  assertEquals(db.tables.checkout_sessions[0].state, "pending");
  assertEquals(recordings(db), 0);
});

Deno.test("a gift that could not be recorded is retried", OPTIONS, async () => {
  let isDown = true;
  const db = await setUp({}, () => {
    if (isDown) throw new Error("database is down");
    return { donation_id: "gift-1", created: true };
  });
  const first = await send(db, order());
  assertEquals(first.response.status, "pending");
  assertEquals(db.tables.checkout_sessions[0].state, "captured");

  isDown = false;
  const second = await send(db, order("COMPLETED"));
  assertEquals(second.response.status, "recorded");
  assertEquals(second.requestIds, []);
});

Deno.test("a failed 3D Secure check is not charged", async () => {
  const db = await setUp();
  const { response, requestIds } = await send(
    db,
    order(undefined, {
      payment_source: {
        card: { authentication_result: { liability_shift: "UNKNOWN" } },
      },
    }),
  );
  assertEquals(response.reason, "authentication_failed");
  assertEquals(requestIds, []);
});

Deno.test(
  "another person's, expired or altered sessions are refused",
  async () => {
    const cases: Array<[number, Row, JsonBody]> = [
      [403, {}, { ...REQUEST, checkoutToken: "c".repeat(64) }],
      [403, {}, { ...REQUEST, orderId: "ORDER-2" }],
      [410, { expires_at: "2026-01-01T00:00:00.000Z" }, REQUEST],
      [409, { total_minor: 9900 }, REQUEST],
      [429, { capture_attempts: 5 }, REQUEST],
    ];
    for (const [status, changes, body] of cases) {
      const db = await setUp(changes);
      const error = await assertRejects(
        () => send(db, order(), undefined, body),
        HttpError,
      );
      assertEquals(error.status, status);
      assertEquals(recordings(db), 0);
    }
  },
);

Deno.test(
  "a repeated request passes the same checks before charging",
  async () => {
    const cases: Row[] = [
      { expires_at: "2026-01-01T00:00:00.000Z" },
      { capture_attempts: 6 },
      { total_minor: 9900 },
    ];
    for (const changes of cases) {
      const db = await setUp({
        state: "capturing",
        capture_attempts: 1,
        ...changes,
      });
      const { response, requestIds } = await send(db, order());
      assertEquals(response.status, "pending");
      assertEquals(requestIds, []);
      assertEquals(db.tables.checkout_sessions[0].state, "capturing");
    }
  },
);

Deno.test(
  "the last allowed attempt can still be repeated",
  OPTIONS,
  async () => {
    const db = await setUp({ state: "capturing", capture_attempts: 5 });
    const { response, requestIds } = await send(db, order());
    assertEquals(response.status, "recorded");
    assertEquals(requestIds, ["session-1-5"]);
  },
);

/**
 * Record a gift and catch its receipt
 * @param changes - Columns of the checkout session
 * @returns Fake database and the body sent to donation-receipt
 */
async function recordWithReceipt(changes: Row) {
  const db = await setUp(changes);
  const receipts: JsonBody[] = [];
  const originalFetch = globalThis.fetch;
  /** Keep the receipt instead of sending it */
  const keepReceipt = (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith("/donation-receipt")) {
      receipts.push(JSON.parse(String(init?.body)));
    }
    return Promise.resolve(new Response("{}"));
  };
  globalThis.fetch = keepReceipt as typeof fetch;
  try {
    await send(db, order());
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    globalThis.fetch = originalFetch;
  }
  assertEquals(receipts.length, 1);
  assertEquals(receipts[0].charityName, "Give Protocol Foundation");
  assertEquals(receipts[0].charityEin, "33-4916603");
  assertEquals(receipts[0].charityCountryCode, "US");
  return { db, receipt: receipts[0] };
}

Deno.test("the receipt names the recommended charity", OPTIONS, async () => {
  const { receipt } = await recordWithReceipt({ charity_id: "charity-1" });
  assertEquals(receipt.recommendedCharity, "Test Charity");
  assertEquals(receipt.fundName, null);
});

Deno.test("the receipt names the chosen fund", OPTIONS, async () => {
  const { db, receipt } = await recordWithReceipt({
    charity_id: null,
    fund_id: "fund-1",
  });
  const args = db.rpcCalls.find(
    ({ name }) => name === "record_paypal_gift",
  )?.args;
  assertEquals(args?.p_fund_name, "Test Fund");
  assertEquals(receipt.recommendedCharity, null);
  assertEquals(receipt.fundName, "Test Fund");
});

Deno.test("the first payment starts the monthly gift", async () => {
  const db = await setUp({ donation_type: "subscription" });
  const card = {
    brand: "VISA",
    last_digits: "1111",
    attributes: { vault: { id: "token-1", customer: { id: "customer-1" } } },
  };
  const { response } = await send(db, order(), () =>
    order("COMPLETED", { payment_source: { card } }),
  );
  assertEquals(response.status, "recorded");
  assertEquals(response.monthly, {
    status: "active",
    nextChargeAt: "2027-01-24T00:00:00Z",
  });
  const names = db.rpcCalls.map(({ name }) => name);
  assertEquals(names.includes("record_paypal_gift"), false);
  const call = db.rpcCalls.find(
    ({ name }) => name === "record_paypal_monthly_gift",
  );
  assertEquals(call?.args.p_vault, {
    id: "token-1",
    customer_id: "customer-1",
  });
});

Deno.test("a repeated request still tells about the monthly gift", async () => {
  const db = await setUp({ state: "recorded", donation_type: "subscription" });
  db.tables.fiat_subscriptions = [
    {
      checkout_session_id: "session-1",
      status: "awaiting_token",
      next_charge_at: "2027-01-24T00:00:00Z",
    },
  ];
  const { response } = await send(db, order("COMPLETED"));
  assertEquals(response.monthly, {
    status: "awaiting_token",
    nextChargeAt: "2027-01-24T00:00:00Z",
  });
});
