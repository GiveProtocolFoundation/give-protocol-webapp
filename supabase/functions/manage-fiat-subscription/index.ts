/**
 * Supabase Edge Function: manage-fiat-subscription
 * @module manage-fiat-subscription
 * @description Lets a donor see, cancel and restart monthly gifts, signed in or
 * with the link from an email.
 *
 * Request:
 *   action: "list" | "cancel" | "resume"
 *   token: from an email link; replaces signing in, for one gift
 *   giftId: which gift to cancel or resume, for a signed-in donor
 *
 * Answer: gifts, the gifts the caller may manage, after the change.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { serveJson } from "../_shared/json-endpoint.ts";
import { sendMonthlyEmail } from "../_shared/monthly-email.ts";
import { deleteQueuedTokens } from "../_shared/vault-cleanup.ts";
import { handleManage } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, (body) => {
    const context = getContext();
    return handleManage(
      {
        context,
        linkSecret: Deno.env.get("SUBSCRIPTION_LINK_SECRET"),
        sendEmail: sendMonthlyEmail,
        // Also runs hourly, so a failure here only delays it.
        deleteTokens: () => deleteQueuedTokens(context, getPayPal),
        background: runInBackground,
      },
      req,
      body,
    );
  }),
);
