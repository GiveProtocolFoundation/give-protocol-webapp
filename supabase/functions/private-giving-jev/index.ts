/**
 * Supabase Edge Function: private-giving-jev
 * @module private-giving-jev
 * @description Zero-log, zero-storage signed-in relay to TypeSafe System One
 * (`jev-1.16.0`) for browser-redacted receipt text on the Private Giving
 * Records page.
 *
 * Off by default (`PRIVATE_GIVING_JEV_ENABLED` must be `"true"` and
 * `TYPESAFE_API_KEY` configured). Do NOT enable in production until verified:
 * [VERIFY: TypeSafe data processing addendum signed; retention of API inputs confirmed in writing; regional processing live]
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  createEphemeralRateLimiter,
  DEFAULT_TYPESAFE_URL,
  handlePrivateGivingJev,
} from "./handler.ts";

const rateLimiter = createEphemeralRateLimiter();

/**
 * Verify a Supabase user JWT without persisting session state or logging
 * @param bearerToken - Caller's Bearer JWT
 * @returns Authenticated user ID, or null
 */
async function verifySignedInUser(bearerToken: string): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseKey =
    Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseKey) return null;

  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(bearerToken);
  if (error || !data?.user?.id) return null;
  return data.user.id;
}

serve((req: Request) =>
  handlePrivateGivingJev(req, {
    enabled: Deno.env.get("PRIVATE_GIVING_JEV_ENABLED") === "true",
    typesafeApiKey: Deno.env.get("TYPESAFE_API_KEY") ?? null,
    typesafeUrl: Deno.env.get("TYPESAFE_API_URL") ?? DEFAULT_TYPESAFE_URL,
    verifyUser: verifySignedInUser,
    rateLimiter,
  }),
);
