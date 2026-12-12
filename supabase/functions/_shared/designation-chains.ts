/**
 * Chain helpers for charity wallet designation and verification.
 *
 * A Safe (or any smart-contract wallet) lives on one chain, and the same
 * address on another chain may be empty or belong to someone else. These
 * helpers let the designation edge functions verify a contract wallet on the
 * chain it actually lives on instead of assuming Base.
 *
 * No Deno-specific imports, so Jest can test this file directly.
 */

/** Base mainnet: the default when a client does not send a chain. */
export const DEFAULT_DESIGNATION_CHAIN_ID = 8453;

/** Launch chains (MVP spec) plus Optimism, which is being deployed. */
export const DESIGNATION_CHAIN_IDS: readonly number[] = [
  8453, 1, 42161, 137, 43114, 10,
];

/** Public RPC fallbacks. A function secret per chain overrides each one. */
export const DESIGNATION_DEFAULT_RPC_URLS: Readonly<Record<number, string>> = {
  8453: "https://mainnet.base.org",
  1: "https://eth.drpc.org",
  42161: "https://arb1.arbitrum.io/rpc",
  137: "https://polygon-bor-rpc.publicnode.com",
  43114: "https://api.avax.network/ext/bc/C/rpc",
  10: "https://mainnet.optimism.io",
  84532: "https://sepolia.base.org",
};

/** Safe Transaction Service network short names (EIP-3770). */
const SAFE_TX_SERVICE_SHORT_NAMES: Readonly<Record<number, string>> = {
  1: "eth",
  10: "oeth",
  137: "pol",
  8453: "base",
  42161: "arb1",
  43114: "avax",
  84532: "basesep",
};

export const SAFE_TX_SERVICE_BASE_URL = "https://api.safe.global/tx-service";

/** Human-readable chain names for error messages. */
export const DESIGNATION_CHAIN_NAMES: Readonly<Record<number, string>> = {
  8453: "Base",
  1: "Ethereum",
  42161: "Arbitrum",
  137: "Polygon",
  43114: "Avalanche",
  10: "Optimism",
  84532: "Base Sepolia",
};

/**
 * Chains a designation may use: the launch chains plus any extra ids in
 * DESIGNATION_EXTRA_CHAIN_IDS (comma-separated, e.g. "84532" on staging).
 * @param extraRaw - Value of DESIGNATION_EXTRA_CHAIN_IDS, if set
 * @returns Allowed chain ids
 */
export function allowedDesignationChainIds(
  extraRaw: string | undefined | null,
): number[] {
  const extra = (extraRaw ?? "")
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set([...DESIGNATION_CHAIN_IDS, ...extra]));
}

/**
 * Reads the chain a client asked for. Missing means Base, so older clients
 * keep working; anything else must be in the allowed list.
 * @param raw - chainId from the request body
 * @param allowed - Output of allowedDesignationChainIds
 * @returns The chain id, or an error message
 */
export function resolveDesignationChainId(
  raw: unknown,
  allowed: readonly number[],
): { ok: true; chainId: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, chainId: DEFAULT_DESIGNATION_CHAIN_ID };
  }
  const chainId = typeof raw === "string" ? Number(raw) : raw;
  if (typeof chainId !== "number" || !Number.isInteger(chainId)) {
    return { ok: false, error: "chainId must be a number" };
  }
  if (!allowed.includes(chainId)) {
    const names = allowed
      .map((id) => DESIGNATION_CHAIN_NAMES[id] ?? String(id))
      .join(", ");
    return {
      ok: false,
      error: `This network is not supported for charity wallets. Switch your wallet to one of: ${names}.`,
    };
  }
  return { ok: true, chainId };
}

/**
 * RPC URL for a chain. Secrets win over the public fallback:
 * DESIGNATION_RPC_URL_<chainId>, then BASE_RPC_URL for Base (existing paid
 * RPC secret, GIV-785), then WALLET_AUTH_RPC_URL_<chainId>.
 * @param chainId - EVM chain id
 * @param getEnv - Reads an environment variable (Deno.env.get in functions)
 * @returns The RPC URL, or undefined for an unknown chain
 */
export function designationRpcUrl(
  chainId: number,
  getEnv: (name: string) => string | undefined,
): string | undefined {
  return (
    getEnv(`DESIGNATION_RPC_URL_${chainId}`) ??
    (chainId === 8453 ? getEnv("BASE_RPC_URL") : undefined) ??
    getEnv(`WALLET_AUTH_RPC_URL_${chainId}`) ??
    DESIGNATION_DEFAULT_RPC_URLS[chainId]
  );
}

/**
 * Safe Transaction Service URL listing a Safe's off-chain messages.
 * @param chainId - EVM chain id
 * @param safeAddress - Checksummed Safe address
 * @returns The URL, or null when Safe runs no service for that chain
 */
export function safeMessagesUrl(
  chainId: number,
  safeAddress: string,
): string | null {
  const shortName = SAFE_TX_SERVICE_SHORT_NAMES[chainId];
  if (!shortName) return null;
  return `${SAFE_TX_SERVICE_BASE_URL}/${shortName}/api/v1/safes/${safeAddress}/messages/?ordering=-created&limit=20`;
}

/** The fields of a Safe Transaction Service message this code reads. */
export interface SafeServiceMessage {
  message: unknown;
  preparedSignature?: string | null;
}

/**
 * Hex form of a UTF-8 string, as wallets send it in personal_sign.
 * @param text - Plain text
 * @returns 0x-prefixed lowercase hex
 */
export function utf8ToHex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Finds the combined owner signature for our designation message among a
 * Safe's off-chain messages. The service stores the text either as sent or
 * hex-encoded, so both forms match. The signature is only a candidate: the
 * caller must still check it on-chain with isValidSignature.
 * @param messages - results[] from the Safe Transaction Service
 * @param designationMessage - The exact message the charity was asked to sign
 * @returns The prepared signature, or null when none is complete yet
 */
export function findPreparedSafeSignature(
  messages: readonly SafeServiceMessage[],
  designationMessage: string,
): string | null {
  const hex = utf8ToHex(designationMessage);
  for (const m of messages) {
    if (typeof m.message !== "string") continue;
    const text = m.message;
    const matches =
      text === designationMessage || text.toLowerCase() === hex;
    if (matches && m.preparedSignature && m.preparedSignature !== "0x") {
      return m.preparedSignature;
    }
  }
  return null;
}

/**
 * True when bytecode at an address means a contract account. EIP-7702
 * delegated accounts (code 0xef0100 + address) still sign with their own key,
 * so they count as externally owned.
 * @param code - Result of eth_getCode
 * @returns Whether the account is a contract wallet
 */
export function isContractWalletCode(code: string | null | undefined): boolean {
  if (!code || code === "0x" || code === "0x0") return false;
  return !code.toLowerCase().startsWith("0xef0100");
}
