/**
 * Run with: deno test supabase/functions/card-webhook/handler_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type {
  HelcimClient,
  HelcimTransaction,
} from "../_shared/helcim-client.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { handleWebhook } from "./handler.ts";
import { computeSignature } from "./verify.ts";

const VERIFIER = btoa("a test key that is not used anywhere");
const EVENT = { id: "987", type: "cardTransaction" };
const PAYMENT: HelcimTransaction = {
  transactionId: 987,
  status: "APPROVED",
  type: "purchase",
  amount: 25,
  currency: "USD",
  invoiceNumber: "GP-1",
};
/** Run a test without waiting for the receipt */
const OPTIONS = { sanitizeOps: false, sanitizeResources: false };

/**
 * Build a database with one session and one event
 * @param claim - Answer of claim_paypal_event
 * @param refunds - Refunds already recorded
 * @returns Fake database
 */
function setUp(claim = "claimed", refunds: Row[] = []): FakeDatabase {
  return createFakeDatabase({
    tables: {
      checkout_sessions: [
        { id: "session-1", provider: "helcim", invoice_number: "GP-1" },
      ],
      paypal_webhook_events: [{ event_id: "helcim:msg-1" }],
      fiat_refunds: refunds,
    },
    rpc: {
      claim_paypal_event: () => claim,
      record_helcim_gift: () => ({ donation_id: "gift-1", created: true }),
      record_helcim_refund: () => ({ found: true, completed_now: false }),
    },
  });
}

/**
 * Deliver one event
 * @param db - Fake database
 * @param transaction - Helcim's answer about the transaction
 * @param options - event: body; signature: header, when not the right one;
 * verifierToken: the configured secret
 * @returns Outcome
 */
async function deliver(
  db: FakeDatabase,
  transaction: HelcimTransaction = PAYMENT,
  options: { event?: Row; signature?: string; verifierToken?: string } = {},
): Promise<string> {
  const body = JSON.stringify(options.event ?? EVENT);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature =
    options.signature ??
    `v1,${await computeSignature(VERIFIER, "msg-1", timestamp, body)}`;
  const helcim = {
    getTransaction: () => Promise.resolve(transaction),
  } as unknown as HelcimClient;
  return handleWebhook(
    {
      context: {
        supabase: db.client,
        supabaseUrl: "http://localhost:1",
        serviceKey: "key",
      },
      getHelcim: () => helcim,
      verifierToken: options.verifierToken ?? VERIFIER,
      background: (task) => void task,
    },
    new Request("https://functions.example/", {
      method: "POST",
      body,
      headers: {
        "webhook-id": "msg-1",
        "webhook-timestamp": timestamp,
        "webhook-signature": signature,
      },
    }),
  );
}

/**
 * Names of the database functions that recorded something
 * @param db - Fake database
 * @returns Names, in order
 */
function recorded(db: FakeDatabase): string[] {
  return db.rpcCalls
    .map(({ name }) => name)
    .filter((name) => name.startsWith("record_"));
}

Deno.test("a payment the browser lost is recorded", OPTIONS, async () => {
  const db = setUp();
  assertEquals(await deliver(db), "applied");
  assertEquals(recorded(db), ["record_helcim_gift"]);
  assertEquals(db.tables.paypal_webhook_events[0].status, "processed");
  assertEquals(db.rpcCalls[0].args.p_event_id, "helcim:msg-1");
});

Deno.test("deliveries that Helcim did not sign are refused", async () => {
  for (const [status, options] of [
    [401, { signature: "v1,wrong" }],
    [503, { verifierToken: "" }],
  ] as const) {
    const db = setUp();
    const error = await assertRejects(
      () => deliver(db, PAYMENT, options),
      HttpError,
    );
    assertEquals(error.status, status);
    assertEquals(db.rpcCalls, []);
  }
});

Deno.test("declined and foreign payments change nothing", async () => {
  for (const transaction of [
    { ...PAYMENT, status: "DECLINED" },
    { ...PAYMENT, invoiceNumber: "INV001000" },
    { ...PAYMENT, type: "verify" },
  ]) {
    const db = setUp();
    assertEquals(await deliver(db, transaction), "ignored");
    assertEquals(recorded(db), []);
  }
});

Deno.test("other events and repeated events do nothing", async () => {
  const other = setUp();
  const event = { id: "1", type: "terminalCancel" };
  assertEquals(await deliver(other, PAYMENT, { event }), "ignored");
  const repeated = setUp("done");
  assertEquals(await deliver(repeated), "duplicate");
  assertEquals(recorded(repeated), []);
});

Deno.test("a paid gift without a session is an error", async () => {
  const db = setUp();
  await assertRejects(() => deliver(db, { ...PAYMENT, invoiceNumber: "GP-9" }));
  assertEquals(db.tables.paypal_webhook_events[0].status, "failed");
});

Deno.test("a refund made in Helcim is recorded", async () => {
  for (const type of ["refund", "reverse"]) {
    const db = setUp();
    assertEquals(await deliver(db, { ...PAYMENT, type }), "applied");
    const call = db.rpcCalls.find(
      ({ name }) => name === "record_helcim_refund",
    );
    assertEquals(call?.args.p_invoice_number, "GP-1");
    assertEquals(call?.args.p_amount_minor, 2500);
  }
});

Deno.test("a refund an admin made here is not recorded twice", async () => {
  const db = setUp("claimed", [
    { id: "refund-1", processor: "helcim", processor_refund_id: "987" },
  ]);
  const refund = { ...PAYMENT, type: "refund", invoiceNumber: "" };
  assertEquals(await deliver(db, refund), "duplicate");
  assertEquals(recorded(db), []);
});

Deno.test("a refund that names no gift needs a person", async () => {
  const db = setUp();
  await assertRejects(
    () => deliver(db, { ...PAYMENT, type: "refund", invoiceNumber: "" }),
    Error,
    "names no recorded gift",
  );
  assertEquals(db.tables.paypal_webhook_events[0].status, "failed");
});
