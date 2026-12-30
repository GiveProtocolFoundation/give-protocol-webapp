/**
 * Supabase Edge Function: process-refund
 * @module process-refund
 * @description Admin-only fiat refund (MVP-OPS-06). See ./handler.ts.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { identifyAdmin } from "../_shared/admin-auth.ts";
import {
  getContext,
  getHelcim,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { serveJson } from "../_shared/json-endpoint.ts";
import { extractClientIp } from "../_shared/rate-limit.ts";
import { handleRefund } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, async (body) => {
    const context = getContext();
    const { userId } = await identifyAdmin(req);
    return handleRefund(
      {
        context,
        getHelcim,
        getPayPal,
        ipAddress: extractClientIp(req),
        background: runInBackground,
      },
      userId,
      body,
    );
  }),
);
