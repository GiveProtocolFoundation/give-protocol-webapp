/**
 * Supabase Edge Function: verify-test-transaction
 *
 * Admin-gated on-chain verifier for charity wallet onboarding test transactions.
 * Given a `wallet_id` in `test_transaction_sent` state:
 *   1. Verifies the caller is an authenticated platform admin.
 *   2. Loads the `charity_wallets` row and its recorded test tx metadata.
 *   3. Fetches the transaction and receipt on the wallet's chain via JSON-RPC.
 *   4. Confirms the tx succeeded (`status === 1`) and transferred at least the
 *      recorded test amount (native gas token or ERC-20 `Transfer` log) to the
 *      charity's `wallet_address`.
 *   5. Advances `onboarding_status` to `test_transaction_confirmed` and stamps
 *      `test_transaction_confirmed_at`.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ethers } from "https://esm.sh/ethers@6.9.0";

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const ERC20_DECIMALS_ABI = ["function decimals() view returns (uint8)"];

/**
 * Supported EVM chain IDs -> public RPC endpoints.
 * Mirrors src/config/chains/evm.ts (Deno edge functions cannot import src/).
 */
const CHAIN_RPC_MAP: Record<number, string> = {
  // Mainnets
  1: "https://eth.drpc.org",
  10: "https://mainnet.optimism.io",
  137: "https://polygon-bor-rpc.publicnode.com",
  8453: "https://mainnet.base.org",
  42161: "https://arb1.arbitrum.io/rpc",
  43114: "https://api.avax.network/ext/bc/C/rpc",
  // Testnets
  84532: "https://sepolia.base.org",
  11155420: "https://sepolia.optimism.io",
  43113: "https://api.avax-test.network/ext/bc/C/rpc",
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface WalletRow {
  id: string;
  charity_profile_id: string;
  wallet_address: string;
  chain_id: number;
  onboarding_status: string;
  test_transaction_hash: string | null;
  test_transaction_amount: string | null;
  test_transaction_token_address: string | null;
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

function errorResponse(
  code: string,
  message: string,
  httpStatus: number,
): Response {
  return jsonResponse({ success: false, error: code, message }, httpStatus);
}

function isNativeTokenAddress(tokenAddress: string | null): boolean {
  if (!tokenAddress) return true;
  const normalized = tokenAddress.trim().toLowerCase();
  return (
    normalized === "" || normalized === "native" || normalized === ZERO_ADDRESS
  );
}

function topicToAddress(topic: string): string {
  const clean = topic.toLowerCase().replace(/^0x/, "");
  return `0x${clean.slice(-40)}`;
}

async function resolveTokenDecimals(
  provider: ethers.JsonRpcProvider,
  tokenAddress: string,
): Promise<number> {
  try {
    const contract = new ethers.Contract(
      tokenAddress,
      ERC20_DECIMALS_ABI,
      provider,
    );
    const decimals = (await contract.decimals()) as bigint | number;
    return Number(decimals);
  } catch {
    return 18;
  }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST is accepted", 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseServiceKey) {
    return errorResponse("SERVER_ERROR", "Server configuration error", 503);
  }

  // ── Admin auth ───────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return errorResponse("UNAUTHORIZED", "Authorization header required", 401);
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const callerToken = authHeader.replace(/^Bearer\s+/i, "");
  const {
    data: { user },
    error: userError,
  } = await serviceClient.auth.getUser(callerToken);

  if (userError || !user) {
    return errorResponse("UNAUTHORIZED", "Invalid authentication", 401);
  }

  const jwtAdmin =
    user.app_metadata?.role === "admin" ||
    user.user_metadata?.role === "admin" ||
    user.user_metadata?.type === "admin";

  let isAdmin = Boolean(jwtAdmin);
  if (!isAdmin) {
    const { data: profileRow } = await serviceClient
      .from("profiles")
      .select("type")
      .eq("user_id", user.id)
      .maybeSingle();
    isAdmin = profileRow?.type === "admin";
  }

  if (!isAdmin) {
    return errorResponse("FORBIDDEN", "Admin access required", 403);
  }

  // ── Parse body ───────────────────────────────────────────────────────
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse("BAD_REQUEST", "Invalid JSON body", 400);
  }

  const walletId =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).wallet_id
      : undefined;

  if (typeof walletId !== "string" || walletId.trim().length === 0) {
    return errorResponse("BAD_REQUEST", "Required: wallet_id (string)", 400);
  }

  // ── Load wallet ──────────────────────────────────────────────────────
  const { data: walletData, error: walletError } = await serviceClient
    .from("charity_wallets")
    .select(
      "id, charity_profile_id, wallet_address, chain_id, onboarding_status, test_transaction_hash, test_transaction_amount, test_transaction_token_address",
    )
    .eq("id", walletId)
    .maybeSingle();

  if (walletError || !walletData) {
    return errorResponse("WALLET_NOT_FOUND", "Charity wallet not found", 404);
  }

  const wallet = walletData as WalletRow;

  if (wallet.onboarding_status !== "test_transaction_sent") {
    return errorResponse(
      "INVALID_STATE",
      `Wallet must be in test_transaction_sent state (current: ${wallet.onboarding_status})`,
      409,
    );
  }

  if (!wallet.test_transaction_hash) {
    return errorResponse(
      "MISSING_TX_HASH",
      "Wallet has no recorded test transaction hash",
      400,
    );
  }

  const rpcUrl = CHAIN_RPC_MAP[wallet.chain_id];
  if (!rpcUrl) {
    return errorResponse(
      "UNSUPPORTED_CHAIN",
      `Chain ID ${wallet.chain_id} is not supported`,
      400,
    );
  }

  // ── On-chain verification ────────────────────────────────────────────
  const provider = new ethers.JsonRpcProvider(rpcUrl);

  let receipt: ethers.TransactionReceipt | null;
  let tx: ethers.TransactionResponse | null;
  try {
    [receipt, tx] = await Promise.all([
      provider.getTransactionReceipt(wallet.test_transaction_hash),
      provider.getTransaction(wallet.test_transaction_hash),
    ]);
  } catch (err) {
    console.error("RPC lookup failed:", err);
    return errorResponse(
      "RPC_ERROR",
      "Failed to fetch transaction from chain RPC",
      502,
    );
  }

  if (!receipt || !tx) {
    return errorResponse(
      "TX_NOT_FOUND",
      "Transaction has not been mined or was not found on chain",
      404,
    );
  }

  if (receipt.status !== 1) {
    return errorResponse(
      "TX_REVERTED",
      "Test transaction reverted on-chain",
      422,
    );
  }

  const expectedRecipient = wallet.wallet_address.toLowerCase();
  const isNative = isNativeTokenAddress(wallet.test_transaction_token_address);

  let expectedMinAmountRaw = 1n;
  if (wallet.test_transaction_amount) {
    try {
      const decimals = isNative
        ? 18
        : await resolveTokenDecimals(
            provider,
            wallet.test_transaction_token_address!,
          );
      expectedMinAmountRaw = ethers.parseUnits(
        wallet.test_transaction_amount,
        decimals,
      );
    } catch {
      return errorResponse(
        "INVALID_AMOUNT",
        "Recorded test transaction amount is not a valid decimal",
        400,
      );
    }
  }

  let matchedAmountRaw: bigint | null = null;

  if (isNative) {
    const actualTo = tx.to?.toLowerCase() ?? "";
    if (actualTo !== expectedRecipient) {
      return errorResponse(
        "RECIPIENT_MISMATCH",
        "Transaction recipient does not match charity wallet address",
        422,
      );
    }
    if (tx.value <= 0n || tx.value < expectedMinAmountRaw) {
      return errorResponse(
        "AMOUNT_MISMATCH",
        "Transaction value is below the recorded test transaction amount",
        422,
      );
    }
    matchedAmountRaw = tx.value;
  } else {
    const expectedToken = wallet.test_transaction_token_address!.toLowerCase();
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== expectedToken) continue;
      if (log.topics.length < 3) continue;
      if (log.topics[0].toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
      if (topicToAddress(log.topics[2]) !== expectedRecipient) continue;

      let value: bigint;
      try {
        value = BigInt(log.data);
      } catch {
        continue;
      }

      if (value > 0n && value >= expectedMinAmountRaw) {
        matchedAmountRaw = value;
        break;
      }
    }

    if (matchedAmountRaw === null) {
      return errorResponse(
        "TRANSFER_NOT_FOUND",
        "No matching ERC-20 Transfer log to charity wallet with sufficient amount",
        422,
      );
    }
  }

  // ── Advance onboarding status ────────────────────────────────────────
  const confirmedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await serviceClient
    .from("charity_wallets")
    .update({
      onboarding_status: "test_transaction_confirmed",
      test_transaction_confirmed_at: confirmedAt,
      updated_at: confirmedAt,
    })
    .eq("id", wallet.id)
    .eq("onboarding_status", "test_transaction_sent")
    .select("*")
    .single();

  if (updateError || !updated) {
    console.error("Failed to confirm test transaction:", updateError);
    return errorResponse(
      "UPDATE_FAILED",
      "Failed to update wallet onboarding status",
      500,
    );
  }

  return jsonResponse(
    {
      success: true,
      wallet: updated,
      verified: {
        txHash: wallet.test_transaction_hash,
        blockNumber: receipt.blockNumber,
        recipient: expectedRecipient,
        amountRaw: matchedAmountRaw.toString(),
      },
    },
    200,
  );
});
