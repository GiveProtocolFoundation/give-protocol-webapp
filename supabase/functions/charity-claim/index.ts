/**
 * Supabase Edge Function: charity-claim
 *
 * Server-side wrapper around the `claim_charity_profile` RPC that immediately
 * runs automatic OFAC sanctions screening (`flow: "charity_onboarding"`)
 * against the claimed organization's legal name and named officers
 * (authorized signer + second contact), recording an immutable audit row in
 * `charity_sanctions_screens` (MVP-CHR-01 / GIV-1048).
 *
 * The profile transitions to `claimed-pending` (not verified); if screening
 * returns `flagged` or `unavailable`, the audit row automatically surfaces a
 * `sanctions_flagged` / `sanctions_unavailable` alert in the admin review
 * queue for operator review.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  collectOfficerNames,
  screenAndRecordSanctions,
} from "../_shared/ofac-screening.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestBody {
  ein: string;
  signerName: string;
  signerEmail: string;
  signerPhone?: string | null;
  publicContactEmail?: string | null;
  secondContactName: string;
  secondContactEmail: string;
}

interface ClaimedProfileRow {
  id: string;
  name: string;
  [key: string]: unknown;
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

function isOptionalNullableString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

function validateBody(body: unknown): body is RequestBody {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  if (typeof b.ein !== "string" || b.ein.trim().length === 0) return false;
  if (typeof b.signerName !== "string" || b.signerName.trim().length === 0) {
    return false;
  }
  if (typeof b.signerEmail !== "string" || b.signerEmail.trim().length === 0) {
    return false;
  }
  if (
    typeof b.secondContactName !== "string" ||
    b.secondContactName.trim().length === 0
  ) {
    return false;
  }
  if (
    typeof b.secondContactEmail !== "string" ||
    b.secondContactEmail.trim().length === 0
  ) {
    return false;
  }
  if (!isOptionalNullableString(b.signerPhone)) return false;
  if (!isOptionalNullableString(b.publicContactEmail)) return false;
  return true;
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
          "Required: ein, signerName, signerEmail, secondContactName, secondContactEmail",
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

  const { data: claimData, error: claimError } = await userClient.rpc(
    "claim_charity_profile",
    {
      p_ein: body.ein.trim(),
      p_signer_name: body.signerName,
      p_signer_email: body.signerEmail,
      p_signer_phone: body.signerPhone ?? null,
      p_public_contact_email: body.publicContactEmail ?? null,
      p_second_contact_name: body.secondContactName,
      p_second_contact_email: body.secondContactEmail,
    },
  );

  if (claimError) {
    return jsonResponse({ success: false, error: claimError.message }, 400);
  }

  const rows = (claimData ?? []) as ClaimedProfileRow[];
  const profile = rows[0];
  if (!profile) {
    return jsonResponse(
      { success: false, error: "Charity profile not found" },
      404,
    );
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const sanctionsCheck = await screenAndRecordSanctions(serviceClient, {
    charityProfileId: profile.id,
    flow: "charity_onboarding",
    orgName: profile.name,
    officers: collectOfficerNames(body.signerName, body.secondContactName),
  });

  return jsonResponse(
    {
      success: true,
      profile,
      screening: {
        status: sanctionsCheck.outcome.status,
        flagged: sanctionsCheck.outcome.flagged,
        snapshotAt: sanctionsCheck.outcome.snapshotAt,
        recorded: sanctionsCheck.recorded,
      },
    },
    200,
  );
});
