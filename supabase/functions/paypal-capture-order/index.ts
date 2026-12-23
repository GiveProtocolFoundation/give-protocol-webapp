/**
 * Supabase Edge Function: paypal-capture-order
 * @module paypal-capture-order
 * @description Takes the payment for an approved PayPal order and records the
 * gift. Safe to call again after a timeout or a closed tab: a payment is taken
 * once, recorded once and receipted once.
 *
 * Request: orderId and checkoutToken, both from paypal-create-order.
 * Response: status "recorded", "pending" or "failed", and the amounts in minor
 * units. "failed" means the donor was not charged and may try again.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getPayPal,
  runInBackground,
} from "../_shared/function-context.ts";
import { serveJson } from "../_shared/json-endpoint.ts";
import { handleCapture } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, (body) =>
    handleCapture(
      {
        context: getContext(),
        paypal: getPayPal(),
        background: runInBackground,
      },
      req,
      body,
    ),
  ),
);
