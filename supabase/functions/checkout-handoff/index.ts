/**
 * Supabase Edge Function: checkout-handoff
 * @module checkout-handoff
 * @description Carries a gift, and a signed-in donor, from the phone apps to
 * the web checkout in the system browser, which does not share the app's
 * sign-in.
 *
 *   create: the app sends its sign-in token (or none, for a guest), the
 *     platform and the recipient. Android may prefill the gift; iOS may not.
 *     Returns a token that works once, for 10 minutes. The app opens
 *     /checkout#h=<token>.
 *   redeem: the page exchanges it for a checkout token to pass to
 *     helcim-create-checkout. That token is not a sign-in and cannot read the
 *     account.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getContext } from "../_shared/function-context.ts";
import { serveJson } from "../_shared/json-endpoint.ts";
import { handleHandoff } from "./handler.ts";

serve((req: Request) =>
  serveJson(req, (body) => handleHandoff(getContext(), req, body)),
);
