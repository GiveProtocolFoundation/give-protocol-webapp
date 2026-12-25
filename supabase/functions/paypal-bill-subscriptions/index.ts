/**
 * Supabase Edge Function: paypal-bill-subscriptions
 * @module paypal-bill-subscriptions
 * @description Charges the monthly gifts that are due, and deletes the saved
 * payment methods of cancelled ones. Runs hourly through pg_cron.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run.
 *
 * Charges nobody unless PAYPAL_MONTHLY_ENABLED is "true". Payment methods are
 * deleted either way, because a donor's cancellation must always finish.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { sendMonthlyEmail } from "../_shared/monthly-email.ts";
import { isSameSecret } from "../_shared/secure-token.ts";
import { deleteQueuedTokens } from "../_shared/vault-cleanup.ts";
import { billDueGifts } from "./handler.ts";

/**
 * Whether the request comes from the scheduler or an operator
 * @param req - Incoming request
 * @param serviceKey - Service-role key
 * @returns True when it carries one of the two secrets
 */
function isAllowed(req: Request, serviceKey: string): boolean {
  const cronSecret = Deno.env.get("CRON_SHARED_SECRET");
  const fromCron = req.headers.get("x-cron-secret") ?? "";
  const bearer = req.headers.get("Authorization") ?? "";
  return (
    (Boolean(cronSecret) && isSameSecret(fromCron, cronSecret ?? "")) ||
    isSameSecret(bearer, `Bearer ${serviceKey}`)
  );
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const context = getContext();
    if (!isAllowed(req, context.serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const charges =
      Deno.env.get("PAYPAL_MONTHLY_ENABLED") === "true"
        ? await billDueGifts({
            context,
            paypal: getPayPal(),
            linkSecret: Deno.env.get("SUBSCRIPTION_LINK_SECRET"),
            sendEmail: sendMonthlyEmail,
            background: runInBackground,
          })
        : null;
    const paymentMethods = await deleteQueuedTokens(context, getPayPal);
    return Response.json({ charges, paymentMethods });
  } catch (error) {
    console.error("Monthly billing run failed:", error);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
