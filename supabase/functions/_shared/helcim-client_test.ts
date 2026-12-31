/**
 * Run with: deno test supabase/functions/_shared/helcim-client_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createHelcimClient, HelcimError } from "./helcim-client.ts";

const DETAILS = {
  idempotencyKey: "5e0c9a53-19c4-4b0b-8a86-0d6f8b9f2a11",
  ipAddress: "192.0.2.1",
};

/**
 * Create a client with prepared answers
 * @param answers - Status and body of each answer; the last one repeats
 * @returns The client and the requests it sent
 */
function setUp(...answers: Array<[number, unknown]>) {
  const sent: Request[] = [];
  /** Give the next answer */
  const fetcher = (url: string, init: RequestInit) => {
    sent.push(new Request(url, init));
    const [status, body] = answers[Math.min(sent.length, answers.length) - 1];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  const client = createHelcimClient("token", fetcher as typeof fetch);
  return { client, sent };
}

Deno.test("a refund sends the documented request", async () => {
  const { client, sent } = setUp([200, { transactionId: 988 }]);
  await client.refund("987", 10.5, DETAILS);
  assertEquals(sent[0].url, "https://api.helcim.com/v2/payment/refund");
  assertEquals(sent[0].headers.get("api-token"), "token");
  assertEquals(sent[0].headers.get("idempotency-key"), DETAILS.idempotencyKey);
  assertEquals(await sent[0].json(), {
    originalTransactionId: 987,
    amount: 10.5,
    ipAddress: "192.0.2.1",
  });
});

Deno.test("an unclear answer is asked again with the same key", async () => {
  const { client, sent } = setUp([500, {}], [200, { transactionId: 988 }]);
  await client.reverse("987", DETAILS);
  const keys = sent.map(({ headers }) => headers.get("idempotency-key"));
  assertEquals(keys, [DETAILS.idempotencyKey, DETAILS.idempotencyKey]);
});

Deno.test("a refusal is not asked again", async () => {
  const { client, sent } = setUp([400, { errors: "Already refunded" }]);
  const error = await assertRejects(
    () => client.refund("987", 10, DETAILS),
    HelcimError,
    "Already refunded",
  );
  assertEquals(error.isRefusal, true);
  assertEquals(sent.length, 1);
});

Deno.test("a refusal after an unclear answer is unclear too", async () => {
  const { client } = setUp([500, {}], [400, { errors: "Already refunded" }]);
  const error = await assertRejects(
    () => client.refund("987", 10, DETAILS),
    HelcimError,
  );
  assertEquals(error.isRefusal, false);
});

Deno.test("an outage stays unclear after three tries", async () => {
  const { client, sent } = setUp([503, {}]);
  const error = await assertRejects(
    () => client.refund("987", 10, DETAILS),
    HelcimError,
  );
  assertEquals(error.isRefusal, false);
  assertEquals(sent.length, 3);
});

Deno.test("missing answers are errors, not guesses", async () => {
  const { client } = setUp([200, []]);
  await assertRejects(() => client.createCheckout({}));
  await assertRejects(() => client.isBatchClosed(""));
});

Deno.test("transactions are listed by day and page", async () => {
  const { client, sent } = setUp([200, [{ transactionId: 1 }]]);
  const days = { from: "2026-12-29", to: "2027-01-02" };
  assertEquals(await client.listTransactions(days, 2), [{ transactionId: 1 }]);
  assertEquals(
    sent[0].url,
    "https://api.helcim.com/v2/card-transactions?dateFrom=2026-12-29&dateTo=2027-01-02&limit=1000&page=2",
  );
});

Deno.test("an answer that is no list is an error", async () => {
  const { client } = setUp([200, { errors: "" }]);
  await assertRejects(
    () => client.listTransactions({ from: "a", to: "b" }, 1),
    Error,
    "no list",
  );
});
