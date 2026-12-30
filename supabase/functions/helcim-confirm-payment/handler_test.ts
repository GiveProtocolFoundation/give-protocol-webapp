/**
 * Run with: deno test supabase/functions/helcim-confirm-payment/handler_test.ts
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
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { sha256Hex } from "../_shared/secure-token.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  fakeRequest,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { handleConfirm } from "./handler.ts";

const TOKEN = "b".repeat(64);
const REQUEST: JsonBody = { checkoutToken: TOKEN, transactionId: 987 };
const PAID: HelcimTransaction = {
  transactionId: 987,
  cardBatchId: 12,
  status: "APPROVED",
  type: "purchase",
  amount: 25,
  currency: "USD",
  cardType: "VI",
  cardNumber: "4111********1111",
  invoiceNumber: "GP-1",
};
/** Run a test without waiting for the receipt */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

/**
 * Build a database holding one checkout session
 * @param changes - Columns that differ from a fresh session
 * @param record - What record_helcim_gift does
 * @returns Fake database
 */
async function setUp(
  changes: Row = {},
  record: () => unknown = () => ({ donation_id: "gift-1", created: true }),
): Promise<FakeDatabase> {
  return createFakeDatabase({
    tables: {
      checkout_sessions: [
        {
          id: "session-1",
          provider: "helcim",
          invoice_number: "GP-1",
          checkout_token: await sha256Hex(TOKEN),
          state: "created",
          gift_minor: 2500,
          fee_cover_minor: 0,
          total_minor: 2500,
          currency: "USD",
          ...changes,
        },
      ],
      charity_profiles: [{ id: "charity-1", name: "Test Charity" }],
      portfolio_funds: [{ id: "fund-1", name: "Test Fund" }],
    },
    rpc: { record_helcim_gift: record },
  });
}

/**
 * Send one request
 * @param db - Fake database
 * @param body - Request body
 * @param find - Helcim's answer about the transaction
 * @returns Response body
 */
function send(
  db: FakeDatabase,
  body: JsonBody = REQUEST,
  find: () => HelcimTransaction = () => PAID,
): Promise<JsonBody> {
  const helcim = {
    getTransaction: () => new Promise((resolve) => resolve(find())),
  } as unknown as HelcimClient;
  return handleConfirm(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      getHelcim: () => helcim,
      background: (task) => void task,
    },
    fakeRequest(),
    body,
  );
}

/**
 * Get what was sent for recording
 * @param db - Fake database
 * @returns Arguments of each call
 */
function recordings(db: FakeDatabase): Row[] {
  return db.rpcCalls
    .filter(({ name }) => name === "record_helcim_gift")
    .map(({ args }) => args);
}

Deno.test("a paid transaction is recorded", OPTIONS, async () => {
  const db = await setUp({ fund_id: "fund-1" });
  const response = await send(db);
  assertEquals(response.status, "recorded");
  assertEquals(response.transactionId, "987");
  assertEquals(recordings(db), [
    {
      p_session_id: "session-1",
      p_invoice_number: "GP-1",
      p_transaction_id: "987",
      p_amount_minor: 2500,
      p_currency: "USD",
      p_card_brand: "Visa",
      p_card_last_four: "1111",
      p_cause_name: null,
      p_fund_name: "Test Fund",
    },
  ]);
});

Deno.test("a recorded gift is not looked up again", async () => {
  const db = await setUp({ state: "recorded" });
  const response = await send(db, REQUEST, () => {
    throw new Error("must not be called");
  });
  assertEquals(response.status, "recorded");
  assertEquals(recordings(db), []);
});

Deno.test("without a transaction only the known state is told", async () => {
  const db = await setUp();
  const response = await send(db, { checkoutToken: TOKEN });
  assertEquals(response.status, "pending");
  assertEquals(db.tables.checkout_sessions[0].state, "created");
});

Deno.test("a declined card may be tried again", async () => {
  const db = await setUp();
  const response = await send(db, REQUEST, () => ({
    ...PAID,
    status: "DECLINED",
  }));
  assertEquals(response.status, "failed");
  assertEquals(recordings(db), []);
  assertEquals(db.tables.checkout_sessions[0].state, "created");
});

Deno.test("another payment never counts for this gift", async () => {
  const db = await setUp();
  const response = await send(db, REQUEST, () => ({
    ...PAID,
    invoiceNumber: "GP-2",
  }));
  assertEquals(response.status, "pending");
  assertEquals(recordings(db), []);
});

Deno.test("an unanswered lookup is pending and kept", async () => {
  const db = await setUp();
  const response = await send(db, REQUEST, () => {
    throw new HelcimError(500, "down");
  });
  assertEquals(response.status, "pending");
  assertEquals(db.tables.checkout_sessions[0].state, "capturing");
});

Deno.test("a gift that could not be recorded is retried", OPTIONS, async () => {
  let isDown = true;
  const db = await setUp({}, () => {
    if (isDown) throw new Error("database is down");
    return { donation_id: "gift-1", created: true };
  });
  assertEquals((await send(db)).status, "pending");
  assertEquals(db.tables.checkout_sessions[0].state, "capturing");
  isDown = false;
  assertEquals((await send(db)).status, "recorded");
});

Deno.test("unknown tokens and malformed ids are refused", async () => {
  const cases: Array<[number, JsonBody]> = [
    [403, { ...REQUEST, checkoutToken: "c".repeat(64) }],
    [400, { ...REQUEST, checkoutToken: "short" }],
    [400, { ...REQUEST, transactionId: "../card-batches/1" }],
  ];
  for (const [status, body] of cases) {
    const db = await setUp();
    const error = await assertRejects(() => send(db, body), HttpError);
    assertEquals(error.status, status);
  }
});

/**
 * Record a gift and catch its receipt
 * @param changes - Columns of the checkout session
 * @param created - Whether this request is the one that records the gift
 * @returns Bodies sent to donation-receipt
 */
async function receiptsOf(changes: Row, created = true): Promise<JsonBody[]> {
  const db = await setUp(changes, () => ({ donation_id: "gift-1", created }));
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
    await send(db);
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    globalThis.fetch = originalFetch;
  }
  return receipts;
}

Deno.test("the receipt names the Foundation and the charity", async () => {
  const receipts = await receiptsOf({ charity_id: "charity-1" });
  assertEquals(receipts.length, 1);
  const [receipt] = receipts;
  assertEquals(receipt.charityName, "Give Protocol Foundation");
  assertEquals(receipt.charityEin, "33-4916603");
  assertEquals(receipt.recommendedCharity, "Test Charity");
  assertEquals(receipt.processor, "Helcim");
  assertEquals(receipt.paymentMethod, "Card (Visa ending in 1111)");
  assertEquals(receipt.amountCents, 2500);
});

Deno.test("a gift someone else recorded gets no second receipt", async () => {
  assertEquals(await receiptsOf({}, false), []);
});
