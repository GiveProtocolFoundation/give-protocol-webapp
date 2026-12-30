/**
 * Supabase Edge Function: card-webhook
 * @module card-webhook
 * @description Applies Helcim webhook events (MVP-OPS-06): records payments the
 * browser did not confirm, and refunds made in the Helcim account. The name has
 * no "helcim" in it because Helcim refuses webhook addresses that do.
 *
 * Needs HELCIM_WEBHOOK_VERIFIER_TOKEN, which Helcim shows next to the webhook
 * address, and refuses every delivery without it. Helcim repeats a delivery for
 * about a day until it gets a 2xx answer. It sends no events for chargebacks:
 * an admin records those by hand.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getHelcim,
  runInBackground,
} from "../_shared/function-context.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import { handleWebhook } from "./handler.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const result = await handleWebhook(
      {
        context: getContext(),
        getHelcim,
        verifierToken: Deno.env.get("HELCIM_WEBHOOK_VERIFIER_TOKEN"),
        background: runInBackground,
      },
      req,
    );
    return Response.json({ result });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error("Card webhook not applied:", error);
    return Response.json({ error: "Not applied" }, { status });
  }
});
