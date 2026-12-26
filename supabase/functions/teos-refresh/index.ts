/**
 * Supabase Edge Function: teos-refresh
 * @module teos-refresh
 * @description Loads the IRS Tax Exempt Organization Search (TEOS) lists:
 * Publication 78 (who can receive deductible gifts) and the automatic
 * revocation list.
 *
 * One call does one part of the download. The database job
 * teos-refresh-worker calls it every minute while a refresh is running and
 * publishes the lists when both files are in; see the migration
 * 20261226210000_teos_resumable_refresh.sql. With no refresh running, a call
 * does nothing. To start one by hand: SELECT public.teos_refresh_start();
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key
 * as a bearer token. MVP-CHR-01.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import { getContext, runInBackground } from "../_shared/function-context.ts";
import { runStep } from "./handler.ts";

const CHUNK_BYTES = 1_000_000;
/** Keeps a call well under the 2 seconds of CPU an edge function may use */
const MAX_BYTES = 25_000_000;

serve((req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const { supabase, serviceKey } = getContext();
    if (!isScheduledCall(req, serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    // The database stops waiting for an answer after 5 seconds.
    runInBackground(
      runStep({
        supabase,
        fetchFile: fetch,
        chunkBytes: CHUNK_BYTES,
        maxBytes: MAX_BYTES,
      }).catch((error: unknown) => {
        console.error("TEOS refresh step could not run:", error);
      }),
    );
    return Response.json({ started: true }, { status: 202 });
  } catch (error) {
    console.error("TEOS refresh could not start:", error);
    return Response.json({ error: "Refresh failed" }, { status: 500 });
  }
});
