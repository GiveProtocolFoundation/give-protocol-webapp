/**
 * Supabase Edge Function: paypal-create-order
 * @module paypal-create-order
 * @description Starts a one-time gift. The gift, donor and consent are stored
 * in checkout_sessions before PayPal hears about them, and the total is
 * computed here, so nothing about a payment is taken from the browser later.
 *
 * Request:
 *   method: "card" | "paypal" | "venmo" | "google_pay" | "apple_pay"
 *   giftMinor, currency: the gift in minor units, before fee cover
 *   coverFees: whether to add processing costs
 *   givingType, charityId, causeId, fundId: who receives it
 *   donor: { name, email }; optional for a signed-in donor
 *   art9Consent: { version, locale }; required
 *   walletAddress: optional connected wallet
 *   handoffCheckoutToken: from checkout-handoff, for a gift started in an app;
 *     replaces the recipient fields
 *
 * Set PAYPAL_CHECKOUT_ENABLED to "false" to stop new gifts. Captures and
 * refunds keep working.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getContext, getPayPal } from "../_shared/function-context.ts";
import { HttpError, serveJson } from "../_shared/json-endpoint.ts";
import { handleCreateOrder } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, async (body) => {
    if (Deno.env.get("PAYPAL_CHECKOUT_ENABLED") === "false") {
      throw new HttpError(503, "Card giving is temporarily unavailable");
    }
    return await handleCreateOrder(getContext(), getPayPal(), req, body);
  }),
);
