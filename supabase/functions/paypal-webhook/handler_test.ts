/**
 * Run with: deno test supabase/functions/paypal-webhook/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import type { PayPalClient, PayPalObject } from "../_shared/paypal-client.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import {
  CHARGE_ID,
  setUpMonthlyGift,
} from "../_shared/testing/monthly-gift.ts";
import { handleWebhook } from "./handler.ts";

const SESSION_ID = "0b7f3c0e-4f5f-4a57-9a1c-6a3b1c2d3e4f";
const REFUND_ID = "5e0c9a53-19c4-4b0b-8a86-0d6f8b9f2a11";
const AMOUNT = { currency_code: "USD", value: "25.00" };
const CAPTURE_LINK = {
  rel: "up",
  href: "https://api-m.sandbox.paypal.com/v2/payments/captures/CAPTURE-1",
};
/** Run a test without waiting for the emails */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

/** The objects PayPal holds, by id */
interface PayPalState {
  capture?: PayPalObject;
  order?: PayPalObject;
  refund?: PayPalObject;
  dispute?: PayPalObject;
  disputeIds?: string[];
  isWebhookGenuine?: () => Promise<boolean>;
}

/**
 * Build a PayPal capture of the test session
 * @param status - Capture status
 * @param extra - More properties
 * @returns PayPal capture
 */
function capture(status: string, extra: PayPalObject = {}): PayPalObject {
  return {
    id: "CAPTURE-1",
    status,
    custom_id: SESSION_ID,
    amount: AMOUNT,
    ...extra,
  };
}

/**
 * Build the order of the test session
 * @param captures - Its payments
 * @returns PayPal order
 */
function order(...captures: PayPalObject[]): PayPalObject {
  return {
    id: "ORDER-1",
    payment_source: { card: { brand: "VISA" } },
    purchase_units: [{ custom_id: SESSION_ID, payments: { captures } }],
  };
}

/**
 * Build a PayPal dispute about the test payment
 * @param outcome - Outcome code; the dispute is open when omitted
 * @param extra - More properties
 * @returns PayPal dispute
 */
function dispute(outcome?: string, extra: PayPalObject = {}): PayPalObject {
  return {
    dispute_id: "PP-D-1",
    status: outcome ? "RESOLVED" : "OPEN",
    reason: "UNAUTHORISED",
    dispute_amount: AMOUNT,
    disputed_transactions: [{ seller_transaction_id: "CAPTURE-1" }],
    ...(outcome ? { dispute_outcome: { outcome_code: outcome } } : {}),
    ...extra,
  };
}

/** A gift that is already recorded */
const GIFT: Row = {
  processor: "paypal",
  transaction_id: "CAPTURE-1",
  checkout_session_id: SESSION_ID,
  amount_cents: 2500,
  currency: "USD",
};

/**
 * Build a database holding the test session
 * @param isRecorded - Whether the gift is recorded
 * @param session - Session columns that differ
 * @param claim - Answer to claiming the event
 * @returns Fake database
 */
function setUp(
  isRecorded: boolean,
  session: Row = {},
  claim: () => unknown = () => "claimed",
): FakeDatabase {
  const gifts: Row[] = isRecorded ? [{ ...GIFT }] : [];
  return createFakeDatabase({
    tables: {
      checkout_sessions: [
        {
          id: SESSION_ID,
          provider: "paypal",
          paypal_order_id: "ORDER-1",
          state: "capturing",
          capture_attempts: 1,
          gift_minor: 2500,
          fee_cover_minor: 0,
          total_minor: 2500,
          currency: "USD",
          ...session,
        },
      ],
      fiat_donations: gifts,
      paypal_webhook_events: [{ event_id: "WH-1", status: "processing" }],
    },
    rpc: {
      claim_paypal_event: claim,
      record_paypal_gift: () => {
        const created = gifts.length === 0;
        if (created) gifts.push({ ...GIFT });
        return { donation_id: "gift-1", created };
      },
      record_paypal_refund: () => ({
        found: true,
        refund_id: REFUND_ID,
        completed_now: true,
        conflict: false,
      }),
      record_processor_dispute: () => ({ found: true }),
      resolve_processor_dispute: () => ({ found: true, conflict: false }),
    },
  });
}

/**
 * Deliver one event
 * @param db - Fake database
 * @param state - What PayPal holds
 * @param type - Event type
 * @param resource - Event resource
 * @param headers - Request headers
 * @returns Outcome
 */
function deliver(
  db: FakeDatabase,
  state: PayPalState,
  type: string,
  resource: PayPalObject = { id: "CAPTURE-1" },
  headers: Record<string, string> = {
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api.paypal.com/cert",
    "paypal-transmission-id": "T-1",
    "paypal-transmission-sig": "signature",
    "paypal-transmission-time": "2026-12-23T00:00:00Z",
  },
) {
  const paypal = {
    isWebhookGenuine: state.isWebhookGenuine ?? (() => Promise.resolve(true)),
    getCapture: () => Promise.resolve(state.capture),
    getOrder: () => Promise.resolve(state.order),
    getRefund: () => Promise.resolve(state.refund),
    getDispute: () => Promise.resolve(state.dispute),
    listDisputeIds: () => Promise.resolve(state.disputeIds ?? []),
  } as unknown as PayPalClient;
  return handleWebhook(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      paypal,
      webhookId: "WEBHOOK-1",
      linkSecret: undefined,
      sendEmail: () => Promise.resolve(),
      background: (task) => void task,
    },
    new Request("https://functions.example/", {
      method: "POST",
      headers,
      body: JSON.stringify({ id: "WH-1", event_type: type, resource }),
    }),
  );
}

/**
 * Find the arguments of a database function call
 * @param db - Fake database
 * @param name - Function name
 * @returns Arguments of each call
 */
function calls(db: FakeDatabase, name: string): Row[] {
  return db.rpcCalls
    .filter((call) => call.name === name)
    .map(({ args }) => args);
}

Deno.test("deliveries PayPal did not send change nothing", async () => {
  const db = setUp(false);
  const state = { capture: capture("COMPLETED") };
  await assertRejects(
    () => deliver(db, state, "PAYMENT.CAPTURE.COMPLETED", { id: "X" }, {}),
    HttpError,
    "Missing signature",
  );
  await assertRejects(
    () =>
      deliver(
        db,
        { ...state, isWebhookGenuine: () => Promise.resolve(false) },
        "PAYMENT.CAPTURE.COMPLETED",
      ),
    HttpError,
    "Invalid signature",
  );
  assertEquals(db.rpcCalls, []);
});

Deno.test("an unavailable signature check asks PayPal to retry", async () => {
  const db = setUp(false);
  const error = await assertRejects(
    () =>
      deliver(
        db,
        { isWebhookGenuine: () => Promise.reject(new Error("down")) },
        "PAYMENT.CAPTURE.COMPLETED",
      ),
    HttpError,
  );
  assertEquals(error.status, 503);
  assertEquals(db.rpcCalls, []);
});

Deno.test(
  "a payment is recorded after the browser closed",
  OPTIONS,
  async () => {
    const db = setUp(false);
    const paid = capture("COMPLETED");
    const state = { capture: paid, order: order(paid) };
    assertEquals(
      await deliver(db, state, "PAYMENT.CAPTURE.COMPLETED"),
      "applied",
    );
    assertEquals(db.tables.fiat_donations.length, 1);
    assertEquals(db.tables.paypal_webhook_events[0].status, "processed");
  },
);

Deno.test("a payment the browser recorded is not recorded again", async () => {
  const db = setUp(true);
  await deliver(
    db,
    { capture: capture("COMPLETED") },
    "PAYMENT.CAPTURE.COMPLETED",
  );
  assertEquals(calls(db, "record_paypal_gift"), []);
  assertEquals(calls(db, "set_paypal_settlement").length, 1);
});

Deno.test("applied events are skipped and running ones retried", async () => {
  const done = setUp(false, {}, () => "done");
  assertEquals(
    await deliver(done, {}, "PAYMENT.CAPTURE.COMPLETED"),
    "duplicate",
  );
  const busy = setUp(false, {}, () => "busy");
  const error = await assertRejects(
    () => deliver(busy, {}, "PAYMENT.CAPTURE.COMPLETED"),
    HttpError,
  );
  assertEquals(error.status, 503);
});

Deno.test("a failed event is stored as failed and retried", async () => {
  const db = setUp(false, { id: "another-session" });
  await assertRejects(
    () =>
      deliver(
        db,
        { capture: capture("COMPLETED") },
        "PAYMENT.CAPTURE.COMPLETED",
      ),
    Error,
    "No session",
  );
  assertEquals(db.tables.paypal_webhook_events[0].status, "failed");
});

Deno.test("payments made outside our checkout are ignored", async () => {
  const db = setUp(false);
  const state = {
    capture: capture("COMPLETED", { custom_id: "INVOICE-9" }),
    refund: { id: "R-1", status: "COMPLETED", links: [CAPTURE_LINK] },
    dispute: dispute(),
  };
  assertEquals(
    await deliver(db, state, "PAYMENT.CAPTURE.REFUNDED", { id: "R-1" }),
    "ignored",
  );
  assertEquals(
    await deliver(db, state, "CUSTOMER.DISPUTE.CREATED", {
      dispute_id: "PP-D-1",
    }),
    "ignored",
  );
  assertEquals(db.tables.fiat_donations, []);
});

Deno.test("a pending payment waits and a declined one ends", async () => {
  const db = setUp(false);
  await deliver(db, { capture: capture("PENDING") }, "PAYMENT.CAPTURE.PENDING");
  assertEquals(db.tables.checkout_sessions[0].state, "pending");
  const declined = capture("DECLINED");
  await deliver(
    db,
    { capture: declined, order: order(declined) },
    "PAYMENT.CAPTURE.DENIED",
  );
  assertEquals(db.tables.checkout_sessions[0].state, "failed");
});

Deno.test("a decline does not end a newer attempt", async () => {
  const db = setUp(false, { capture_attempts: 2 });
  const declined = capture("DECLINED");
  await deliver(
    db,
    { capture: declined, order: order(declined) },
    "PAYMENT.CAPTURE.DECLINED",
  );
  assertEquals(db.tables.checkout_sessions[0].state, "capturing");
});

Deno.test("a refund that arrives first records its gift", OPTIONS, async () => {
  const db = setUp(false);
  const paid = capture("PARTIALLY_REFUNDED");
  await deliver(
    db,
    {
      capture: paid,
      order: order(paid),
      refund: {
        id: "R-1",
        status: "COMPLETED",
        custom_id: REFUND_ID,
        amount: { currency_code: "USD", value: "5.00" },
        links: [CAPTURE_LINK],
      },
    },
    "PAYMENT.CAPTURE.REFUNDED",
    { id: "R-1" },
  );
  assertEquals(db.tables.fiat_donations.length, 1);
  const [args] = calls(db, "record_paypal_refund");
  assertEquals(args.p_capture_id, "CAPTURE-1");
  assertEquals(args.p_amount_minor, 500);
  assertEquals(args.p_local_refund_id, REFUND_ID);
});

Deno.test(
  "a dispute that arrives first records its gift",
  OPTIONS,
  async () => {
    const db = setUp(false);
    const paid = capture("COMPLETED");
    await deliver(
      db,
      { capture: paid, order: order(paid), dispute: dispute() },
      "CUSTOMER.DISPUTE.CREATED",
      { dispute_id: "PP-D-1" },
    );
    assertEquals(db.tables.fiat_donations.length, 1);
    assertEquals(calls(db, "record_processor_dispute")[0].p_status, "open");
    assertEquals(calls(db, "resolve_processor_dispute"), []);
  },
);

Deno.test("dispute fees and foreign amounts are read safely", async () => {
  const db = setUp(true);
  const fee = { currency_code: "USD", value: "15.00" };
  await deliver(
    db,
    {
      capture: capture("COMPLETED"),
      dispute: dispute("RESOLVED_BUYER_FAVOUR", {
        dispute_amount: { currency_code: "EUR", value: "9.00" },
        fund_movements: [
          {
            party: "SELLER",
            type: "DEBIT",
            reason: "DISPUTE_FEE",
            amount: fee,
          },
          {
            party: "SELLER",
            type: "DEBIT",
            reason: "DISPUTE_SETTLEMENT",
            amount: AMOUNT,
          },
        ],
      }),
    },
    "CUSTOMER.DISPUTE.RESOLVED",
    { dispute_id: "PP-D-1" },
  );
  const [opened] = calls(db, "record_processor_dispute");
  assertEquals(opened.p_dispute_fee_cents, 1500);
  assertEquals(opened.p_amount_minor, 2500);
  assertEquals(
    calls(db, "resolve_processor_dispute")[0].p_status,
    "resolved_lost",
  );
});

Deno.test("an unclear dispute outcome goes to a person", async () => {
  const db = setUp(true);
  await deliver(
    db,
    {
      capture: capture("COMPLETED"),
      dispute: dispute("RESOLVED_WITH_PAYOUT"),
    },
    "CUSTOMER.DISPUTE.RESOLVED",
    { dispute_id: "PP-D-1" },
  );
  assertEquals(calls(db, "resolve_processor_dispute"), []);
  assertEquals(
    calls(db, "flag_processor_dispute")[0].p_note,
    "PayPal closed it as RESOLVED_WITH_PAYOUT",
  );
});

Deno.test(
  "a reversal follows its dispute, else is a refund",
  OPTIONS,
  async () => {
    const resource = { id: "REV-1", amount: AMOUNT, links: [CAPTURE_LINK] };
    const disputed = setUp(true);
    const state = { capture: capture("REFUNDED"), dispute: dispute() };
    await deliver(
      disputed,
      { ...state, disputeIds: ["PP-D-1"] },
      "PAYMENT.CAPTURE.REVERSED",
      resource,
    );
    assertEquals(calls(disputed, "record_processor_dispute").length, 1);
    assertEquals(calls(disputed, "record_paypal_refund"), []);

    const undisputed = setUp(true);
    await deliver(undisputed, state, "PAYMENT.CAPTURE.REVERSED", resource);
    const [args] = calls(undisputed, "record_paypal_refund");
    assertEquals(args.p_paypal_refund_id, "REV-1");
    assertEquals(args.p_status, "completed");
  },
);

Deno.test("other event types are acknowledged", async () => {
  const db = setUp(false);
  assertEquals(await deliver(db, {}, "CHECKOUT.ORDER.APPROVED"), "ignored");
  assertEquals(db.rpcCalls, []);
});

const TOKEN: PayPalObject = {
  id: "token-1",
  customer: { id: "customer-1" },
  metadata: { order_id: "ORDER-1" },
};

/**
 * Build a database for a monthly gift
 * @param isRecorded - Whether its first payment is recorded
 * @returns Fake database that accepts a token once the gift is recorded
 */
function setUpMonthly(isRecorded: boolean): FakeDatabase {
  const db = setUp(isRecorded, { donation_type: "subscription" });
  const { rpc } = db.client;
  /** Answers the two functions for monthly gifts */
  const fakeRpc = (name: string, args: Row) => {
    const gifts = db.tables.fiat_donations;
    const answer = rpc(name, args);
    if (name === "attach_paypal_vault_token") {
      return Promise.resolve({ data: gifts.length > 0, error: null });
    }
    if (name !== "record_paypal_monthly_gift") return answer;
    gifts.push({ ...GIFT });
    return Promise.resolve({
      data: { donation_id: "gift-1", created: true },
      error: null,
    });
  };
  db.client.rpc = fakeRpc as unknown as typeof rpc;
  return db;
}

Deno.test("a saved payment method reaches its monthly gift", async () => {
  const db = setUpMonthly(true);
  assertEquals(
    await deliver(db, {}, "VAULT.PAYMENT-TOKEN.CREATED", TOKEN),
    "applied",
  );
  assertEquals(calls(db, "attach_paypal_vault_token"), [
    {
      p_order_id: "ORDER-1",
      p_vault_id: "token-1",
      p_customer_id: "customer-1",
    },
  ]);
});

Deno.test(
  "a saved payment method that arrives first records its gift",
  OPTIONS,
  async () => {
    const db = setUpMonthly(false);
    const paid = capture("COMPLETED");
    await deliver(
      db,
      { capture: paid, order: order(paid) },
      "VAULT.PAYMENT-TOKEN.CREATED",
      TOKEN,
    );
    assertEquals(calls(db, "record_paypal_monthly_gift").length, 1);
    assertEquals(calls(db, "attach_paypal_vault_token").length, 2);
  },
);

Deno.test("payment methods saved elsewhere are ignored", async () => {
  const db = setUpMonthly(false);
  for (const token of [
    { id: "token-2" },
    { id: "token-2", metadata: { order_id: "OTHER" } },
  ]) {
    assertEquals(
      await deliver(db, {}, "VAULT.PAYMENT-TOKEN.CREATED", token),
      "ignored",
    );
  }
});

Deno.test("a removed payment method pauses its monthly gift", async () => {
  const db = setUpMonthly(true);
  db.tables.fiat_subscriptions = [
    { id: "s-1", processor: "paypal", vault_id: "token-1", status: "active" },
    { id: "s-2", processor: "paypal", vault_id: "token-2", status: "active" },
  ];
  const event = "VAULT.PAYMENT-TOKEN.DELETED";
  assertEquals(await deliver(db, {}, event, { id: "token-1" }), "applied");
  assertEquals(
    db.tables.fiat_subscriptions.map(({ status }) => status),
    ["paused", "active"],
  );
  assertEquals(await deliver(db, {}, event, { id: "token-9" }), "ignored");
});

/**
 * Build the payment of a monthly charge
 * @param status - Capture status
 * @param orderId - Its order
 * @returns PayPal capture
 */
function monthlyCapture(status: string, orderId = "ORDER-1"): PayPalObject {
  return capture(status, {
    custom_id: CHARGE_ID,
    supplementary_data: { related_ids: { order_id: orderId } },
  });
}

/**
 * Build a database with a monthly charge that PayPal has not answered yet
 * @returns Fake database
 */
function setUpCharge(): FakeDatabase {
  return setUpMonthlyGift(
    {},
    { order_id: "ORDER-1" },
    {
      tables: { paypal_webhook_events: [{ event_id: "WH-1" }] },
      rpc: { claim_paypal_event: () => "claimed" },
    },
  );
}

Deno.test({
  name: "a monthly payment is recorded even when the run never heard back",
  ...OPTIONS,
  fn: async () => {
    const db = setUpCharge();
    const state = { capture: monthlyCapture("COMPLETED") };
    assertEquals(
      await deliver(db, state, "PAYMENT.CAPTURE.COMPLETED"),
      "applied",
    );
    const [args] = calls(db, "record_paypal_monthly_charge");
    assertEquals(args.p_charge_id, CHARGE_ID);
    assertEquals(args.p_order_id, "ORDER-1");
    assertEquals(calls(db, "record_paypal_gift"), []);
  },
});

Deno.test("a declined monthly payment is recorded as refused", async () => {
  const db = setUpCharge();
  const state = { capture: monthlyCapture("DECLINED") };
  await deliver(db, state, "PAYMENT.CAPTURE.DECLINED");
  assertEquals(calls(db, "fail_paypal_monthly_charge").length, 1);
});

Deno.test("a late decline of an earlier attempt changes nothing", async () => {
  const db = setUpCharge();
  const state = { capture: monthlyCapture("DECLINED", "ORDER-0") };
  await deliver(db, state, "PAYMENT.CAPTURE.DECLINED");
  assertEquals(calls(db, "fail_paypal_monthly_charge"), []);
});
