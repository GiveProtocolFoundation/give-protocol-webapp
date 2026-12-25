/**
 * Run with: deno test supabase/functions/paypal-bill-subscriptions
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "../_shared/paypal-client.ts";
import type { FakeDatabase, Row } from "../_shared/testing/fake-supabase.ts";
import {
  CHARGE_ID,
  collectEmails,
  LINK_SECRET,
  setUpMonthlyGift,
} from "../_shared/testing/monthly-gift.ts";
import { billDueGifts } from "./handler.ts";

/** Run a test without waiting for the receipt */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

/**
 * Build a PayPal order with one payment
 * @param status - Capture status
 * @returns PayPal order
 */
function paidOrder(status = "COMPLETED"): PayPalObject {
  return {
    id: "ORDER-1",
    status: "COMPLETED",
    payment_source: { card: { brand: "VISA", last_digits: "1111" } },
    purchase_units: [
      {
        payments: {
          captures: [
            {
              id: "CAPTURE-1",
              status,
              amount: { currency_code: "USD", value: "26.06" },
            },
          ],
        },
      },
    ],
  };
}

/**
 * Run the charges once
 * @param db - Fake database; its first charge is due
 * @param answers - What PayPal does
 * @returns Summary, calls to PayPal and emails
 */
async function run(db: FakeDatabase, answers: Partial<PayPalClient> = {}) {
  const sent: Array<{ name: string; args: unknown[] }> = [];
  const client: Partial<PayPalClient> = {
    createOrder: () => Promise.resolve({ id: "ORDER-1" }),
    captureOrder: () => Promise.resolve(paidOrder()),
    hasPaymentToken: () => Promise.resolve(true),
    ...answers,
  };
  const paypal = new Proxy(client, {
    /** Note every call before it is answered */
    get: (target, name: keyof PayPalClient) => {
      return (...args: unknown[]) => {
        sent.push({ name, args });
        const method = target[name] as (...values: unknown[]) => unknown;
        return method(...args);
      };
    },
  }) as PayPalClient;
  let claims = 0;
  const { rpc } = db.client;
  /** Hand out the due charge once, as the database does */
  db.client.rpc = ((name: string, args: Row) => {
    if (name !== "claim_monthly_charges") return rpc(name, args);
    claims += 1;
    const due =
      claims === 1 ? [{ ...db.tables.fiat_subscription_charges[0] }] : [];
    return Promise.resolve({ data: due, error: null });
  }) as typeof rpc;
  const { emails, sendEmail } = collectEmails();
  const summary = await billDueGifts({
    context: {
      supabase: db.client,
      supabaseUrl: "http://localhost:1",
      serviceKey: "key",
    },
    paypal,
    linkSecret: LINK_SECRET,
    sendEmail,
    background: (task) => void task,
  });
  return { summary, sent, emails, names: sent.map(({ name }) => name) };
}

/**
 * Find the arguments of a database function call
 * @param db - Fake database
 * @param name - Function name
 * @returns Arguments of the first call
 */
function argsOf(db: FakeDatabase, name: string): Row | undefined {
  return db.rpcCalls.find((call) => call.name === name)?.args;
}

/**
 * Fail like PayPal
 * @param status - HTTP status, or null for no answer
 * @param issue - PayPal issue code
 * @returns A PayPal call that fails
 */
function failing(status: number | null, issue: string | null = null) {
  return () => Promise.reject(new PayPalError("failed", status, issue));
}

Deno.test({
  name: "a due gift is charged without the donor and recorded",
  ...OPTIONS,
  fn: async () => {
    const db = setUpMonthlyGift();
    const { summary, sent, names, emails } = await run(db);
    assertEquals(summary, { recorded: 1 });
    assertEquals(names, ["createOrder", "captureOrder"]);
    const [order] = sent[0].args as [{ purchase_units: PayPalObject[] }];
    assertEquals(order.purchase_units[0], {
      custom_id: CHARGE_ID,
      invoice_id: "gp-sub-aaaaaaaa-202701",
      description:
        "Monthly donation to Give Protocol Foundation (Test Charity)",
      amount: { currency_code: "USD", value: "26.06" },
    });
    assertEquals(sent[1].args, [
      "ORDER-1",
      `${CHARGE_ID}-1`,
      {
        card: {
          vault_id: "token-1",
          stored_credential: {
            payment_initiator: "MERCHANT",
            payment_type: "RECURRING",
            usage: "SUBSEQUENT",
          },
        },
      },
    ]);
    const recorded = argsOf(db, "record_paypal_monthly_charge");
    assertEquals(recorded?.p_order_id, "ORDER-1");
    assertEquals(recorded?.p_amount_minor, 2606);
    assertEquals(emails, []);
    assertEquals(db.tables.cron_job_runs.length, 1);
  },
});

Deno.test("the order is stored before the donor is charged", async () => {
  const db = setUpMonthlyGift();
  let stored: unknown;
  await run(db, {
    captureOrder: () => {
      stored = db.tables.fiat_subscription_charges[0].order_id;
      return failing(null)();
    },
  });
  assertEquals(stored, "ORDER-1");
});

Deno.test(
  "a lost answer is no refusal, and the next run looks it up",
  async () => {
    const db = setUpMonthlyGift();
    const lost = await run(db, { captureOrder: failing(null) });
    assertEquals(lost.summary, { unclear: 1 });
    assertEquals(argsOf(db, "fail_paypal_monthly_charge"), undefined);

    const { summary, names } = await run(db, {
      getOrder: () => Promise.resolve(paidOrder()),
    });
    assertEquals(summary, { recorded: 1 });
    assertEquals(names, ["getOrder"]);
  },
);

Deno.test(
  "an unpaid order is charged again under the same request id",
  async () => {
    const db = setUpMonthlyGift({}, { order_id: "ORDER-1", attempts: 2 });
    const { sent, names } = await run(db, {
      getOrder: () => Promise.resolve({ id: "ORDER-1", status: "CREATED" }),
    });
    assertEquals(names, ["getOrder", "captureOrder"]);
    assertEquals(sent[1].args[1], `${CHARGE_ID}-2`);
  },
);

Deno.test("an order that PayPal forgot is replaced", async () => {
  const db = setUpMonthlyGift({}, { order_id: "OLD" });
  const { names, sent, summary } = await run(db, { getOrder: failing(404) });
  assertEquals(names, ["getOrder", "createOrder", "captureOrder"]);
  assertEquals(sent[1].args[1], `${CHARGE_ID}-1-OLD`);
  assertEquals(summary, { recorded: 1 });
});

Deno.test("a duplicate invoice is not treated as a refusal", async () => {
  const db = setUpMonthlyGift();
  const { summary, emails } = await run(db, {
    captureOrder: failing(422, "DUPLICATE_INVOICE_ID"),
  });
  assertEquals(summary, { unclear: 1 });
  assertEquals(emails, []);
});

Deno.test(
  "nothing is charged when another run took the charge over",
  async () => {
    const db = setUpMonthlyGift();
    const { summary, names } = await run(db, {
      createOrder: () => {
        db.tables.fiat_subscription_charges[0].claimed_until = "later";
        return Promise.resolve({ id: "ORDER-1" });
      },
    });
    assertEquals(names, ["createOrder"]);
    assertEquals(summary, { unclear: 1 });
  },
);

for (const [name, captureOrder] of [
  ["refused", failing(422, "INSTRUMENT_DECLINED")],
  ["declined", () => Promise.resolve(paidOrder("DECLINED"))],
] as const) {
  Deno.test(
    `a ${name} payment is tried again and the donor hears`,
    async () => {
      const db = setUpMonthlyGift();
      const { summary, emails } = await run(db, { captureOrder });
      assertEquals(summary, { retry: 1 });
      assertEquals(
        argsOf(db, "fail_paypal_monthly_charge")?.p_order_id,
        "ORDER-1",
      );
      assertEquals(emails[0].kind, "retry");
      assertEquals(emails[0].retryAt, "2027-01-27T10:00:00Z");
    },
  );
}

Deno.test("a removed payment method pauses the gift at once", async () => {
  const db = setUpMonthlyGift();
  const { summary, emails } = await run(db, {
    captureOrder: failing(403, "PERMISSION_DENIED"),
    hasPaymentToken: () => Promise.resolve(false),
  });
  assertEquals(summary, { paused: 1 });
  assertEquals(
    argsOf(db, "fail_paypal_monthly_charge")?.p_pause_reason,
    "payment_method_removed",
  );
  assertEquals(emails[0].canResume, false);
});

Deno.test(
  "a 403 with a valid payment method is a problem on our side",
  async () => {
    const db = setUpMonthlyGift();
    const { summary, emails } = await run(db, {
      captureOrder: failing(403, "PERMISSION_DENIED"),
    });
    assertEquals(summary, { unclear: 1 });
    assertEquals(emails, []);
  },
);

Deno.test(
  "a charity that is gone pauses the gift without a charge",
  async () => {
    const db = setUpMonthlyGift({ charity_id: "gone" });
    const { summary, names } = await run(db);
    assertEquals(summary, { paused: 1 });
    assertEquals(names, []);
  },
);

Deno.test("a gift cancelled after the claim is not charged", async () => {
  const db = setUpMonthlyGift({ status: "cancelled", vault_id: null });
  const { names } = await run(db);
  assertEquals(names, []);
});

Deno.test(
  "a gift cancelled just before the charge is not charged",
  async () => {
    const rpc = {
      fail_paypal_monthly_charge: () => ({ outcome: "ignored" }),
    };
    const db = setUpMonthlyGift({}, {}, { rpc });
    const { names, emails } = await run(db, {
      createOrder: () => {
        Object.assign(db.tables.fiat_subscriptions[0], {
          status: "cancelled",
          vault_id: null,
        });
        return Promise.resolve({ id: "ORDER-1" });
      },
    });
    assertEquals(names, ["createOrder"]);
    assertEquals(db.tables.fiat_subscription_charges[0].order_id, null);
    assertEquals(argsOf(db, "record_paypal_monthly_charge"), undefined);
    assertEquals(emails, []);
  },
);

Deno.test("a lost order is asked for again, not created twice", async () => {
  const db = setUpMonthlyGift();
  const lost = await run(db, { createOrder: failing(null) });
  assertEquals(lost.summary, { unclear: 1 });
  const { sent, summary } = await run(db);
  assertEquals(summary, { recorded: 1 });
  assertEquals(sent[0].args, lost.sent[0].args);
});

Deno.test("a pending payment waits for PayPal", async () => {
  const db = setUpMonthlyGift();
  const { summary } = await run(db, {
    captureOrder: () => Promise.resolve(paidOrder("PENDING")),
  });
  assertEquals(summary, { pending: 1 });
  const [charge] = db.tables.fiat_subscription_charges;
  assertEquals(charge.state, "pending");
  assertEquals(charge.capture_id, "CAPTURE-1");
});

Deno.test("an hour without work leaves no log", async () => {
  const rpc = { claim_monthly_charges: () => [] };
  const db = setUpMonthlyGift({}, {}, { rpc });
  const summary = await billDueGifts({
    context: { supabase: db.client, supabaseUrl: "", serviceKey: "" },
    paypal: {} as PayPalClient,
    linkSecret: LINK_SECRET,
    sendEmail: () => Promise.resolve(),
    background: (task) => void task,
  });
  assertEquals(summary, {});
  assertEquals(db.tables.cron_job_runs, undefined);
});
