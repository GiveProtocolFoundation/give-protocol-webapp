/**
 * Supabase Edge Function: passkey-signup-init (retired)
 * @module passkey-signup-init
 * @description This function created an account for any email address, marked
 * it verified without checking it, and returned a session. Passkey sign-up now
 * verifies the address by emailed link first, so this only answers 410. It
 * stays in the repository so that deploying it replaces the live version.
 * @version 2
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  return new Response(
    JSON.stringify({
      success: false,
      error: "Please refresh the page and sign up again.",
    }),
    { status: 410, headers },
  );
});
