/**
 * Supabase Edge Function: helcim-confirm-payment
 * @module helcim-confirm-payment
 * @description Checks a payment with Helcim and records the gift. Safe to call
 * again: a payment is recorded once and receipted once.
 *
 * Request: checkoutToken from helcim-create-checkout, and transactionId from
 * the payment window. Without transactionId it only says what is known so far.
 * Response: status "recorded", "pending" or "failed", and the amounts in minor
 * units. "failed" means the donor was not charged and may try again.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  getContext,
  getHelcim,
  runInBackground,
} from "../_shared/function-context.ts";
import { serveJson } from "../_shared/json-endpoint.ts";
import { handleConfirm } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, (body) =>
    handleConfirm(
      { context: getContext(), getHelcim, background: runInBackground },
      req,
      body,
    ),
  ),
);
