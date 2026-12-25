/**
 * Supabase Edge Function: paypal-webhook
 * @module paypal-webhook
 * @description Applies PayPal webhook events (MVP-OPS-06): records payments the
 * browser did not finish, and refunds and disputes made at PayPal.
 *
 * Needs PAYPAL_WEBHOOK_ID, the id PayPal shows for this webhook, and refuses
 * every delivery without it. The PayPal app needs access to Disputes.
 *
 * PayPal repeats a delivery for 3 days until it gets a 2xx answer, so a
 * temporary failure answers 5xx.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import { sendMonthlyEmail } from "../_shared/monthly-email.ts";
import { handleWebhook } from "./handler.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const result = await handleWebhook(
      {
        context: getContext(),
        paypal: getPayPal(),
        webhookId: Deno.env.get("PAYPAL_WEBHOOK_ID"),
        linkSecret: Deno.env.get("SUBSCRIPTION_LINK_SECRET"),
        sendEmail: sendMonthlyEmail,
        background: runInBackground,
      },
      req,
    );
    return Response.json({ result });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error("PayPal webhook not applied:", error);
    return Response.json({ error: "Not applied" }, { status });
  }
});
