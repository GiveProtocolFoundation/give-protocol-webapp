/**
 * Helpers for designating a smart-contract wallet (Safe and similar) as a
 * charity's receiving wallet.
 *
 * A Safe with more than one required owner only answers a signing request
 * once every owner has signed in Safe{Wallet}. That can take hours, and the
 * WalletConnect request can expire before then. So the portal waits a short
 * while, then hands the designation to the server, which finds the owners'
 * signature later (recheck).
 */

/** How long to wait for a Safe's signature before handing off to the server. */
export const SAFE_SIGNATURE_WAIT_MS = 20_000;

/** Placeholder signature submitted while a Safe's owners are still signing. */
export const PENDING_SAFE_SIGNATURE = "0x";

/** Chains on which a Safe can be designated (must match the edge functions). */
export const SAFE_DESIGNATION_CHAIN_IDS: readonly number[] = [
  8453, 1, 42161, 137, 43114, 10,
];

/** Result of waiting for a wallet signature. */
export type SignatureWait =
  | { status: "signed"; signature: string }
  | { status: "waiting" };

/**
 * Waits up to `ms` for a signature. Rejections (the signer declined) are
 * passed through; a slow signer resolves as "waiting" and the original
 * promise keeps running so a late signature can still be used.
 * @param signature - The pending signMessage promise
 * @param ms - How long to wait
 * @returns The signature, or "waiting" when it did not arrive in time
 */
export function waitForSignature(
  signature: Promise<string>,
  ms: number = SAFE_SIGNATURE_WAIT_MS,
): Promise<SignatureWait> {
  return new Promise<SignatureWait>((resolve, reject) => {
    const timer = setTimeout(() => resolve({ status: "waiting" }), ms);
    signature.then(
      (value) => {
        clearTimeout(timer);
        resolve({ status: "signed", signature: value });
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * True when bytecode at an address means a contract wallet. EIP-7702
 * delegated accounts (code 0xef0100 + address) still sign with their own
 * key, so they count as ordinary accounts.
 * @param code - Result of eth_getCode
 * @returns Whether the account is a contract wallet
 */
export function isContractWalletCode(code: string | null | undefined): boolean {
  if (!code || code === "0x" || code === "0x0") return false;
  return !code.toLowerCase().startsWith("0xef0100");
}

/**
 * Whether a Safe on this chain can be designated.
 * @param chainId - Connected chain id
 * @returns True for a supported chain
 */
export function isSafeDesignationChain(chainId: number | null): boolean {
  return chainId !== null && SAFE_DESIGNATION_CHAIN_IDS.includes(chainId);
}

/** Network names shown to charities while a Safe collects signatures. */
const CHAIN_NAMES: Record<number, string> = {
  8453: "Base",
  1: "Ethereum",
  42161: "Arbitrum",
  137: "Polygon",
  43114: "Avalanche",
  10: "Optimism",
};

/**
 * Display name for a Safe designation chain.
 * @param chainId - EVM chain id, or null
 * @returns The network name, or null when unknown
 */
export function chainName(chainId: number | null): string | null {
  if (chainId === null) return null;
  return CHAIN_NAMES[chainId] ?? null;
}
