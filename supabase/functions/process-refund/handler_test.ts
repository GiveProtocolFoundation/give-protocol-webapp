/**
 * Run with: deno test supabase/functions/process-refund/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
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
      getPayPal: () => paypal,
      refundViaHelcim: () =>
        Promise.resolve({ refundTransactionId: "H-2", rawResponse: {} }),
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

Deno.test("a Helcim refund is still finalized", OPTIONS, async () => {
  const db = setUp({ processor: "helcim" });
  const { response, asked } = await send(db, () => refund("COMPLETED"));
  assertEquals(response.processorRefundId, "H-2");
  assertEquals(asked, []);
  assertEquals(db.tables.fiat_refunds[0].status, "completed");
  assertEquals(
    db.rpcCalls.some(({ name }) => name === "finalize_fiat_refund"),
    true,
  );
});
