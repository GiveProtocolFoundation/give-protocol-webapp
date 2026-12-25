/**
 * Supabase Edge Function: gdpr-erasure-cron
 * @module gdpr-erasure-cron
 * @description Every night at 02:00 UTC, deletes the accounts whose owners asked
 * for it at least 30 days ago (GDPR Art. 17), and expired privacy records
 * (Art. 5(1)(e)). Started by pg_cron.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run.
 *
 * Accounts that act for a charity, and admins, are refused by erase_account.
 * Their requests stay pending and the run is recorded as failed, which the admin
 * portal shows, until someone completes them by hand.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import { getContext } from "../_shared/function-context.ts";
import { runErasure } from "./handler.ts";

const JOB_NAME = "gdpr-erasure-nightly";

/**
 * Record that a run started
 * @param supabase - Service-role client
 * @returns Id of the record, or null when it could not be written
 */
async function recordStart(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase
    .from("cron_job_runs")
    .insert({ job_name: JOB_NAME, status: "running" })
    .select("id")
    .single();
  if (error) console.error(`Could not record the run: ${error.message}`);
  return data?.id ?? null;
}

/**
 * Record how a run ended
 * @param supabase - Service-role client
 * @param runId - Id from recordStart
 * @param result - Columns to set
 */
async function recordEnd(
  supabase: SupabaseClient,
  runId: string | null,
  result: Record<string, unknown>,
): Promise<void> {
  if (!runId) return;
  const { error } = await supabase
    .from("cron_job_runs")
    .update({ ...result, completed_at: new Date().toISOString() })
    .eq("id", runId);
  if (error) console.error(`Could not record the result: ${error.message}`);
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const { supabase, serviceKey } = getContext();
    if (!isScheduledCall(req, serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const runId = await recordStart(supabase);
    try {
      const run = await runErasure(supabase);
      await recordEnd(supabase, runId, {
        status: run.failed > 0 ? "failed" : "succeeded",
        items_processed: run.succeeded,
        details: run,
        error_message:
          run.failed > 0 ? `${run.failed} request(s) need attention` : null,
      });
      return Response.json(run);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await recordEnd(supabase, runId, {
        status: "failed",
        error_message: message,
      });
      throw error;
    }
  } catch (error) {
    console.error("Erasure run failed:", error);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
