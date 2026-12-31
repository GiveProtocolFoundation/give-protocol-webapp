/**
 * Run with: deno test supabase/functions/processor-transactions
 */
import {
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { HelcimTransaction } from "../_shared/helcim-client.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import { copyTransactions, toRow } from "./handler.ts";

const NOW = new Date("2027-01-10T09:20:00Z");

/**
 * Build a transaction as Helcim lists it
 * @param changes - Fields to change
 * @returns Transaction
 */
function payment(changes: HelcimTransaction = {}): HelcimTransaction {
  return {
    transactionId: 987,
    cardBatchId: 55,
    status: "APPROVED",
    type: "purchase",
    amount: 10.5,
    currency: "USD",
    cardNumber: "4000000028",
    invoiceNumber: "GP-1",
    dateCreated: "2027-01-09 14:05:09",
    ...changes,
  };
}

/**
 * Run once
 * @param pages - Pages Helcim answers with, or an error
 * @returns Result, days asked for and database
 */
function setUp(...pages: Array<HelcimTransaction[] | Error>) {
  const asked: Array<{ from: string; to: string }> = [];
  const db = createFakeDatabase({
    tables: {
      processor_syncs: [
        {
          processor: "helcim",
          covered_until: "2027-01-09T09:20:00Z",
          last_error: null,
        },
      ],
    },
  });
  const listTransactions = (
    days: { from: string; to: string },
    page: number,
  ) => {
    asked.push(days);
    const answer = pages[page - 1];
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer);
  };
  const run = () => copyTransactions(db.client, { listTransactions }, NOW);
  return { run, db, asked };
}

Deno.test("keeps what is needed, and no card or name", () => {
  assertEquals(toRow(payment()), {
    transaction_id: "987",
    batch_id: "55",
    kind: "payment",
    amount_cents: 1050,
    currency: "USD",
    invoice_number: "GP-1",
    local_time: "2027-01-09 14:05:09",
  });
});

Deno.test("tells payments, refunds and the rest apart", () => {
  const kind = (type: string, status = "APPROVED") =>
    toRow(payment({ type, status }))?.kind ?? null;
  assertEquals(kind("purchase"), "payment");
  assertEquals(kind("refund"), "refund");
  assertEquals(kind("reverse"), "refund");
  assertEquals(kind("capture"), "other");
  assertEquals(kind("verify"), null);
  assertEquals(kind("purchase", "DECLINED"), null);
});

Deno.test("does not guess a missing date", () => {
  assertThrows(() => toRow(payment({ dateCreated: undefined })), Error, "987");
});

Deno.test("reads all pages from a week before the last run", async () => {
  const full = Array.from({ length: 1000 }, (_, i) =>
    payment({ transactionId: i + 1 }),
  );
  // The last of page one again: Helcim's list moved meanwhile
  const { run, db, asked } = setUp(full, [
    payment({ transactionId: 1000 }),
    payment({ transactionId: 1001 }),
  ]);
  assertEquals(await run(), 1001);
  assertEquals(asked, Array(2).fill({ from: "2027-01-02", to: "2027-01-11" }));
  const [{ args }] = db.rpcCalls;
  assertEquals(args.p_covered_until, NOW.toISOString());
  assertEquals((args.p_transactions as unknown[]).length, 1001);
});

Deno.test("saves nothing when a page fails, and keeps the reason", async () => {
  const full = Array.from({ length: 1000 }, (_, i) =>
    payment({ transactionId: i + 1 }),
  );
  const { run, db } = setUp(full, new Error("Helcim is down"));
  await assertRejects(run, Error, "Helcim is down");
  assertEquals(db.rpcCalls, []);
  assertEquals(db.tables.processor_syncs[0].last_error, "Helcim is down");
});
