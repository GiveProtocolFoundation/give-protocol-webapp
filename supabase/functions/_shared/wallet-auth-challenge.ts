/**
 * Server-issued wallet challenges for sign-in and wallet linking (GP-47, GP-80).
 *
 * The server builds the exact text the wallet signs (EIP-4361 / Sign-In with
 * Ethereum layout), stores it with a single-use nonce, and verifies the
 * signature against the stored text. The client never supplies the message.
 *
 * Pure module: no Deno, network, or ethers imports, so it runs under Jest as
 * well as in Edge Functions. Address checksumming and signature recovery are
 * passed in by the caller.
 */

/** Purposes a challenge can be issued for. A challenge is valid for one only. */
export type ChallengePurpose = "sign_in" | "link";

/** Lifetime of a challenge, from issue to expiry. */
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Maximum unexpired, unconsumed challenges per address or per IP. */
export const MAX_OPEN_CHALLENGES = 10;

/**
 * EVM chains a sign-in may name: the MVP chains (Ethereum, Base, Arbitrum,
 * Polygon, Avalanche). Testnets are added per project with
 * WALLET_AUTH_EXTRA_CHAIN_IDS.
 */
export const MVP_CHAIN_IDS: readonly number[] = [1, 8453, 42161, 137, 43114];

/** Public RPC fallbacks used only to tell contract accounts apart. */
export const DEFAULT_RPC_URLS: Readonly<Record<number, string>> = {
  1: "https://eth.drpc.org",
  8453: "https://mainnet.base.org",
  42161: "https://arb1.arbitrum.io/rpc",
  137: "https://polygon-bor-rpc.publicnode.com",
  43114: "https://api.avax.network/ext/bc/C/rpc",
};

export interface ChallengeMessageInput {
  /** RFC 3986 authority of the requesting site, e.g. "giveprotocol.io" */
  domain: string;
  /** EIP-55 checksummed address */
  address: string;
  /** Origin of the requesting site, e.g. "https://giveprotocol.io" */
  uri: string;
  chainId: number;
  nonce: string;
  /** ISO 8601, UTC */
  issuedAt: string;
  /** ISO 8601, UTC */
  expirationTime: string;
  purpose: ChallengePurpose;
  /** Required when purpose is "link": the account the wallet is linked to */
  userId?: string;
}

/**
 * Builds the statement line for a purpose.
 * @param purpose - Challenge purpose
 * @param userId - Account id, required for "link"
 * @returns Human-readable statement shown in the wallet
 */
export function buildStatement(
  purpose: ChallengePurpose,
  userId?: string,
): string {
  if (purpose === "link") {
    if (!userId) throw new Error("userId is required for a link challenge");
    return `Link this wallet to Give Protocol account ${userId}.`;
  }
  return "Sign in to Give Protocol.";
}

/**
 * Builds the EIP-4361 message. The format is a contract between issue and
 * verification; the stored copy is what gets verified, but keep this stable.
 * @param input - Message fields
 * @returns The exact text the wallet signs
 */
export function buildChallengeMessage(input: ChallengeMessageInput): string {
  return [
    `${input.domain} wants you to sign in with your Ethereum account:`,
    input.address,
    "",
    buildStatement(input.purpose, input.userId),
    "",
    `URI: ${input.uri}`,
    "Version: 1",
    `Chain ID: ${input.chainId}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
    `Expiration Time: ${input.expirationTime}`,
  ].join("\n");
}

/**
 * Generates a 32-byte hex nonce (64 characters, alphanumeric as EIP-4361
 * requires).
 * @returns Hex string
 */
export function generateNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Parses a comma-separated origin allowlist, e.g.
 * "https://giveprotocol.io,https://www.giveprotocol.io".
 * @param raw - Env value
 * @returns Normalised origins (scheme://host[:port], no trailing slash)
 */
export function parseOriginAllowlist(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o.length > 0);
}

/**
 * Resolves the request Origin against the allowlist.
 * @param originHeader - Value of the Origin request header
 * @param allowlist - Output of parseOriginAllowlist
 * @returns domain and uri for the message, or null when not allowed
 */
export function resolveOrigin(
  originHeader: string | null | undefined,
  allowlist: string[],
): { domain: string; uri: string } | null {
  if (!originHeader) return null;
  let url: URL;
  try {
    url = new URL(originHeader);
  } catch {
    return null;
  }
  const origin = url.origin;
  if (!allowlist.includes(origin)) return null;
  return { domain: url.host, uri: origin };
}

/**
 * Parses extra chain ids (e.g. testnets on a staging project).
 * @param raw - Comma-separated chain ids
 * @returns Allowed chain ids including the MVP chains
 */
export function allowedChainIds(raw: string | undefined | null): number[] {
  const extra = (raw ?? "")
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set([...MVP_CHAIN_IDS, ...extra]));
}

/**
 * True when bytecode at an address means a contract account. EIP-7702
 * delegated accounts (code 0xef0100 + address) still sign with their own key,
 * so they count as externally owned.
 * @param code - Result of eth_getCode
 * @returns Whether the account is a contract wallet
 */
export function isContractCode(code: string | null | undefined): boolean {
  if (!code || code === "0x" || code === "0x0") return false;
  return !code.toLowerCase().startsWith("0xef0100");
}

export interface ChallengeRequest {
  address: string;
  chainId: number;
  purpose: ChallengePurpose;
}

/**
 * Validates the body of a challenge request.
 * @param body - Parsed JSON body
 * @param chainIds - Allowed chain ids
 * @returns The request, or an error message
 */
export function validateChallengeRequest(
  body: unknown,
  chainIds: number[],
): { ok: true; value: ChallengeRequest } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Invalid JSON body" };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(b.address)) {
    return {
      ok: false,
      error:
        "An EVM wallet address is required. Polkadot and Solana sign-in are not available yet.",
    };
  }
  const chainId = typeof b.chainId === "string" ? Number(b.chainId) : b.chainId;
  if (typeof chainId !== "number" || !chainIds.includes(chainId)) {
    return { ok: false, error: "Unsupported network for sign-in" };
  }
  const purpose = b.purpose ?? "sign_in";
  if (purpose !== "sign_in" && purpose !== "link") {
    return { ok: false, error: "Invalid purpose" };
  }
  return { ok: true, value: { address: b.address, chainId, purpose } };
}

export interface VerifyRequest {
  nonce: string;
  signature: string;
}

/**
 * Validates the body of a verify request. A body that carries a message is
 * rejected: the message is never taken from the client.
 * @param body - Parsed JSON body
 * @returns The request, or an error message
 */
export function validateVerifyRequest(
  body: unknown,
): { ok: true; value: VerifyRequest } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Invalid JSON body" };
  }
  const b = body as Record<string, unknown>;
  if ("message" in b) {
    return {
      ok: false,
      error:
        "This sign-in format is no longer accepted. Please refresh the page and sign in again.",
    };
  }
  if (typeof b.nonce !== "string" || !/^[0-9a-f]{64}$/.test(b.nonce)) {
    return { ok: false, error: "Required: nonce, signature" };
  }
  if (typeof b.signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(b.signature)) {
    return { ok: false, error: "Required: nonce, signature" };
  }
  return { ok: true, value: { nonce: b.nonce, signature: b.signature } };
}

/** Stored challenge row, as returned by the atomic consume. */
export interface ChallengeRow {
  nonce: string;
  purpose: ChallengePurpose;
  /** lowercased */
  address: string;
  chain_id: number;
  domain: string;
  user_id: string | null;
  message: string;
  issued_at: string;
  expires_at: string;
  consumed_at: string | null;
}

/**
 * Checks a consumed challenge row and its signature.
 * The database consume already enforces single use, purpose and expiry; the
 * checks are repeated here so this function is safe on its own.
 * @param row - The consumed row
 * @param signature - Wallet signature
 * @param expected - Purpose and, for "link", the caller's user id
 * @param recover - Recovers the signer address from (message, signature)
 * @param now - Current time
 * @returns null when valid, otherwise an error message
 */
export function checkChallenge(
  row: ChallengeRow,
  signature: string,
  expected: { purpose: ChallengePurpose; userId?: string },
  recover: (_message: string, _signature: string) => string,
  now: Date = new Date(),
): string | null {
  if (row.purpose !== expected.purpose) return "Invalid challenge";
  if (expected.purpose === "link" && row.user_id !== expected.userId) {
    return "Invalid challenge";
  }
  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    return "Challenge expired. Please sign in again.";
  }
  let recovered: string;
  try {
    recovered = recover(row.message, signature);
  } catch {
    return "Signature verification failed";
  }
  if (recovered.toLowerCase() !== row.address.toLowerCase()) {
    return "Signature verification failed";
  }
  return null;
}
