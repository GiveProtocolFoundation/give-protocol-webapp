/**
 * Run with: deno test supabase/functions/process-refund/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  type HelcimClient,
  HelcimError,
  type HelcimTransaction,
} from "../_shared/helcim-client.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import {
  type PayPalClient,
  PayPalError,
  type PayPalObject,
} from "../_shared/paypal-client.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { handleRefund } from "./handler.ts";

const DONATION_ID = "0b7f3c0e-4f5f-4a57-9a1c-6a3b1c2d3e4f";
const REFUND_ID = "5e0c9a53-19c4-4b0b-8a86-0d6f8b9f2a11";
const REQUEST = {
  donationId: DONATION_ID,
  category: "duplicate_charge",
  reason: "Charged twice",
};
/** Run a test without waiting for the email */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

/**
 * Build a database that approves one refund
 * @param approval - Fields that differ from a USD PayPal refund
 * @param refundStatus - Status of the refund row
 * @returns Fake database
 */
function setUp(approval: Row = {}, refundStatus = "approved"): FakeDatabase {
  return createFakeDatabase({
    tables: { fiat_refunds: [{ id: REFUND_ID, status: refundStatus }] },
    rpc: {
      admin_process_refund: () => ({
        success: true,
        refund_id: REFUND_ID,
        resumed: false,
        donation_id: DONATION_ID,
        amount_cents: 2500,
        currency: "USD",
        processor: "paypal",
        transaction_id: "CAPTURE-1",
        ...approval,
      }),
      record_paypal_refund: () => ({
        found: true,
        refund_id: REFUND_ID,
        completed_now: true,
        conflict: false,
      }),
    },
  });
}

/**
 * Send one refund request
 * @param db - Fake database
 * @param answer - PayPal's answer
 * @returns Response body and the refunds PayPal was asked for
 */
async function send(db: FakeDatabase, answer: () => PayPalObject) {
  const asked: unknown[][] = [];
  const paypal = {
    refundCapture: (...args: unknown[]) => {
      asked.push(args);
      return new Promise((resolve) => resolve(answer()));
    },
  } as unknown as PayPalClient;
  const response = await handleRefund(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      getHelcim: () => {
        throw new Error("Helcim must not be asked");
      },
      getPayPal: () => paypal,
      ipAddress: "192.0.2.1",
      background: (task) => void task,
    },
    "admin-1",
    REQUEST,
  );
  return { response, asked };
}

/**
 * Build PayPal's answer to a refund
 * @param status - Refund status
 * @param currency - Currency code
 * @param value - Amount
 * @returns PayPal refund
 */
function refund(status: string, currency = "USD", value = "25.00") {
  return {
    id: "REFUND-1",
    status,
    amount: { currency_code: currency, value },
  };
}

Deno.test("a refund uses its own id as the request id", OPTIONS, async () => {
  const db = setUp();
  const { response, asked } = await send(db, () => refund("COMPLETED"));
  assertEquals(response.status, "completed");
  assertEquals(asked, [
    [
      "CAPTURE-1",
      REFUND_ID,
      {
        amount: { currency_code: "USD", value: "25.00" },
        custom_id: REFUND_ID,
      },
    ],
  ]);
  const call = db.rpcCalls.find(({ name }) => name === "record_paypal_refund");
  assertEquals(call?.args.p_local_refund_id, REFUND_ID);
  assertEquals(call?.args.p_amount_minor, 2500);
});

Deno.test("yen are refunded without decimals", OPTIONS, async () => {
  const db = setUp({ currency: "JPY", amount_cents: 3000 });
  const { asked } = await send(db, () => refund("COMPLETED", "JPY", "3000"));
  assertEquals((asked[0][2] as { amount: Row }).amount.value, "3000");
  const call = db.rpcCalls.find(({ name }) => name === "record_paypal_refund");
  assertEquals(call?.args.p_amount_minor, 3000);
});

Deno.test("a pending refund is reported as processing", OPTIONS, async () => {
  const db = setUp();
  const { response } = await send(db, () => refund("PENDING"));
  assertEquals(response.status, "processing");
  const call = db.rpcCalls.find(({ name }) => name === "record_paypal_refund");
  assertEquals(call?.args.p_status, "processing");
});

Deno.test("no answer leaves the refund processing", async () => {
  const db = setUp();
  const { response } = await send(db, () => {
    throw new TypeError("timeout");
  });
  assertEquals(response.status, "processing");
  assertEquals(db.tables.fiat_refunds[0].status, "processing");
});

Deno.test("a refund PayPal refuses is marked failed", async () => {
  const db = setUp();
  await assertRejects(
    () =>
      send(db, () => {
        throw new PayPalError("refused", 422, "REFUND_TIME_LIMIT_EXCEEDED");
      }),
    HttpError,
    "REFUND_TIME_LIMIT_EXCEEDED",
  );
  assertEquals(db.tables.fiat_refunds[0].status, "failed");
});

Deno.test("an already refunded payment is not marked failed", async () => {
  const db = setUp();
  const { response } = await send(db, () => {
    throw new PayPalError("refused", 422, "CAPTURE_FULLY_REFUNDED");
  });
  assertEquals(response.status, "processing");
});

Deno.test(
  "only a resumed refund may start as processing",
  OPTIONS,
  async () => {
    await assertRejects(
      () => send(setUp({}, "processing"), () => refund("COMPLETED")),
      HttpError,
      "already being processed",
    );
    const { response } = await send(
      setUp({ resumed: true }, "processing"),
      () => refund("COMPLETED"),
    );
    assertEquals(response.status, "completed");
  },
);

Deno.test("a declined refund never reaches PayPal", async () => {
  const db = setUp({ success: false, error: "Refund declined" });
  await assertRejects(
    () => send(db, () => refund("COMPLETED")),
    HttpError,
    "Refund declined",
  );
  assertEquals(db.tables.fiat_refunds[0].status, "approved");
});

Deno.test("a gift from another processor is refused", async () => {
  const db = setUp({ processor: "other" });
  let calls = 0;
  await assertRejects(
    () =>
      send(db, () => {
        calls += 1;
        return refund("COMPLETED");
      }),
    HttpError,
    "This gift was paid through other",
  );
  assertEquals(calls, 0);
  assertEquals(db.tables.fiat_refunds[0].status, "failed");
});

/** A settled Helcim payment of $25 */
const HELCIM_PAYMENT: HelcimTransaction = {
  transactionId: 987,
  cardBatchId: 12,
  status: "APPROVED",
  type: "purchase",
  amount: 25,
  currency: "USD",
};

/**
 * Refund a gift that Helcim took
 * @param options - isSettled: whether the batch is closed; payment: what Helcim
 * says about the payment; amountCents: amount to refund; answer: Helcim's answer to the refund
 * @returns Fake database, the calls to Helcim, and the promised response
 */
function sendHelcim({
  isSettled = true,
  payment = HELCIM_PAYMENT,
  amountCents = 2500,
  answer = () => ({ ...HELCIM_PAYMENT, transactionId: 988, type: "refund" }),
}: {
  isSettled?: boolean;
  payment?: HelcimTransaction;
  amountCents?: number;
  answer?: () => HelcimTransaction;
} = {}) {
  const db = createFakeDatabase({
    tables: { fiat_refunds: [{ id: REFUND_ID, status: "approved" }] },
    rpc: {
      admin_process_refund: () => ({
        success: true,
        refund_id: REFUND_ID,
        resumed: false,
        amount_cents: amountCents,
        currency: "USD",
        processor: "helcim",
        transaction_id: "987",
      }),
      record_helcim_refund: () => ({ found: true, completed_now: true }),
    },
  });
  const asked: unknown[][] = [];
  /** Note one call that moves money, and answer it */
  const move = (name: string, args: unknown[]) => {
    asked.push([name, ...args]);
    return new Promise((resolve) => resolve(answer()));
  };
  const helcim = {
    getTransaction: () => Promise.resolve(payment),
    isBatchClosed: () => Promise.resolve(isSettled),
    refund: (...args: unknown[]) => move("refund", args),
    reverse: (...args: unknown[]) => move("reverse", args),
  } as unknown as HelcimClient;
  const response = handleRefund(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      getHelcim: () => helcim,
      getPayPal: () => {
        throw new Error("PayPal must not be asked");
      },
      ipAddress: "192.0.2.1",
      background: (task) => void task,
    },
    "admin-1",
    REQUEST,
  );
  return { db, asked, response };
}

const HELCIM_DETAILS = { idempotencyKey: REFUND_ID, ipAddress: "192.0.2.1" };

Deno.test("a settled Helcim gift is refunded", OPTIONS, async () => {
  const { db, asked, response } = sendHelcim({ amountCents: 1000 });
  assertEquals((await response).status, "completed");
  assertEquals(asked, [["refund", "987", 10, HELCIM_DETAILS]]);
  const call = db.rpcCalls.find(({ name }) => name === "record_helcim_refund");
  assertEquals(call?.args.p_transaction_id, "987");
  assertEquals(call?.args.p_refund_transaction_id, "988");
  assertEquals(call?.args.p_local_refund_id, REFUND_ID);
});

Deno.test("an unsettled Helcim gift is reversed", OPTIONS, async () => {
  const { asked, response } = sendHelcim({ isSettled: false });
  assertEquals((await response).status, "completed");
  assertEquals(asked, [["reverse", "987", HELCIM_DETAILS]]);
});

Deno.test("part of an unsettled Helcim gift must wait", async () => {
  const { db, asked, response } = sendHelcim({
    isSettled: false,
    amountCents: 1000,
  });
  await assertRejects(() => response, HttpError, "after it has settled");
  assertEquals(asked, []);
  assertEquals(db.tables.fiat_refunds[0].status, "failed");
});

Deno.test(
  "a payment in no batch is not touched and can be retried",
  async () => {
    const { cardBatchId: _batch, ...payment } = HELCIM_PAYMENT;
    const { db, asked, response } = sendHelcim({ payment });
    const error = await assertRejects(() => response, HttpError, "try again");
    assertEquals(error.status, 409);
    assertEquals(asked, []);
    assertEquals(db.tables.fiat_refunds[0].status, "failed");
  },
);

Deno.test("a refund Helcim refuses is marked failed", async () => {
  const refused = sendHelcim({
    answer: () => {
      throw new HelcimError(400, "Card transaction cannot be refunded");
    },
  });
  await assertRejects(() => refused.response, HttpError, "cannot be refunded");
  assertEquals(refused.db.tables.fiat_refunds[0].status, "failed");

  const declined = sendHelcim({
    answer: () => ({ ...HELCIM_PAYMENT, status: "DECLINED" }),
  });
  await assertRejects(() => declined.response, HttpError, "declined");
  assertEquals(declined.db.tables.fiat_refunds[0].status, "failed");
});

Deno.test("no answer from Helcim leaves the refund processing", async () => {
  const { db, response } = sendHelcim({
    answer: () => {
      throw new TypeError("timeout");
    },
  });
  assertEquals((await response).status, "processing");
  assertEquals(db.tables.fiat_refunds[0].status, "processing");
});
