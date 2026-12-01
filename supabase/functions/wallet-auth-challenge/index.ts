/**
 * Supabase Edge Function: wallet-auth-challenge
 * @module wallet-auth-challenge
 * @description Issues a single-use, server-built message for a wallet to sign
 * (GP-47, GP-80). The message follows EIP-4361 (Sign-In with Ethereum), names
 * the requesting site's domain and the chain, and expires after five minutes.
 *
 * POST { address, chainId, purpose?: "sign_in" | "link" }
 *   - "link" requires the caller's user JWT in Authorization.
 * Returns { success, nonce, message, expiresAt }.
 *
 * Env:
 *   WALLET_AUTH_ORIGINS          comma-separated allowed origins (required)
 *   WALLET_AUTH_EXTRA_CHAIN_IDS  optional extra chain ids (e.g. testnets)
 *   WALLET_AUTH_RPC_URL_<id>     optional RPC per chain for the contract check
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ethers } from "https://esm.sh/ethers@6.9.0";
import {
  CHALLENGE_TTL_MS,
  DEFAULT_RPC_URLS,
  MAX_OPEN_CHALLENGES,
  allowedChainIds,
  buildChallengeMessage,
  generateNonce,
  isContractCode,
  parseOriginAllowlist,
  resolveOrigin,
  validateChallengeRequest,
} from "../_shared/wallet-auth-challenge.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip");
}

/**
 * Whether the address holds contract code on the chain. Contract wallets
 * (Safe and similar) cannot sign in until ERC-1271 support lands (decision D3).
 * Returns false when the RPC cannot be reached: such accounts would fail the
 * ecrecover check later anyway, so this only affects the error message.
 */
async function isContractAccount(address: string, chainId: number): Promise<boolean> {
  const url = Deno.env.get(`WALLET_AUTH_RPC_URL_${chainId}`) ?? DEFAULT_RPC_URLS[chainId];
  if (!url) return false;
  try {
    const provider = new ethers.JsonRpcProvider(url, chainId, { staticNetwork: true });
    return isContractCode(await provider.getCode(address));
  } catch (err) {
    console.warn("Contract check skipped:", err);
    return false;
  }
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
  const allowlist = parseOriginAllowlist(Deno.env.get("WALLET_AUTH_ORIGINS"));
  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey || allowlist.length === 0) {
    return jsonResponse({ success: false, error: "Server configuration error" }, 503);
  }

  const site = resolveOrigin(req.headers.get("origin"), allowlist);
  if (!site) {
    return jsonResponse({ success: false, error: "Origin not allowed" }, 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }

  const parsed = validateChallengeRequest(
    body,
    allowedChainIds(Deno.env.get("WALLET_AUTH_EXTRA_CHAIN_IDS")),
  );
  if (!parsed.ok) {
    return jsonResponse({ success: false, error: parsed.error }, 400);
  }
  const { chainId, purpose } = parsed.value;
  const address = ethers.getAddress(parsed.value.address);
  const addressLower = address.toLowerCase();

  // Linking binds the challenge to the signed-in account.
  let userId: string | undefined;
  if (purpose === "link") {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }
    userId = user.id;
  }

  if (await isContractAccount(address, chainId)) {
    return jsonResponse(
      {
        success: false,
        error:
          "Smart-contract wallets (such as Safe) cannot sign in yet. Please use a standard wallet account.",
      },
      400,
    );
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Rate limit: open challenges per address, and per IP when known.
  const nowIso = new Date().toISOString();
  const ip = readIp(req);
  const { count: openForAddress } = await serviceClient
    .from("wallet_auth_challenges")
    .select("nonce", { count: "exact", head: true })
    .eq("address", addressLower)
    .is("consumed_at", null)
    .gt("expires_at", nowIso);
  let openForIp = 0;
  if (ip) {
    const { count } = await serviceClient
      .from("wallet_auth_challenges")
      .select("nonce", { count: "exact", head: true })
      .eq("ip", ip)
      .is("consumed_at", null)
      .gt("expires_at", nowIso);
    openForIp = count ?? 0;
  }
  if ((openForAddress ?? 0) >= MAX_OPEN_CHALLENGES || openForIp >= MAX_OPEN_CHALLENGES) {
    return jsonResponse(
      { success: false, error: "Too many sign-in attempts. Please wait a few minutes." },
      429,
    );
  }

  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
  const nonce = generateNonce();
  const message = buildChallengeMessage({
    domain: site.domain,
    address,
    uri: site.uri,
    chainId,
    nonce,
    issuedAt: issuedAt.toISOString(),
    expirationTime: expiresAt.toISOString(),
    purpose,
    userId,
  });

  const { error: insertError } = await serviceClient
    .from("wallet_auth_challenges")
    .insert({
      nonce,
      purpose,
      address: addressLower,
      chain_id: chainId,
      domain: site.domain,
      user_id: userId ?? null,
      message,
      issued_at: issuedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
      ip,
    });
  if (insertError) {
    console.error("Failed to store challenge:", insertError);
    return jsonResponse({ success: false, error: "Could not create challenge" }, 500);
  }

  return jsonResponse(
    { success: true, nonce, message, expiresAt: expiresAt.toISOString() },
    200,
  );
});
