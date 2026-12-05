/**
 * Environment configuration and chain validation for the attest-fiat-donation
 * Edge Function. Kept free of Deno-specific imports so it can be unit-tested
 * directly under Jest as well as imported by the Deno Edge Function.
 */

/**
 * Canonical EVM chain identifiers supported by Give Protocol for on-chain
 * fiat donation attestations. Mirrors src/config/chains/evm.ts (EVM mainnets
 * and testnets). Moonbeam (1284) and Moonbase Alpha (1287) are intentionally
 * excluded.
 */
export const SUPPORTED_ATTESTATION_CHAINS: ReadonlySet<string> = new Set([
  // Mainnets
  "ethereum",
  "base",
  "optimism",
  "arbitrum",
  "polygon",
  "avalanche",
  // Testnets
  "base-sepolia",
  "optimism-sepolia",
  "avalanche-fuji",
]);

export interface AttestationEnvConfig {
  supabaseUrl: string;
  supabaseKey: string;
  rpcUrl: string;
  contractAddress: string;
  privateKey: string;
  chain: string;
}

export interface LoadAttestationEnvOptions {
  headers?: Record<string, string>;
  logger?: Pick<Console, "error">;
}

function buildErrorResponse(
  status: number,
  error: string,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers,
  });
}

/**
 * Read and validate required environment variables for fiat donation attestation.
 * Fails closed with HTTP 503 if any required variable is missing or if
 * ATTESTATION_CHAIN is not one of the platform's supported EVM chains.
 */
export function loadAttestationEnvConfig(
  getEnv: (key: string) => string | undefined,
  options: LoadAttestationEnvOptions = {},
): AttestationEnvConfig | Response {
  const headers = options.headers ?? { "Content-Type": "application/json" };
  const logger = options.logger ?? console;

  const supabaseUrl = getEnv("SUPABASE_URL");
  const supabaseKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !supabaseKey) {
    logger.error("Missing Supabase configuration");
    return buildErrorResponse(503, "Service unavailable", headers);
  }

  const rpcUrl = getEnv("ATTESTATION_RPC_URL");
  const contractAddress = getEnv("ATTESTATION_CONTRACT_ADDRESS");
  const privateKey = getEnv("ATTESTER_PRIVATE_KEY");

  if (!rpcUrl || !contractAddress || !privateKey) {
    logger.error(
      "Missing attestation configuration (ATTESTATION_RPC_URL, ATTESTATION_CONTRACT_ADDRESS, or ATTESTER_PRIVATE_KEY)",
    );
    return buildErrorResponse(503, "Attestation service not configured", headers);
  }

  const rawChain = getEnv("ATTESTATION_CHAIN");
  const chain = rawChain?.trim().toLowerCase();

  if (!chain) {
    logger.error(
      "Missing attestation configuration: ATTESTATION_CHAIN is required",
    );
    return buildErrorResponse(503, "Attestation service not configured", headers);
  }

  if (!SUPPORTED_ATTESTATION_CHAINS.has(chain)) {
    logger.error(
      `Invalid attestation configuration: ATTESTATION_CHAIN "${chain}" is not a supported chain`,
    );
    return buildErrorResponse(503, "Attestation service not configured", headers);
  }

  return {
    supabaseUrl,
    supabaseKey,
    rpcUrl,
    contractAddress,
    privateKey,
    chain,
  };
}
