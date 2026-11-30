/**
 * Supabase Edge Function for wallet-based authentication
 * @module wallet-auth
 * @description Verifies a signature over a server-issued challenge and returns
 * a Supabase session (GP-47).
 *
 * Flow: the client requests a challenge from wallet-auth-challenge, signs the
 * returned message verbatim, and posts { nonce, signature } here. The nonce is
 * consumed atomically (single use, unexpired, purpose sign_in) and the
 * signature is checked against the stored message and address. The message is
 * never accepted from the client.
 *
 * EVM accounts only. Polkadot and Solana sign-in are disabled until they get an
 * equivalent challenge flow (decision D4, planned for 2027). Smart-contract
 * wallets are refused at challenge time (decision D3).
 *
 * If the wallet is already linked to a user, signs them in; otherwise creates a
 * donor account (GP-48).
 * @version 6 — server-issued challenges
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ethers } from "https://esm.sh/ethers@6.9.0";
import {
  checkChallenge,
  validateVerifyRequest,
  type ChallengeRow,
} from "../_shared/wallet-auth-challenge.ts";

const FUNCTION_VERSION = "v6";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** Build a JSON response with CORS headers */
function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Build an error JSON response with CORS headers, includes version for debugging */
function errorResponse(message: string, status: number): Response {
  return jsonResponse(
    { success: false, error: message, _v: FUNCTION_VERSION },
    status,
  );
}

/**
 * Create a new user account and wallet identity record.
 *
 * Wallet sign-up always creates a donor account (GP-48). The role is never
 * taken from the request: the handle_new_user_profile() trigger creates the
 * profiles row as 'donor' because no type is set in user_metadata, and a
 * charity account is created only through the charity onboarding flow.
 */
async function createWalletUser(
  supabase: ReturnType<typeof createClient>,
  walletAddress: string,
): Promise<{ userId: string } | { error: string }> {
  const placeholderEmail = `${walletAddress}@wallet.giveprotocol.io`;

  const { data: newUser, error: createError } =
    await supabase.auth.admin.createUser({
      email: placeholderEmail,
      email_confirm: true,
      user_metadata: { auth_method: "wallet" },
    });

  if (createError || !newUser.user) {
    console.error("Failed to create wallet user:", createError);
    return { error: "Failed to create user account" };
  }

  const userId = newUser.user.id;

  const { error: identityError } = await supabase
    .from("user_identities")
    .upsert(
      {
        user_id: userId,
        wallet_address: walletAddress,
        primary_auth_method: "wallet",
        wallet_linked_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
  if (identityError) console.error("Failed to create identity:", identityError);

  return { userId };
}

/** Generate a session for the given user via magic link verification */
async function generateSession(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<{ session: Record<string, unknown> } | { error: string }> {
  const { data: linkData, error: linkError } =
    await supabase.auth.admin.generateLink({
      type: "magiclink",
      email:
        (await supabase.auth.admin.getUserById(userId)).data.user?.email ?? "",
    });

  if (linkError || !linkData) {
    console.error("Failed to generate session link:", linkError);
    return { error: "Failed to create session" };
  }

  const tokenHash = linkData.properties?.hashed_token;
  const tokenType = linkData.properties?.verification_type ?? "magiclink";
  if (!tokenHash) return { error: "Failed to generate auth token" };

  const { data: sessionData, error: verifyError } =
    await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: tokenType as "magiclink",
    });

  if (verifyError || !sessionData.session) {
    console.error("Failed to verify OTP:", verifyError);
    return { error: "Failed to establish session" };
  }

  return {
    session: {
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      expires_in: sessionData.session.expires_in,
      token_type: sessionData.session.token_type,
      user: {
        id: sessionData.session.user.id,
        email: sessionData.session.user.email,
        user_metadata: sessionData.session.user.user_metadata,
      },
    },
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return errorResponse("Method not allowed", 405);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return errorResponse("Invalid JSON body", 400);
    }

    const parsed = validateVerifyRequest(body);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const { nonce, signature } = parsed.value;

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) {
      return errorResponse("Server configuration error", 503);
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Atomic single-use consume: only one request can flip consumed_at.
    const { data: row, error: consumeError } = await supabase
      .from("wallet_auth_challenges")
      .update({ consumed_at: new Date().toISOString() })
      .eq("nonce", nonce)
      .eq("purpose", "sign_in")
      .is("consumed_at", null)
      .gt("expires_at", new Date().toISOString())
      .select()
      .maybeSingle();

    if (consumeError || !row) {
      return errorResponse(
        "Sign-in request expired or already used. Please try again.",
        401,
      );
    }

    const challenge = row as ChallengeRow;
    const checkError = checkChallenge(
      challenge,
      signature,
      { purpose: "sign_in" },
      ethers.verifyMessage,
    );
    if (checkError) return errorResponse(checkError, 401);

    const normalizedAddress = challenge.address; // stored lowercased

    // Look up existing wallet identity
    const { data: existingIdentity } = await supabase
      .from("user_identities")
      .select("user_id")
      .eq("wallet_address", normalizedAddress)
      .maybeSingle();

    let userId: string;
    const isNewUser = !existingIdentity;

    if (existingIdentity) {
      userId = existingIdentity.user_id;
    } else {
      const result = await createWalletUser(supabase, normalizedAddress);
      if ("error" in result) return errorResponse(result.error, 500);
      userId = result.userId;
    }

    // Generate session
    const sessionResult = await generateSession(supabase, userId);
    if ("error" in sessionResult)
      return errorResponse(sessionResult.error, 500);

    return jsonResponse(
      { success: true, session: sessionResult.session, isNewUser },
      200,
    );
  } catch (error) {
    console.error("Wallet auth error:", error);
    return errorResponse("Authentication failed", 500);
  }
});
