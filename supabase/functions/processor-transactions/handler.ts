/**
 * Copies Helcim's list of payments and refunds, to compare it with ours.
 * @module processor-transactions/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  type HelcimClient,
  type HelcimTransaction,
  TRANSACTIONS_PER_PAGE,
} from "../_shared/helcim-client.ts";
import { readTransaction } from "../_shared/helcim-payment.ts";

const DAY_MS = 86_400_000;

/** Days read again on every run: a transaction can get its batch later */
const DAYS_AGAIN = 7;

/** Helcim's names of the kinds we expect */
const KINDS: Readonly<Record<string, string>> = {
  purchase: "payment",
  refund: "refund",
  reverse: "refund",
};

/** Kinds that move no money */
const WITHOUT_MONEY = ["verify", "preauth"];

/**
 * Turn a transaction into a database row
 * @param transaction - Transaction as Helcim lists it
 * @returns The row, or null when no money moved
 * @throws When a part is missing that every transaction has
 */
export function toRow(transaction: HelcimTransaction) {
  const isApproved =
    String(transaction.status ?? "").toUpperCase() === "APPROVED";
  const type = String(transaction.type ?? "").toLowerCase();
  if (!isApproved || WITHOUT_MONEY.includes(type)) return null;
  const summary = readTransaction(transaction);
  if (!transaction.dateCreated) {
    throw new Error(`Helcim transaction ${summary.id} has no date`);
  }
  return {
    transaction_id: summary.id,
    batch_id: summary.batchId,
    kind: KINDS[type] ?? "other",
    amount_cents: summary.amountMinor,
    currency: summary.currency,
    invoice_number: summary.invoiceNumber,
    local_time: transaction.dateCreated,
  };
}

/**
 * Read everything since the last run and save it at once, so that a failed run
 * never looks complete
 * @param db - Database access
 * @param helcim - Helcim client
 * @param now - Current time
 * @returns How many transactions were saved
 * @throws When Helcim or the database fails; the reason is kept for the page
 */
export async function copyTransactions(
  db: SupabaseClient,
  helcim: Pick<HelcimClient, "listTransactions">,
  now: Date,
): Promise<number> {
  const sync = await db
    .from("processor_syncs")
    .select("covered_until")
    .eq("processor", "helcim")
    .single();
  if (sync.error) throw new Error(sync.error.message);
  const start = Date.parse(sync.data.covered_until) - DAYS_AGAIN * DAY_MS;
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  // Tomorrow, so that today is complete in every time zone
  const days = { from: day(start), to: day(now.getTime() + DAY_MS) };

  try {
    const found: HelcimTransaction[] = [];
    for (let page = 1; ; page += 1) {
      const part = await helcim.listTransactions(days, page);
      found.push(...part);
      if (part.length < TRANSACTIONS_PER_PAGE) break;
    }
    const rows = new Map(
      found
        .map(toRow)
        .filter((row) => row !== null)
        .map((row) => [row.transaction_id, row]),
    );
    const saved = await db.rpc("record_processor_transactions", {
      p_processor: "helcim",
      p_transactions: [...rows.values()],
      p_covered_until: now.toISOString(),
    });
    if (saved.error) throw new Error(saved.error.message);
    return rows.size;
  } catch (error) {
    await db
      .from("processor_syncs")
      .update({ last_error: (error as Error).message.slice(0, 300) })
      .eq("processor", "helcim");
    throw error;
  }
}
