/**
 * Supabase Edge Function: processor-transactions
 * @module processor-transactions
 * @description Reads the payments and refunds of our Helcim account once a day,
 * so that the admin reconciliation page can compare them with our records. It
 * keeps no names and no card numbers, and changes nothing at Helcim.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run. Needs HELCIM_API_TOKEN. MVP-OPS-04.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import {
  getContext,
  getHelcim,
  runInBackground,
} from "../_shared/function-context.ts";
import { copyTransactions } from "./handler.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const { supabase, serviceKey } = getContext();
    if (!isScheduledCall(req, serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const work = copyTransactions(supabase, getHelcim(), new Date());
    // The scheduler hangs up after a few seconds; the reading must go on.
    runInBackground(work);
    return Response.json({ saved: await work });
  } catch (error) {
    console.error("Helcim list not read:", (error as Error).message);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
