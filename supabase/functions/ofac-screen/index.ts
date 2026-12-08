/**
 * Supabase Edge Function: ofac-screen
 *
 * Screens a charity organization's legal name, named officers, and payout
 * wallet addresses against the cached OFAC SDN (Specially Designated
 * Nationals) list and records an immutable audit row in
 * `charity_sanctions_screens`.
 *
 * This is the single screening service backing both onboarding verification
 * (MVP-CHR-01 criterion 5) and wallet attribution (MVP-CHR-07 criterion 4).
 * Server-side flows (wallet-designation-submit, onboarding) call the shared
 * helper `_shared/ofac-screening.ts` directly; this HTTP function is the
 * client/invocation path for owner-initiated and admin re-screens.
 *
 * Authorization: caller must be authenticated and either be the charity
 * profile's claiming user (claimed_by) or an admin (is_admin_user()).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { screenSubjectAgainstDb } from "../_shared/ofac-screening.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ScreenFlow =
  | "charity_onboarding"
  | "wallet_attribution"
  | "admin_review";

interface RequestBody {
  charity_profile_id: string;
  org_name: string;
  flow?: ScreenFlow;
  officers?: string[];
  wallet_addresses?: string[];
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validateBody(body: unknown): body is RequestBody {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  if (typeof b.charity_profile_id !== "string") return false;
  if (typeof b.org_name !== "string") return false;
  if (b.flow !== undefined && typeof b.flow !== "string") return false;
  if (b.officers !== undefined && !Array.isArray(b.officers)) return false;
  if (b.wallet_addresses !== undefined && !Array.isArray(b.wallet_addresses)) {
    return false;
  }
  return true;
}

function isScreenFlow(value: unknown): value is ScreenFlow {
  return (
    value === "charity_onboarding" ||
    value === "wallet_attribution" ||
    value === "admin_review"
  );
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse(
      { success: false, error: "Server configuration error" },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }
  if (!validateBody(body)) {
    return jsonResponse(
      {
        success: false,
        error:
          "Required: charity_profile_id, org_name. Optional: flow, officers, wallet_addresses",
      },
      400,
    );
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();
  if (userError || !user) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: profile, error: profileError } = await serviceClient
    .from("charity_profiles")
    .select("id, name, claimed_by")
    .eq("id", body.charity_profile_id)
    .maybeSingle();
  if (profileError || !profile) {
    return jsonResponse(
      { success: false, error: "Charity profile not found" },
      404,
    );
  }

  const ownsProfile =
    (profile as { claimed_by: string | null }).claimed_by === user.id;

  const { data: isAdmin } = await userClient.rpc("is_admin_user");

  if (!ownsProfile && !isAdmin) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }

  const flow = body.flow
    ? isScreenFlow(body.flow)
      ? body.flow
      : "charity_onboarding"
    : "charity_onboarding";

  const subject = {
    orgName: body.org_name,
    officers: body.officers ?? [],
    wallets: body.wallet_addresses ?? [],
  };

  const outcome = await screenSubjectAgainstDb(serviceClient, subject);

  const record = {
    charity_profile_id: body.charity_profile_id,
    flow,
    org_name: body.org_name,
    officer_names: subject.officers,
    wallet_addresses: subject.wallets,
    status: outcome.status,
    result: outcome.result ?? {},
    snapshot_at: outcome.snapshotAt,
  };

  const { error: insertError } = await serviceClient
    .from("charity_sanctions_screens")
    .insert(record);

  if (insertError) {
    console.error("Failed to record OFAC screen:", insertError);
    return jsonResponse(
      { success: false, error: "Failed to record screening result" },
      500,
    );
  }

  return jsonResponse(
    {
      success: true,
      status: outcome.status,
      flagged: outcome.flagged,
      result: outcome.result,
      snapshotAt: outcome.snapshotAt,
    },
    200,
  );
});