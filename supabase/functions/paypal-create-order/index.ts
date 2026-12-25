/**
 * Supabase Edge Function: paypal-create-order
 * @module paypal-create-order
 * @description Starts a one-time gift or the first payment of a monthly one. The gift, donor and consent are stored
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
 *   donationType: "subscription" for a monthly gift, by card or PayPal only
 *   monthlyTerms: { version, locale }; required for a monthly gift
 *
 * Set PAYPAL_CHECKOUT_ENABLED to "false" to stop new gifts. Captures and
 * refunds keep working. Monthly gifts are refused unless PAYPAL_MONTHLY_ENABLED
 * is "true" and SUBSCRIPTION_LINK_SECRET is set: every monthly receipt must
 * have a cancel link.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getContext, getPayPal } from "../_shared/function-context.ts";
import { HttpError, serveJson } from "../_shared/json-endpoint.ts";
import { handleCreateOrder } from "./handler.ts";

/**
 * Whether monthly gifts can start
 * @returns False when they are switched off or receipts could not be signed
 */
function isMonthlyReady(): boolean {
  return (
    Deno.env.get("PAYPAL_MONTHLY_ENABLED") === "true" &&
    Boolean(Deno.env.get("SUBSCRIPTION_LINK_SECRET"))
  );
}

serve((req: Request) =>
  serveJson(req, async (body) => {
    if (Deno.env.get("PAYPAL_CHECKOUT_ENABLED") === "false") {
      throw new HttpError(503, "Card giving is temporarily unavailable");
    }
    if (body.donationType === "subscription" && !isMonthlyReady()) {
      throw new HttpError(400, "Monthly gifts are not available yet");
    }
    return await handleCreateOrder(getContext(), getPayPal(), req, body);
  }),
);
