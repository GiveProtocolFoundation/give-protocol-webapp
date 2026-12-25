/**
 * One run of the monthly charges.
 * @module paypal-bill-subscriptions/handler
 */

import {
  type ChargeOutcome,
  type MonthlyCharge,
  type MonthlyDeps,
  workOnCharge,
} from "../_shared/monthly-charge.ts";

/** Charges worked on at the same time */
const BATCH_SIZE = 5;
/** Start no new batch after this; the next run continues */
const MAX_RUN_MS = 90_000;
const JOB_NAME = "paypal-bill-subscriptions";

/** Number of charges by what became of them; unclear ones are tried again */
export type RunSummary = Partial<Record<ChargeOutcome | "unclear", number>>;

/**
 * Work on one charge without letting a problem stop the others
 * @param deps - Dependencies
 * @param charge - A claimed charge
 * @returns What became of it
 */
async function workSafely(
  deps: MonthlyDeps,
  charge: MonthlyCharge,
): Promise<ChargeOutcome | "unclear"> {
  try {
    return await workOnCharge(deps, charge);
  } catch (error) {
    console.error(`Monthly charge ${charge.id} is unclear:`, error);
    await deps.context.supabase
      .from("fiat_subscription_charges")
      .update({
        last_error: String(
          (error as { message?: string } | null)?.message ?? error,
        ).slice(0, 200),
      })
      .eq("id", charge.id)
      .in("state", ["claimed", "pending"]);
    return "unclear";
  }
}

/**
 * Charge every monthly gift that is due
 * @param deps - Dependencies
 * @returns Number of charges by what became of them
 */
export async function billDueGifts(deps: MonthlyDeps): Promise<RunSummary> {
  const { supabase } = deps.context;
  const startedAt = Date.now();
  const summary: RunSummary = {};
  let total = 0;

  while (Date.now() - startedAt < MAX_RUN_MS) {
    const { data, error } = await supabase.rpc("claim_monthly_charges", {
      p_limit: BATCH_SIZE,
    });
    if (error) throw error;
    const charges = data as MonthlyCharge[];
    if (charges.length === 0) break;
    const outcomes = await Promise.all(
      charges.map((charge) => workSafely(deps, charge)),
    );
    for (const outcome of outcomes) {
      summary[outcome] = (summary[outcome] ?? 0) + 1;
    }
    total += outcomes.length;
  }

  // Admins can read this table. Hours without work leave no row.
  if (total > 0) {
    const { error } = await supabase.from("cron_job_runs").insert({
      job_name: JOB_NAME,
      status: summary.unclear === total ? "failed" : "succeeded",
      started_at: new Date(startedAt).toISOString(),
      completed_at: new Date().toISOString(),
      items_processed: total,
      details: summary,
    });
    if (error) console.error("Run not logged:", error);
  }
  return summary;
}
