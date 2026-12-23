/**
 * Supabase Edge Function: process-refund
 * @module process-refund
 * @description Admin-only fiat refund (MVP-OPS-06). See ./handler.ts.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getContext,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { HttpError, serveJson } from "../_shared/json-endpoint.ts";
import { handleRefund } from "./handler.ts";
import { refundViaHelcim } from "./helcim-refund.ts";

/**
 * Check that the caller is an active admin
 * @param req - Incoming request
 * @returns Id of the admin's user
 * @throws HttpError 401 or 403
 */
async function identifyAdmin(req: Request): Promise<string> {
  const authorization = req.headers.get("Authorization");
  if (!authorization) throw new HttpError(401, "Unauthorized");
  const client = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );
  const { data } = await client.auth.getUser();
  if (!data.user) throw new HttpError(401, "Unauthorized");
  const { data: isAdmin } = await client.rpc("is_admin_user");
  if (isAdmin !== true) {
    throw new HttpError(403, "Forbidden: admin role required");
  }
  return data.user.id;
}

serve((req: Request) =>
  serveJson(req, async (body) => {
    const context = getContext();
    const adminId = await identifyAdmin(req);
    return handleRefund(
      { context, getPayPal, refundViaHelcim, background: runInBackground },
      adminId,
      body,
    );
  }),
);
