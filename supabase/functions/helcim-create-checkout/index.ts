/**
 * Supabase Edge Function: helcim-create-checkout
 * @module helcim-create-checkout
 * @description Starts a one-time card gift. The gift, donor and consent are
 * stored in checkout_sessions before Helcim hears about them, and the total is
 * computed here, so nothing about a payment is taken from the browser later.
 *
 * Request:
 *   giftMinor, currency: the gift in minor units, before fee cover; USD only
 *   coverFees: whether to add processing costs
 *   givingType, charityId, causeId, fundId: who receives it
 *   donor: { name, email }; optional for a signed-in donor
 *   art9Consent: { version, locale }; required
 *   terms: { version, locale } of the accepted Terms; required
 *   walletAddress: optional connected wallet
 *   handoffCheckoutToken: from checkout-handoff, for a gift started in an app;
 *     replaces the recipient fields
 *
 * Needs HELCIM_API_TOKEN. Set HELCIM_CHECKOUT_ENABLED to "false" to stop new
 * gifts; confirming payments, the webhook and refunds keep working.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getContext, getHelcim } from "../_shared/function-context.ts";
import { HttpError, serveJson } from "../_shared/json-endpoint.ts";
import { handleCreateCheckout } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, async (body) => {
    if (Deno.env.get("HELCIM_CHECKOUT_ENABLED") === "false") {
      throw new HttpError(503, "Card giving is temporarily unavailable");
    }
    return await handleCreateCheckout(getContext(), getHelcim(), req, body);
  }),
);
